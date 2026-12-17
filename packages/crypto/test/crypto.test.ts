import { describe, expect, it } from 'vitest';
import {
  b64u, decodeOffer, deriveSession, encodeOffer, exportKeys, fingerprint, fromB64u, generateDeviceKeys, importKeys,
  makeFrame, openFrame, openJson, pairingKey, publicIdentity, randomBytes, sasCode, sealJson, sign, utf8, verify,
} from '../src';

describe('crypto', () => {
  it('base64url round-trips every length', () => {
    for (let n = 0; n < 70; n++) {
      const b = randomBytes(n);
      expect(Array.from(fromB64u(b64u(b)))).toEqual(Array.from(b));
    }
  });

  it('derives matching directional session keys', () => {
    const core = generateDeviceKeys();
    const dev = generateDeviceKeys();
    const c = deriveSession(core, dev.boxPublic, 'core');
    const d = deriveSession(dev, core.boxPublic, 'device');
    expect(b64u(c.tx)).toBe(b64u(d.rx));
    expect(b64u(c.rx)).toBe(b64u(d.tx));
    expect(b64u(c.tx)).not.toBe(b64u(c.rx));
  });

  it('seals and opens, compresses large payloads, rejects tampering', () => {
    const k = randomBytes(32);
    const small = sealJson(k, { a: 1 }, 'aad');
    expect(openJson(k, small, 'aad')).toEqual({ a: 1 });
    const big = { text: 'x'.repeat(20_000) };
    const s = sealJson(k, big, 'aad');
    expect(s.z).toBe(1);
    expect(s.c.length).toBeLessThan(2000);
    expect(openJson(k, s, 'aad')).toEqual(big);
    expect(() => openJson(k, small, 'other')).toThrow();
    expect(() => openJson(randomBytes(32), small, 'aad')).toThrow();
    const flipped = { ...small, c: small.c.slice(0, -2) + (small.c.endsWith('A') ? 'BB' : 'AA') };
    expect(() => openJson(k, flipped, 'aad')).toThrow();
  });

  it('binds the frame header: re-routing a frame breaks decryption', () => {
    const k = randomBytes(32);
    const f = makeFrame(k, { kind: 'command', from: 'dev1', to: '*' }, { hi: true });
    expect(openFrame(k, f)).toEqual({ hi: true });
    expect(() => openFrame(k, { ...f, from: 'dev2' })).toThrow();
    expect(() => openFrame(k, { ...f, kind: 'result' })).toThrow();
    expect(() => openFrame(k, { ...f, t: f.t + 1 })).toThrow();
  });

  it('signs and verifies', () => {
    const k = generateDeviceKeys();
    const msg = utf8('{"type":"run.cancel"}');
    const sig = sign(k.signSecret, msg);
    expect(verify(k.signPublic, sig, msg)).toBe(true);
    expect(verify(k.signPublic, sig, utf8('{"type":"run.start"}'))).toBe(false);
    expect(verify(generateDeviceKeys().signPublic, sig, msg)).toBe(false);
    expect(verify(k.signPublic, new Uint8Array(64), msg)).toBe(false);
  });

  it('exports and imports keys', () => {
    const k = generateDeviceKeys();
    const k2 = importKeys(exportKeys(k));
    expect(b64u(k2.signPublic)).toBe(b64u(k.signPublic));
    expect(b64u(k2.boxPublic)).toBe(b64u(k.boxPublic));
    expect(fingerprint(publicIdentity(k))).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  });

  it('pairing offer round-trips; SAS depends on the device keys', () => {
    const core = generateDeviceKeys();
    const offer = { v: 1 as const, relay: 'ws://127.0.0.1:7800', room: b64u(randomBytes(16)), core: { ...publicIdentity(core), id: 'core', name: 'Desk' }, secret: b64u(randomBytes(32)), exp: Date.now() + 300_000 };
    expect(decodeOffer(encodeOffer(offer))).toEqual(offer);
    expect(() => decodeOffer('hello')).toThrow();
    const dev = publicIdentity(generateDeviceKeys());
    const other = publicIdentity(generateDeviceKeys());
    expect(sasCode(offer.secret, dev)).toMatch(/^\d{6}$/);
    expect(sasCode(offer.secret, dev)).toBe(sasCode(offer.secret, dev));
    expect(sasCode(offer.secret, dev)).not.toBe(sasCode(offer.secret, other));
    expect(pairingKey(offer.secret)).toHaveLength(32);
  });
});
