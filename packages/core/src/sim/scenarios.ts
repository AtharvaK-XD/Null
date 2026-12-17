import { DEFAULT_COMMAND_DENY, type AgentDefinition, type AgentDraft } from '@null/protocol';
import type { AgentRegistry } from '../agents/definitions';
import type { RunManager } from '../runs/run-manager';
import type { Missions } from '../orchestration/mission';

/** Simulator scenarios (master prompt §11.5). All runs are simulated and labelled SIM. */
export const SCENARIOS = ['single-coder', 'mission-6', 'subagent-storm', 'approval-heavy', 'rate-limit', 'long-context', 'error-cascade', 'full-house'] as const;
export type Scenario = (typeof SCENARIOS)[number];

const simDraft = (name: string, slug: string, tags: string[], over: Partial<AgentDraft> = {}): AgentDraft => ({
  name,
  slug,
  description: `Simulator agent for the ${slug} scenario.`,
  provider: 'sim',
  model: 'sim-large',
  systemPrompt: 'Simulated agent.',
  outputContract: { kind: 'free' },
  tools: { allow: ['@read'], deny: [], nullTools: ['report_progress', 'memory_get', 'memory_put', 'memory_list', 'delegate'] },
  permissions: { mode: 'ask', unsafe: false, pathScope: 'worktree', commandAllow: [], commandDeny: DEFAULT_COMMAND_DENY },
  limits: { maxTurns: 60, timeoutSec: 3600, inheritToSubagents: true },
  subagents: { roster: [], allowInline: false, mode: 'both', maxDepth: 2, maxFanout: 4 },
  mcpServers: [],
  appearance: { shell: 'raw-aluminium', glyph: '∅' },
  tags: ['sim', ...tags],
  ...over,
});

function ensure(agents: AgentRegistry, draft: AgentDraft): AgentDefinition {
  return agents.bySlug(draft.slug) ?? agents.upsert(draft);
}

export function runScenario(name: string, deps: { agents: AgentRegistry; runs: RunManager; missions: Missions; cwd: string }): string {
  const { agents, runs, missions, cwd } = deps;
  const builder = agents.bySlug('builder') ?? ensure(agents, simDraft('Sim Builder', 'sim-builder', []));
  const go = (agent: AgentDefinition, task: string) => runs.start({ agent, task, cwd, kind: 'direct', simulate: true }).runId;
  switch (name as Scenario) {
    case 'single-coder':
      return go(builder, 'Add input validation to the login form and cover it with tests.');
    case 'mission-6':
      return missions.start({ goal: 'Add passwordless login with magic links', workspace: null, autoApprovePlan: true, concurrency: 3, simulate: true });
    case 'subagent-storm': {
      const roster = ['scout', 'builder', 'tester', 'scribe'].map((s) => agents.bySlug(s)?.id).filter((x): x is string => !!x);
      const lead = ensure(agents, simDraft('Storm Lead', 'sim-storm-lead', ['sim:storm', 'sim:delegate'], { subagents: { roster, allowInline: false, mode: 'null', maxDepth: 3, maxFanout: 4 } }));
      return go(lead, 'Refactor the data layer across every package.');
    }
    case 'approval-heavy': {
      const a = ensure(agents, simDraft('Sim Approver', 'sim-approver', ['sim:approvals']));
      return go(a, 'Edit many files (every edit needs approval).');
    }
    case 'rate-limit': {
      const a = ensure(agents, simDraft('Sim Limited', 'sim-limited', ['sim:rate-limit']));
      return go(a, 'Long job that hits a usage limit.');
    }
    case 'long-context': {
      const a = ensure(agents, simDraft('Sim Reader', 'sim-reader', ['sim:long'], { model: 'sim-small' }));
      return go(a, 'Read the entire monorepo.');
    }
    case 'error-cascade': {
      const a = ensure(agents, simDraft('Sim Crasher', 'sim-crasher', ['sim:error']));
      return go(a, 'This run crashes on step 3.');
    }
    case 'full-house': {
      const ids = [
        go(builder, 'Implement the settings screen.'),
        runScenario('subagent-storm', deps),
        runScenario('approval-heavy', deps),
        runScenario('long-context', deps),
        runScenario('rate-limit', deps),
      ];
      return ids[0] as string;
    }
    default:
      throw new Error(`unknown scenario ${name}`);
  }
}
