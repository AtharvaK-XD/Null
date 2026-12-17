import {
  b64u,
  deriveSession,
  fingerprint,
  fromB64u,
  makeFrame,
  openFrame,
  pairingKey,
  publicIdentity,
  randomBytes,
  sasCode,
  sign,
  utf8,
  type DeviceKeys,
  type PairingOffer,
  type PublicIdentity,
  type RelayFrame,
} from '@null/crypto';
import { signingBytes, type CommandPayloadInput, type CommandType, type NullEvent } from '@null/protocol';
import { createNullStore, type NullState } from '@null/state';
import { pairRoom, type LinkStatus, type RelayConnector, type RelayLink } from './transport';

/** Everything a device keeps after pairing (store it in secure storage with the keys). */
export interface PairedVault {
  v: 1;
  relay: string;
  kind: 'null-relay' | 'supabase';
  anon?: string;
  room: string;
  deviceId: string;
  core: PublicIdentity & { id: string; name: string };
  caps: string[];
}

export interface PairRequestBody {
  deviceId: string;
  name: string;
  platform: string;
  signPublic: string;
  boxPublic: string;
  /** Supabase auth uid of this install, so the desktop can grant it channel access. */
  uid?: string;
}
export interface PairAcceptBody {
  deviceId: string;
  caps: string[];
  core: PublicIdentity & { id: string; name: string };
}

export interface CommandResultWire {
  id: string;
  ok: boolean;
  data?: unknown;
  error?: { code: string; message: string };
}

