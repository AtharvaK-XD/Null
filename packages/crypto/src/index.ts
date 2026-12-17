/**
 * Null end-to-end crypto (master prompt §17). Pure JS (@noble), so the same
 * code runs in Node, Electron, browsers and React Native (Hermes).
 *
 *  - Device identity: Ed25519 (signing) + X25519 (key agreement).
 *  - Session keys: X25519 shared secret → HKDF-SHA256 → one key per direction.
 *  - Frames: XChaCha20-Poly1305 with random 24-byte nonces, frame header as AAD.
 *  - Commands: Ed25519 signature over canonical JSON (see @null/protocol signingBytes).
 *  - Pairing: single-use 32-byte secret shown in a QR code + 6-digit SAS code.
 */
import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { randomBytes as nobleRandom } from '@noble/hashes/utils.js';
import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';

export const randomBytes = (n: number): Uint8Array => nobleRandom(n);

/* ---------------- encoding ---------------- */

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
export function b64u(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = ((bytes[i] as number) << 16) | ((bytes[i + 1] as number) << 8) | (bytes[i + 2] as number);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + B64[(n >> 6) & 63]! + B64[n & 63]!;
  }
  const rem = bytes.length - i;
  if (rem === 1) {
    const n = (bytes[i] as number) << 16;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
  } else if (rem === 2) {
    const n = ((bytes[i] as number) << 16) | ((bytes[i + 1] as number) << 8);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + B64[(n >> 6) & 63]!;
  }
  return out;
}

