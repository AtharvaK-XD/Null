import type { IncomingMessage } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { ROOM_RE, isFrame } from './transport';

export interface RelayServerOptions {
  port: number;
  host?: string;
  /** Largest accepted message. Snapshots are deflated before encryption. */
  maxBytes?: number;
  maxPeersPerRoom?: number;
  /** Frames per connection per 10 s window. */
  rateLimit?: number;
  /**
   * Connection activity, for logs and the desktop's Devices screen. Carries the
   * peer's IP and room size only, never room ids or frames.
   */
  onEvent?: (e: RelayServerEvent) => void;
}

export type RelayServerEvent =
  | { type: 'connect'; ip: string }
  | { type: 'join'; ip: string; peers: number }
  | { type: 'leave'; ip: string; peers: number }
  | { type: 'reject'; ip: string; reason: string };

/**
 * Self-hostable Null relay: a dumb broadcast hub. It never sees plaintext —
 * frames are end-to-end encrypted between the core and each device — so it
 * stores nothing and needs no accounts. Room ids are 128-bit random values
 * shared only through the pairing QR code.
 */
export interface RelayServer {
  port: number;
  close: () => Promise<void>;
  stats: () => { rooms: number; peers: number };
  /** Resolves once the socket is listening (with the real port when `port: 0`). */
  ready: Promise<RelayServer>;
}

export function createRelayServer(opts: RelayServerOptions): RelayServer {
  const rooms = new Map<string, Set<WebSocket>>();
  const wss = new WebSocketServer({ port: opts.port, host: opts.host ?? '0.0.0.0', maxPayload: opts.maxBytes ?? 4 << 20 });
  const limit = opts.rateLimit ?? 400;
  const maxPeers = opts.maxPeersPerRoom ?? 16;

  const emit = (e: RelayServerEvent) => {
    try {
      opts.onEvent?.(e);
    } catch {
      /* a logger must never take the relay down */
    }
  };
  // Without a listener, a socket error after startup would crash the host process.
  wss.on('error', (err) => emit({ type: 'reject', ip: '-', reason: err.message }));

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const ip = (req.socket.remoteAddress ?? '?').replace(/^::ffff:/, '');
    emit({ type: 'connect', ip });
    let room: string | null = null;
    let count = 0;
    let windowStart = Date.now();
    let alive = true;
    ws.on('pong', () => (alive = true));
    const ping = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 30_000);
    const joinTimer = setTimeout(() => {
      if (!room) ws.close(4401, 'join timeout');
    }, 5000);

    ws.on('message', (raw) => {
      const now = Date.now();
      if (now - windowStart > 10_000) {
        windowStart = now;
        count = 0;
      }
      if (++count > limit) {
        emit({ type: 'reject', ip, reason: 'rate limited' });
        ws.close(4429, 'rate limited');
        return;
      }
      let msg: { op?: string; room?: unknown; frame?: unknown };
      try {
        msg = JSON.parse(String(raw)) as typeof msg;
      } catch {
        emit({ type: 'reject', ip, reason: 'bad json' });
        ws.close(4400, 'bad json');
        return;
      }
      if (!room) {
        if (msg.op !== 'join' || typeof msg.room !== 'string' || !ROOM_RE.test(msg.room)) {
          emit({ type: 'reject', ip, reason: 'bad join' });
          ws.close(4400, 'join first');
          return;
        }
        const set = rooms.get(msg.room) ?? new Set<WebSocket>();
        if (set.size >= maxPeers) {
          emit({ type: 'reject', ip, reason: 'room full' });
          ws.send(JSON.stringify({ op: 'error', error: 'room full' }));
          ws.close(4409, 'room full');
          return;
        }
        set.add(ws);
        rooms.set(msg.room, set);
        room = msg.room;
        clearTimeout(joinTimer);
        ws.send(JSON.stringify({ op: 'joined', peers: set.size }));
        emit({ type: 'join', ip, peers: set.size });
        return;
      }
      if (msg.op !== 'frame' || !isFrame(msg.frame)) return;
      const data = JSON.stringify({ op: 'frame', frame: msg.frame });
      for (const peer of rooms.get(room) ?? []) if (peer !== ws && peer.readyState === peer.OPEN) peer.send(data);
    });

    ws.on('close', () => {
      clearInterval(ping);
      clearTimeout(joinTimer);
      if (!room) return;
      const set = rooms.get(room);
      set?.delete(ws);
      if (set && set.size === 0) rooms.delete(room);
      emit({ type: 'leave', ip, peers: set?.size ?? 0 });
    });
  });

  const server: RelayServer = {
    port: opts.port,
    close: () =>
      new Promise((r) => {
        for (const c of wss.clients) c.terminate();
        wss.close(() => r());
      }),
    stats: () => ({ rooms: rooms.size, peers: [...rooms.values()].reduce((a, s) => a + s.size, 0) }),
    ready: new Promise((resolve, reject) => {
      const fail = (err: Error) => reject(err);
      wss.once('error', fail);
      wss.once('listening', () => {
        wss.off('error', fail);
        const addr = wss.address();
        if (typeof addr === 'object' && addr) server.port = addr.port;
        resolve(server);
      });
    }),
  };
  return server;
}
