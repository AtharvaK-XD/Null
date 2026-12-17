import { Platform } from 'react-native';
import { create } from 'zustand';
import { decodeOffer, exportKeys, generateDeviceKeys, importKeys, type DeviceKeys, type PairingOffer } from '@null/crypto';
import { nullRelayConnector, pairWithOffer, RemoteClient, type PairedVault, type RelayConnector } from '@null/relay';
import { secure, supabaseStorage } from './secure';

const KEYS = 'null.device.keys';
const VAULT = 'null.vault';

export type Phase = 'loading' | 'unpaired' | 'pairing' | 'paired';
export type LinkState = RemoteClient['status'];

interface SessionState {
  phase: Phase;
  link: LinkState;
  linkDetail: string | null;
  sas: string | null;
  /** Relay reachability during pairing, and the address being tried. */
  pairLink: LinkState | null;
  pairRelay: string | null;
  error: string | null;
  client: RemoteClient | null;
  vault: PairedVault | null;
}

export const useSession = create<SessionState>(() => ({
  phase: 'loading',
  link: 'connecting',
  linkDetail: null,
  sas: null,
  pairLink: null,
  pairRelay: null,
  error: null,
  client: null,
  vault: null,
}));

const set = useSession.setState;
let keysCache: DeviceKeys | null = null;
let cancelPairing: (() => void) | null = null;

/** Long-term device keys: made once per install, kept in the keychain. */
async function deviceKeys(): Promise<DeviceKeys> {
  if (keysCache) return keysCache;
  const saved = await secure.get(KEYS);
  if (saved) return (keysCache = importKeys(saved));
  const k = generateDeviceKeys();
  await secure.set(KEYS, exportKeys(k));
  return (keysCache = k);
}

/** Transport for a vault. Supabase is loaded lazily so null-relay users never ship-load it. */
async function connectorFor(kind: PairedVault['kind'], relay: string, anon?: string): Promise<{ connector: RelayConnector; uid?: string }> {
  if (kind === 'null-relay') {
    if (!/^wss?:\/\//.test(relay)) throw new Error('This pairing code has an invalid relay address.');
    // ws:// is allowed only on private networks: loopback, LAN, and Tailscale (100.64.0.0/10,
    // WireGuard-encrypted). Anything else must be wss://.
    const privateHost = /^ws:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;
    if (relay.startsWith('ws://') && Platform.OS !== 'web' && !privateHost.test(relay))
      throw new Error('Refusing an unencrypted ws:// relay on a public address. Use wss://.');
    return { connector: nullRelayConnector(relay) };
  }
  const { supabaseConnector } = await import('@null/relay/supabase');
  const sb = supabaseConnector({ url: relay, anonKey: anon ?? '', storage: supabaseStorage });
  return { connector: sb.connector, uid: await sb.userId() };
}

function attach(vault: PairedVault, keys: DeviceKeys, connector: RelayConnector): void {
  useSession.getState().client?.close();
  const client = new RemoteClient(vault, keys, connector);
  client.on('status', (s, detail) => {
    set({ link: s, linkDetail: detail ?? null });
    if (s === 'unauthorized') void forget('This phone was removed on the desktop. Pair it again to reconnect.');
  });
  client.connect();
  set({ phase: 'paired', client, vault, link: 'connecting', error: null, sas: null });
}

export async function boot(): Promise<void> {
  try {
    const raw = await secure.get(VAULT);
    if (!raw) return set({ phase: 'unpaired' });
    const vault = JSON.parse(raw) as PairedVault;
    const keys = await deviceKeys();
    const { connector } = await connectorFor(vault.kind, vault.relay, vault.anon);
    attach(vault, keys, connector);
  } catch (e) {
    set({ phase: 'unpaired', error: e instanceof Error ? e.message : String(e) });
  }
}

/** Accepts a scanned or pasted `null1:` code. */
export async function pair(code: string, deviceName: string): Promise<void> {
  let offer: PairingOffer;
  try {
    offer = decodeOffer(code.trim());
  } catch {
    return set({ error: 'That is not a Null pairing code.' });
  }
  if (Date.now() > offer.exp) return set({ error: 'This code has expired. Make a new one on the desktop (Devices → Show code).' });
  set({ phase: 'pairing', error: null, sas: null, pairLink: 'connecting', pairRelay: offer.anon ? 'Supabase' : offer.relay });
  let aborted = false;
  cancelPairing = () => {
    aborted = true;
    set({ phase: 'unpaired', sas: null, pairLink: null });
  };
  try {
    const keys = await deviceKeys();
    const kind: PairedVault['kind'] = offer.anon ? 'supabase' : 'null-relay';
    const { connector, uid } = await connectorFor(kind, offer.relay, offer.anon);
    const vault = await pairWithOffer({
      offer,
      keys,
      name: deviceName.slice(0, 60) || 'Phone',
      platform: Platform.OS,
      connector,
      ...(uid ? { uid } : {}),
      onCode: (sas) => set({ sas }),
      onStatus: (s) => {
        if (!aborted) set({ pairLink: s });
      },
    });
    if (aborted) return;
    await secure.set(VAULT, JSON.stringify(vault));
    attach(vault, keys, connector);
  } catch (e) {
    if (!aborted) set({ phase: 'unpaired', sas: null, pairLink: null, error: e instanceof Error ? e.message : String(e) });
  } finally {
    cancelPairing = null;
  }
}

export const abortPairing = (): void => cancelPairing?.();

/** Unpair locally. The desktop should also revoke this device under Devices. */
export async function forget(reason?: string): Promise<void> {
  useSession.getState().client?.close();
  await secure.remove(VAULT);
  set({ phase: 'unpaired', client: null, vault: null, link: 'connecting', error: reason ?? null });
}

export async function deviceFingerprint(): Promise<string> {
  const { fingerprint, publicIdentity } = await import('@null/crypto');
  return fingerprint(publicIdentity(await deviceKeys()));
}
