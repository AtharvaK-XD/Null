import { z } from 'zod';
import { AgentDraftSchema, MissionPlanSchema } from './agent';

export const CAPABILITIES = ['observe', 'operate', 'approve', 'configure', 'admin'] as const;
export type Capability = (typeof CAPABILITIES)[number];

/** Payload schemas + required capability per command (master prompt §16.2). */
export const COMMANDS = {
  'run.start': {
    cap: 'operate',
    schema: z.object({
      agentId: z.string(),
      workspaceId: z.string().nullable(),
      prompt: z.string().min(1).max(100_000),
      modelOverride: z.string().optional(),
      worktree: z.enum(['new', 'shared', 'readonly']).default('shared'),
    }),
  },
  'run.message': { cap: 'operate', schema: z.object({ runId: z.string(), text: z.string().min(1) }) },
  'run.interrupt': { cap: 'operate', schema: z.object({ runId: z.string() }) },
  'run.cancel': { cap: 'operate', schema: z.object({ runId: z.string() }) },
  'mission.start': {
    cap: 'operate',
    schema: z.object({
      workspaceId: z.string().nullable(),
      goal: z.string().min(1),
      plannerAgentId: z.string().optional(),
      autoApprovePlan: z.boolean().default(false),
      concurrency: z.number().int().min(1).max(12).default(4),
      budgetTokens: z.number().int().positive().optional(),
    }),
  },
  'mission.plan.approve': { cap: 'operate', schema: z.object({ missionId: z.string(), plan: MissionPlanSchema.optional() }) },
  'mission.cancel': { cap: 'operate', schema: z.object({ missionId: z.string() }) },
  'approval.resolve': {
    cap: 'approve',
    schema: z.object({
      approvalId: z.string(),
      decision: z.enum(['allow', 'deny']),
      editedInput: z.unknown().optional(),
      remember: z.enum(['once', 'run', 'agent']).default('once'),
      biometric: z.boolean().default(false),
    }),
  },
  'agent.upsert': { cap: 'configure', schema: z.object({ agentId: z.string().optional(), draft: AgentDraftSchema }) },
  'agent.delete': { cap: 'configure', schema: z.object({ agentId: z.string() }) },
  'workspace.add': { cap: 'configure', schema: z.object({ path: z.string(), name: z.string().optional() }) },
  'settings.update': { cap: 'configure', schema: z.object({ key: z.string(), value: z.unknown() }) },
  'probe.run': { cap: 'configure', schema: z.object({}) },
  'sim.scenario': {
    cap: 'operate',
    schema: z.object({ scenario: z.string(), speed: z.number().min(0.1).max(50).default(1) }),
  },
  'device.pair.start': { cap: 'configure', schema: z.object({}) },
  'device.pair.resolve': {
    cap: 'configure',
    schema: z.object({
      requestId: z.string(),
      decision: z.enum(['approve', 'reject']),
      caps: z.array(z.enum(['observe', 'operate', 'approve'])).default(['observe', 'operate', 'approve']),
    }),
  },
  'device.revoke': { cap: 'configure', schema: z.object({ deviceId: z.string() }) },
  'relay.configure': {
    cap: 'admin',
    schema: z.object({
      enabled: z.boolean(),
      kind: z.enum(['null-relay', 'supabase', 'built-in']).default('null-relay'),
      url: z.string().max(500).default(''),
      /** built-in only: the port this desktop listens on (url is the address phones use). */
      port: z.number().int().min(0).max(65535).optional(),
      anonKey: z.string().max(2000).optional(),
    }),
  },
  'snapshot.get': { cap: 'observe', schema: z.object({ sinceSeq: z.number().int().optional() }) },
  'blob.get': { cap: 'observe', schema: z.object({ sha256: z.string().regex(/^[a-f0-9]{64}$/) }) },
} as const satisfies Record<string, { cap: Capability; schema: z.ZodType }>;

export type CommandType = keyof typeof COMMANDS;
export type CommandPayload<T extends CommandType> = z.infer<(typeof COMMANDS)[T]['schema']>;
export type CommandPayloadInput<T extends CommandType> = z.input<(typeof COMMANDS)[T]['schema']>;

export interface CommandEnvelope<T extends CommandType = CommandType> {
  v: 1;
  id: string;
  deviceId: string;
  ts: string;
  type: T;
  payload: CommandPayload<T>;
  sig: string;
}

export const CommandEnvelopeSchema = z.object({
  v: z.literal(1),
  id: z.string().uuid(),
  deviceId: z.string(),
  ts: z.string(),
  type: z.enum(Object.keys(COMMANDS) as [CommandType, ...CommandType[]]),
  payload: z.unknown(),
  sig: z.string(),
});

export function parseCommand(raw: unknown): CommandEnvelope {
  const env = CommandEnvelopeSchema.parse(raw);
  const payload = COMMANDS[env.type].schema.parse(env.payload);
  return { ...env, payload } as CommandEnvelope;
}

export interface CommandResult {
  id: string;
  ok: boolean;
  data?: unknown;
  error?: { code: string; message: string };
}

/** Canonical JSON (sorted keys) for signing. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

export const signingBytes = (env: Omit<CommandEnvelope, 'sig'>): string =>
  canonicalJson({ v: env.v, id: env.id, deviceId: env.deviceId, ts: env.ts, type: env.type, payload: env.payload });
