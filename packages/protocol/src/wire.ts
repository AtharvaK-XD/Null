import type { NullEvent } from './events';

/**
 * Local transport framing between a UI and the core. Used verbatim over the
 * Electron MessagePort and the dev WebSocket bridge. (Remote devices use the
 * signed + encrypted relay envelope instead.)
 */
export type WireToClient =
  | { kind: 'hello'; snapshot: unknown; seq: number }
  | { kind: 'events'; events: NullEvent[] }
  | { kind: 'result'; id: string; result: WireResult }
  | { kind: 'error'; message: string };

export type WireToCore =
  | { kind: 'auth'; token: string }
  | { kind: 'command'; id: string; type: string; payload: unknown }
  | { kind: 'resync'; sinceSeq: number };

export type WireResult = { ok: true; data?: unknown } | { ok: false; error: { code: string; message: string } };
