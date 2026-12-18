import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import {
  b64u,
  deriveSession,
  encodeOffer,
  exportKeys,
  fingerprint,
  fromB64u,
  generateDeviceKeys,
  importKeys,
  makeFrame,
  openFrame,
  pairingKey,
  publicIdentity,
  randomBytes,
  sasCode,
  utf8,
  verify,
  type DeviceKeys,
  type PairingOffer,
  type RelayFrame,
} from '@null/crypto';
import { COMMANDS, signingBytes, type CommandEnvelope, type CommandType, type NullEvent } from '@null/protocol';
import { nullRelayConnector, pairRoom, type PairAcceptBody, type PairRequestBody, type RelayConnector, type RelayLink } from '@null/relay';
import { createRelayServer, type RelayServer, type RelayServerEvent } from '@null/relay/server';
import type { EventBus } from '../bus/event-bus';
import type { DB } from '../store/db';
import { getMeta, setMeta } from '../store/db';
import { NullError } from '@null/protocol';
import { nowIso, uuid } from '../util';

export interface RelayConfig {
  enabled: boolean;
  /** built-in: this desktop hosts the relay itself; `url` is the address phones are given. */
  kind: 'null-relay' | 'supabase' | 'built-in';
  url: string;
  anonKey?: string;
  port?: number;
}

export interface LocalAddress {
  address: string;
  iface: string;
  kind: 'tailscale' | 'lan' | 'virtual';
}

/** IPv4 addresses a phone could use to reach this machine, best first. */
export function localAddresses(): LocalAddress[] {
  const out: LocalAddress[] = [];
  for (const [iface, list] of Object.entries(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const tailscale = /tailscale/i.test(iface) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a.address);
      // VirtualBox / Hyper-V / WSL / Docker adapters are reachable only from this PC.
      const virtual = /virtualbox|vmware|vethernet|hyper-v|wsl|docker|vboxnet|br-|veth/i.test(iface) || a.address.startsWith('192.168.56.');
      out.push({ address: a.address, iface, kind: tailscale ? 'tailscale' : virtual ? 'virtual' : 'lan' });
    }
  }
  const rank = { tailscale: 0, lan: 1, virtual: 2 } as const;
  return out.sort((x, y) => rank[x.kind] - rank[y.kind]);
}

export interface HostedRelayInfo {
  port: number;
  /** The last device (other than this PC) that reached the relay. Answers "is my phone getting through?". */
  lastOutside: { ip: string; at: string } | null;
}

/** Hooks a transport may need beyond frames (Supabase grants channel access per member). */
export interface RelayBackend {
  connector: RelayConnector;
  /** Called once when the relay starts; Supabase claims vault ownership here. */
  init?(room: string): Promise<void>;
  addMember?(room: string, uid: string): Promise<void>;
  removeMember?(room: string, uid: string): Promise<void>;
}

export type BackendFactory = (cfg: RelayConfig, dataDir: string) => Promise<RelayBackend>;

interface DeviceRow {
  id: string;
  name: string;
  platform: string;
  sign_public: string;
  box_public: string;
  caps: string;
  supabase_uid: string | null;
  revoked_at: string | null;
}

interface LiveDevice {
  row: DeviceRow;
  caps: Set<string>;
  tx: Uint8Array;
  rx: Uint8Array;
  signPublic: Uint8Array;
  lastSeen: number;
  online: boolean;
  lastT: number;
}

interface PendingOffer {
  secret: string;
  key: Uint8Array;
  exp: number;
}

interface PendingRequest {
  requestId: string;
  offer: PendingOffer;
  body: PairRequestBody;
  exp: number;
}

const OFFER_TTL = 5 * 60_000;
const CLOCK_SKEW = 120_000;
const PRESENCE_TIMEOUT = 75_000;
const REMOTE_CAPS = new Set(['observe', 'operate', 'approve']);

/**
 * Bridges the core to paired devices through an untrusted relay (master prompt §15–17).
 * The relay sees routing headers and ciphertext only.
 */
