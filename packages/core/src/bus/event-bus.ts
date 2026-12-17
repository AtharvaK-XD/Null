import { initialState, reduce, type NullState } from '@null/state';
import type { EventPayload, EventType, NullEvent } from '@null/protocol';
import type { DB } from '../store/db';
import { nowIso } from '../util';

export interface EmitContext {
  runId?: string | null;
  parentRunId?: string | null;
  missionId?: string | null;
  blobRefs?: string[];
}

type Listener = (events: NullEvent[]) => void;

const SNAPSHOT_EVERY = 2000;

/**
 * Append-only event sequencer (master prompt §15). Persists every event,
 * keeps the reduced state in memory, batches fan-out to transports.
 */
export class EventBus {
  private seq: number;
  private state: NullState;
  private listeners = new Set<Listener>();
  private pending: NullEvent[] = [];
  private flushTimer: NodeJS.Timeout | null = null;
  private readonly insert;

  constructor(
    private readonly db: DB,
    readonly coreId: string,
    private readonly batchMs = 50,
  ) {
    this.insert = db.prepare(
      'insert into events (seq, ts, type, mission_id, run_id, parent_run_id, payload, blob_refs) values (?, ?, ?, ?, ?, ?, ?, ?)',
    );
    const snap = db.prepare('select seq, state from snapshots order by seq desc limit 1').get() as
      | { seq: number; state: string }
      | undefined;
    this.state = snap ? (JSON.parse(snap.state) as NullState) : initialState();
    const rows = db
      .prepare('select * from events where seq > ? order by seq asc')
      .all(snap?.seq ?? -1) as { seq: number; ts: string; type: string; mission_id: string | null; run_id: string | null; parent_run_id: string | null; payload: string; blob_refs: string }[];
    if (rows.length) this.state = reduce(this.state, rows.map(rowToEvent(coreId)));
    const max = db.prepare('select max(seq) as m from events').get() as { m: number | null };
    this.seq = (max.m ?? -1) + 1;
  }

  emit<T extends EventType>(type: T, payload: EventPayload<T>, ctx: EmitContext = {}): NullEvent {
    const e = {
      v: 1 as const,
      seq: this.seq++,
      coreId: this.coreId,
      ts: nowIso(),
      type,
      missionId: ctx.missionId ?? null,
      runId: ctx.runId ?? null,
      parentRunId: ctx.parentRunId ?? null,
      payload,
      blobRefs: ctx.blobRefs ?? [],
    } as NullEvent;
    this.insert.run(e.seq, e.ts, e.type, e.missionId, e.runId, e.parentRunId, JSON.stringify(e.payload), JSON.stringify(e.blobRefs));
    this.state = reduce(this.state, [e]);
    if (e.seq > 0 && e.seq % SNAPSHOT_EVERY === 0) this.snapshot();
    this.pending.push(e);
    this.scheduleFlush();
    return e;
  }

  private scheduleFlush(): void {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => this.flush(), this.batchMs);
  }

  flush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    if (!this.pending.length) return;
    const batch = this.pending;
    this.pending = [];
    for (const l of this.listeners) l(batch);
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  getState(): NullState {
    return this.state;
  }

  get lastSeq(): number {
    return this.seq - 1;
  }

  snapshot(): void {
    this.db.prepare('insert or replace into snapshots (seq, ts, state) values (?, ?, ?)').run(this.state.seq, nowIso(), JSON.stringify(this.state));
  }

  eventsSince(seq: number, limit = 5000): NullEvent[] {
    const rows = this.db
      .prepare('select * from events where seq > ? order by seq asc limit ?')
      .all(seq, limit) as Parameters<ReturnType<typeof rowToEvent>>[0][];
    return rows.map(rowToEvent(this.coreId));
  }

  close(): void {
    this.flush();
    this.snapshot();
  }
}

const rowToEvent =
  (coreId: string) =>
  (r: { seq: number; ts: string; type: string; mission_id: string | null; run_id: string | null; parent_run_id: string | null; payload: string; blob_refs: string }): NullEvent =>
    ({
      v: 1,
      seq: r.seq,
      coreId,
      ts: r.ts,
      type: r.type,
      missionId: r.mission_id,
      runId: r.run_id,
      parentRunId: r.parent_run_id,
      payload: JSON.parse(r.payload) as unknown,
      blobRefs: JSON.parse(r.blob_refs) as string[],
    }) as NullEvent;
