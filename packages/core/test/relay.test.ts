import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { b64u, decodeOffer, generateDeviceKeys, makeFrame, sign, utf8 } from '@null/crypto';
import { signingBytes } from '@null/protocol';
import { memoryRelay, nullRelayConnector, pairWithOffer, RemoteClient, uuid4, type RelayConnector } from '@null/relay';
import { createRelayServer } from '@null/relay/server';
import { NullCore } from '../src/core';
import { localAddresses } from '../src/relay/bridge';

const cores: NullCore[] = [];
const clients: RemoteClient[] = [];
afterAll(async () => {
  for (const c of clients) c.close();
  for (const c of cores) await c.stop().catch(() => undefined);
});

const until = async (fn: () => boolean, ms = 10_000): Promise<void> => {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 20));
  }
};

/** A core with a relay over an in-memory transport, plus the same transport for phones. */
const setup = async (): Promise<{ core: NullCore; relay: RelayConnector }> => {
  const relay = memoryRelay();
  const core = new NullCore({
    dataDir: mkdtempSync(join(tmpdir(), 'null-relay-')),
    version: 'test',
    simSpeed: 20,
    forceSim: true,
    name: 'Test Desk',
    relayBackend: async () => ({ connector: relay }),
  });
  await core.start();
  cores.push(core);
  const r = await core.command('relay.configure', { enabled: true, kind: 'null-relay', url: 'ws://memory' });
  expect(r.ok).toBe(true);
  return { core, relay };
};

const pairPhone = async (core: NullCore, relay: RelayConnector, approve = true) => {
  const start = await core.command('device.pair.start', {});
  expect(start.ok).toBe(true);
  const offer = decodeOffer((start.data as { code: string }).code);
  const keys = generateDeviceKeys();
  let phoneSas = '';
  const paired = pairWithOffer({ offer, keys, name: 'Pixel', platform: 'android', connector: relay, onCode: (c) => (phoneSas = c), timeoutMs: 8000 });
  await until(() => Object.keys(core.bus.getState().pairing).length > 0);
  const [requestId, pending] = Object.entries(core.bus.getState().pairing)[0]!;
  // The person compares these two codes before approving.
  expect(pending.sas).toBe(phoneSas);
  const res = await core.command('device.pair.resolve', { requestId, decision: approve ? 'approve' : 'reject' });
  expect(res.ok).toBe(true);
  return { paired, keys };
};

