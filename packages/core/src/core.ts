import { mkdirSync, existsSync, statSync } from 'node:fs';
import { tmpdir, platform, homedir, hostname } from 'node:os';
import { basename, join, resolve } from 'node:path';
import {
  COMMANDS,
  NullError,
  PLAN_PROVIDERS,
  PROVIDER_IDS,
  PROVIDER_META,
  type CommandPayload,
  type CommandResult,
  type CommandType,
  type NullEvent,
  type ProviderId,
} from '@null/protocol';
import type { NullState } from '@null/state';
import { openDb, getMeta, setMeta, type DB } from './store/db';
import { BlobStore } from './store/blobs';
import { EventBus } from './bus/event-bus';
import { AgentRegistry } from './agents/definitions';
import { builtInTemplates } from './agents/templates';
import { Approvals } from './policy/approvals';
import { ModelRegistry } from './runs/models';
import { RunManager } from './runs/run-manager';
import { Missions } from './orchestration/mission';
import { IpcServer } from './mcp/ipc-server';
import { executeTool } from './mcp/tools';
import { ClaudeCodeAdapter } from './providers/claude-code/adapter';
import { AntigravityAdapter, readAgyUsage, type AgyUsage } from './providers/antigravity/adapter';
import { SimAdapter } from './providers/sim/adapter';
import type { McpInjection, ProviderAdapter, ProviderCapabilities } from './providers/types';
import { runScenario } from './sim/scenarios';
import { localAddresses, RelayBridge, type BackendFactory, type LocalAddress, type RelayConfig } from './relay/bridge';
import { nowIso, uuid } from './util';

export interface CoreConfig {
  dataDir: string;
  version: string;
  /** Replace every provider with the simulator (dev:sim). */
  forceSim?: boolean;
  /** How CLIs launch null-mcp. Defaults to `node --import tsx <src>/bin/null-mcp.ts`. */
  mcpLauncher?: { command: string; args: string[]; env?: Record<string, string> };
  simSpeed?: number;
  /** Override relay transports (tests use an in-memory relay). */
  relayBackend?: BackendFactory;
  /** Name shown on paired phones. Defaults to the hostname. */
  name?: string;
}

export interface Settings {
  maxLiveRuns: number;
  perProvider: number;
  approvalTimeoutSec: number;
  quotaWindowHours: Partial<Record<ProviderId, number>>;
  quotaLimits: Partial<Record<ProviderId, number>>;
  simSpeed: number;
}

const DEFAULT_SETTINGS: Settings = {
  maxLiveRuns: 6,
  perProvider: 3,
  approvalTimeoutSec: 600,
  quotaWindowHours: { 'claude-code': 5, antigravity: 5 },
  quotaLimits: {},
  simSpeed: 1,
};

export interface Workspace {
  id: string;
  name: string;
  path: string;
  testCommand: string | null;
}

export class NullCore {
  readonly db: DB;
  readonly bus: EventBus;
  readonly blobs: BlobStore;
  readonly agents: AgentRegistry;
  readonly approvals: Approvals;
  readonly models: ModelRegistry;
  readonly runs: RunManager;
  readonly missions: Missions;
  readonly coreId: string;
  readonly relay: RelayBridge;
  private readonly ipc: IpcServer;
  private readonly adapters = new Map<ProviderId, ProviderAdapter>();
  private caps = new Map<ProviderId, ProviderCapabilities>();
  private settings: Settings;
  private timers: NodeJS.Timeout[] = [];
  private startedAt = Date.now();
  private cpuPrev = process.cpuUsage();
  private cpuPrevAt = Date.now();

