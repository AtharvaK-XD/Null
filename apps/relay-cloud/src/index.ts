import { DurableObject } from 'cloudflare:workers';

/**
 * Null cloud relay. Speaks the same protocol as the self-hosted `null-relay`
 * (packages/relay/src/server.ts): a client sends {op:'join', room}, gets
 * {op:'joined'}, then every {op:'frame'} it sends is forwarded to the other
 * sockets in that room.
 *
 * It never sees plaintext: frames are end-to-end encrypted between the desktop
 * and each paired phone, and room ids are 128-bit secrets shared only through
 * the pairing QR code. It stores nothing.
 */

interface Env {
  HUB: DurableObjectNamespace<Hub>;
}

const ROOM_RE = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_BYTES = 1 << 20;
const MAX_PEERS = 16;
/** Frames per socket per 10 s. */
const RATE = 400;

interface Att {
  room: string | null;
}

function isFrame(x: unknown): boolean {
  if (typeof x !== 'object' || x === null) return false;
  const f = x as Record<string, unknown>;
  const b = f.body as Record<string, unknown> | undefined;
  return (
    f.v === 1 &&
    typeof f.kind === 'string' &&
    typeof f.from === 'string' &&
    typeof f.to === 'string' &&
    typeof f.t === 'number' &&
    typeof b === 'object' &&
    b !== null &&
    typeof b.n === 'string' &&
    typeof b.c === 'string'
  );
}

const roomOf = (ws: WebSocket): string | null => (ws.deserializeAttachment() as Att | null)?.room ?? null;

/** One hub holds every room: a personal relay has a handful of sockets. Hibernates when idle. */
export class Hub extends DurableObject<Env> {
  private rate = new Map<WebSocket, { n: number; t: number }>();

  async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ room: null } satisfies Att);
    return new Response(null, { status: 101, webSocket: client });
  }

  private peers(room: string): WebSocket[] {
    return this.ctx.getWebSockets().filter((w) => roomOf(w) === room);
  }

  private fail(ws: WebSocket, code: number, reason: string): void {
    try {
      ws.send(JSON.stringify({ op: 'error', error: reason }));
      ws.close(code, reason);
    } catch {
      /* already gone */
    }
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== 'string' || raw.length > MAX_BYTES) return this.fail(ws, 1009, 'message too large');

    const now = Date.now();
    const r = this.rate.get(ws) ?? { n: 0, t: now };
    if (now - r.t > 10_000) {
      r.n = 0;
      r.t = now;
    }
    this.rate.set(ws, r);
    if (++r.n > RATE) return this.fail(ws, 4429, 'rate limited');

    let msg: { op?: unknown; room?: unknown; frame?: unknown };
    try {
      msg = JSON.parse(raw) as typeof msg;
    } catch {
      return this.fail(ws, 4400, 'bad json');
    }

    const room = roomOf(ws);
    if (!room) {
      if (msg.op !== 'join' || typeof msg.room !== 'string' || !ROOM_RE.test(msg.room)) return this.fail(ws, 4400, 'join first');
      const count = this.peers(msg.room).length;
      if (count >= MAX_PEERS) return this.fail(ws, 4409, 'room full');
      ws.serializeAttachment({ room: msg.room } satisfies Att);
      ws.send(JSON.stringify({ op: 'joined', peers: count + 1 }));
      return;
    }

    if (msg.op !== 'frame' || !isFrame(msg.frame)) return;
    const data = JSON.stringify({ op: 'frame', frame: msg.frame });
    for (const peer of this.peers(room)) {
      if (peer === ws) continue;
      try {
        peer.send(data);
      } catch {
        /* closing */
      }
    }
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    this.rate.delete(ws);
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye');
    } catch {
      /* already closed */
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    this.rate.delete(ws);
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Null relay is running. It forwards end-to-end encrypted frames between your desktop and phone, and stores nothing.\n', {
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
      });
    }
    return env.HUB.get(env.HUB.idFromName('hub')).fetch(req);
  },
} satisfies ExportedHandler<Env>;
