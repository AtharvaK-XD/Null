import { produce, type Draft } from 'immer';
import { emptyUsage, isTerminal, fmtTokens, type NullEvent, type Usage } from '@null/protocol';
import {
  BAY_COUNT,
  TEXT_TAIL_LIMIT,
  TIMELINE_LIMIT,
  type NullState,
  type RunView,
  type TimelineItem,
} from './types';

export const initialState = (): NullState => ({
  seq: -1,
  coreId: null,
  coreStartedAt: null,
  coreVersion: null,
  heartbeat: null,
  relay: { state: 'disabled' },
  providers: {},
  agents: {},
  runs: {},
  runOrder: [],
  approvals: {},
  missions: {},
  missionOrder: [],
  quota: {},
  ledger: { byProvider: {}, totalTokens: 0, realTokens: 0 },
  devices: {},
  pairing: {},
  memory: {},
  station: { path: null, files: [] },
  ticker: [],
});

const totalOf = (u: Usage): number => u.inputTokens + u.outputTokens + u.cacheReadTokens + u.cacheWriteTokens;

const pushTimeline = (run: Draft<RunView>, item: TimelineItem): void => {
  run.timeline.push(item as Draft<TimelineItem>);
  if (run.timeline.length > TIMELINE_LIMIT) run.timeline.splice(0, run.timeline.length - TIMELINE_LIMIT);
};

const ticker = (s: Draft<NullState>, ts: string, text: string): void => {
  s.ticker.push({ ts, text });
  if (s.ticker.length > 50) s.ticker.splice(0, s.ticker.length - 50);
};

/** Pick a free bay; terminal runs' bays can be reclaimed (oldest first). */
function assignBay(s: Draft<NullState>): number | null {
  const holders = new Map<number, RunView>();
  for (const id of s.runOrder) {
    const r = s.runs[id];
    if (r && r.bay !== null) holders.set(r.bay, r as RunView);
  }
  for (let b = 0; b < BAY_COUNT; b++) if (!holders.has(b)) return b;
  let oldest: RunView | null = null;
  for (const r of holders.values())
    if (isTerminal(r.state) && (!oldest || (r.endedAt ?? '') < (oldest.endedAt ?? ''))) oldest = r;
  if (!oldest) return null;
  const bay = oldest.bay;
  const o = s.runs[oldest.id];
  if (o) o.bay = null;
  return bay;
}

/** Re-home queued top-level runs that had no bay once one frees up. */
function backfillBays(s: Draft<NullState>): void {
  for (const id of s.runOrder) {
    const r = s.runs[id];
    if (r && r.depth === 0 && r.bay === null && !isTerminal(r.state)) {
      const b = assignBay(s);
      if (b === null) return;
      r.bay = b;
    }
  }
}