/** RFC 4122 v4 UUID from the crypto RNG (Hermes has no crypto.randomUUID). */
export function uuid4(): string {
  const b = randomBytes(16);
  b[6] = ((b[6] as number) & 0x0f) | 0x40;
  b[8] = ((b[8] as number) & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Phone side of pairing. Joins the pairing room, sends this device's public keys
 * sealed with the QR secret, reports the 6-digit code for the user to compare,
 * then waits for the desktop to approve.
 */
export function pairWithOffer(args: {
  offer: PairingOffer;
  keys: DeviceKeys;
  name: string;
  platform: string;
  uid?: string;
  connector: RelayConnector;
  onCode?: (sas: string) => void;
  /** Relay reachability while pairing, so the phone can say when it cannot get through. */
  onStatus?: (status: LinkStatus, detail?: string) => void;
  timeoutMs?: number;
}): Promise<PairedVault> {
  const { offer, keys } = args;
  if (Date.now() > offer.exp) return Promise.reject(new Error('This pairing code has expired. Make a new one on the desktop.'));
  const key = pairingKey(offer.secret);
  const deviceId = uuid4();
  const id = publicIdentity(keys);
  args.onCode?.(sasCode(offer.secret, id));

  return new Promise((resolve, reject) => {
    let link: RelayLink | null = null;
    let resend: ReturnType<typeof setInterval> | null = null;
    const done = (fn: () => void) => {
      clearTimeout(timer);
      if (resend) clearInterval(resend);
      link?.close();
      fn();
    };
    let reached = false;
    const timer = setTimeout(
      () =>
        done(() =>
          reject(
            new Error(
              reached
                ? 'Pairing timed out. Approve the request on the desktop within 3 minutes.'
                : `Could not reach the relay at ${offer.anon ? 'Supabase' : offer.relay}. The phone must be on the same Wi-Fi or Tailscale network as the desktop, and the desktop's firewall must allow the port.`,
            ),
          ),
        ),
      args.timeoutMs ?? 180_000,
    );
    const body: PairRequestBody = { deviceId, name: args.name, platform: args.platform, ...id, ...(args.uid ? { uid: args.uid } : {}) };
    const sendRequest = () => link?.send(makeFrame(key, { kind: 'pair.request', from: deviceId, to: 'core' }, body));

    link = args.connector(pairRoom(offer.room), {
      onStatus: (s, detail) => {
        args.onStatus?.(s, detail);
        if (s === 'online') {
          reached = true;
          sendRequest();
        }
      },
      onFrame: (f) => {
        if (f.to !== deviceId || f.from !== 'core') return;
        try {
          if (f.kind === 'pair.accept') {
            const a = openFrame<PairAcceptBody>(key, f);
            if (a.deviceId !== deviceId || a.core.boxPublic !== offer.core.boxPublic || a.core.signPublic !== offer.core.signPublic) return;
            done(() =>
              resolve({
                v: 1,
                relay: offer.relay,
                kind: offer.anon ? 'supabase' : 'null-relay',
                ...(offer.anon ? { anon: offer.anon } : {}),
                room: offer.room,
                deviceId,
                core: a.core,
                caps: a.caps,
              }),
            );
          } else if (f.kind === 'pair.reject') {
            openFrame(key, f);
            done(() => reject(new Error('The desktop rejected this pairing request.')));
          }
        } catch {
          /* not for us / forged: ignore */
        }
      },
    });
    // The core may not be listening yet; repeat the (idempotent) request.
    resend = setInterval(sendRequest, 4000);
  });
}

export interface RemoteClientEvents {
  status: (s: LinkStatus | 'unauthorized', detail?: string) => void;
  events: (events: NullEvent[]) => void;
}

/**
 * A paired device's live connection: mirrors the core's state into a local
 * store and sends signed, encrypted commands.
 */
export class RemoteClient {
  readonly store = createNullStore();
  status: LinkStatus | 'unauthorized' = 'connecting';
  workspaces: { id: string; name: string; path: string }[] = [];
  private link: RelayLink | null = null;
  private keys: { tx: Uint8Array; rx: Uint8Array };
  private pending = new Map<string, { resolve: (r: CommandResultWire) => void; timer: ReturnType<typeof setTimeout> }>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private listeners: { [K in keyof RemoteClientEvents]: Set<RemoteClientEvents[K]> } = { status: new Set(), events: new Set() };
  private lastCoreT = 0;

  constructor(
    readonly vault: PairedVault,
    private readonly device: DeviceKeys,
    private readonly connector: RelayConnector,
  ) {
    this.keys = deriveSession(device, fromB64u(vault.core.boxPublic), 'device');
  }

  get fingerprint(): string {
    return fingerprint(publicIdentity(this.device));
  }

  on<K extends keyof RemoteClientEvents>(k: K, fn: RemoteClientEvents[K]): () => void {
    this.listeners[k].add(fn);
    return () => this.listeners[k].delete(fn);
  }

  connect(): void {
    this.link = this.connector(this.vault.room, {
      onStatus: (s, d) => {
        if (s === 'online') this.hello('snapshot');
        this.setStatus(s, d);
      },
      onFrame: (f) => this.onFrame(f),
    });
    this.heartbeat = setInterval(() => this.hello('none'), 25_000);
  }

  close(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.link?.send(makeFrame(this.keys.tx, { kind: 'bye', from: this.vault.deviceId, to: 'core' }, {}));
    this.link?.close();
    this.link = null;
    for (const p of this.pending.values()) clearTimeout(p.timer);
    this.pending.clear();
  }

  private setStatus(s: RemoteClient['status'], d?: string): void {
    this.status = s;
    for (const l of this.listeners.status) l(s, d);
  }

  private hello(want: 'snapshot' | 'none'): void {
    this.link?.send(makeFrame(this.keys.tx, { kind: 'hello', from: this.vault.deviceId, to: 'core' }, { want, seq: this.store.getState().state.seq }));
  }

  private onFrame(f: RelayFrame): void {
    if (f.from !== 'core' || f.to !== this.vault.deviceId) return;
    let data: unknown;
    try {
      data = openFrame(this.keys.rx, f);
    } catch {
      return; // not decryptable with our session: forged, or for another device
    }
    // Reject replays of old core frames (the core's clock only moves forward per session).
    if (f.t + 300_000 < this.lastCoreT) return;
    this.lastCoreT = Math.max(this.lastCoreT, f.t);

    if (f.kind === 'snapshot') {
      const snap = data as { state: NullState; workspaces?: RemoteClient['workspaces'] };
      this.workspaces = snap.workspaces ?? [];
      this.store.getState().replace(snap.state);
      if (this.status !== 'online') this.setStatus('online');
    } else if (f.kind === 'events') {
      const events = data as NullEvent[];
      const cur = this.store.getState().state.seq;
      const fresh = events.filter((e) => e.seq > cur);
      if (!fresh.length) return;
      if (fresh[0] && fresh[0].seq !== cur + 1) {
        this.hello('snapshot');
        return;
      }
      this.store.getState().apply(fresh);
      for (const l of this.listeners.events) l(fresh);
    } else if (f.kind === 'result') {
      const r = data as CommandResultWire;
      const p = this.pending.get(r.id);
      if (p) {
        clearTimeout(p.timer);
        this.pending.delete(r.id);
        p.resolve(r);
      }
    } else if (f.kind === 'bye') {
      const b = data as { reason?: string };
      if (b.reason === 'revoked') {
        this.setStatus('unauthorized', 'This device was removed on the desktop.');
        this.close();
      }
    }
  }

  /** Send a signed command. `biometric` marks that the user re-authenticated (required for high-risk approvals). */
  command<T extends CommandType>(type: T, payload: CommandPayloadInput<T>, opts: { biometric?: boolean; timeoutMs?: number } = {}): Promise<CommandResultWire> {
    const link = this.link;
    if (!link) return Promise.resolve({ id: '', ok: false, error: { code: 'OFFLINE', message: 'not connected' } });
    const env = { v: 1 as const, id: uuid4(), deviceId: this.vault.deviceId, ts: new Date().toISOString(), type, payload: payload as never };
    const sig = b64u(sign(this.device.signSecret, utf8(signingBytes(env))));
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(env.id);
        resolve({ id: env.id, ok: false, error: { code: 'TIMEOUT', message: 'The desktop did not answer.' } });
      }, opts.timeoutMs ?? 30_000);
      this.pending.set(env.id, { resolve, timer });
      link.send(makeFrame(this.keys.tx, { kind: 'command', from: this.vault.deviceId, to: 'core' }, { envelope: { ...env, sig }, biometric: !!opts.biometric }));
    });
  }
}