export class RelayBridge {
  readonly keys: DeviceKeys;
  readonly room: string;
  private cfg: RelayConfig;
  private backend: RelayBackend | null = null;
  private link: RelayLink | null = null;
  private pairLink: RelayLink | null = null;
  private devices = new Map<string, LiveDevice>();
  private offers: PendingOffer[] = [];
  private requests = new Map<string, PendingRequest>();
  private unsub: (() => void) | null = null;
  private sweep: NodeJS.Timeout | null = null;
  private seenCommands = new Set<string>();
  private hosted: RelayServer | null = null;
  private hostInfo: HostedRelayInfo | null = null;
  /** Address this desktop itself uses to reach its built-in relay (its own connections are not "outside"). */
  private hostAddr = '127.0.0.1';
  private linkState: 'connecting' | 'online' | 'offline' = 'connecting';

  constructor(
    private readonly deps: {
      db: DB;
      bus: EventBus;
      dataDir: string;
      coreId: string;
      name: string;
      command: (type: CommandType, payload: unknown, deviceId: string) => Promise<{ id: string; ok: boolean; data?: unknown; error?: { code: string; message: string } }>;
      snapshot: () => { state: unknown; workspaces: unknown };
      backendFactory?: BackendFactory;
    },
  ) {
    this.keys = this.loadKeys();
    this.room = getMeta(deps.db, 'relay.room') ?? (() => {
      const r = b64u(randomBytes(16));
      setMeta(deps.db, 'relay.room', r);
      return r;
    })();
    const saved = getMeta(deps.db, 'relay.config');
    this.cfg = saved ? (JSON.parse(saved) as RelayConfig) : { enabled: false, kind: 'null-relay', url: '' };
    for (const row of this.deps.db.prepare('select * from devices where revoked_at is null').all() as unknown as DeviceRow[]) this.addLive(row);
  }

  get config(): RelayConfig {
    return { ...this.cfg, ...(this.cfg.anonKey ? { anonKey: '•••' } : {}) };
  }

  /** Built-in relay status for the Devices screen (null when this desktop is not hosting). */
  get hosting(): HostedRelayInfo | null {
    return this.hostInfo ? { ...this.hostInfo } : null;
  }

  private hostedDetail(): string {
    const h = this.hostInfo;
    if (!h) return '';
    const seen = h.lastOutside ? `last outside connection ${h.lastOutside.ip} at ${new Date(h.lastOutside.at).toLocaleTimeString()}` : 'no phone has reached it yet';
    return `this PC · port ${h.port} · ${seen}`;
  }

  private onHostEvent(e: RelayServerEvent): void {
    if (!this.hostInfo || e.type !== 'connect') return;
    if (e.ip === '127.0.0.1' || e.ip === '::1' || e.ip === this.hostAddr) return;
    this.hostInfo.lastOutside = { ip: e.ip, at: nowIso() };
    if (this.linkState === 'online') this.deps.bus.emit('relay.status', { state: 'online', detail: this.hostedDetail() });
  }

  get identity() {
    return { ...publicIdentity(this.keys), id: this.deps.coreId, name: this.deps.name, fingerprint: fingerprint(publicIdentity(this.keys)) };
  }

  /** The core's long-term keys live in a 0600 file next to the database, never in the event log. */
  private loadKeys(): DeviceKeys {
    const file = join(this.deps.dataDir, 'identity.json');
    if (existsSync(file)) return importKeys(readFileSync(file, 'utf8'));
    const k = generateDeviceKeys();
    writeFileSync(file, exportKeys(k), { mode: 0o600 });
    try {
      chmodSync(file, 0o600);
    } catch {
      /* windows */
    }
    return k;
  }

  private addLive(row: DeviceRow): LiveDevice {
    const s = deriveSession(this.keys, fromB64u(row.box_public), 'core');
    const d: LiveDevice = { row, caps: new Set((JSON.parse(row.caps) as string[]).filter((c) => REMOTE_CAPS.has(c))), tx: s.tx, rx: s.rx, signPublic: fromB64u(row.sign_public), lastSeen: 0, online: false, lastT: 0 };
    this.devices.set(row.id, d);
    return d;
  }

