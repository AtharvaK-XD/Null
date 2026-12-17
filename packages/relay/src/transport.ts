import type { RelayFrame } from '@null/crypto';

export type LinkStatus = 'connecting' | 'online' | 'offline';

export interface RelayHandlers {
  onFrame(frame: RelayFrame): void;
  onStatus?(status: LinkStatus, detail?: string): void;
}

/** One live subscription to a relay room. The relay only ever sees RelayFrames (routing header + ciphertext). */
export interface RelayLink {
  send(frame: RelayFrame): void;
  close(): void;
}

export type RelayConnector = (room: string, handlers: RelayHandlers) => RelayLink;

export const ROOM_RE = /^[A-Za-z0-9_-]{16,64}$/;
export const pairRoom = (room: string): string => `pair-${room}`.slice(0, 64);

/** Minimal structural check before a frame is trusted enough to try decrypting. */
export function isFrame(x: unknown): x is RelayFrame {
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

/**
 * Client for the self-hostable Null relay (`null-relay`). Uses the platform
 * WebSocket (Node ≥22, browsers, React Native) and reconnects with backoff.
 */
export function nullRelayConnector(url: string): RelayConnector {
  return (room, h) => {
    let ws: WebSocket | null = null;
    let closed = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const queue: string[] = [];

    const open = () => {
      h.onStatus?.('connecting');
      const sock = new WebSocket(url);
      ws = sock;
      sock.onopen = () => {
        attempt = 0;
        sock.send(JSON.stringify({ op: 'join', room }));
      };
      sock.onmessage = (m) => {
        let msg: { op?: string; frame?: unknown; error?: string };
        try {
          msg = JSON.parse(String(m.data)) as typeof msg;
        } catch {
          return;
        }
        if (msg.op === 'joined') {
          h.onStatus?.('online');
          while (queue.length) sock.send(queue.shift() as string);
        } else if (msg.op === 'frame' && isFrame(msg.frame)) h.onFrame(msg.frame);
        else if (msg.op === 'error') h.onStatus?.('offline', msg.error);
      };
      sock.onclose = () => {
        ws = null;
        if (closed) return;
        h.onStatus?.('offline');
        timer = setTimeout(open, Math.min(15_000, 500 * 2 ** attempt++));
      };
      sock.onerror = () => {
        /* onclose follows */
      };
    };
    open();

    return {
      send(frame) {
        const data = JSON.stringify({ op: 'frame', frame });
        if (ws && ws.readyState === 1) ws.send(data);
        else if (queue.length < 200) queue.push(data);
      },
      close() {
        closed = true;
        if (timer) clearTimeout(timer);
        ws?.close();
      },
    };
  };
}

/** In-process relay for tests: every link in a room sees every other link's frames. */
export function memoryRelay(): RelayConnector {
  const rooms = new Map<string, Set<RelayHandlers>>();
  return (room, h) => {
    const set = rooms.get(room) ?? new Set();
    rooms.set(room, set);
    set.add(h);
    queueMicrotask(() => h.onStatus?.('online'));
    return {
      send(frame) {
        const copy = JSON.parse(JSON.stringify(frame)) as RelayFrame;
        for (const peer of set) if (peer !== h) queueMicrotask(() => peer.onFrame(copy));
      },
      close() {
        set.delete(h);
      },
    };
  };
}
