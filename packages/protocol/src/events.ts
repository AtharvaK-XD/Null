import { z } from 'zod';
import { AgentDefinitionSchema, MissionPlanSchema, ProviderIdSchema } from './agent';
import { NullErrorSchema } from './errors';
import { RUN_STATES } from './status';

export const PROTOCOL_VERSION = 1;

export const RunStateSchema = z.enum(RUN_STATES);

export const UsageSchema = z.object({
  inputTokens: z.number().nonnegative(),
  outputTokens: z.number().nonnegative(),
  cacheReadTokens: z.number().nonnegative(),
  cacheWriteTokens: z.number().nonnegative(),
  thinkingTokens: z.number().nonnegative().optional(),
  toolTokens: z.number().nonnegative().optional(),
  model: z.string().optional(),
});
export type Usage = z.infer<typeof UsageSchema>;

export const emptyUsage = (): Usage => ({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });

export const ContentBlockSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('thinking'), text: z.string() }),
  z.object({ type: z.literal('tool_use'), id: z.string(), name: z.string(), input: z.unknown() }),
]);
export type ContentBlock = z.infer<typeof ContentBlockSchema>;

export const PromptPartSchema = z.object({
  tag: z.string(), // null.preamble | null.policy | null.roster | agent.system | task.spec | task.context | output.contract | continuation
  source: z.string(),
  text: z.string(),
  bytes: z.number().int(),
  approxTokens: z.number().int(),
  channel: z.enum(['system', 'user']),
});
export type PromptPart = z.infer<typeof PromptPartSchema>;

const id = z.string();
const nullableId = z.string().nullable();

/** Payload schema per event type (master prompt §15.2). */
export const EVENT_PAYLOADS = {
  // core & health
  'core.started': z.object({ coreId: id, version: z.string(), platform: z.string(), startedAt: z.string() }),
  'core.stopping': z.object({ reason: z.string() }),
  'core.heartbeat': z.object({
    uptimeSec: z.number(),
    liveRuns: z.number(),
    queued: z.number(),
    cpuPct: z.number(),
    rssMb: z.number(),
  }),
  'provider.probed': z.object({
    provider: ProviderIdSchema,
    installed: z.boolean(),
    version: z.string().nullable(),
    headless: z.boolean(),
    authState: z.enum(['ok', 'required', 'unknown']),
    capabilities: z.record(z.string(), z.boolean()),
    models: z.array(z.string()),
    notes: z.array(z.string()),
  }),
  'settings.changed': z.object({ key: z.string(), value: z.unknown() }),
  'device.paired': z.object({
    deviceId: id,
    name: z.string(),
    platform: z.string(),
    caps: z.array(z.string()).default(['observe', 'operate', 'approve']),
    fingerprint: z.string().default(''),
  }),
  'device.pair.pending': z.object({
    requestId: z.string(),
    name: z.string(),
    platform: z.string(),
    sas: z.string(),
    fingerprint: z.string(),
    expiresAt: z.string(),
  }),
  'device.pair.resolved': z.object({ requestId: z.string(), decision: z.enum(['approved', 'rejected', 'expired']) }),
  'device.revoked': z.object({ deviceId: id }),
  'device.presence': z.object({ deviceId: id, online: z.boolean() }),
  'relay.status': z.object({ state: z.enum(['disabled', 'connecting', 'online', 'offline']), detail: z.string().optional() }),

  // agents
  'agent.created': z.object({ definition: AgentDefinitionSchema }),
  'agent.updated': z.object({ definition: AgentDefinitionSchema }),
  'agent.deleted': z.object({ agentId: id }),

  // runs
  'run.queued': z.object({
    agentId: id,
    agentVersion: z.number(),
    agentName: z.string(),
    provider: ProviderIdSchema,
    model: z.string(),
    title: z.string(),
    depth: z.number().int(),
    kind: z.enum(['direct', 'task', 'delegation', 'native', 'council', 'planner', 'review', 'station']),
    taskId: nullableId,
  }),
  'run.starting': z.object({ argvRedacted: z.array(z.string()), cwd: z.string() }),
  'run.init': z.object({
    sessionId: z.string().nullable(),
    model: z.string().nullable(),
    tools: z.array(z.string()),
    mcpServers: z.array(z.object({ name: z.string(), status: z.string() })),
    permissionMode: z.string().nullable(),
    cliVersion: z.string().nullable(),
    contextWindow: z.number().nullable(),
    promptParts: z.array(PromptPartSchema),
  }),
  'run.state': z.object({ state: RunStateSchema, reason: z.string().optional() }),
  'run.text.delta': z.object({ messageId: z.string(), text: z.string() }),
  'run.thinking.delta': z.object({ messageId: z.string(), text: z.string() }),
  'run.message': z.object({ messageId: z.string(), role: z.enum(['assistant', 'user']), blocks: z.array(ContentBlockSchema) }),
  'run.tool.call': z.object({ toolUseId: z.string(), name: z.string(), input: z.unknown() }),
  'run.tool.result': z.object({ toolUseId: z.string(), isError: z.boolean(), preview: z.string(), durationMs: z.number().nullable() }),
  'run.progress': z.object({ message: z.string(), percent: z.number().min(0).max(100).optional(), step: z.string().optional() }),
  'run.usage': z.object({ delta: UsageSchema, cumulative: UsageSchema, costUsd: z.number().nullable(), costBasis: z.enum(['reported', 'estimated', 'none']) }),
  'run.context': z.object({ used: z.number(), window: z.number().nullable() }),
  'run.throughput': z.object({ tps: z.number(), ttftMs: z.number().nullable() }),
  'run.rate_limited': z.object({ resetAt: z.string().nullable(), message: z.string() }),
  'run.delegation.requested': z.object({ targetSlug: z.string(), task: z.string() }),
  'run.delegation.completed': z.object({ childRunId: id, status: z.string() }),
  'run.budget_warning': z.object({ usedTokens: z.number(), limit: z.number() }),
  'run.budget_exceeded': z.object({ usedTokens: z.number(), limit: z.number() }),
  'run.stderr': z.object({ line: z.string() }),
  'run.raw': z.object({ line: z.string() }),
  'run.parse_error': z.object({ line: z.string(), error: z.string() }),
  'run.files_changed': z.object({ files: z.array(z.object({ path: z.string(), added: z.number(), removed: z.number() })) }),
  'run.completed': z.object({ text: z.string().nullable(), numTurns: z.number().nullable(), durationMs: z.number().nullable() }),
  'run.failed': z.object({ error: NullErrorSchema }),
  'run.cancelled': z.object({ reason: z.string() }),

  // mcp & approvals
  'mcp.call': z.object({ callId: id, tool: z.string(), input: z.unknown() }),
  'mcp.result': z.object({ callId: id, ok: z.boolean(), preview: z.string() }),
  'approval.requested': z.object({
    approvalId: id,
    tool: z.string(),
    preview: z.string(),
    risk: z.enum(['low', 'medium', 'high']),
    reason: z.string(),
    agentName: z.string(),
    expiresAt: z.string(),
  }),
  'approval.resolved': z.object({
    approvalId: id,
    decision: z.enum(['allow', 'deny']),
    byDevice: z.string(),
    edited: z.boolean(),
    latencyMs: z.number(),
  }),
  'approval.expired': z.object({ approvalId: id }),

  // missions
  'mission.created': z.object({ goal: z.string(), workspace: z.string(), plannerSlug: z.string() }),
  'mission.planning': z.object({ plannerRunId: id }),
  'mission.plan_ready': z.object({ plan: MissionPlanSchema }),
  'mission.plan_approved': z.object({ byDevice: z.string() }),
  'mission.task.state': z.object({
    taskId: z.string(),
    state: z.enum(['pending', 'ready', 'running', 'review', 'changes', 'done', 'failed', 'needs_human']),
    runId: nullableId,
  }),
  'mission.review.result': z.object({
    taskId: z.string(),
    verdict: z.enum(['approve', 'changes']),
    issues: z.array(z.object({ severity: z.enum(['blocker', 'major', 'minor']), file: z.string(), message: z.string() })),
  }),
  'mission.merge.state': z.object({ state: z.enum(['merging', 'conflict', 'merged']), detail: z.string().optional() }),
  'mission.tests.result': z.object({ passed: z.boolean(), summary: z.string() }),
  'mission.report_ready': z.object({ markdown: z.string() }),
  'mission.completed': z.object({}),
  'mission.failed': z.object({ error: NullErrorSchema }),
  'mission.cancelled': z.object({ reason: z.string() }),

  // memory, stations, quota
  'memory.put': z.object({ key: z.string(), preview: z.string() }),
  'station.opened': z.object({ path: z.string() }),
  'station.files_changed': z.object({ files: z.array(z.object({ path: z.string(), added: z.number(), removed: z.number() })) }),
  'station.closed': z.object({}),
  'quota.window': z.object({
    provider: ProviderIdSchema,
    windowStart: z.string(),
    windowEnd: z.string(),
    tokensUsed: z.number(),
    limit: z.number().nullable(),
    estimated: z.boolean(),
    rateLimitedUntil: z.string().nullable(),
    /** Reported by the CLI itself (Antigravity: `agy usage`); absent when Null only estimates. */
    remainingPct: z.number().nullable().optional(),
    weekly: z.object({ remainingPct: z.number(), resetsAt: z.string() }).nullable().optional(),
  }),
} as const;