  constructor(private readonly cfg: CoreConfig) {
    mkdirSync(cfg.dataDir, { recursive: true });
    this.db = openDb(join(cfg.dataDir, 'null.db'));
    this.coreId = getMeta(this.db, 'coreId') ?? (() => {
      const id = uuid();
      setMeta(this.db, 'coreId', id);
      return id;
    })();
    this.bus = new EventBus(this.db, this.coreId);
    this.blobs = new BlobStore(this.db);
    this.settings = { ...DEFAULT_SETTINGS, ...this.loadSettings(), ...(cfg.simSpeed ? { simSpeed: cfg.simSpeed } : {}) };
    this.agents = new AgentRegistry(this.db, this.bus);
    this.approvals = new Approvals(this.db, this.bus, () => this.settings.approvalTimeoutSec);
    this.models = new ModelRegistry(this.db);
    this.adapters.set('claude-code', new ClaudeCodeAdapter());
    this.adapters.set('antigravity', new AntigravityAdapter());
    this.adapters.set('sim', new SimAdapter(() => this.settings.simSpeed));
    const sockDir = platform() === 'win32' ? cfg.dataDir : join(tmpdir(), `null-${process.getuid?.() ?? 'u'}`);
    this.ipc = new IpcServer(sockDir, (runId, method, params) => this.onIpc(runId, method, params));
    this.runs = new RunManager({
      db: this.db,
      bus: this.bus,
      blobs: this.blobs,
      agents: this.agents,
      approvals: this.approvals,
      models: this.models,
      adapters: this.adapters,
      capabilities: () => this.caps,
      dataDir: cfg.dataDir,
      mcp: (runId) => this.mcpFor(runId),
      revokeMcp: (runId) => this.ipc.revoke(runId),
      settings: () => this.settings,
      forceSim: () => !!cfg.forceSim,
    });
    this.missions = new Missions(this.bus, this.agents, this.runs, join(cfg.dataDir, 'scratch'));
    this.relay = new RelayBridge({
      db: this.db,
      bus: this.bus,
      dataDir: cfg.dataDir,
      coreId: this.coreId,
      name: cfg.name ?? hostname(),
      command: (type, payload, deviceId) => this.command(type, payload, deviceId),
      snapshot: () => this.snapshot(),
      ...(cfg.relayBackend ? { backendFactory: cfg.relayBackend } : {}),
    });
  }

  async start(): Promise<void> {
    await this.ipc.listen();
    this.bus.emit('core.started', { coreId: this.coreId, version: this.cfg.version, platform: `${platform()}-${process.arch}`, startedAt: nowIso() });
    this.markInterruptedRuns();
    if (!getMeta(this.db, 'templatesSeeded')) {
      for (const t of builtInTemplates()) if (!this.agents.bySlug(t.slug)) this.agents.upsert(t);
      setMeta(this.db, 'templatesSeeded', nowIso());
    }
    await this.probe();
    this.timers.push(setInterval(() => this.heartbeat(), 5000));
    this.timers.push(setInterval(() => this.quota(), 30_000));
    this.quota();
    await this.relay.start();
  }

  /** Runs left live by a previous crash are marked failed (master prompt §24.1). */
  private markInterruptedRuns(): void {
    const s = this.bus.getState();
    for (const r of Object.values(s.runs))
      if (!['completed', 'failed', 'cancelled', 'dormant'].includes(r.state)) {
        this.bus.emit('run.failed', { error: { code: 'CORE_CRASHED', message: 'Null core restarted; this run was interrupted.', retriable: true, suggestedActions: ['Retry'] } }, { runId: r.id });
        this.bus.emit('run.state', { state: 'failed', reason: 'CORE_CRASHED' }, { runId: r.id });
      }
    for (const a of Object.values(s.approvals)) if (a.state === 'pending') this.bus.emit('approval.expired', { approvalId: a.id }, { runId: a.runId });
  }

