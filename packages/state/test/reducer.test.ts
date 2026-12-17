import { describe, expect, it } from 'vitest';
import type { EventPayload, EventType, NullEvent } from '@null/protocol';
import { initialState, reduce, liveRuns, subtreeTokens, BAY_COUNT } from '../src';

let seq = 0;
const ev = <T extends EventType>(type: T, payload: EventPayload<T>, runId: string | null = null, parentRunId: string | null = null): NullEvent =>
  ({ v: 1, seq: seq++, coreId: 'c', ts: new Date(1_700_000_000_000 + seq * 1000).toISOString(), type, missionId: null, runId, parentRunId, payload, blobRefs: [] }) as NullEvent;

const queued = (id: string, depth = 0, parent: string | null = null) =>
  ev('run.queued', { agentId: 'a', agentVersion: 1, agentName: 'Builder', provider: 'sim', model: 'm', title: 't', depth, kind: 'direct', taskId: null }, id, parent);

const usage = (n: number) => ({ inputTokens: n, outputTokens: n, cacheReadTokens: 0, cacheWriteTokens: 0 });

describe('reducer', () => {
  it('is idempotent by seq', () => {
    seq = 0;
    const events = [queued('r1'), ev('run.state', { state: 'thinking' }, 'r1')];
    const s1 = reduce(initialState(), events);
    const s2 = reduce(s1, events);
    expect(s2).toBe(s1);
    expect(s1.runs.r1?.state).toBe('thinking');
  });

  it('tracks usage, ledger and subtree tokens', () => {
    seq = 0;
    let s = reduce(initialState(), [queued('p'), queued('c', 1, 'p')]);
    s = reduce(s, [
      ev('run.usage', { delta: usage(10), cumulative: usage(10), costUsd: null, costBasis: 'none' }, 'p'),
      ev('run.usage', { delta: usage(5), cumulative: usage(5), costUsd: null, costBasis: 'none' }, 'c'),
    ]);
    expect(s.ledger.totalTokens).toBe(30);
    expect(s.ledger.realTokens).toBe(0); // sim excluded
    expect(subtreeTokens(s, 'p')).toBe(30);
    expect(s.runs.p?.children).toEqual(['c']);
    expect(s.runs.c?.bay).toBeNull();
    expect(s.runs.c?.satellite).toBe(0);
  });

  it('assigns bays, reclaims terminal ones', () => {
    seq = 0;
    const evs: NullEvent[] = [];
    for (let i = 0; i < BAY_COUNT; i++) evs.push(queued(`r${i}`));
    let s = reduce(initialState(), evs);
    expect(new Set(Object.values(s.runs).map((r) => r.bay)).size).toBe(BAY_COUNT);
    s = reduce(s, [queued('extra')]);
    expect(s.runs.extra?.bay).toBeNull();
    s = reduce(s, [ev('run.state', { state: 'completed' }, 'r3')]);
    expect(s.runs.extra?.bay).toBe(3);
    expect(s.runs.r3?.bay).toBeNull();
    expect(liveRuns(s).length).toBe(BAY_COUNT);
  });

  it('handles approvals', () => {
    seq = 0;
    let s = reduce(initialState(), [
      queued('r'),
      ev('approval.requested', { approvalId: 'ap', tool: 'Bash', preview: 'ls', risk: 'medium', reason: 'shell', agentName: 'B', expiresAt: 'x' }, 'r'),
    ]);
    expect(s.approvals.ap?.state).toBe('pending');
    s = reduce(s, [ev('approval.resolved', { approvalId: 'ap', decision: 'allow', byDevice: 'd', edited: false, latencyMs: 4 }, 'r')]);
    expect(s.approvals.ap?.state).toBe('allow');
  });

  it('accumulates text tails across messages', () => {
    seq = 0;
    const s = reduce(initialState(), [
      queued('r'),
      ev('run.text.delta', { messageId: 'm1', text: 'Hel' }, 'r'),
      ev('run.text.delta', { messageId: 'm1', text: 'lo' }, 'r'),
      ev('run.message', { messageId: 'm1', role: 'assistant', blocks: [{ type: 'text', text: 'Hello' }] }, 'r'),
      ev('run.text.delta', { messageId: 'm2', text: 'World' }, 'r'),
    ]);
    expect(s.runs.r?.textTail).toBe('Hello\n\nWorld');
    expect(s.runs.r?.turns).toBe(1);
  });
});