export type EventType = keyof typeof EVENT_PAYLOADS;
export const EVENT_TYPES = Object.keys(EVENT_PAYLOADS) as EventType[];
export type EventPayload<T extends EventType> = z.infer<(typeof EVENT_PAYLOADS)[T]>;

export interface EventEnvelopeBase<T extends EventType = EventType> {
  v: 1;
  seq: number;
  coreId: string;
  ts: string;
  type: T;
  missionId: string | null;
  runId: string | null;
  parentRunId: string | null;
  payload: EventPayload<T>;
  blobRefs: string[];
}

/** Discriminated union over every event type. */
export type NullEvent = { [K in EventType]: EventEnvelopeBase<K> }[EventType];

export const EventEnvelopeSchema = z.object({
  v: z.literal(1),
  seq: z.number().int().nonnegative(),
  coreId: z.string(),
  ts: z.string(),
  type: z.enum(EVENT_TYPES as [EventType, ...EventType[]]),
  missionId: z.string().nullable(),
  runId: z.string().nullable(),
  parentRunId: z.string().nullable(),
  payload: z.unknown(),
  blobRefs: z.array(z.string()).default([]),
});

/** Validate an untrusted event (relay, IPC). Throws on invalid. */
export function parseEvent(raw: unknown): NullEvent {
  const env = EventEnvelopeSchema.parse(raw);
  const payload = EVENT_PAYLOADS[env.type].parse(env.payload);
  return { ...env, payload } as NullEvent;
}

export const isEvent = <T extends EventType>(e: NullEvent, t: T): e is Extract<NullEvent, { type: T }> => e.type === t;