  async probe(): Promise<void> {
    await Promise.all(
      PROVIDER_IDS.filter((p) => this.adapters.has(p)).map(async (p) => {
        const adapter = this.adapters.get(p) as ProviderAdapter;
        const caps = await adapter.probe().catch((e: unknown) => ({ installed: false, notes: [String(e)] }) as ProviderCapabilities);
        this.caps.set(p, caps);
        this.models.seed(p, caps.models ?? []);
        const flags: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(caps)) if (typeof v === 'boolean') flags[k] = v;
        this.bus.emit('provider.probed', {
          provider: p,
          installed: caps.installed,
          version: caps.version ?? null,
          headless: caps.headless ?? false,
          authState: caps.authState ?? 'unknown',
          capabilities: flags,
          models: (caps.models ?? []).map((m) => m.id),
          notes: caps.notes ?? [],
        });
      }),
    );
  }

  capabilities(): Map<ProviderId, ProviderCapabilities> {
    return this.caps;
  }

  private mcpFor(runId: string): McpInjection {
    const token = this.ipc.issue(runId);
    const launcher = this.cfg.mcpLauncher ?? {
      command: process.execPath,
      args: ['--import', 'tsx', resolve(import.meta.dirname, 'bin', 'null-mcp.ts')],
    };
    return {
      command: launcher.command,
      args: launcher.args,
      env: { ...(launcher.env ?? {}), NULL_CORE_SOCKET: this.ipc.path, NULL_RUN_ID: runId, NULL_RUN_TOKEN: token },
    };
  }

  private async onIpc(runId: string, method: string, params: Record<string, unknown>): Promise<unknown> {
    if (method !== 'tool') throw new Error(`unknown method ${method}`);
    const bridge = this.runs.bridgeFor(runId);
    if (!bridge) throw new Error('run not live');
    const name = String(params.name ?? '');
    const run = this.bus.getState().runs[runId];
    const cwd = run?.init?.cwd ?? process.cwd();
    const callId = uuid();
    this.bus.emit('mcp.call', { callId, tool: name, input: params.input }, { runId });
    const res = await executeTool(name, params.input, bridge, cwd);
    this.bus.emit('mcp.result', { callId, ok: !res.isError, preview: res.content.map((c) => c.text).join('\n').slice(0, 2000) }, { runId });
    return res;
  }

  // ───────────────────────── commands ─────────────────────────

  async command<T extends CommandType>(type: T, rawPayload: unknown, deviceId = 'desktop'): Promise<CommandResult> {
    const id = uuid();
    try {
      const payload = COMMANDS[type].schema.parse(rawPayload) as CommandPayload<T>;
      const data = await this.dispatch(type, payload, deviceId);
      return { id, ok: true, data };
    } catch (e) {
      const code = e instanceof NullError ? e.code : e instanceof Error && e.name === 'ZodError' ? 'INVALID_COMMAND' : 'CRASHED';
      return { id, ok: false, error: { code, message: e instanceof Error ? e.message : String(e) } };
    }
  }

  private async dispatch(type: CommandType, p: unknown, deviceId: string): Promise<unknown> {
    switch (type) {
      case 'run.start': {
        const a = p as CommandPayload<'run.start'>;
        const agent = this.agents.get(a.agentId) ?? this.agents.bySlug(a.agentId);
        if (!agent) throw new NullError('NOT_FOUND', 'Agent not found.');
        const ws = a.workspaceId ? this.workspace(a.workspaceId) : null;
        const cwd = ws?.path ?? join(this.cfg.dataDir, 'scratch', 'direct');
        mkdirSync(cwd, { recursive: true });
        const { runId } = this.runs.start({ agent, task: a.prompt, cwd, kind: 'direct', ...(a.modelOverride ? { modelOverride: a.modelOverride } : {}) });
        return { runId };
      }
      case 'run.message': {
        const a = p as CommandPayload<'run.message'>;
        await this.runs.sendMessage(a.runId, a.text);
        return null;
      }
      case 'run.interrupt':
        await this.runs.interrupt((p as { runId: string }).runId);
        return null;
      case 'run.cancel':
        await this.runs.cancel((p as { runId: string }).runId);
        return null;
      case 'mission.start': {
        const a = p as CommandPayload<'mission.start'>;
        const ws = a.workspaceId ? this.workspace(a.workspaceId) : null;
        const missionId = this.missions.start({
          goal: a.goal,
          workspace: ws ? { path: ws.path, testCommand: ws.testCommand } : null,
          ...(a.plannerAgentId ? { plannerAgentId: a.plannerAgentId } : {}),
          autoApprovePlan: a.autoApprovePlan,
          concurrency: a.concurrency,
          ...(a.budgetTokens ? { budgetTokens: a.budgetTokens } : {}),
        });
        return { missionId };
      }
      case 'mission.plan.approve': {
        const a = p as CommandPayload<'mission.plan.approve'>;
        this.missions.approvePlan(a.missionId, a.plan);
        return null;
      }
      case 'mission.cancel':
        this.missions.cancel((p as { missionId: string }).missionId);
        return null;
      case 'approval.resolve': {
        const a = p as CommandPayload<'approval.resolve'>;
        const ok = this.approvals.resolve(a.approvalId, a.decision, deviceId, a.editedInput, a.remember);
        if (!ok) throw new NullError('ALREADY_RESOLVED', 'This approval was already resolved or expired.');
        return null;
      }
      case 'agent.upsert': {
        const a = p as CommandPayload<'agent.upsert'>;
        return this.agents.upsert(a.draft, a.agentId);
      }
      case 'agent.delete':
        this.agents.delete((p as { agentId: string }).agentId);
        return null;
      case 'workspace.add': {
        const a = p as CommandPayload<'workspace.add'>;
        const path = resolve(a.path.replace(/^~(?=$|\/)/, homedir()));
        if (!existsSync(path) || !statSync(path).isDirectory()) throw new NullError('NOT_FOUND', `Not a directory: ${path}`);
        const id = uuid();
        this.db.prepare('insert into workspaces (id, name, path, created_at) values (?, ?, ?, ?) on conflict(path) do nothing').run(id, a.name ?? basename(path), path, nowIso());
        return this.workspaces().find((w) => w.path === path);
      }
      case 'settings.update': {
        const a = p as CommandPayload<'settings.update'>;
        if (!(a.key in DEFAULT_SETTINGS)) throw new NullError('INVALID_COMMAND', `Unknown setting ${a.key}`);
        (this.settings as unknown as Record<string, unknown>)[a.key] = a.value;
        this.db.prepare('insert into settings (key, value, updated_at) values (?, ?, ?) on conflict(key) do update set value = excluded.value, updated_at = excluded.updated_at').run(a.key, JSON.stringify(a.value), nowIso());
        this.bus.emit('settings.changed', { key: a.key, value: a.value });
        return null;
      }
      case 'probe.run':
        await this.probe();
        return null;
      case 'sim.scenario': {
        const a = p as CommandPayload<'sim.scenario'>;
        this.settings.simSpeed = a.speed;
        const cwd = join(this.cfg.dataDir, 'scratch', 'sim');
        mkdirSync(cwd, { recursive: true });
        return { id: runScenario(a.scenario, { agents: this.agents, runs: this.runs, missions: this.missions, cwd }) };
      }
      case 'device.pair.start':
        return this.relay.startPairing();
      case 'device.pair.resolve': {
        const a = p as CommandPayload<'device.pair.resolve'>;
        return this.relay.resolvePairing(a.requestId, a.decision, a.caps);
      }
      case 'device.revoke':
        await this.relay.revoke((p as { deviceId: string }).deviceId);
        return null;
      case 'relay.configure': {
        const a = p as CommandPayload<'relay.configure'>;
        await this.relay.configure({ enabled: a.enabled, kind: a.kind, url: a.url, ...(a.anonKey ? { anonKey: a.anonKey } : {}), ...(a.port !== undefined ? { port: a.port } : {}) });
        return this.relay.config;
      }
      case 'snapshot.get':
        return this.snapshot();
      case 'blob.get':
        return this.blobs.getText((p as { sha256: string }).sha256);
    }
    void deviceId;
    return null;
  }

  workspaces(): Workspace[] {
    return (this.db.prepare('select id, name, path, test_command from workspaces order by created_at').all() as { id: string; name: string; path: string; test_command: string | null }[]).map((r) => ({
      id: r.id,
      name: r.name,
      path: r.path,
      testCommand: r.test_command,
    }));
  }

  private workspace(id: string): Workspace {
    const w = this.workspaces().find((x) => x.id === id);
    if (!w) throw new NullError('NOT_FOUND', 'Workspace not found.');
    return w;
  }

  snapshot(): {
    state: NullState;
    workspaces: Workspace[];
    settings: Settings;
    models: ReturnType<ModelRegistry['list']>;
    relay: { config: RelayConfig; identity: RelayBridge['identity']; hosting: RelayBridge['hosting']; addresses: LocalAddress[] };
  } {
    return {
      state: this.bus.getState(),
      workspaces: this.workspaces(),
      settings: this.settings,
      models: this.models.list(),
      relay: { config: this.relay.config, identity: this.relay.identity, hosting: this.relay.hosting, addresses: localAddresses() },
    };
  }

  onEvents(fn: (events: NullEvent[]) => void): () => void {
    return this.bus.subscribe(fn);
  }

  private loadSettings(): Partial<Settings> {
    const rows = this.db.prepare('select key, value from settings').all() as { key: string; value: string }[];
    const out: Record<string, unknown> = {};
    for (const r of rows) out[r.key] = JSON.parse(r.value);
    return out as Partial<Settings>;
  }

  private heartbeat(): void {
    const now = Date.now();
    const cpu = process.cpuUsage(this.cpuPrev);
    const pct = ((cpu.user + cpu.system) / 1000 / Math.max(1, now - this.cpuPrevAt)) * 100;
    this.cpuPrev = process.cpuUsage();
    this.cpuPrevAt = now;
    this.bus.emit('core.heartbeat', {
      uptimeSec: Math.round((now - this.startedAt) / 1000),
      liveRuns: this.runs.liveCount(),
      queued: this.runs.queuedCount(),
      cpuPct: Math.round(pct * 10) / 10,
      rssMb: Math.round(process.memoryUsage().rss / 1048576),
    });
  }

  /**
   * Plan windows (master prompt §17.5), modelled the way the plans count:
   * Claude opens a window at the first message and resets it 5 hours later; Null estimates it from its own
   * usage and takes the reset time Claude Code reports. Antigravity reports its real 5-hour and weekly
   * limits through `agy usage`, which wins over any estimate.
   */
  /** Last `agy usage` reading: Antigravity's own 5-hour and weekly limits. */
  private agy: { at: number; data: AgyUsage | null; busy: boolean } = { at: 0, data: null, busy: false };

  private refreshAgyUsage(): void {
    const bin = this.caps.get('antigravity')?.binary;
    if (!bin || this.agy.busy || Date.now() - this.agy.at < 120_000) return;
    this.agy.busy = true;
    void readAgyUsage(bin)
      .then((data) => {
        this.agy = { at: Date.now(), data, busy: false };
        this.quota();
      })
      .catch(() => {
        this.agy = { at: Date.now(), data: null, busy: false };
      });
  }

  private quota(): void {
    const now = Date.now();
    this.refreshAgyUsage();
    for (const p of PLAN_PROVIDERS) {
      const plan = PROVIDER_META[p].plan;
      if (!plan) continue;
      const hours = this.settings.quotaWindowHours[p] ?? plan.hours;
      let start: number | null = null;
      let end: number | null = null;
      const reportedByCli = p === 'antigravity' ? this.agy.data : null;
      if (reportedByCli?.fiveHour) {
        // agy reports the real window: when it resets and how much is left.
        end = Date.parse(reportedByCli.fiveHour.resetsAt);
        start = end - hours * 3600_000;
        if (end <= now) start = end = null;
      } else {
        const rows = this.db
          .prepare('select minute from usage_buckets where provider = ? and minute >= ? group by minute order by minute')
          .all(p, new Date(now - 24 * 3600_000).toISOString().slice(0, 16)) as { minute: string }[];
        for (const r of rows) {
          const t = Date.parse(`${r.minute}:00Z`);
          if (start === null || t >= start + hours * 3600_000) start = t;
        }
        if (start !== null && now < start + hours * 3600_000) end = start + hours * 3600_000;
        else start = null;
        // The CLI's own reset time wins over the estimate.
        const reported = this.runs.planResets.get(p);
        const at = reported ? Date.parse(reported.resetsAt) : 0;
        if (at > now) {
          end = at;
          start = at - hours * 3600_000;
        }
      }
      const used =
        start === null
          ? 0
          : (
              this.db
                .prepare('select coalesce(sum(input + output + cache_read + cache_write), 0) as t from usage_buckets where provider = ? and minute >= ?')
                .get(p, new Date(start).toISOString().slice(0, 16)) as { t: number }
            ).t;
      const limited = Object.values(this.bus.getState().runs).find((r) => r.provider === p && r.rateLimitedUntil && new Date(r.rateLimitedUntil) > new Date());
      this.bus.emit('quota.window', {
        provider: p,
        // No window open yet: both ends are "now", and the next run starts one.
        windowStart: new Date(start ?? now).toISOString(),
        windowEnd: new Date(end ?? now).toISOString(),
        tokensUsed: used,
        limit: this.settings.quotaLimits[p] ?? null,
        estimated: !reportedByCli,
        rateLimitedUntil: limited?.rateLimitedUntil ?? null,
        ...(reportedByCli ? { remainingPct: reportedByCli.fiveHour?.remainingPct ?? null, weekly: reportedByCli.weekly } : {}),
      });
    }
  }

  async stop(reason = 'shutdown'): Promise<void> {
    for (const t of this.timers) clearInterval(t);
    await this.relay.stop();
    this.bus.emit('core.stopping', { reason });
    await this.runs.stopAll(reason);
    this.bus.close();
    await this.ipc.close();
    this.db.close();
  }
}

export const defaultDataDir = (): string =>
  process.env.NULL_DATA_DIR ||
  (platform() === 'darwin'
    ? join(homedir(), 'Library', 'Application Support', 'Null')
    : platform() === 'win32'
      ? join(process.env.APPDATA ?? homedir(), 'Null')
      : join(process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'), 'null'));
