import { isTerminal, type ProviderId, type Usage } from '@null/protocol';
import type { NullState, RunView } from './types';

export const totalTokens = (u: Usage): number => u.inputTokens + u.outputTokens + u.cacheReadTokens + u.cacheWriteTokens;

export const liveRuns = (s: NullState): RunView[] =>
  s.runOrder.map((id) => s.runs[id]).filter((r): r is RunView => !!r && !isTerminal(r.state));

export const recentRuns = (s: NullState, limit = 30): RunView[] =>
  s.runOrder
    .slice(-limit)
    .reverse()
    .map((id) => s.runs[id])
    .filter((r): r is RunView => !!r);

export const dockedRuns = (s: NullState): RunView[] =>
  s.runOrder.map((id) => s.runs[id]).filter((r): r is RunView => !!r && r.bay !== null);

export const pendingApprovals = (s: NullState) => Object.values(s.approvals).filter((a) => a.state === 'pending');

/** Tokens of a run plus all descendants. */
export function subtreeTokens(s: NullState, runId: string): number {
  const r = s.runs[runId];
  if (!r) return 0;
  return totalTokens(r.usage) + r.children.reduce((acc, c) => acc + subtreeTokens(s, c), 0);
}

export const contextPct = (r: RunView): number | null => (r.context.window ? Math.min(1, r.context.used / r.context.window) : null);

export const systemThroughput = (s: NullState): { total: number; byProvider: Partial<Record<ProviderId, number>> } => {
  const byProvider: Partial<Record<ProviderId, number>> = {};
  let total = 0;
  for (const r of liveRuns(s)) {
    total += r.tps;
    byProvider[r.provider] = (byProvider[r.provider] ?? 0) + r.tps;
  }
  return { total, byProvider };
};

export const descendants = (s: NullState, runId: string): RunView[] => {
  const out: RunView[] = [];
  const walk = (id: string): void => {
    const r = s.runs[id];
    if (!r) return;
    for (const c of r.children) {
      const cr = s.runs[c];
      if (cr) {
        out.push(cr);
        walk(c);
      }
    }
  };
  walk(runId);
  return out;
};
