import type { DB } from '../store/db';
import type { EventBus } from '../bus/event-bus';
import { nowIso, preview, uuid } from '../util';
import { inputHash, type RememberedRule, type Risk } from './policy';
import type { ApprovalDecision } from '../providers/types';

interface Pending {
  id: string;
  runId: string;
  agentId: string;
  tool: string;
  input: unknown;
  createdAt: number;
  timer: NodeJS.Timeout;
  resolve: (d: ApprovalDecision) => void;
}

/** First-responder-wins approval queue with timeout → deny (master prompt §19.2). */
export class Approvals {
  private pending = new Map<string, Pending>();
  private memory: { scope: 'run' | 'agent'; scopeId: string; rule: RememberedRule }[] = [];

  constructor(
    private readonly db: DB,
    private readonly bus: EventBus,
    private readonly timeoutSec: () => number,
  ) {
    const rows = this.db
      .prepare("select scope, scope_id, tool, input_hash, decision from policy_memory where revoked_at is null and scope = 'agent'")
      .all() as { scope: 'agent'; scope_id: string; tool: string; input_hash: string; decision: 'allow' | 'deny' }[];
    for (const r of rows) this.memory.push({ scope: r.scope, scopeId: r.scope_id, rule: { tool: r.tool, inputHash: r.input_hash, decision: r.decision } });
  }

  remembered(runId: string, agentId: string): RememberedRule[] {
    return this.memory.filter((m) => (m.scope === 'run' && m.scopeId === runId) || (m.scope === 'agent' && m.scopeId === agentId)).map((m) => m.rule);
  }

  request(args: { runId: string; parentRunId: string | null; missionId: string | null; agentId: string; agentName: string; tool: string; input: unknown; risk: Risk; reason: string }): Promise<ApprovalDecision> {
    const id = uuid();
    const ttl = this.timeoutSec();
    const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
    const inputJson = JSON.stringify(args.input ?? null);
    this.db
      .prepare('insert into approvals (id, run_id, tool, input, risk, reason, state, created_at, expires_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, args.runId, args.tool, inputJson, args.risk, args.reason, 'pending', nowIso(), expiresAt);
    this.bus.emit(
      'approval.requested',
      { approvalId: id, tool: args.tool, preview: preview(args.input), risk: args.risk, reason: args.reason, agentName: args.agentName, expiresAt },
      { runId: args.runId, parentRunId: args.parentRunId, missionId: args.missionId },
    );
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        this.db.prepare("update approvals set state = 'expired', decided_at = ? where id = ?").run(nowIso(), id);
        this.bus.emit('approval.expired', { approvalId: id }, { runId: args.runId });
        resolve({ behavior: 'deny', message: 'Approval timed out; human unavailable.' });
      }, ttl * 1000);
      this.pending.set(id, { id, runId: args.runId, agentId: args.agentId, tool: args.tool, input: args.input, createdAt: Date.now(), timer, resolve });
    });
  }

  resolve(approvalId: string, decision: 'allow' | 'deny', byDevice: string, editedInput: unknown, remember: 'once' | 'run' | 'agent'): boolean {
    const p = this.pending.get(approvalId);
    if (!p) return false;
    this.pending.delete(approvalId);
    clearTimeout(p.timer);
    const edited = editedInput !== undefined;
    const finalInput = edited ? editedInput : p.input;
    this.db
      .prepare('update approvals set state = ?, decision = ?, decided_by = ?, decided_at = ? where id = ?')
      .run(decision, decision, byDevice, nowIso(), approvalId);
    if (remember !== 'once') {
      const rule: RememberedRule = { tool: p.tool, inputHash: inputHash(p.tool, finalInput), decision };
      const scopeId = remember === 'run' ? p.runId : p.agentId;
      this.memory.push({ scope: remember, scopeId, rule });
      if (remember === 'agent')
        this.db
          .prepare('insert into policy_memory (id, scope, scope_id, tool, input_hash, decision, created_at) values (?, ?, ?, ?, ?, ?, ?)')
          .run(uuid(), remember, scopeId, rule.tool, rule.inputHash, decision, nowIso());
    }
    this.bus.emit('approval.resolved', { approvalId, decision, byDevice, edited, latencyMs: Date.now() - p.createdAt }, { runId: p.runId });
    p.resolve(decision === 'allow' ? { behavior: 'allow', updatedInput: finalInput } : { behavior: 'deny', message: 'Denied by the user.' });
    return true;
  }

  /** Deny everything pending for a run (on cancel). */
  cancelRun(runId: string): void {
    for (const p of [...this.pending.values()]) if (p.runId === runId) this.resolve(p.id, 'deny', 'system', undefined, 'once');
  }

  hasPending(runId: string): boolean {
    for (const p of this.pending.values()) if (p.runId === runId) return true;
    return false;
  }
}