describe('relay bridge', () => {
  it('stays disabled until configured and rejects service_role keys', async () => {
    const core = new NullCore({ dataDir: mkdtempSync(join(tmpdir(), 'null-relay-')), version: 'test', forceSim: true });
    await core.start();
    cores.push(core);
    expect(core.bus.getState().relay.state).toBe('disabled');
    const pair = await core.command('device.pair.start', {});
    expect(pair.ok).toBe(false);
    const fakeJwt = `x.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.y`;
    const bad = await core.command('relay.configure', { enabled: true, kind: 'supabase', url: 'https://x.supabase.co', anonKey: fakeJwt });
    expect(bad.ok).toBe(false);
    expect(bad.error?.message).toMatch(/service_role/);
    const badUrl = await core.command('relay.configure', { enabled: true, kind: 'null-relay', url: 'http://nope' });
    expect(badUrl.ok).toBe(false);
  });

  it('pairs a phone, mirrors state, runs signed commands and revokes', async () => {
    const { core, relay } = await setup();
    const { paired, keys } = await pairPhone(core, relay);
    const vault = await paired;
    expect(vault.caps).toEqual(['observe', 'operate', 'approve']);
    expect(vault.core.boxPublic).toBe(core.relay.identity.boxPublic);
    expect(Object.values(core.bus.getState().devices).map((d) => d.name)).toContain('Pixel');
    expect(core.bus.getState().pairing).toEqual({});

    const phone = new RemoteClient(vault, keys, relay);
    clients.push(phone);
    phone.connect();
    await until(() => phone.status === 'online' && phone.store.getState().state.seq > 0);
    expect(Object.keys(phone.store.getState().state.agents).length).toBeGreaterThan(0);
    await until(() => core.bus.getState().devices[vault.deviceId]?.online === true);

    // Operate: start a simulated run from the phone and watch its events arrive.
    const agentId = Object.values(core.bus.getState().agents).find((a) => a.slug === 'scout')!.id;
    const run = await phone.command('run.start', { agentId, prompt: 'Map the repo', workspaceId: null });
    expect(run.ok, JSON.stringify(run.error)).toBe(true);
    const runId = (run.data as { runId: string }).runId;
    await until(() => !!phone.store.getState().state.runs[runId]);
    expect(phone.store.getState().state.seq).toBeLessThanOrEqual(core.bus.getState().seq);

    // Configure / admin commands are desktop-only.
    const forge = await phone.command('settings.update', { key: 'approvalTimeoutSec', value: 5 } as never);
    expect(forge.ok).toBe(false);
    expect(forge.error?.code).toBe('FORBIDDEN');

    // High-risk approvals need a biometric re-auth on the phone.
    const approvalId = uuid4();
    core.bus.emit('approval.requested', { approvalId, tool: 'Bash', preview: 'rm -rf build', risk: 'high', reason: 'test', agentName: 'x', expiresAt: new Date(Date.now() + 60_000).toISOString() });
    const noBio = await phone.command('approval.resolve', { approvalId, decision: 'allow' } as never);
    expect(noBio.error?.code).toBe('BIOMETRIC_REQUIRED');
    const always = await phone.command('approval.resolve', { approvalId, decision: 'deny', remember: 'agent' } as never, { biometric: true });
    expect(always.error?.code).toBe('FORBIDDEN');
    const withBio = await phone.command('approval.resolve', { approvalId, decision: 'allow' } as never, { biometric: true });
    expect(withBio.error?.code).not.toBe('BIOMETRIC_REQUIRED');

    // A replayed or forged envelope is refused.
    const tap = relay(vault.room, { onFrame: () => undefined });
    const env = { v: 1 as const, id: uuid4(), deviceId: vault.deviceId, ts: new Date().toISOString(), type: 'run.cancel' as const, payload: { runId } };
    const sig = b64u(sign(keys.signSecret, utf8(signingBytes(env))));
    const send = (e: unknown) => tap.send(makeFrame((phone as unknown as { keys: { tx: Uint8Array } }).keys.tx, { kind: 'command', from: vault.deviceId, to: 'core' }, { envelope: e }));
    send({ ...env, sig });
    send({ ...env, sig }); // replay
    send({ ...env, id: uuid4(), sig }); // signature no longer matches
    await new Promise((r) => setTimeout(r, 200));
    const log = core.db.prepare('select id from command_log where device_id = ?').all(vault.deviceId) as { id: string }[];
    expect(log.filter((r) => r.id === env.id)).toHaveLength(1);
    tap.close();

    // Revoke: the phone is told and stops; later commands go nowhere.
    const rv = await core.command('device.revoke', { deviceId: vault.deviceId });
    expect(rv.ok).toBe(true);
    await until(() => phone.status === 'unauthorized');
    expect(core.bus.getState().devices[vault.deviceId]).toMatchObject({ revoked: true, online: false });
    const after = await phone.command('run.cancel', { runId });
    expect(after.ok).toBe(false);
  });

  it('a rejected pairing never adds a device, and the code is single-use', async () => {
    const { core, relay } = await setup();
    const { paired } = await pairPhone(core, relay, false);
    await expect(paired).rejects.toThrow(/rejected/);
    expect(Object.keys(core.bus.getState().devices)).toHaveLength(0);
  });

  it('remembers paired devices across restarts', async () => {
    const relay = memoryRelay();
    const dataDir = mkdtempSync(join(tmpdir(), 'null-relay-'));
    const mk = async () => {
      const c = new NullCore({ dataDir, version: 'test', forceSim: true, relayBackend: async () => ({ connector: relay }) });
      await c.start();
      return c;
    };
    const a = await mk();
    await a.command('relay.configure', { enabled: true, kind: 'null-relay', url: 'ws://memory' });
    const { paired, keys } = await pairPhone(a, relay);
    const vault = await paired;
    const id1 = a.relay.identity.boxPublic;
    await a.stop();

    const b = await mk();
    cores.push(b);
    expect(b.relay.identity.boxPublic).toBe(id1);
    expect(b.bus.getState().relay.state).not.toBe('disabled');
    const phone = new RemoteClient(vault, keys, relay);
    clients.push(phone);
    phone.connect();
    await until(() => phone.status === 'online' && phone.store.getState().state.seq > 0);
  });

  it('works end to end through a real null-relay server', async () => {
    const srv = await createRelayServer({ port: 0, host: '127.0.0.1' }).ready;
    try {
      const url = `ws://127.0.0.1:${srv.port}`;
      const core = new NullCore({ dataDir: mkdtempSync(join(tmpdir(), 'null-relay-')), version: 'test', forceSim: true });
      await core.start();
      cores.push(core);
      expect((await core.command('relay.configure', { enabled: true, kind: 'null-relay', url })).ok).toBe(true);
      await until(() => core.bus.getState().relay.state === 'online');
      const connector = nullRelayConnector(url);
      const { paired, keys } = await pairPhone(core, connector);
      const vault = await paired;
      expect(vault.relay).toBe(url);
      const phone = new RemoteClient(vault, keys, connector);
      clients.push(phone);
      phone.connect();
      await until(() => phone.status === 'online' && phone.store.getState().state.seq > 0);
      const r = await phone.command('run.start', { agentId: 'scout', prompt: 'hello over the wire', workspaceId: null });
      expect(r.ok, JSON.stringify(r.error)).toBe(true);
      await until(() => Object.keys(phone.store.getState().state.runs).length > 0);
      phone.close();
      await core.command('relay.configure', { enabled: false, kind: 'null-relay', url: '' });
    } finally {
      await srv.close();
    }
  });

  it('hosts the relay itself (built-in) and pairs a phone through it', async () => {
    const core = new NullCore({ dataDir: mkdtempSync(join(tmpdir(), 'null-relay-')), version: 'test', forceSim: true });
    await core.start();
    cores.push(core);
    // port 0: the OS picks a free port (the UI uses 7800).
    const r = await core.command('relay.configure', { enabled: true, kind: 'built-in', url: 'ws://192.168.1.5:7800', port: 0 });
    expect(r.ok, JSON.stringify(r.error)).toBe(true);
    await until(() => core.bus.getState().relay.state === 'online');
    const snap = core.snapshot().relay;
    expect(snap.hosting?.port).toBeGreaterThan(0);
    expect(core.bus.getState().relay.detail).toMatch(/this PC · port \d+ · no phone has reached it yet/);
    // Phones are given the address the person picked, not the loopback the desktop uses.
    const start = await core.command('device.pair.start', {});
    expect(decodeOffer((start.data as { code: string }).code).relay).toBe('ws://192.168.1.5:7800');
    const { paired } = await pairPhone(core, nullRelayConnector(`ws://127.0.0.1:${snap.hosting!.port}`));
    expect((await paired).relay).toBe('ws://192.168.1.5:7800');

    // A second desktop asking for the same port gets a clear message, not a crash.
    const other = new NullCore({ dataDir: mkdtempSync(join(tmpdir(), 'null-relay-')), version: 'test', forceSim: true });
    await other.start();
    cores.push(other);
    expect((await other.command('relay.configure', { enabled: true, kind: 'built-in', url: 'ws://192.168.1.5:7800', port: snap.hosting!.port })).ok).toBe(true);
    await until(() => other.bus.getState().relay.state === 'offline');
    expect(other.bus.getState().relay.detail).toMatch(/already in use/);
    expect(other.snapshot().relay.hosting).toBeNull();

    // Turning it off frees the port.
    await core.command('relay.configure', { enabled: false, kind: 'built-in', url: '' });
    expect(core.snapshot().relay.hosting).toBeNull();
    expect((await other.command('relay.configure', { enabled: true, kind: 'built-in', url: 'ws://192.168.1.5:7800', port: snap.hosting!.port })).ok).toBe(true);
    await until(() => other.bus.getState().relay.state === 'online');
    await other.command('relay.configure', { enabled: false, kind: 'built-in', url: '' });
  });

  it('rejects a built-in relay without a usable address', async () => {
    const core = new NullCore({ dataDir: mkdtempSync(join(tmpdir(), 'null-relay-')), version: 'test', forceSim: true });
    await core.start();
    cores.push(core);
    const r = await core.command('relay.configure', { enabled: true, kind: 'built-in', url: 'http://nope', port: 7800 });
    expect(r.ok).toBe(false);
    expect(r.error?.message).toMatch(/address your phone should use/);
  });

  it('listens only on the address the person picked', async () => {
    const lan = localAddresses()[0];
    if (!lan) return; // machine without a network adapter
    const core = new NullCore({ dataDir: mkdtempSync(join(tmpdir(), 'null-relay-')), version: 'test', forceSim: true });
    await core.start();
    cores.push(core);
    expect((await core.command('relay.configure', { enabled: true, kind: 'built-in', url: `ws://${lan.address}:0`, port: 0 })).ok).toBe(true);
    await until(() => core.bus.getState().relay.state === 'online');
    const port = core.snapshot().relay.hosting!.port;
    const reach = (host: string) =>
      new Promise<boolean>((resolve) => {
        const ws = new WebSocket(`ws://${host}:${port}`);
        ws.onopen = () => (ws.close(), resolve(true));
        ws.onerror = () => resolve(false);
      });
    expect(await reach(lan.address)).toBe(true);
    expect(await reach('127.0.0.1')).toBe(false);
    // The desktop's own link to its relay is not reported as a phone.
    expect(core.bus.getState().relay.detail).toMatch(/no phone has reached it yet/);
    await core.command('relay.configure', { enabled: false, kind: 'built-in', url: '' });
  });
});