function applyOne(s: Draft<NullState>, e: NullEvent): void {
  const run = e.runId ? s.runs[e.runId] : undefined;
  if (run) run.lastEventAt = e.ts;

  switch (e.type) {
    case 'core.started':
      s.coreId = e.payload.coreId;
      s.coreStartedAt = e.payload.startedAt;
      s.coreVersion = e.payload.version;
      ticker(s, e.ts, 'CORE ONLINE');
      return;
    case 'core.stopping':
      ticker(s, e.ts, `CORE STOPPING ${e.payload.reason.toUpperCase()}`);
      return;
    case 'core.heartbeat':
      s.heartbeat = { ...e.payload, ts: e.ts };
      return;
    case 'provider.probed':
      s.providers[e.payload.provider] = { ...e.payload };
      return;
    case 'relay.status':
      s.relay = { state: e.payload.state, detail: e.payload.detail };
      return;
    case 'device.paired':
      s.devices[e.payload.deviceId] = {
        name: e.payload.name,
        platform: e.payload.platform,
        online: false,
        revoked: false,
        caps: e.payload.caps,
        fingerprint: e.payload.fingerprint,
        lastSeenAt: null,
      };
      return;
    case 'device.pair.pending':
      s.pairing[e.payload.requestId] = {
        name: e.payload.name,
        platform: e.payload.platform,
        sas: e.payload.sas,
        fingerprint: e.payload.fingerprint,
        expiresAt: e.payload.expiresAt,
      };
      return;
    case 'device.pair.resolved':
      delete s.pairing[e.payload.requestId];
      return;
    case 'device.revoked': {
      const d = s.devices[e.payload.deviceId];
      if (d) {
        d.revoked = true;
        d.online = false;
      }
      return;
    }
    case 'device.presence': {
      const d = s.devices[e.payload.deviceId];
      if (d) {
        d.online = e.payload.online;
        if (e.payload.online) d.lastSeenAt = e.ts;
      }
      return;
    }
    case 'agent.created':
    case 'agent.updated':
      s.agents[e.payload.definition.id] = e.payload.definition;
      return;
    case 'agent.deleted':
      delete s.agents[e.payload.agentId];
      return;

    case 'run.queued': {
      if (!e.runId) return;
      const p = e.payload;
      const parent = e.parentRunId ? s.runs[e.parentRunId] : undefined;
      const r: RunView = {
        id: e.runId,
        parentRunId: e.parentRunId,
        missionId: e.missionId,
        taskId: p.taskId,
        agentId: p.agentId,
        agentVersion: p.agentVersion,
        agentName: p.agentName,
        provider: p.provider,
        modelRequested: p.model,
        modelReported: null,
        title: p.title,
        depth: p.depth,
        kind: p.kind,
        state: 'queued',
        stateReason: null,
        queuedAt: e.ts,
        startedAt: null,
        endedAt: null,
        lastEventAt: e.ts,
        usage: emptyUsage(),
        costUsd: null,
        costBasis: 'none',
        context: { used: 0, window: null },
        tps: 0,
        ttftMs: null,
        turns: 0,
        toolCalls: 0,
        toolErrors: 0,
        progress: null,
        textTail: '',
        currentMessageId: null,
        timeline: [{ kind: 'state', ts: e.ts, state: 'queued' }],
        init: null,
        files: [],
        rateLimitedUntil: null,
        error: null,
        children: [],
        bay: null,
        satellite: null,
        final: null,
      };
      s.runs[e.runId] = r;
      s.runOrder.push(e.runId);
      if (parent) {
        r.satellite = parent.children.length;
        parent.children.push(e.runId);
      } else if (p.depth === 0) {
        r.bay = assignBay(s);
      }
      ticker(s, e.ts, `${p.agentName.toUpperCase()} QUEUED`);
      return;
    }
    case 'run.starting':
      if (!run) return;
      run.startedAt = e.ts;
      run.init = {
        sessionId: null,
        tools: [],
        mcpServers: [],
        permissionMode: null,
        cliVersion: null,
        promptParts: [],
        argv: e.payload.argvRedacted,
        cwd: e.payload.cwd,
      };
      return;
    case 'run.init':
      if (!run) return;
      run.modelReported = e.payload.model;
      run.context.window = e.payload.contextWindow;
      run.init = {
        ...(run.init ?? { argv: [], cwd: null }),
        sessionId: e.payload.sessionId,
        tools: e.payload.tools,
        mcpServers: e.payload.mcpServers,
        permissionMode: e.payload.permissionMode,
        cliVersion: e.payload.cliVersion,
        promptParts: e.payload.promptParts,
      };
      return;
    case 'run.state': {
      if (!run) return;
      const prev = run.state;
      run.state = e.payload.state;
      run.stateReason = e.payload.reason ?? null;
      if (e.payload.state !== 'rate_limited') run.rateLimitedUntil = null;
      if (isTerminal(e.payload.state) && !isTerminal(prev)) {
        run.endedAt = e.ts;
        run.tps = 0;
      }
      pushTimeline(run, { kind: 'state', ts: e.ts, state: e.payload.state, reason: e.payload.reason });
      if (isTerminal(e.payload.state)) backfillBays(s);
      return;
    }
    case 'run.text.delta':
      if (!run) return;
      if (run.currentMessageId !== e.payload.messageId) {
        run.currentMessageId = e.payload.messageId;
        if (run.textTail) run.textTail += '\n\n';
      }
      run.textTail = (run.textTail + e.payload.text).slice(-TEXT_TAIL_LIMIT);
      return;
    case 'run.thinking.delta':
      return; // thinking deltas are shown from final messages; deltas only animate
    case 'run.message':
      if (!run) return;
      if (e.payload.role === 'assistant') {
        run.turns += 1;
        pushTimeline(run, { kind: 'assistant', ts: e.ts, messageId: e.payload.messageId, blocks: e.payload.blocks });
        if (run.currentMessageId !== e.payload.messageId) {
          const text = e.payload.blocks
            .filter((b) => b.type === 'text')
            .map((b) => (b.type === 'text' ? b.text : ''))
            .join('');
          if (text) run.textTail = ((run.textTail ? run.textTail + '\n\n' : '') + text).slice(-TEXT_TAIL_LIMIT);
          run.currentMessageId = e.payload.messageId;
        }
      } else {
        const text = e.payload.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('');
        pushTimeline(run, { kind: 'user', ts: e.ts, text });
      }
      return;
    case 'run.tool.call':
      if (!run) return;
      run.toolCalls += 1;
      pushTimeline(run, { kind: 'tool.call', ts: e.ts, toolUseId: e.payload.toolUseId, name: e.payload.name, input: e.payload.input });
      return;
    case 'run.tool.result':
      if (!run) return;
      if (e.payload.isError) run.toolErrors += 1;
      pushTimeline(run, { kind: 'tool.result', ts: e.ts, ...e.payload });
      return;
    case 'run.progress':
      if (!run) return;
      run.progress = { message: e.payload.message, percent: e.payload.percent };
      pushTimeline(run, { kind: 'progress', ts: e.ts, message: e.payload.message, percent: e.payload.percent });
      return;
    case 'run.usage': {
      if (!run) return;
      run.usage = e.payload.cumulative;
      run.costUsd = e.payload.costUsd;
      run.costBasis = e.payload.costBasis;
      const d = e.payload.delta;
      const led = (s.ledger.byProvider[run.provider] ??= { ...emptyUsage(), costUsd: 0 });
      led.inputTokens += d.inputTokens;
      led.outputTokens += d.outputTokens;
      led.cacheReadTokens += d.cacheReadTokens;
      led.cacheWriteTokens += d.cacheWriteTokens;
      const dt = totalOf(d);
      s.ledger.totalTokens += dt;
      if (run.provider !== 'sim') s.ledger.realTokens += dt;
      return;
    }
    case 'run.context':
      if (!run) return;
      run.context = { used: e.payload.used, window: e.payload.window ?? run.context.window };
      return;
    case 'run.throughput':
      if (!run) return;
      run.tps = e.payload.tps;
      if (e.payload.ttftMs !== null) run.ttftMs = e.payload.ttftMs;
      return;
    case 'run.rate_limited':
      if (!run) return;
      run.rateLimitedUntil = e.payload.resetAt;
      ticker(s, e.ts, `${run.agentName.toUpperCase()} RATE LIMITED`);
      return;
    case 'run.delegation.requested':
    case 'run.delegation.completed':
    case 'run.budget_warning':
      return;
    case 'run.budget_exceeded':
      if (!run) return;
      ticker(s, e.ts, `${run.agentName.toUpperCase()} BUDGET ${fmtTokens(e.payload.limit)} HIT`);
      return;
    case 'run.stderr':
      if (run) pushTimeline(run, { kind: 'raw', ts: e.ts, line: e.payload.line, note: 'stderr' });
      return;
    case 'run.raw':
      if (run) pushTimeline(run, { kind: 'raw', ts: e.ts, line: e.payload.line, note: 'raw' });
      return;
    case 'run.parse_error':
      if (run) pushTimeline(run, { kind: 'raw', ts: e.ts, line: e.payload.line, note: 'parse_error' });
      return;
    case 'run.files_changed':
      if (run) run.files = e.payload.files;
      return;
    case 'run.completed':
      if (!run) return;
      run.final = e.payload.text;
      ticker(s, e.ts, `${run.agentName.toUpperCase()} DONE ${fmtTokens(totalOf(run.usage))}`);
      return;
    case 'run.failed':
      if (!run) return;
      run.error = e.payload.error;
      pushTimeline(run, { kind: 'error', ts: e.ts, error: e.payload.error });
      ticker(s, e.ts, `${run.agentName.toUpperCase()} FAILED ${e.payload.error.code}`);
      return;
    case 'run.cancelled':
      return;

    case 'mcp.call':
    case 'mcp.result':
      return;
    case 'approval.requested': {
      const p = e.payload;
      s.approvals[p.approvalId] = {
        id: p.approvalId,
        runId: e.runId ?? '',
        tool: p.tool,
        preview: p.preview,
        risk: p.risk,
        reason: p.reason,
        agentName: p.agentName,
        createdAt: e.ts,
        expiresAt: p.expiresAt,
        state: 'pending',
      };
      if (run) pushTimeline(run, { kind: 'approval', ts: e.ts, approvalId: p.approvalId, tool: p.tool });
      ticker(s, e.ts, `APPROVAL ${p.agentName.toUpperCase()} ${p.tool.toUpperCase()}`);
      return;
    }
    case 'approval.resolved': {
      const a = s.approvals[e.payload.approvalId];
      if (a) a.state = e.payload.decision;
      if (run) pushTimeline(run, { kind: 'approval', ts: e.ts, approvalId: e.payload.approvalId, tool: a?.tool ?? '', decision: e.payload.decision });
      return;
    }
    case 'approval.expired': {
      const a = s.approvals[e.payload.approvalId];
      if (a) a.state = 'expired';
      return;
    }

    case 'mission.created':
      if (!e.missionId) return;
      s.missions[e.missionId] = {
        id: e.missionId,
        goal: e.payload.goal,
        workspace: e.payload.workspace,
        plannerSlug: e.payload.plannerSlug,
        state: 'planning',
        plan: null,
        tasks: {},
        reviews: {},
        report: null,
        createdAt: e.ts,
        endedAt: null,
        tests: null,
      };
      s.missionOrder.push(e.missionId);
      ticker(s, e.ts, `MISSION ${e.payload.goal.slice(0, 24).toUpperCase()}`);
      return;
    case 'mission.planning':
      return;
    case 'mission.plan_ready': {
      const m = e.missionId ? s.missions[e.missionId] : undefined;
      if (!m) return;
      m.plan = e.payload.plan;
      m.state = 'awaiting_plan_approval';
      for (const t of e.payload.plan.tasks) m.tasks[t.id] = { state: 'pending', runId: null };
      return;
    }
    case 'mission.plan_approved': {
      const m = e.missionId ? s.missions[e.missionId] : undefined;
      if (m) m.state = 'running';
      return;
    }
    case 'mission.task.state': {
      const m = e.missionId ? s.missions[e.missionId] : undefined;
      if (m) m.tasks[e.payload.taskId] = { state: e.payload.state, runId: e.payload.runId };
      return;
    }
    case 'mission.review.result': {
      const m = e.missionId ? s.missions[e.missionId] : undefined;
      if (m) m.reviews[e.payload.taskId] = { verdict: e.payload.verdict, issues: e.payload.issues.length };
      return;
    }
    case 'mission.merge.state': {
      const m = e.missionId ? s.missions[e.missionId] : undefined;
      if (m && e.payload.state === 'merging') m.state = 'merging';
      return;
    }
    case 'mission.tests.result': {
      const m = e.missionId ? s.missions[e.missionId] : undefined;
      if (m) {
        m.tests = e.payload;
        m.state = 'testing';
      }
      return;
    }
    case 'mission.report_ready': {
      const m = e.missionId ? s.missions[e.missionId] : undefined;
      if (m) m.report = e.payload.markdown;
      return;
    }
    case 'mission.completed':
    case 'mission.failed':
    case 'mission.cancelled': {
      const m = e.missionId ? s.missions[e.missionId] : undefined;
      if (!m) return;
      m.state = e.type === 'mission.completed' ? 'completed' : e.type === 'mission.failed' ? 'failed' : 'cancelled';
      m.endedAt = e.ts;
      ticker(s, e.ts, `MISSION ${m.state.toUpperCase()}`);
      return;
    }
    case 'memory.put': {
      if (!e.missionId) return;
      (s.memory[e.missionId] ??= {})[e.payload.key] = e.payload.preview;
      return;
    }
    case 'station.opened':
      s.station = { path: e.payload.path, files: [] };
      return;
    case 'station.files_changed':
      s.station.files = e.payload.files;
      return;
    case 'station.closed':
      s.station = { path: null, files: [] };
      return;
    case 'quota.window':
      s.quota[e.payload.provider] = { ...e.payload };
      return;
    case 'settings.changed':
      return;
  }
}

/** Pure reducer: idempotent by `seq` (already-applied events are ignored). */
export function reduce(state: NullState, events: readonly NullEvent[]): NullState {
  const fresh = events.filter((e) => e.seq > state.seq);
  if (fresh.length === 0) return state;
  return produce(state, (draft) => {
    for (const e of fresh) {
      applyOne(draft, e);
      draft.seq = e.seq;
    }
  });
}