  async start(): Promise<void> {
    if (!this.cfg.enabled || !this.cfg.url) {
      this.deps.bus.emit('relay.status', { state: 'disabled', detail: 'Add a relay in Devices to use Null from your phone.' });
      return;
    }
    this.deps.bus.emit('relay.status', { state: 'connecting', detail: this.cfg.url });
    try {
      if (this.cfg.kind === 'built-in') {
        const port = this.cfg.port ?? 7800;
        // Listen only on the network the person picked (e.g. Tailscale), not on every adapter.
        // Fall back to all adapters when the address is a hostname or not on this machine.
        const want = /^wss?:\/\/([^:/]+)/.exec(this.cfg.url)?.[1] ?? '';
        const host = localAddresses().some((a) => a.address === want) ? want : '0.0.0.0';
        this.hostAddr = host === '0.0.0.0' ? '127.0.0.1' : host;
        try {
          this.hosted = await createRelayServer({ port, host, onEvent: (e) => this.onHostEvent(e) }).ready;
        } catch (e) {
          const err = e as NodeJS.ErrnoException;
          throw new Error(
            err.code === 'EADDRINUSE'
              ? `Port ${port} is already in use. Close any null-relay running in a terminal, or choose another port.`
              : err.code === 'EADDRNOTAVAIL'
                ? `${host} is no longer an address of this PC (network changed?). Pick the address again.`
                : err.code === 'EACCES'
                ? `Not allowed to listen on port ${port}. Choose a port above 1024.`
                : err.message,
          );
        }
        this.hostInfo = { port: this.hosted.port, lastOutside: null };
      }
      this.backend = this.deps.backendFactory
        ? await this.deps.backendFactory(this.cfg, this.deps.dataDir)
        : this.hosted
          ? { connector: nullRelayConnector(`ws://${this.hostAddr}:${this.hosted.port}`) }
          : await defaultBackend(this.cfg, this.deps.dataDir);
      await this.backend.init?.(this.room);
    } catch (e) {
      await this.closeHosted();
      this.deps.bus.emit('relay.status', { state: 'offline', detail: e instanceof Error ? e.message : String(e) });
      return;
    }
    this.link = this.backend.connector(this.room, {
      onStatus: (s, detail) => {
        this.linkState = s;
        const d = s === 'online' && this.hostInfo ? this.hostedDetail() : detail;
        this.deps.bus.emit('relay.status', { state: s, ...(d ? { detail: d } : {}) });
      },
      onFrame: (f) => void this.onFrame(f),
    });
    this.unsub = this.deps.bus.subscribe((events) => this.fanOut(events));
    this.sweep = setInterval(() => this.sweepPresence(), 15_000);
  }

  async stop(): Promise<void> {
    this.unsub?.();
    this.unsub = null;
    if (this.sweep) clearInterval(this.sweep);
    this.link?.close();
    this.pairLink?.close();
    this.link = this.pairLink = null;
    this.backend = null;
    await this.closeHosted();
  }

  private async closeHosted(): Promise<void> {
    const h = this.hosted;
    this.hosted = null;
    this.hostInfo = null;
    await h?.close().catch(() => undefined);
  }

