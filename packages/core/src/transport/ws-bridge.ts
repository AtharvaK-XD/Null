import { timingSafeEqual } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import type { WireToClient, WireToCore } from '@null/protocol';
import type { NullCore } from '../core';

export interface WsBridgeOptions {
  port: number;
  token: string;
  /** Allowed browser origins (exact match). Non-browser clients send none. */
  origins?: string[];
}

/**
 * Development/browser bridge: lets the renderer run in a plain browser against a
 * headless core. Loopback only, token-authenticated on the first message,
 * origin-checked. Production desktop uses an Electron MessagePort instead.
 */
export function startWsBridge(core: NullCore, opts: WsBridgeOptions): { port: number; close: () => Promise<void> } {
  const wss = new WebSocketServer({
    host: '127.0.0.1',
    port: opts.port,
    maxPayload: 1 << 20,
    verifyClient: ({ origin }: { origin?: string }) => {
      if (!origin) return true;
      if (opts.origins?.includes(origin)) return true;
      return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
    },
  });
  const expected = Buffer.from(opts.token);

  wss.on('connection', (ws: WebSocket) => {
    let authed = false;
    let unsub: (() => void) | null = null;
    const send = (m: WireToClient) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
    };
    const timer = setTimeout(() => {
      if (!authed) ws.close(4401, 'auth timeout');
    }, 3000);

    ws.on('message', (data) => {
      let msg: WireToCore;
      try {
        msg = JSON.parse(String(data)) as WireToCore;
      } catch {
        ws.close(4400, 'bad json');
        return;
      }
      if (!authed) {
        const got = Buffer.from(msg.kind === 'auth' ? String(msg.token) : '');
        if (msg.kind !== 'auth' || got.length !== expected.length || !timingSafeEqual(got, expected)) {
          ws.close(4401, 'unauthorized');
          return;
        }
        authed = true;
        clearTimeout(timer);
        const snap = core.snapshot();
        send({ kind: 'hello', snapshot: snap, seq: snap.state.seq });
        unsub = core.onEvents((events) => send({ kind: 'events', events }));
        return;
      }
      if (msg.kind === 'command') {
        void core
          .command(msg.type as never, msg.payload, 'browser')
          .then((result) => send({ kind: 'result', id: msg.id, result: result as never }))
          .catch((e: unknown) => send({ kind: 'result', id: msg.id, result: { ok: false, error: { code: 'INTERNAL', message: String(e) } } }));
      } else if (msg.kind === 'resync') {
        const snap = core.snapshot();
        send({ kind: 'hello', snapshot: snap, seq: snap.state.seq });
      }
    });
    ws.on('close', () => {
      clearTimeout(timer);
      unsub?.();
    });
  });

  const addr = wss.address();
  return {
    port: typeof addr === 'object' && addr ? addr.port : opts.port,
    close: () => new Promise((r) => wss.close(() => r())),
  };
}
