import { join } from 'node:path';
import {
  emptyUsage,
  NullError,
  toErrorInfo,
  type AgentDefinition,
  type NullErrorInfo,
  type ProviderId,
  type RunState,
  type Usage,
} from '@null/protocol';
import type { EventBus } from '../bus/event-bus';
import type { DB } from '../store/db';
import type { BlobStore } from '../store/blobs';
import type { AgentRegistry } from '../agents/definitions';
import { assemblePrompt } from '../agents/prompt-assembly';
import { evaluate } from '../policy/policy';
import type { Approvals } from '../policy/approvals';
import type { AdapterEvent, DelegationResult, McpInjection, NullBridge, ProviderAdapter, ProviderCapabilities, RunHandle } from '../providers/types';
import { nowIso, preview, uuid } from '../util';
import { isAuthError } from '../providers/claude-code/adapter';
import type { ModelRegistry } from './models';

export interface StartRunArgs {
  agent: AgentDefinition;
  task: string;
  context?: string;
  contract?: string;
  cwd: string;
  kind: 'direct' | 'task' | 'delegation' | 'council' | 'planner' | 'review';
  title?: string;
  parentRunId?: string | null;
  missionId?: string | null;
  taskId?: string | null;
  modelOverride?: string;
  depth?: number;
  /** Runs started by a waiting parent skip the queue so delegation can't deadlock. */
  bypassQueue?: boolean;
  tokenBudget?: number;
  /** Run on the simulator regardless of the agent's provider (scenarios, demos). */
  simulate?: boolean;
}

export interface RunOutcome {
  runId: string;
  status: 'completed' | 'failed' | 'cancelled';
  text: string | null;
  usageTokens: number;
  error: NullErrorInfo | null;
}

const STALL_MS = 90_000;

interface LiveRun {
  id: string;
  args: StartRunArgs;
  agent: AgentDefinition;
  provider: ProviderId;
  depth: number;
  state: RunState;
  handle: RunHandle | null;
  abort: AbortController;
  usageByMessage: Map<string, Usage>;
  resultUsage: Usage | null;
  cumulative: Usage;
  costUsd: number | null;
  lastFinalText: string | null;
  resultText: string | null;
  resultOk: boolean | null;
  resultSubtype: string | null;
  tpsEma: number;
  lastDeltaAt: number | null;
  awaitingFirstToken: number | null;
  ttftMs: number | null;
  activeTools: Set<string>;
  activeChildren: number;
  nativeChildren: Map<string, string>; // toolUseId -> virtual runId
  startedAt: number;
  timeout: NodeJS.Timeout | null;
  /** Watchdog for a CLI that started but has gone silent. */
  watchdog?: NodeJS.Timeout;
  lastOutputAt?: number;
  stallWarned?: boolean;
  budgetWarned: boolean;
  error: NullErrorInfo | null;
  resolveDone: (o: RunOutcome) => void;
  done: Promise<RunOutcome>;
  authFailed: boolean;
  rateLimitedUntil: string | null;
}

const total = (u: Usage): number => u.inputTokens + u.outputTokens + u.cacheReadTokens + u.cacheWriteTokens;
const addUsage = (a: Usage, b: Usage): Usage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
  cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
});
const maxUsage = (a: Usage, b: Usage): Usage => ({
  inputTokens: Math.max(a.inputTokens, b.inputTokens),
  outputTokens: Math.max(a.outputTokens, b.outputTokens),
  cacheReadTokens: Math.max(a.cacheReadTokens, b.cacheReadTokens),
  cacheWriteTokens: Math.max(a.cacheWriteTokens, b.cacheWriteTokens),
});

export interface RunManagerDeps {
  db: DB;
  bus: EventBus;
  blobs: BlobStore;
  agents: AgentRegistry;
  approvals: Approvals;
  models: ModelRegistry;
  adapters: Map<ProviderId, ProviderAdapter>;
  capabilities: () => Map<ProviderId, ProviderCapabilities>;
  dataDir: string;
  mcp: (runId: string) => McpInjection | null;
  revokeMcp: (runId: string) => void;
  settings: () => { maxLiveRuns: number; perProvider: number };
  forceSim: () => boolean;
}

/** Lifecycle of agent instances (master prompt §10 runs/, §12.3, §17). */
export class RunManager {
  private live = new Map<string, LiveRun>();
  private queue: { id: string; start: () => void }[] = [];
  private bridges = new Map<string, NullBridge>();