export function fromB64u(s: string): Uint8Array {
  const clean = s.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  if (!/^[A-Za-z0-9_-]*$/.test(clean)) throw new Error('invalid base64url');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buf = 0;
  let bits = 0;
  let o = 0;
  for (const ch of clean) {
    buf = (buf << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (buf >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}

export const utf8 = (s: string): Uint8Array => strToU8(s);
export const fromUtf8 = (b: Uint8Array): string => strFromU8(b);

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= (a[i] as number) ^ (b[i] as number);
  return d === 0;
}

/* ---------------- identity ---------------- */

export interface DeviceKeys {
  signSecret: Uint8Array;
  signPublic: Uint8Array;
  boxSecret: Uint8Array;
  boxPublic: Uint8Array;
}

export interface PublicIdentity {
  signPublic: string; // b64u
  boxPublic: string; // b64u
}

export function generateDeviceKeys(): DeviceKeys {
  const signSecret = ed25519.utils.randomSecretKey();
  const boxSecret = x25519.utils.randomSecretKey();
  return { signSecret, signPublic: ed25519.getPublicKey(signSecret), boxSecret, boxPublic: x25519.getPublicKey(boxSecret) };
}

export const publicIdentity = (k: DeviceKeys): PublicIdentity => ({ signPublic: b64u(k.signPublic), boxPublic: b64u(k.boxPublic) });

/** Serialise secret keys for local storage (keychain / secure store / 0600 file). */
export const exportKeys = (k: DeviceKeys): string => JSON.stringify({ v: 1, s: b64u(k.signSecret), b: b64u(k.boxSecret) });
export function importKeys(json: string): DeviceKeys {
  const o = JSON.parse(json) as { v: number; s: string; b: string };
  if (o.v !== 1) throw new Error('unsupported key format');
  const signSecret = fromB64u(o.s);
  const boxSecret = fromB64u(o.b);
  return { signSecret, signPublic: ed25519.getPublicKey(signSecret), boxSecret, boxPublic: x25519.getPublicKey(boxSecret) };
}

/** Short human-checkable fingerprint of a public identity, e.g. "7F3A-91C2-0B5D". */
export function fingerprint(id: PublicIdentity): string {
  const h = sha256(utf8(`${id.signPublic}.${id.boxPublic}`));
  const hex = Array.from(h.subarray(0, 6), (x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`;
}

/* ---------------- signatures ---------------- */

export const sign = (signSecret: Uint8Array, message: Uint8Array): Uint8Array => ed25519.sign(message, signSecret);
export function verify(signPublic: Uint8Array, signature: Uint8Array, message: Uint8Array): boolean {
  try {
    return ed25519.verify(signature, message, signPublic);
  } catch {
    return false;
  }
}

/* ---------------- sessions ---------------- */

export interface SessionKeys {
  tx: Uint8Array;
  rx: Uint8Array;
}

/**
 * Directional keys between the core and one device. Both sides call this with
 * their own role; the core's tx equals the device's rx and vice versa.
 */
export function deriveSession(own: DeviceKeys, peerBoxPublic: Uint8Array, role: 'core' | 'device'): SessionKeys {
  const shared = x25519.getSharedSecret(own.boxSecret, peerBoxPublic);
  const [corePub, devPub] = role === 'core' ? [own.boxPublic, peerBoxPublic] : [peerBoxPublic, own.boxPublic];
  const salt = new Uint8Array([...corePub, ...devPub]);
  const toDevice = hkdf(sha256, shared, salt, utf8('null/v1/core->device'), 32);
  const toCore = hkdf(sha256, shared, salt, utf8('null/v1/device->core'), 32);
  return role === 'core' ? { tx: toDevice, rx: toCore } : { tx: toCore, rx: toDevice };
}

/* ---------------- sealing ---------------- */

export interface Sealed {
  n: string; // nonce b64u
  c: string; // ciphertext b64u
  z?: 1; // deflated before encryption
}

/** Encrypt JSON-serialisable data. `aad` binds the frame header (routing) to the ciphertext. */
export function sealJson(key: Uint8Array, data: unknown, aad: string, compress = false): Sealed {
  let pt = utf8(JSON.stringify(data));
  const z = compress || pt.length > 4096;
  if (z) pt = deflateSync(pt, { level: 6 });
  const n = randomBytes(24);
  const c = xchacha20poly1305(key, n, utf8(aad)).encrypt(pt);
  return z ? { n: b64u(n), c: b64u(c), z: 1 } : { n: b64u(n), c: b64u(c) };
}

/** Decrypt; throws on any tampering (wrong key, nonce, aad or ciphertext). */
export function openJson<T = unknown>(key: Uint8Array, sealed: Sealed, aad: string): T {
  let pt = xchacha20poly1305(key, fromB64u(sealed.n), utf8(aad)).decrypt(fromB64u(sealed.c));
  if (sealed.z) pt = inflateSync(pt);
  return JSON.parse(fromUtf8(pt)) as T;
}

/* ---------------- pairing ---------------- */

/** Contents of the pairing QR code shown by the desktop. Single use, short-lived. */
export interface PairingOffer {
  v: 1;
  relay: string; // relay URL (ws(s)://… or supabase https URL)
  room: string; // vault room id, b64u(16 bytes)
  core: PublicIdentity & { id: string; name: string };
  secret: string; // b64u(32 bytes)
  exp: number; // unix ms
  anon?: string; // Supabase anon key (public by design) when relay is Supabase
}

export const encodeOffer = (o: PairingOffer): string => `null1:${b64u(utf8(JSON.stringify(o)))}`;
export function decodeOffer(s: string): PairingOffer {
  const t = s.trim();
  if (!t.startsWith('null1:')) throw new Error('not a Null pairing code');
  const o = JSON.parse(fromUtf8(fromB64u(t.slice(6)))) as PairingOffer;
  if (o.v !== 1 || !o.relay || !o.room || !o.secret || !o.core?.boxPublic) throw new Error('malformed pairing code');
  return o;
}

export const pairingKey = (secret: string): Uint8Array => hkdf(sha256, fromB64u(secret), undefined, utf8('null/v1/pair'), 32);

/**
 * Six-digit code both screens show. It depends on the QR secret and the
 * device's public keys, so a relay that swaps keys produces a different code.
 */
export function sasCode(secret: string, device: PublicIdentity): string {
  const h = hkdf(sha256, fromB64u(secret), utf8(`${device.signPublic}.${device.boxPublic}`), utf8('null/v1/sas'), 4);
  const n = (((h[0] as number) << 24) | ((h[1] as number) << 16) | ((h[2] as number) << 8) | (h[3] as number)) >>> 0;
  return String(n % 1_000_000).padStart(6, '0');
}

/* ---------------- relay frames ---------------- */

export type FrameKind = 'pair.request' | 'pair.accept' | 'pair.reject' | 'events' | 'snapshot' | 'command' | 'result' | 'hello' | 'bye';

/** What the relay sees: routing header + ciphertext. Nothing else. */
export interface RelayFrame {
  v: 1;
  kind: FrameKind;
  from: string; // sender id ("core" or device id; pairing uses a temporary id)
  to: string; // recipient id or "*" for the core
  t: number; // sender clock, ms
  body: Sealed;
}

export const frameAad = (f: Pick<RelayFrame, 'v' | 'kind' | 'from' | 'to' | 't'>): string => `null/v${f.v}|${f.kind}|${f.from}|${f.to}|${f.t}`;

export function makeFrame(key: Uint8Array, header: Omit<RelayFrame, 'v' | 'body' | 't'> & { t?: number }, data: unknown): RelayFrame {
  const h = { v: 1 as const, kind: header.kind, from: header.from, to: header.to, t: header.t ?? Date.now() };
  return { ...h, body: sealJson(key, data, frameAad(h), header.kind === 'snapshot') };
}

export const openFrame = <T = unknown>(key: Uint8Array, f: RelayFrame): T => openJson<T>(key, f.body, frameAad(f));
