import { afterAll, describe, expect, it } from 'vitest';
import { b64u, deriveSession, generateDeviceKeys, makeFrame, openFrame, randomBytes, type RelayFrame } from '@null/crypto';
import { createRelayServer } from '../src/server';
import { nullRelayConnector, type LinkStatus } from '../src/transport';

const servers: { close: () => Promise<void> }[] = [];
afterAll(async () => {
  for (const s of servers) await s.close();
});

const until = async (fn: () => boolean, ms = 5000): Promise<void> => {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 20));
  }
};

describe('null-relay server', () => {
  it('forwards frames only within a room and never needs plaintext', async () => {
    const srv = await createRelayServer({ port: 0, host: '127.0.0.1' }).ready;
    servers.push(srv);
    const url = `ws://127.0.0.1:${srv.port}`;
    const connect = nullRelayConnector(url);
    const room = b64u(randomBytes(16));
    const other = b64u(randomBytes(16));

    const core = generateDeviceKeys();
    const phone = generateDeviceKeys();
    const c = deriveSession(core, phone.boxPublic, 'core');
    const p = deriveSession(phone, core.boxPublic, 'device');

    const gotA: RelayFrame[] = [];
    const gotB: RelayFrame[] = [];
    const gotX: RelayFrame[] = [];
    const status: LinkStatus[] = [];
    const a = connect(room, { onFrame: (f) => gotA.push(f), onStatus: (s) => status.push(s) });
    const b = connect(room, { onFrame: (f) => gotB.push(f) });
    const x = connect(other, { onFrame: (f) => gotX.push(f) });
    await until(() => srv.stats().peers === 3);
    expect(status).toContain('online');

    a.send(makeFrame(c.tx, { kind: 'events', from: 'core', to: 'dev1' }, { hello: 'world' }));
    await until(() => gotB.length === 1);
    expect(gotA).toHaveLength(0); // no echo to the sender
    expect(JSON.stringify(gotB[0])).not.toContain('world'); // relay traffic is ciphertext
    expect(openFrame<{ hello: string }>(p.rx, gotB[0]!)).toEqual({ hello: 'world' });
    await new Promise((r) => setTimeout(r, 100));
    expect(gotX).toHaveLength(0);

    a.close();
    b.close();
    x.close();
    await until(() => srv.stats().peers === 0);
  });

  it('drops sockets that do not join a valid room', async () => {
    const srv = await createRelayServer({ port: 0, host: '127.0.0.1' }).ready;
    servers.push(srv);
    const ws = new WebSocket(`ws://127.0.0.1:${srv.port}`);
    const code = await new Promise<number>((resolve) => {
      ws.onopen = () => ws.send(JSON.stringify({ op: 'join', room: 'short' }));
      ws.onclose = (e) => resolve(e.code);
    });
    expect(code).toBe(4400);
  });

  it('limits peers per room', async () => {
    const srv = await createRelayServer({ port: 0, host: '127.0.0.1', maxPeersPerRoom: 2 }).ready;
    servers.push(srv);
    const connect = nullRelayConnector(`ws://127.0.0.1:${srv.port}`);
    const room = b64u(randomBytes(16));
    const s3: (LinkStatus | string | undefined)[] = [];
    const l1 = connect(room, { onFrame: () => undefined });
    const l2 = connect(room, { onFrame: () => undefined });
    await until(() => srv.stats().peers === 2);
    const l3 = connect(room, { onFrame: () => undefined, onStatus: (s, d) => s3.push(d ?? s) });
    await until(() => s3.includes('room full'));
    for (const l of [l1, l2, l3]) l.close();
  });

  it('reports connections without room ids, and survives a bad client', async () => {
    const events: string[] = [];
    const srv = await createRelayServer({ port: 0, host: '127.0.0.1', onEvent: (e) => events.push(JSON.stringify(e)) }).ready;
    servers.push(srv);
    const room = b64u(randomBytes(16));
    const link = nullRelayConnector(`ws://127.0.0.1:${srv.port}`)(room, { onFrame: () => undefined });
    await until(() => events.some((e) => e.includes('"join"')));
    const bad = new WebSocket(`ws://127.0.0.1:${srv.port}`);
    await new Promise((r) => (bad.onopen = r));
    bad.send('not json');
    await until(() => events.some((e) => e.includes('"reject"')));
    link.close();
    await until(() => events.some((e) => e.includes('"leave"')));
    expect(events[0]).toBe(JSON.stringify({ type: 'connect', ip: '127.0.0.1' }));
    expect(events.join('\n')).not.toContain(room);
  });
});