  async configure(cfg: RelayConfig): Promise<void> {
    if (cfg.kind === 'supabase' && cfg.enabled && !cfg.anonKey && this.cfg.anonKey) cfg = { ...cfg, anonKey: this.cfg.anonKey };
    // A deployed relay is shown as https://…workers.dev; the socket is the same address over wss.
    if (cfg.kind === 'null-relay') cfg = { ...cfg, url: cfg.url.trim().replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://').replace(/\/+$/, '') };
    if (cfg.enabled) {
      if (cfg.kind === 'null-relay' && !/^wss?:\/\/[^\s]+$/.test(cfg.url)) throw new NullError('INVALID_COMMAND', 'Relay URL must start with https:// or wss://');
      if (cfg.kind === 'built-in') {
        if (!/^wss?:\/\/[^\s/]+(:\d+)?\/?$/.test(cfg.url)) throw new NullError('INVALID_COMMAND', 'Pick the address your phone should use, like ws://192.168.1.5:7800.');
        if (cfg.port !== undefined && cfg.port !== 0 && (cfg.port < 1024 || cfg.port > 65535)) throw new NullError('INVALID_COMMAND', 'Port must be between 1024 and 65535.');
      }
      if (cfg.kind === 'supabase' && (!/^https:\/\/[^\s]+$/.test(cfg.url) || !cfg.anonKey)) throw new NullError('INVALID_COMMAND', 'Supabase needs the project https URL and its anon key.');
      if (cfg.anonKey && /service_role/.test(atobSafe(cfg.anonKey))) throw new NullError('INVALID_COMMAND', 'That is a service_role key. Use the anon (publishable) key; the service key must never leave your server.');
    }
    await this.stop();
    this.cfg = cfg;
    setMeta(this.deps.db, 'relay.config', JSON.stringify(cfg));
    await this.start();
  }

  /* ───────────── pairing ───────────── */

  startPairing(): { code: string; expiresAt: string; sasHint: string } {
    if (!this.link || !this.backend) throw new NullError('RELAY_UNAVAILABLE', 'Turn on a relay before pairing a phone.');
    const secret = b64u(randomBytes(32));
    const exp = Date.now() + OFFER_TTL;
    const offer: PairingOffer = {
      v: 1,
      relay: this.cfg.url,
      room: this.room,
      core: { ...publicIdentity(this.keys), id: this.deps.coreId, name: this.deps.name },
      secret,
      exp,
      ...(this.cfg.kind === 'supabase' && this.cfg.anonKey ? { anon: this.cfg.anonKey } : {}),
    };
    this.offers.push({ secret, key: pairingKey(secret), exp });
    if (!this.pairLink) {
      this.pairLink = this.backend.connector(pairRoom(this.room), { onFrame: (f) => this.onPairFrame(f) });
    }
    return { code: encodeOffer(offer), expiresAt: new Date(exp).toISOString(), sasHint: 'Compare the 6-digit code on both screens before approving.' };
  }

  private onPairFrame(f: RelayFrame): void {
    if (f.kind !== 'pair.request' || f.to !== 'core') return;
    const now = Date.now();
    for (const offer of this.offers) {
      if (offer.exp < now) continue;
      let body: PairRequestBody;
      try {
        body = openFrame<PairRequestBody>(offer.key, f);
      } catch {
        continue;
      }
      if (body.deviceId !== f.from || !/^[0-9a-f-]{36}$/.test(body.deviceId)) return;
      const existing = [...this.requests.values()].find((r) => r.body.deviceId === body.deviceId);
      if (existing) return; // repeated request while waiting
      const requestId = uuid();
      const id = { signPublic: body.signPublic, boxPublic: body.boxPublic };
      this.requests.set(requestId, { requestId, offer, body, exp: offer.exp });
      this.deps.bus.emit('device.pair.pending', {
        requestId,
        name: String(body.name).slice(0, 60),
        platform: String(body.platform).slice(0, 30),
        sas: sasCode(offer.secret, id),
        fingerprint: fingerprint(id),
        expiresAt: new Date(offer.exp).toISOString(),
      });
      return;
    }
  }

  async resolvePairing(requestId: string, decision: 'approve' | 'reject', caps: string[]): Promise<{ deviceId: string } | null> {
    const req = this.requests.get(requestId);
    if (!req) throw new NullError('NOT_FOUND', 'That pairing request expired or was already handled.');
    this.requests.delete(requestId);
    const { body, offer } = req;
    if (decision === 'reject') {
      this.pairLink?.send(makeFrame(offer.key, { kind: 'pair.reject', from: 'core', to: body.deviceId }, {}));
      this.deps.bus.emit('device.pair.resolved', { requestId, decision: 'rejected' });
      return null;
    }
    // A pairing secret is single-use.
    this.offers = this.offers.filter((o) => o !== offer);
    const grant = caps.filter((c) => REMOTE_CAPS.has(c));
    const row: DeviceRow = {
      id: body.deviceId,
      name: String(body.name).slice(0, 60),
      platform: String(body.platform).slice(0, 30),
      sign_public: body.signPublic,
      box_public: body.boxPublic,
      caps: JSON.stringify(grant),
      supabase_uid: body.uid ?? null,
      revoked_at: null,
    };
    this.deps.db
      .prepare('insert into devices (id, name, platform, sign_public, box_public, caps, supabase_uid, paired_at) values (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(row.id, row.name, row.platform, row.sign_public, row.box_public, row.caps, row.supabase_uid, nowIso());
    if (body.uid && this.backend?.addMember) await this.backend.addMember(this.room, body.uid);
    this.addLive(row);
    const accept: PairAcceptBody = { deviceId: row.id, caps: grant, core: { ...publicIdentity(this.keys), id: this.deps.coreId, name: this.deps.name } };
    this.pairLink?.send(makeFrame(offer.key, { kind: 'pair.accept', from: 'core', to: row.id }, accept));
    this.deps.bus.emit('device.pair.resolved', { requestId, decision: 'approved' });
    this.deps.bus.emit('device.paired', { deviceId: row.id, name: row.name, platform: row.platform, caps: grant, fingerprint: fingerprint({ signPublic: row.sign_public, boxPublic: row.box_public }) });
    if (!this.offers.length && !this.requests.size) {
      setTimeout(() => {
        if (!this.offers.length && !this.requests.size) {
          this.pairLink?.close();
          this.pairLink = null;
        }
      }, 10_000);
    }
    return { deviceId: row.id };
  }

  async revoke(deviceId: string): Promise<void> {
    const r = this.deps.db.prepare('update devices set revoked_at = ? where id = ? and revoked_at is null').run(nowIso(), deviceId);
    if (!r.changes) throw new NullError('NOT_FOUND', 'Device not found.');
    const d = this.devices.get(deviceId);
    if (d) {
      this.link?.send(makeFrame(d.tx, { kind: 'bye', from: 'core', to: deviceId }, { reason: 'revoked' }));
      if (d.row.supabase_uid && this.backend?.removeMember) await this.backend.removeMember(this.room, d.row.supabase_uid).catch(() => undefined);
    }
    this.devices.delete(deviceId);
    this.deps.bus.emit('device.revoked', { deviceId });
  }

  /* ───────────── live traffic ───────────── */

  private async onFrame(f: RelayFrame): Promise<void> {
    if (f.to !== 'core') return;
    const d = this.devices.get(f.from);
    if (!d) return;
    let data: unknown;
    try {
      data = openFrame(d.rx, f);
    } catch {
      return; // forged or corrupted
    }
    // Replay window on the frame clock (the AAD binds t, so it cannot be edited).
    if (Math.abs(Date.now() - f.t) > CLOCK_SKEW || f.t < d.lastT - CLOCK_SKEW) return;
    d.lastT = Math.max(d.lastT, f.t);
    this.touch(d);

    if (f.kind === 'hello') {
      const h = data as { want?: string };
      if (h.want === 'snapshot') this.sendSnapshot(d);
    } else if (f.kind === 'bye') {
      this.setOnline(d, false);
    } else if (f.kind === 'command') {
      const result = await this.runCommand(d, data as { envelope: CommandEnvelope; biometric?: boolean });
      this.link?.send(makeFrame(d.tx, { kind: 'result', from: 'core', to: d.row.id }, result));
    }
  }

  private async runCommand(d: LiveDevice, msg: { envelope: CommandEnvelope; biometric?: boolean }) {
    const env = msg?.envelope;
    const fail = (code: string, message: string) => ({ id: env?.id ?? '', ok: false, error: { code, message } });
    if (!env || env.deviceId !== d.row.id || typeof env.sig !== 'string') return fail('UNAUTHORIZED', 'Malformed command.');
    const { sig, ...unsigned } = env;
    if (!verify(d.signPublic, fromB64u(sig), utf8(signingBytes(unsigned)))) return fail('UNAUTHORIZED', 'Bad signature.');
    const ts = Date.parse(env.ts);
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > CLOCK_SKEW) return fail('UNAUTHORIZED', 'Command too old or clock skew too large.');
    if (this.seenCommands.has(env.id) || this.deps.db.prepare('select 1 from command_log where id = ?').get(env.id)) return fail('REPLAY', 'Command already received.');
    this.seenCommands.add(env.id);
    if (this.seenCommands.size > 5000) this.seenCommands = new Set([...this.seenCommands].slice(-2500));
    const spec = COMMANDS[env.type as CommandType];
    if (!spec) return fail('INVALID_COMMAND', 'Unknown command.');
    if (!d.caps.has(spec.cap)) return fail('FORBIDDEN', `This device is not allowed to ${spec.cap}.`);
    if (env.type === 'approval.resolve') {
      const p = env.payload as { approvalId?: string; decision?: string; remember?: string };
      const a = (this.deps.bus.getState().approvals as Record<string, { risk: string }>)[p.approvalId ?? ''];
      if (a?.risk === 'high' && p.decision === 'allow' && !msg.biometric) return fail('BIOMETRIC_REQUIRED', 'High-risk approvals from a phone need Face ID / fingerprint.');
      if (p.remember === 'agent') return fail('FORBIDDEN', '"Always allow" can only be set on the desktop.');
    }
    const r = await this.deps.command(env.type as CommandType, env.payload, d.row.id);
    this.deps.db.prepare('insert or ignore into command_log (id, device_id, type, received_at, ok) values (?, ?, ?, ?, ?)').run(env.id, d.row.id, env.type, nowIso(), r.ok ? 1 : 0);
    return { ...r, id: env.id };
  }

  private sendSnapshot(d: LiveDevice): void {
    const snap = this.deps.snapshot();
    this.link?.send(makeFrame(d.tx, { kind: 'snapshot', from: 'core', to: d.row.id }, { state: snap.state, workspaces: snap.workspaces }));
  }

  private fanOut(events: NullEvent[]): void {
    if (!this.link || !events.length) return;
    for (const d of this.devices.values()) if (d.online) this.link.send(makeFrame(d.tx, { kind: 'events', from: 'core', to: d.row.id }, events));
  }

  private touch(d: LiveDevice): void {
    d.lastSeen = Date.now();
    if (!d.online) this.setOnline(d, true);
  }

  private setOnline(d: LiveDevice, online: boolean): void {
    if (d.online === online) return;
    d.online = online;
    if (online) this.deps.db.prepare('update devices set last_seen_at = ? where id = ?').run(nowIso(), d.row.id);
    this.deps.bus.emit('device.presence', { deviceId: d.row.id, online });
  }

  private sweepPresence(): void {
    const now = Date.now();
    for (const d of this.devices.values()) if (d.online && now - d.lastSeen > PRESENCE_TIMEOUT) this.setOnline(d, false);
    this.offers = this.offers.filter((o) => o.exp > now);
    for (const [id, r] of this.requests)
      if (r.exp < now) {
        this.requests.delete(id);
        this.deps.bus.emit('device.pair.resolved', { requestId: id, decision: 'expired' });
      }
  }
}

/**
 * The core's anonymous Supabase session must survive restarts: vault ownership is
 * tied to its auth uid. Kept in a 0600 file next to identity.json.
 */
function fileStorage(file: string) {
  const read = (): Record<string, string> => {
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
    } catch {
      return {};
    }
  };
  const write = (o: Record<string, string>) => writeFileSync(file, JSON.stringify(o), { mode: 0o600 });
  return {
    getItem: (k: string) => read()[k] ?? null,
    setItem: (k: string, v: string) => write({ ...read(), [k]: v }),
    removeItem: (k: string) => {
      const o = read();
      delete o[k];
      write(o);
    },
  };
}