  /** Latest window reset time each CLI reported, by provider. Beats Null's own estimate when present. */
  readonly planResets = new Map<ProviderId, { resetsAt: string; status: 'allowed' | 'warning' | 'rejected' }>();

  constructor(private readonly d: RunManagerDeps) {}

  bridgeFor(runId: string): NullBridge | undefined {
    return this.bridges.get(runId);
  }

  liveCount(): number {
    return [...this.live.values()].filter((r) => r.state !== 'queued').length;
  }
  queuedCount(): number {
    return this.queue.length;
  }

  start(args: StartRunArgs): { runId: string; done: Promise<RunOutcome> } {
    const runId = uuid();
    const agent = args.agent;
    const provider: ProviderId = this.d.forceSim() || args.simulate ? 'sim' : agent.provider;
    const model = provider === 'sim' && agent.provider !== 'sim' ? 'sim-large' : (args.modelOverride ?? agent.model);
    const depth = args.depth ?? 0;
    let resolveDone!: (o: RunOutcome) => void;
    const done = new Promise<RunOutcome>((r) => (resolveDone = r));
    const run: LiveRun = {
      id: runId,
      args,
      agent,
      provider,
      depth,
      state: 'queued',
      handle: null,
      abort: new AbortController(),
      usageByMessage: new Map(),
      resultUsage: null,
      cumulative: emptyUsage(),
      costUsd: null,
      lastFinalText: null,
      resultText: null,
      resultOk: null,
      resultSubtype: null,
      tpsEma: 0,
      lastDeltaAt: null,
      awaitingFirstToken: null,
      ttftMs: null,
      activeTools: new Set(),
      activeChildren: 0,
      nativeChildren: new Map(),
      startedAt: Date.now(),
      timeout: null,
      budgetWarned: false,
      error: null,
      resolveDone,
      done,
      authFailed: false,
      rateLimitedUntil: null,
    };
    this.live.set(runId, run);
    const ctx = { runId, parentRunId: args.parentRunId ?? null, missionId: args.missionId ?? null };
    this.d.bus.emit(
      'run.queued',
      {
        agentId: agent.id,
        agentVersion: agent.version,
        agentName: agent.name,
        provider,
        model,
        title: args.title ?? args.task.slice(0, 80),
        depth,
        kind: args.kind,
        taskId: args.taskId ?? null,
      },
      ctx,
    );
    this.d.db
      .prepare(
        'insert into runs (id, parent_run_id, mission_id, task_id, agent_id, agent_version, provider, model_requested, state, cwd, depth) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(runId, ctx.parentRunId, ctx.missionId, args.taskId ?? null, agent.id, agent.version, provider, model, 'queued', args.cwd, depth);

    const go = (): void => void this.launch(run, model);
    if (args.bypassQueue || this.hasSlot(provider)) go();
    else this.queue.push({ id: runId, start: go });
    return { runId, done };
  }

  private hasSlot(provider: ProviderId): boolean {
    const s = this.d.settings();
    const active = [...this.live.values()].filter((r) => r.state !== 'queued' && r.depth === 0);
    return active.length < s.maxLiveRuns && active.filter((r) => r.provider === provider).length < s.perProvider;
  }

  private pump(): void {
    for (let i = 0; i < this.queue.length; ) {
      const q = this.queue[i] as { id: string; start: () => void };
      const r = this.live.get(q.id);
      if (!r) {
        this.queue.splice(i, 1);
        continue;
      }
      if (this.hasSlot(r.provider)) {
        this.queue.splice(i, 1);
        q.start();
      } else i++;
    }
  }

  private setState(run: LiveRun, state: RunState, reason?: string): void {
    if (run.state === state) return;
    run.state = state;
    this.d.bus.emit('run.state', reason ? { state, reason } : { state }, this.ctx(run));
    this.d.db.prepare('update runs set state = ? where id = ?').run(state, run.id);
  }

  private ctx(run: LiveRun) {
    return { runId: run.id, parentRunId: run.args.parentRunId ?? null, missionId: run.args.missionId ?? null };
  }

  /** Recompute the "busy" state from what the run is waiting on. */
  private refreshActivity(run: LiveRun): void {
    if (['completed', 'failed', 'cancelled', 'queued', 'awaiting_approval', 'rate_limited'].includes(run.state)) return;
    if (run.activeChildren > 0) this.setState(run, 'delegating');
    else if (run.activeTools.size > 0) this.setState(run, 'tool');
    else this.setState(run, 'thinking');
  }

  private async launch(run: LiveRun, model: string): Promise<void> {
    const caps = this.d.capabilities().get(run.provider);
    const adapter = this.d.adapters.get(run.provider);
    const ctx = this.ctx(run);
    this.setState(run, 'starting');
    run.startedAt = Date.now();
    this.d.db.prepare('update runs set started_at = ? where id = ?').run(nowIso(), run.id);
    try {
      if (!adapter || !caps) throw new NullError('CLI_NOT_FOUND', `Provider ${run.provider} is unavailable.`);
      if (!caps.installed) throw new NullError('CLI_NOT_FOUND', `${run.provider} isn't installed or isn't on PATH.`, { suggestedActions: ['Install', 'Re-probe'] });
      if (!caps.headless) throw new NullError('PROVIDER_NOT_HEADLESS', `${run.provider} has no headless agent mode.`, { suggestedActions: ['Open station'] });

      const roster = run.agent.subagents.roster
        .map((id) => this.d.agents.get(id))
        .filter((a): a is AgentDefinition => !!a)
        .concat(run.args.kind === 'planner' ? this.d.agents.list().filter((a) => a.id !== run.agent.id) : []);
      const prompt = assemblePrompt({
        runId: run.id,
        agent: run.agent,
        roster,
        task: run.args.task,
        ...(run.args.context ? { context: run.args.context } : {}),
        ...(run.args.contract ? { contract: run.args.contract } : {}),
        cwd: run.args.cwd,
      });
      const bridge = this.makeBridge(run);
      this.bridges.set(run.id, bridge);
      const handle = await adapter.start(
        {
          runId: run.id,
          agent: run.agent,
          model,
          prompt,
          cwd: run.args.cwd,
          mcp: run.provider === 'sim' ? null : this.d.mcp(run.id),
          env: {},
          capabilities: caps,
          bridge,
          roster,
          signal: run.abort.signal,
          runDir: join(this.d.dataDir, 'runs', run.id),
        },
        (e) => this.onAdapterEvent(run, e, prompt.parts),
      );
      run.handle = handle;
      this.d.bus.emit('run.starting', { argvRedacted: handle.argvRedacted, cwd: run.args.cwd }, ctx);
      // Prompt parts are visible even before the CLI reports init.
      this.d.bus.emit(
        'run.init',
        { sessionId: null, model: null, tools: [], mcpServers: [], permissionMode: run.agent.permissions.mode, cliVersion: caps.version, contextWindow: this.d.models.contextWindow(run.provider, model), promptParts: prompt.parts },
        ctx,
      );
      run.awaitingFirstToken = Date.now();
      run.timeout = setTimeout(() => {
        run.error = new NullError('TIMEOUT', `Timed out after ${Math.round(run.agent.limits.timeoutSec / 60)} min.`).toInfo();
        void handle.kill('timeout');
      }, run.agent.limits.timeoutSec * 1000);
      run.lastOutputAt = Date.now();
      run.watchdog = setInterval(() => this.checkStall(run), 15_000);
      const res = await handle.done;
      await this.finish(run, res.ok, res.text, res.exitCode, res.subtype);
    } catch (e) {
      run.error = toErrorInfo(e);
      await this.finish(run, false, null, null, 'error');
    }
  }

  private onAdapterEvent(run: LiveRun, e: AdapterEvent, parts: import('@null/protocol').PromptPart[]): void {
    // Attribute native sub-agent traffic to its virtual child run.
    if ('parentToolUseId' in e && e.parentToolUseId) {
      const childId = run.nativeChildren.get(e.parentToolUseId);
      const child = childId ? this.live.get(childId) : undefined;
      if (child) return this.onAdapterEvent(child, { ...e, parentToolUseId: null } as AdapterEvent, []);
    }
    const ctx = this.ctx(run);
    const bus = this.d.bus;
    run.lastOutputAt = Date.now();
    run.stallWarned = false;
    switch (e.kind) {
      case 'init': {
        this.d.db.prepare('update runs set session_id = ?, model_reported = ? where id = ?').run(e.sessionId, e.model, run.id);
        const window = e.model ? this.d.models.observe(run.provider, e.model) : null;
        bus.emit('run.init', { sessionId: e.sessionId, model: e.model, tools: e.tools, mcpServers: e.mcpServers, permissionMode: e.permissionMode, cliVersion: this.d.capabilities().get(run.provider)?.version ?? null, contextWindow: window, promptParts: parts }, ctx);
        this.setState(run, 'thinking');
        return;
      }
      case 'text.delta':
      case 'thinking.delta': {
        const now = Date.now();
        if (run.awaitingFirstToken) {
          run.ttftMs = now - run.awaitingFirstToken;
          run.awaitingFirstToken = null;
        }
        const tokens = Math.max(1, Math.ceil(e.text.length / 3.8));
        if (run.lastDeltaAt) {
          const dt = Math.max(0.02, (now - run.lastDeltaAt) / 1000);
          run.tpsEma = 0.3 * (tokens / dt) + 0.7 * run.tpsEma;
        }
        run.lastDeltaAt = now;
        if (run.state === 'starting') this.setState(run, 'thinking');
        bus.emit(e.kind === 'text.delta' ? 'run.text.delta' : 'run.thinking.delta', { messageId: e.messageId, text: e.text }, ctx);
        this.throttledThroughput(run);
        return;
      }
      case 'message.final': {
        if (run.state === 'starting') this.setState(run, 'thinking');
        const text = e.blocks.filter((b) => b.type === 'text').map((b) => (b.type === 'text' ? b.text : '')).join('');
        if (text) run.lastFinalText = text;
        bus.emit('run.message', { messageId: e.messageId, role: 'assistant', blocks: e.blocks }, ctx);
        if (e.usage) {
          run.usageByMessage.set(e.messageId, e.usage);
          this.applyUsage(run, e.usage, 'message');
        }
        return;
      }
      case 'user.message':
        bus.emit('run.message', { messageId: uuid(), role: 'user', blocks: [{ type: 'text', text: e.text }] }, ctx);
        run.awaitingFirstToken = Date.now();
        return;
      case 'tool.call':
        run.activeTools.add(e.toolUseId);
        bus.emit('run.tool.call', { toolUseId: e.toolUseId, name: e.name, input: e.input }, ctx);
        this.refreshActivity(run);
        return;
      case 'tool.result': {
        run.activeTools.delete(e.toolUseId);
        const full = typeof e.content === 'string' ? e.content : JSON.stringify(e.content);
        const blobRefs = full.length > 8000 ? [this.d.blobs.put(full)] : [];
        bus.emit('run.tool.result', { toolUseId: e.toolUseId, isError: e.isError, preview: preview(full, 4000), durationMs: null }, { ...ctx, blobRefs });
        const nativeChild = run.nativeChildren.get(e.toolUseId);
        if (nativeChild) {
          const child = this.live.get(nativeChild);
          if (child) void this.finish(child, !e.isError, preview(full, 2000), 0, 'native');
          run.nativeChildren.delete(e.toolUseId);
          run.activeChildren = Math.max(0, run.activeChildren - 1);
        }
        run.awaitingFirstToken = Date.now();
        this.refreshActivity(run);
        return;
      }
      case 'subagent.native.start': {
        const childAgent: AgentDefinition = {
          ...run.agent,
          id: run.agent.id,
          name: (e.subagentType ?? 'subagent').toUpperCase().slice(0, 48),
          slug: run.agent.slug,
        };
        const childId = uuid();
        const child = this.virtualChild(run, childId, childAgent, e.description ?? 'native sub-agent');
        run.nativeChildren.set(e.toolUseId, child.id);
        run.activeChildren++;
        this.refreshActivity(run);
        return;
      }
      case 'subagent.native.stop':
        return;
      case 'usage':
        this.applyUsage(run, e.usage, e.cumulative ? 'cumulative' : 'message');
        return;
      case 'plan_window':
        if (e.resetsAt && (!e.windowType || /five|5/i.test(e.windowType) || run.provider !== 'claude-code')) this.planResets.set(run.provider, { resetsAt: e.resetsAt, status: e.status });
        return;
      case 'rate_limit':
        run.rateLimitedUntil = e.resetAt;
        bus.emit('run.rate_limited', { resetAt: e.resetAt, message: e.message }, ctx);
        this.setState(run, 'rate_limited', e.resetAt ? `resets ${e.resetAt}` : 'reset time unknown');
        if (e.resetAt) {
          const ms = new Date(e.resetAt).getTime() - Date.now();
          if (ms > 0 && ms < 6 * 3600_000) setTimeout(() => {
            if (run.state === 'rate_limited') {
              run.state = 'thinking';
              this.d.bus.emit('run.state', { state: 'thinking', reason: 'rate limit window reset' }, ctx);
            }
          }, ms);
        }
        return;
      case 'stderr':
        if (isAuthError(e.line)) run.authFailed = true;
        bus.emit('run.stderr', { line: preview(e.line, 1000) }, ctx);
        return;
      case 'raw':
        bus.emit('run.raw', { line: preview(e.line, 2000) }, ctx);
        return;
      case 'parse_error':
        if (e.error === 'auth') run.authFailed = true;
        else bus.emit('run.parse_error', { line: preview(e.line, 2000), error: e.error }, ctx);
        return;
      case 'result':
        run.resultOk = e.ok;
        run.resultSubtype = e.subtype;
        run.resultText = e.text;
        if (e.costUsd !== null) run.costUsd = e.costUsd;
        if (e.usage) this.applyUsage(run, e.usage, 'result');
        else if (e.costUsd !== null) this.emitUsage(run, emptyUsage());
        if (e.text && isAuthError(e.text)) run.authFailed = true;
        if (!e.ok && e.subtype === 'error_max_turns') run.error = new NullError('MAX_TURNS', `Stopped after ${run.agent.limits.maxTurns} turns (limit).`, { suggestedActions: ['Continue'] }).toInfo();
        return;
    }
  }

  /**
   * A CLI that goes quiet for 90 s while no tool or approval is pending is usually stuck on its
   * login or a rate limit. Say so instead of showing "Thinking" forever.
   */
  private checkStall(run: LiveRun): void {
    if (run.stallWarned || ['completed', 'failed', 'cancelled', 'awaiting_approval', 'rate_limited'].includes(run.state)) return;
    if (run.activeTools.size || run.activeChildren) return;
    const idle = Date.now() - (run.lastOutputAt ?? run.startedAt);
    if (idle < STALL_MS) return;
    run.stallWarned = true;
    const hint =
      run.provider === 'claude-code'
        ? 'Claude Code may be waiting on its login or a usage limit. In a terminal, run `claude -p "hi"`: it should answer on your Claude plan.'
        : run.provider === 'antigravity'
          ? 'Antigravity may be waiting on its login or a usage limit. In a terminal, run `agy usage`, then `agy -p "hi"`.'
          : 'The CLI may be waiting on its login or a usage limit.';
    const message = `No output for ${Math.round(idle / 1000)} s. ${hint} Stop the run if it stays silent.`;
    this.d.bus.emit('run.progress', { message }, this.ctx(run));
    this.d.bus.emit('run.stderr', { line: `[null] ${message}` }, this.ctx(run));
  }

  private throughputTimers = new Map<string, NodeJS.Timeout>();
  private throttledThroughput(run: LiveRun): void {
    if (this.throughputTimers.has(run.id)) return;
    this.throughputTimers.set(
      run.id,
      setTimeout(() => {
        this.throughputTimers.delete(run.id);
        if (['completed', 'failed', 'cancelled'].includes(run.state)) return;
        this.d.bus.emit('run.throughput', { tps: Math.round(run.tpsEma * 10) / 10, ttftMs: run.ttftMs }, this.ctx(run));
      }, 500),
    );
  }

  /** message = per-API-call usage (deduped by message id); result/cumulative = authoritative totals. */
  private applyUsage(run: LiveRun, u: Usage, source: 'message' | 'result' | 'cumulative'): void {
    const before = run.cumulative;
    let next: Usage;
    if (source === 'message') {
      next = [...run.usageByMessage.values()].reduce(addUsage, emptyUsage());
      if (run.resultUsage) next = maxUsage(next, run.resultUsage);
    } else {
      run.resultUsage = u;
      next = maxUsage([...run.usageByMessage.values()].reduce(addUsage, emptyUsage()), u);
    }
    // Context = effective prompt size of the latest call.
    if (source === 'message') {
      const used = u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens;
      this.d.bus.emit('run.context', { used, window: null }, this.ctx(run));
    }
    run.cumulative = next;
    const delta: Usage = {
      inputTokens: Math.max(0, next.inputTokens - before.inputTokens),
      outputTokens: Math.max(0, next.outputTokens - before.outputTokens),
      cacheReadTokens: Math.max(0, next.cacheReadTokens - before.cacheReadTokens),
      cacheWriteTokens: Math.max(0, next.cacheWriteTokens - before.cacheWriteTokens),
    };
    this.emitUsage(run, delta);
  }

  private emitUsage(run: LiveRun, delta: Usage): void {
    // Plans only: every run spends the user's subscription window, never money. Claude Code still prints
    // what the run would have cost on the API; Null drops it so no dollar figure ever appears.
    const reported = null;
    const estimated = null;
    const costUsd = null;
    const costBasis = 'none' as const;
    this.d.bus.emit('run.usage', { delta, cumulative: run.cumulative, costUsd, costBasis }, this.ctx(run));
    if (total(delta) > 0) {
      const minute = new Date().toISOString().slice(0, 16);
      this.d.db
        .prepare(
          `insert into usage_buckets (minute, run_id, provider, model, agent_id, input, output, cache_read, cache_write, cost_reported, cost_estimated)
           values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           on conflict(minute, run_id, model) do update set input = input + excluded.input, output = output + excluded.output,
           cache_read = cache_read + excluded.cache_read, cache_write = cache_write + excluded.cache_write,
           cost_reported = excluded.cost_reported, cost_estimated = excluded.cost_estimated`,
        )
        .run(minute, run.id, run.provider, run.agent.model, run.agent.id, delta.inputTokens, delta.outputTokens, delta.cacheReadTokens, delta.cacheWriteTokens, reported, estimated);
    }
    this.checkBudget(run);
  }

  /** Budgets cover the run plus descendants when inheritance is on (master prompt §12.3). */
  private checkBudget(run: LiveRun): void {
    let cur: LiveRun | undefined = run;
    while (cur) {
      const limit = cur.args.tokenBudget ?? cur.agent.limits.maxTokens;
      if (limit) {
        const used = this.subtreeTokens(cur.id);
        if (used >= limit && cur.state !== 'cancelled' && cur.state !== 'failed' && cur.state !== 'completed') {
          this.d.bus.emit('run.budget_exceeded', { usedTokens: used, limit }, this.ctx(cur));
          cur.error = new NullError('BUDGET_EXCEEDED', `Budget reached: ${limit} tokens.`, { suggestedActions: ['Raise budget'] }).toInfo();
          void this.cancel(cur.id, 'budget exceeded', true);
        } else if (!cur.budgetWarned && used >= limit * 0.8) {
          cur.budgetWarned = true;
          this.d.bus.emit('run.budget_warning', { usedTokens: used, limit }, this.ctx(cur));
        }
      }
      if (!cur.agent.limits.inheritToSubagents) break;
      cur = cur.args.parentRunId ? this.live.get(cur.args.parentRunId) : undefined;
    }
  }

  private subtreeTokens(runId: string): number {
    const s = this.d.bus.getState();
    const walk = (id: string): number => {
      const r = s.runs[id];
      if (!r) return 0;
      return total(r.usage) + r.children.reduce((a, c) => a + walk(c), 0);
    };
    return walk(runId);
  }

  private virtualChild(parent: LiveRun, childId: string, agent: AgentDefinition, title: string): LiveRun {
    let resolveDone!: (o: RunOutcome) => void;
    const done = new Promise<RunOutcome>((r) => (resolveDone = r));
    const child: LiveRun = {
      ...parent,
      id: childId,
      args: { ...parent.args, kind: 'delegation', parentRunId: parent.id, title, bypassQueue: true },
      agent,
      depth: parent.depth + 1,
      state: 'queued',
      handle: null,
      abort: new AbortController(),
      usageByMessage: new Map(),
      resultUsage: null,
      cumulative: emptyUsage(),
      costUsd: null,
      lastFinalText: null,
      resultText: null,
      resultOk: null,
      resultSubtype: null,
      tpsEma: 0,
      lastDeltaAt: null,
      awaitingFirstToken: Date.now(),
      ttftMs: null,
      activeTools: new Set(),
      activeChildren: 0,
      nativeChildren: new Map(),
      startedAt: Date.now(),
      timeout: null,
      budgetWarned: false,
      error: null,
      resolveDone,
      done,
    };
    this.live.set(childId, child);
    this.d.bus.emit(
      'run.queued',
      { agentId: agent.id, agentVersion: agent.version, agentName: agent.name, provider: parent.provider, model: parent.agent.model, title, depth: child.depth, kind: 'native', taskId: parent.args.taskId ?? null },
      { runId: childId, parentRunId: parent.id, missionId: parent.args.missionId ?? null },
    );
    this.setState(child, 'thinking');
    return child;
  }

  private makeBridge(run: LiveRun): NullBridge {
    const ctx = this.ctx(run);
    return {
      approve: async (toolName, input) => {
        const res = evaluate({ agent: run.agent, tool: toolName, input, root: run.args.cwd, remembered: this.d.approvals.remembered(run.id, run.agent.id) });
        if (res.decision === 'allow') return { behavior: 'allow', updatedInput: input };
        if (res.decision === 'deny') return { behavior: 'deny', message: `Blocked by policy: ${res.reason}` };
        const prev = run.state;
        this.setState(run, 'awaiting_approval', `${toolName}: ${res.reason}`);
        const d = await this.d.approvals.request({ runId: run.id, parentRunId: ctx.parentRunId, missionId: ctx.missionId, agentId: run.agent.id, agentName: run.agent.name, tool: toolName, input, risk: res.risk, reason: res.reason });
        if (run.state === 'awaiting_approval') {
          run.state = prev === 'awaiting_approval' ? 'thinking' : prev;
          this.d.bus.emit('run.state', { state: run.state }, ctx);
          this.refreshActivity(run);
        }
        return d;
      },
      delegate: async ({ agent: slug, task, context }) => this.delegate(run, slug, task, context),
      reportProgress: (p) => this.d.bus.emit('run.progress', p, ctx),
      memoryPut: (key, value) => {
        const mid = ctx.missionId ?? `run:${run.id}`;
        this.d.db
          .prepare('insert into memory (mission_id, key, value, run_id, updated_at) values (?, ?, ?, ?, ?) on conflict(mission_id, key) do update set value = excluded.value, run_id = excluded.run_id, updated_at = excluded.updated_at')
          .run(mid, key, value.slice(0, 65_536), run.id, nowIso());
        this.d.bus.emit('memory.put', { key, preview: preview(value, 200) }, { ...ctx, missionId: ctx.missionId });
      },
      memoryGet: (key) => {
        const mid = ctx.missionId ?? `run:${run.id}`;
        const r = this.d.db.prepare('select value from memory where mission_id = ? and key = ?').get(mid, key) as { value: string } | undefined;
        return r?.value ?? null;
      },
    };
  }

  private async delegate(parent: LiveRun, slug: string, task: string, context?: string): Promise<DelegationResult> {
    const ctx = this.ctx(parent);
    this.d.bus.emit('run.delegation.requested', { targetSlug: slug, task: preview(task, 500) }, ctx);
    const target = this.d.agents.bySlug(slug);
    const sub = parent.agent.subagents;
    const fail = (msg: string): DelegationResult => ({ status: 'failed', childRunId: '', summary: msg, output: null, usageTokens: 0 });
    if (!target) return fail(`No agent with slug "${slug}".`);
    if (!sub.roster.includes(target.id) && !sub.allowInline && parent.args.kind !== 'planner') return fail(`"${slug}" is not in this agent's roster.`);
    if (sub.mode === 'native') return fail('This agent only uses native sub-agents.');
    if (parent.depth + 1 > sub.maxDepth) return fail(`Max delegation depth ${sub.maxDepth} reached.`);
    if (parent.activeChildren >= sub.maxFanout) return fail(`Max fan-out ${sub.maxFanout} reached; wait for a sub-agent to finish.`);
    // Loop protection: same slug+task already running among ancestors.
    for (let a: LiveRun | undefined = parent; a; a = a.args.parentRunId ? this.live.get(a.args.parentRunId) : undefined)
      if (a.agent.slug === slug && a.args.task.trim() === task.trim()) return fail('Delegation loop detected.');

    parent.activeChildren++;
    this.refreshActivity(parent);
    const writeRole = target.permissions.mode !== 'read_only' && target.permissions.mode !== 'plan';
    const { runId, done } = this.start({
      agent: target,
      task,
      ...(context ? { context } : {}),
      cwd: parent.args.cwd, // child worktrees for write roles: see docs/DECISIONS.md (shared cwd for now, policy-confined)
      kind: 'delegation',
      title: `${slug}: ${task.slice(0, 60)}`,
      parentRunId: parent.id,
      missionId: parent.args.missionId ?? null,
      taskId: parent.args.taskId ?? null,
      depth: parent.depth + 1,
      bypassQueue: true,
      ...(parent.provider === 'sim' ? { simulate: true } : {}),
    });
    void writeRole;
    const out = await done;
    parent.activeChildren = Math.max(0, parent.activeChildren - 1);
    this.d.bus.emit('run.delegation.completed', { childRunId: runId, status: out.status }, ctx);
    this.refreshActivity(parent);
    return { status: out.status, childRunId: runId, summary: out.text ? preview(out.text, 4000) : (out.error?.message ?? null), output: out.text, usageTokens: out.usageTokens };
  }

  private async finish(run: LiveRun, processOk: boolean, text: string | null, exitCode: number | null, subtype: string): Promise<void> {
    if (['completed', 'failed', 'cancelled'].includes(run.state)) return;
    if (run.timeout) clearTimeout(run.timeout);
    if (run.watchdog) clearInterval(run.watchdog);
    this.d.revokeMcp(run.id);
    this.bridges.delete(run.id);
    this.d.approvals.cancelRun(run.id);
    // Close any native children still open.
    for (const childId of run.nativeChildren.values()) {
      const c = this.live.get(childId);
      if (c) await this.finish(c, processOk, null, exitCode, 'parent-ended');
    }
    const ctx = this.ctx(run);
    const finalText = run.resultText ?? text ?? run.lastFinalText;
    const ok = run.error === null && (run.resultOk ?? processOk) && !run.authFailed;
    let status: RunOutcome['status'];
    if (run.abort.signal.aborted && !run.error) {
      status = 'cancelled';
      this.d.bus.emit('run.cancelled', { reason: String(run.abort.signal.reason ?? 'cancelled') }, ctx);
      this.setState(run, 'cancelled');
    } else if (ok) {
      status = 'completed';
      this.d.bus.emit('run.completed', { text: finalText ? preview(finalText, 20_000) : null, numTurns: null, durationMs: Date.now() - run.startedAt }, ctx);
      this.setState(run, 'completed');
    } else {
      status = 'failed';
      let err = run.error;
      if (!err && run.authFailed)
        err = new NullError('CLI_AUTH_REQUIRED', `Log in to ${run.provider === 'antigravity' ? 'Antigravity: run `agy login`' : 'Claude Code: run `claude` and use /login'} in a terminal, then retry.`, { suggestedActions: ['Re-probe'] }).toInfo();
      if (!err && run.rateLimitedUntil) err = new NullError('RATE_LIMITED', `Usage limit reached. Resets ${run.rateLimitedUntil}.`).toInfo();
      if (!err) {
        const tail = this.d.bus.getState().runs[run.id]?.timeline.filter((t) => t.kind === 'raw').slice(-3).map((t) => (t.kind === 'raw' ? t.line : '')).join('\n');
        err = new NullError('CRASHED', `Process exited${exitCode !== null ? ` (code ${exitCode})` : ''} (${run.resultSubtype ?? subtype}).`, { detail: tail || undefined, suggestedActions: ['Retry', 'Logs'] }).toInfo();
      }
      run.error = err;
      this.d.bus.emit('run.failed', { error: err }, ctx);
      this.setState(run, 'failed', err.code);
    }
    this.d.db.prepare('update runs set ended_at = ?, error_code = ? where id = ?').run(nowIso(), run.error?.code ?? null, run.id);
    run.resolveDone({ runId: run.id, status, text: finalText, usageTokens: total(run.cumulative), error: run.error });
    this.live.delete(run.id);
    this.pump();
  }

  async sendMessage(runId: string, text: string): Promise<void> {
    const run = this.live.get(runId);
    if (!run?.handle) throw new NullError('NOT_FOUND', 'Run is not live.');
    await run.handle.sendUserMessage(text);
    this.d.bus.emit('run.message', { messageId: uuid(), role: 'user', blocks: [{ type: 'text', text }] }, this.ctx(run));
    run.awaitingFirstToken = Date.now();
  }

  async cancel(runId: string, reason = 'cancelled by user', keepError = false): Promise<void> {
    const run = this.live.get(runId);
    if (!run) throw new NullError('NOT_FOUND', 'Run is not live.');
    if (!keepError) run.error = null;
    // Cancel descendants first.
    for (const r of this.live.values()) if (r.args.parentRunId === runId) await this.cancel(r.id, `parent ${reason}`, keepError).catch(() => undefined);
    this.queue = this.queue.filter((q) => q.id !== runId);
    run.abort.abort(reason);
    this.d.approvals.cancelRun(runId);
    if (run.handle) await run.handle.kill(reason);
    else await this.finish(run, false, null, null, 'cancelled');
  }

  async interrupt(runId: string): Promise<void> {
    const run = this.live.get(runId);
    if (!run?.handle) throw new NullError('NOT_FOUND', 'Run is not live.');
    await run.handle.interrupt();
  }

  async stopAll(reason: string): Promise<void> {
    await Promise.all([...this.live.keys()].map((id) => this.cancel(id, reason).catch(() => undefined)));
  }
}
