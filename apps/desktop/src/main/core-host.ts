/**
 * Runs the Null core inside an Electron utilityProcess (master prompt §24.1).
 * The renderer talks to it over a MessagePort that main hands to both sides;
 * main never sits in the hot path of the event stream.
 */
import { join } from 'node:path';
import type { WireToClient, WireToCore } from '@null/protocol';
import { NullCore } from '@null/core';

interface ParentPort {
  on(ev: 'message', fn: (e: { data: unknown; ports: MessagePortLike[] }) => void): void;
  postMessage(m: unknown): void;
}
interface MessagePortLike {
  on(ev: 'message', fn: (e: { data: unknown }) => void): void;
  on(ev: 'close', fn: () => void): void;
  postMessage(m: unknown): void;
  start(): void;
}

const parent = (process as unknown as { parentPort: ParentPort }).parentPort;
const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const dataDir = arg('--data-dir');
if (!dataDir) throw new Error('--data-dir required');

const core = new NullCore({
  dataDir,
  version: arg('--version') ?? '0.1.0',
  forceSim: process.argv.includes('--sim'),
  // CLIs launch null-mcp with the Electron binary in Node mode.
  mcpLauncher: { command: process.execPath, args: [join(import.meta.dirname, 'null-mcp.js')], env: { ELECTRON_RUN_AS_NODE: '1' } },
});

const ready = core.start().then(() => parent.postMessage({ kind: 'ready' }));

parent.on('message', (e) => {
  const msg = e.data as { kind: string };
  if (msg.kind === 'connect' && e.ports[0]) void attach(e.ports[0]);
  if (msg.kind === 'stop') void core.stop('app quit').then(() => process.exit(0));
});

async function attach(port: MessagePortLike): Promise<void> {
  await ready;
  const send = (m: WireToClient) => port.postMessage(m);
  const snap = core.snapshot();
  send({ kind: 'hello', snapshot: snap, seq: snap.state.seq });
  const unsub = core.onEvents((events) => send({ kind: 'events', events }));
  port.on('message', (ev) => {
    const m = ev.data as WireToCore;
    if (m.kind === 'command') {
      void core
        .command(m.type as never, m.payload, 'desktop')
        .then((result) => send({ kind: 'result', id: m.id, result: result as never }))
        .catch((err: unknown) => send({ kind: 'result', id: m.id, result: { ok: false, error: { code: 'INTERNAL', message: String(err) } } }));
    } else if (m.kind === 'resync') {
      const s = core.snapshot();
      send({ kind: 'hello', snapshot: s, seq: s.state.seq });
    }
  });
  port.on('close', unsub);
  port.start();
}