function atobSafe(s: string): string {
  try {
    const part = s.split('.')[1] ?? '';
    return Buffer.from(part, 'base64url').toString('utf8');
  } catch {
    return '';
  }
}

/** Default transports: the self-hosted Null relay, or Supabase Realtime (lazy-loaded). */
async function defaultBackend(cfg: RelayConfig, dataDir: string): Promise<RelayBackend> {
  if (cfg.kind === 'null-relay') return { connector: nullRelayConnector(cfg.url) };
  const { supabaseConnector } = await import('@null/relay/supabase');
  const sb = supabaseConnector({ url: cfg.url, anonKey: cfg.anonKey ?? '', storage: fileStorage(join(dataDir, 'supabase-session.json')) });
  return {
    connector: sb.connector,
    init: async (room) => {
      await sb.userId();
      const { error } = await sb.client.rpc('null_claim_vault', { p_room: room });
      if (error) throw new Error(`Supabase: ${error.message}`);
    },
    addMember: async (room, uid) => {
      const { error } = await sb.client.rpc('null_add_member', { p_room: room, p_member: uid });
      if (error) throw new Error(`Supabase: ${error.message}`);
    },
    removeMember: async (room, uid) => {
      await sb.client.rpc('null_remove_member', { p_room: room, p_member: uid });
    },
  };
}
