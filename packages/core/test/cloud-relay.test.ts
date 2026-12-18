import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { decodeOffer, generateDeviceKeys } from '@null/crypto';
import { nullRelayConnector, pairWithOffer, RemoteClient } from '@null/relay';
import { NullCore } from '../src/core';

/**
 * End-to-end through a real cloud relay (apps/relay-cloud). Skipped unless
 * NULL_CLOUD_RELAY is set, e.g. ws://127.0.0.1:8787 under `wrangler dev`.
 */
const URL = process.env.NULL_CLOUD_RELAY;

const until = async (fn: () => boolean, ms = 15_000): Promise<void> => {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 25));
  }
};

const cleanup: (() => unknown)[] = [];
afterAll(async () => {
  for (const c of cleanup.reverse()) await c();
});

describe.skipIf(!URL)('cloud relay', () => {
  it('pairs a phone and runs a command through it', async () => {
    const core = new NullCore({ dataDir: mkdtempSync(join(tmpdir(), 'null-cloud-')), version: 'test', simSpeed: 20, forceSim: true, name: 'Cloud Desk' });
    await core.start();
    cleanup.push(() => core.stop());
    const cfg = await core.command('relay.configure', { enabled: true, kind: 'null-relay', url: URL!.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:') });
    expect(cfg.ok, JSON.stringify(cfg.error)).toBe(true);
    await until(() => core.bus.getState().relay.state === 'online');

    const start = await core.command('device.pair.start', {});
    expect(start.ok).toBe(true);
    const offer = decodeOffer((start.data as { code: string }).code);
    expect(offer.relay).toMatch(/^wss?:\/\//);

    const relay = nullRelayConnector(offer.relay);
    const keys = generateDeviceKeys();
    let sas = '';
    const paired = pairWithOffer({ offer, keys, name: 'Phone', platform: 'android', connector: relay, onCode: (c) => (sas = c), timeoutMs: 15_000 });
    await until(() => Object.keys(core.bus.getState().pairing).length > 0);
    const [requestId, pending] = Object.entries(core.bus.getState().pairing)[0]!;
    expect(pending.sas).toBe(sas);
    expect((await core.command('device.pair.resolve', { requestId, decision: 'approve' })).ok).toBe(true);
    const vault = await paired;

    const phone = new RemoteClient(vault, keys, relay);
    cleanup.push(() => phone.close());
    phone.connect();
    await until(() => phone.status === 'online' && phone.store.getState().state.seq > 0);
    const agentId = Object.values(core.bus.getState().agents).find((a) => a.slug === 'scout')!.id;
    const run = await phone.command('run.start', { agentId, prompt: 'Map the repo', workspaceId: null });
    expect(run.ok, JSON.stringify(run.error)).toBe(true);
    const runId = (run.data as { runId: string }).runId;
    await until(() => !!phone.store.getState().state.runs[runId]);
  }, 60_000);

  it('rejects sockets that do not join a valid room', async () => {
    const ws = new WebSocket(URL!);
    const closed = new Promise<number>((r) => (ws.onclose = (e) => r(e.code)));
    await new Promise((r) => (ws.onopen = r));
    ws.send(JSON.stringify({ op: 'join', room: 'short' }));
    expect(await closed).toBe(4400);
  });
});
