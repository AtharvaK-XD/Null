import { z } from 'zod';

export const ProviderIdSchema = z.enum(['claude-code', 'gemini-cli', 'antigravity', 'anthropic-api', 'gemini-api', 'sim']);

export const NULL_TOOLS = [
  'delegate',
  'delegate_async',
  'await',
  'report_progress',
  'memory_get',
  'memory_put',
  'memory_list',
  'request_approval',
  'shell',
  'write_file',
  'edit_file',
  'ask_human',
] as const;

export const DEFAULT_COMMAND_DENY = [
  'rm\\s+-rf\\s+/',
  'curl[^|]*\\|\\s*(sh|bash)',
  'git\\s+push',
  'npm\\s+publish',
];

/** Master prompt §12.1 */
export const AgentDefinitionSchema = z.object({
  id: z.string().uuid(),
  version: z.number().int().positive(),
  name: z.string().min(1).max(48),
  slug: z.string().regex(/^[a-z0-9-]{2,40}$/),
  description: z.string().max(500),
  provider: ProviderIdSchema,
  model: z.string().min(1),
  fallback: z
    .object({
      agentId: z.string().uuid(),
      on: z.array(z.enum(['rate_limited', 'auth_required', 'crashed'])),
    })
    .optional(),
  systemPrompt: z.string().max(40_000),
  outputContract: z
    .object({
      kind: z.enum(['free', 'json']),
      jsonSchema: z.record(z.string(), z.unknown()).optional(),
    })
    .default({ kind: 'free' }),
  tools: z
    .object({
      allow: z.array(z.string()).default([]),
      deny: z.array(z.string()).default([]),
      nullTools: z.array(z.enum(NULL_TOOLS)).default(['report_progress', 'memory_get', 'memory_put', 'memory_list']),
    })
    .default({ allow: [], deny: [], nullTools: ['report_progress', 'memory_get', 'memory_put', 'memory_list'] }),
  permissions: z
    .object({
      mode: z.enum(['ask', 'auto_edit', 'read_only', 'plan']).default('ask'),
      unsafe: z.boolean().default(false),
      pathScope: z.enum(['worktree', 'workspace', 'readonly']).default('worktree'),
      commandAllow: z.array(z.string()).default([]),
      commandDeny: z.array(z.string()).default(DEFAULT_COMMAND_DENY),
      networkNote: z.string().optional(),
    })
    .default({ mode: 'ask', unsafe: false, pathScope: 'worktree', commandAllow: [], commandDeny: DEFAULT_COMMAND_DENY }),
  limits: z
    .object({
      maxTurns: z.number().int().min(1).max(500).default(60),
      timeoutSec: z.number().int().min(30).max(86_400).default(3_600),
      maxTokens: z.number().int().positive().optional(),
      maxCostUsd: z.number().positive().optional(),
      inheritToSubagents: z.boolean().default(true),
    })
    .default({ maxTurns: 60, timeoutSec: 3600, inheritToSubagents: true }),
  subagents: z
    .object({
      roster: z.array(z.string().uuid()).default([]),
      allowInline: z.boolean().default(false),
      mode: z.enum(['native', 'null', 'both']).default('both'),
      maxDepth: z.number().int().min(0).max(5).default(2),
      maxFanout: z.number().int().min(0).max(12).default(4),
    })
    .default({ roster: [], allowInline: false, mode: 'both', maxDepth: 2, maxFanout: 4 }),
  mcpServers: z
    .array(
      z.object({
        name: z.string(),
        command: z.string(),
        args: z.array(z.string()).default([]),
        envRefs: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  appearance: z
    .object({
      shell: z.enum(['anodized-black', 'raw-aluminium', 'titanium', 'ceramic-white']).default('anodized-black'),
      accentOverride: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      glyph: z.string().max(2).optional(),
      rackSlot: z.number().int().min(0).max(47).optional(),
    })
    .default({ shell: 'anodized-black' }),
  tags: z.array(z.string()).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type AgentDefinition = z.infer<typeof AgentDefinitionSchema>;
export type AgentDefinitionInput = z.input<typeof AgentDefinitionSchema>;

/** Draft used by the Forge before ids/timestamps exist. */
export const AgentDraftSchema = AgentDefinitionSchema.omit({ id: true, version: true, createdAt: true, updatedAt: true });
export type AgentDraft = z.infer<typeof AgentDraftSchema>;

export const slugify = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .padEnd(2, 'x');

/** Master prompt §18.2 */
export const MissionPlanSchema = z.object({
  summary: z.string().max(2000),
  tasks: z
    .array(
      z.object({
        id: z.string().regex(/^T\d{1,3}$/),
        title: z.string().max(120),
        agent: z.string(),
        instructions: z.string().max(8000),
        dependsOn: z.array(z.string()).default([]),
        worktree: z.union([z.enum(['new', 'readonly']), z.string().regex(/^inherit:T\d{1,3}$/)]),
        acceptance: z.array(z.string()).min(1).max(10),
        review: z.boolean().default(true),
        estimatedTokens: z.number().int().positive().optional(),
      }),
    )
    .min(1)
    .max(24),
});
export type MissionPlan = z.infer<typeof MissionPlanSchema>;
export type MissionTask = MissionPlan['tasks'][number];

export interface PlanValidationIssue {
  path: string;
  message: string;
}

/** Structural validation beyond the schema: slugs, deps, cycles, inherit targets. */
export function validatePlanGraph(plan: MissionPlan, knownSlugs: ReadonlySet<string>): PlanValidationIssue[] {
  const issues: PlanValidationIssue[] = [];
  const ids = new Set<string>();
  for (const t of plan.tasks) {
    if (ids.has(t.id)) issues.push({ path: `tasks.${t.id}`, message: `duplicate task id ${t.id}` });
    ids.add(t.id);
  }
  for (const t of plan.tasks) {
    if (!knownSlugs.has(t.agent)) issues.push({ path: `tasks.${t.id}.agent`, message: `unknown agent "${t.agent}"` });
    for (const d of t.dependsOn) {
      if (!ids.has(d)) issues.push({ path: `tasks.${t.id}.dependsOn`, message: `unknown dependency ${d}` });
      if (d === t.id) issues.push({ path: `tasks.${t.id}.dependsOn`, message: 'task depends on itself' });
    }
    if (t.worktree.startsWith('inherit:')) {
      const target = t.worktree.slice('inherit:'.length);
      if (!t.dependsOn.includes(target))
        issues.push({ path: `tasks.${t.id}.worktree`, message: `inherit target ${target} must be a dependency` });
    }
  }
  // Kahn's algorithm for cycles
  const indeg = new Map<string, number>();
  const out = new Map<string, string[]>();
  for (const t of plan.tasks) {
    indeg.set(t.id, 0);
    out.set(t.id, []);
  }
  for (const t of plan.tasks)
    for (const d of t.dependsOn) {
      if (!ids.has(d)) continue;
      indeg.set(t.id, (indeg.get(t.id) ?? 0) + 1);
      out.get(d)?.push(t.id);
    }
  const queue = [...indeg.entries()].filter(([, v]) => v === 0).map(([k]) => k);
  let seen = 0;
  while (queue.length) {
    const n = queue.shift() as string;
    seen++;
    for (const m of out.get(n) ?? []) {
      const v = (indeg.get(m) ?? 0) - 1;
      indeg.set(m, v);
      if (v === 0) queue.push(m);
    }
  }
  if (seen !== plan.tasks.length) issues.push({ path: 'tasks', message: 'dependency cycle detected' });
  return issues;
}

/** Topological order (assumes validatePlanGraph passed). */
export function topoOrder(plan: MissionPlan): string[] {
  const done = new Set<string>();
  const order: string[] = [];
  const byId = new Map(plan.tasks.map((t) => [t.id, t]));
  const visit = (id: string): void => {
    if (done.has(id)) return;
    done.add(id);
    for (const d of byId.get(id)?.dependsOn ?? []) visit(d);
    order.push(id);
  };
  for (const t of plan.tasks) visit(t.id);
  return order;
}
