import type { ContentBlock, MissionPlan } from '@null/protocol';
import { sleep } from '../../util';
import { emptyCapabilities, type Emit, type ProviderAdapter, type ProviderCapabilities, type RunHandle, type RunResult, type StartRunInput } from '../types';

/**
 * Deterministic simulator (master prompt §11.5). Produces realistic event streams so the
 * whole product can be built and demoed without spending tokens. Always labelled SIM.
 */

export function seededRng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS =
  'the module exports a typed handler that validates input with zod then streams results to the client while the store keeps a normalized cache of every entity and the renderer subscribes to transient updates so frames never stall even when the agent writes large diffs across many files in the worktree'.split(
    ' ',
  );
const FILES = ['src/auth/login.tsx', 'src/lib/api.ts', 'src/store/session.ts', 'src/components/Form.tsx', 'tests/auth.test.ts', 'README.md', 'src/server/routes.ts'];

type Role = 'planner' | 'reviewer' | 'judge' | 'worker';

function detectRole(input: StartRunInput): Role {
  const contract = input.prompt.parts.find((p) => p.tag === 'output.contract')?.text ?? '';
  if (contract.includes('"tasks"')) return 'planner';
  if (contract.includes('"verdict"')) return 'reviewer';
  if (contract.includes('"winner"')) return 'judge';
  return 'worker';
}

export class SimAdapter implements ProviderAdapter {
  readonly id = 'sim' as const;
  constructor(private readonly speed: () => number = () => 1) {}

  async probe(): Promise<ProviderCapabilities> {
    return {
      ...emptyCapabilities(['Simulated provider — never counted as real usage.']),
      installed: true,
      version: 'sim-1',
      binary: null,
      headless: true,
      streaming: true,
      multiTurnStdin: true,
      nativeSubagents: false,
      mcp: true,
      permissionPromptTool: true,
      reportsUsage: true,
      reportsCost: false,
      partialMessages: true,
      appendSystemPrompt: true,
      models: [
        { id: 'sim-large', contextWindow: 200_000 },
        { id: 'sim-small', contextWindow: 64_000 },
      ],
      authState: 'ok',
    };
  }

  async start(input: StartRunInput, emit: Emit): Promise<RunHandle> {
    const rng = seededRng(input.runId);
    const tags = new Set(input.agent.tags);
    const inbox: string[] = [];
    const ctl = new AbortController();
    input.signal.addEventListener('abort', () => ctl.abort(input.signal.reason), { once: true });
    const wait = (ms: number): Promise<void> => sleep(ms / Math.max(0.1, this.speed()), ctl.signal);
    const window = input.model === 'sim-small' ? 64_000 : 200_000;
    let context = 2_000 + Math.floor(input.prompt.system.length / 3.8) + Math.floor(input.prompt.user.length / 3.8);
    let msg = 0;
    let turns = 0;

    const say = async (text: string): Promise<void> => {
      const id = `sim_${input.runId.slice(0, 8)}_${++msg}`;
      const words = text.split(' ');
      for (let i = 0; i < words.length; i += 3) {
        emit({ kind: 'text.delta', messageId: id, text: `${words.slice(i, i + 3).join(' ')} `, parentToolUseId: null });
        await wait(40 + rng() * 70);
      }
      const out = Math.ceil(text.length / 3.8);
      const cacheRead = Math.floor(context * 0.6);
      emit({
        kind: 'message.final',
        messageId: id,
        blocks: [{ type: 'text', text }],
        usage: { inputTokens: context - cacheRead, outputTokens: out, cacheReadTokens: cacheRead, cacheWriteTokens: Math.floor(out * 0.5) },
        parentToolUseId: null,
      });
      context += out + 40;
      turns++;
    };

    const tool = async (name: string, toolInput: Record<string, unknown>, result: string, needsApproval: boolean): Promise<boolean> => {
      const id = `simtool_${input.runId.slice(0, 6)}_${++msg}`;
      const blocks: ContentBlock[] = [{ type: 'tool_use', id, name, input: toolInput }];
      const usageOut = 30 + Math.floor(rng() * 60);
      emit({ kind: 'message.final', messageId: `sim_tu_${msg}`, blocks, usage: { inputTokens: Math.floor(context * 0.4), outputTokens: usageOut, cacheReadTokens: Math.floor(context * 0.6), cacheWriteTokens: 0 }, parentToolUseId: null });
      emit({ kind: 'tool.call', toolUseId: id, name, input: toolInput, parentToolUseId: null });
      if (needsApproval) {
        const d = await input.bridge.approve(name, toolInput, id);
        if (d.behavior === 'deny') {
          emit({ kind: 'tool.result', toolUseId: id, isError: true, content: `Denied: ${d.message}`, parentToolUseId: null });
          return false;
        }
      }
      await wait(300 + rng() * 900);
      emit({ kind: 'tool.result', toolUseId: id, isError: false, content: result, parentToolUseId: null });
      context += Math.ceil(result.length / 3.8) + usageOut;
      return true;
    };

    const sentence = (n: number): string => Array.from({ length: n }, () => WORDS[Math.floor(rng() * WORDS.length)]).join(' ');

    const script = async (): Promise<RunResult> => {
      await wait(400 + rng() * 600);
      emit({ kind: 'init', sessionId: `sim-${input.runId.slice(0, 8)}`, model: input.model, tools: ['Read', 'Grep', 'Edit', 'Bash', 'mcp__null__delegate'], mcpServers: [{ name: 'null', status: 'connected' }], permissionMode: input.agent.permissions.mode });
      const role = detectRole(input);

      if (role === 'planner') {
        await say(`Reading the repository and the goal. ${sentence(14)}.`);
        await tool('Glob', { pattern: '**/*.{ts,tsx}' }, FILES.join('\n'), false);
        const plan = simPlan(input, rng);
        const text = JSON.stringify(plan);
        await say(text);
        return { ok: true, subtype: 'success', text, exitCode: 0 };
      }
      if (role === 'reviewer') {
        await tool('Read', { file_path: FILES[0] }, sentence(40), false);
        const changes = rng() < 0.25;
        const verdict = {
          verdict: changes ? 'changes' : 'approve',
          issues: changes ? [{ severity: 'major', file: FILES[Math.floor(rng() * FILES.length)], message: 'Missing input validation on the submit handler.' }] : [],
        };
        const text = JSON.stringify(verdict);
        await say(text);
        return { ok: true, subtype: 'success', text, exitCode: 0 };
      }
      if (role === 'judge') {
        const text = JSON.stringify({ winner: 0, rationale: sentence(20), scores: [{ member: 0, correctness: 8, completeness: 7, clarity: 9 }] });
        await say(text);
        return { ok: true, subtype: 'success', text, exitCode: 0 };
      }

      // Worker
      const steps = tags.has('sim:long') ? 14 : 4 + Math.floor(rng() * 4);
      await say(`I'll start by understanding the code. ${sentence(18)}.`);
      for (let s = 0; s < steps; s++) {
        while (inbox.length) {
          const m = inbox.shift() as string;
          emit({ kind: 'user.message', text: m });
          await say(`Understood — ${sentence(12)}.`);
        }
        input.bridge.reportProgress({ message: `step ${s + 1}/${steps}`, percent: Math.round(((s + 1) / steps) * 100) });
        const r = rng();
        const file = FILES[Math.floor(rng() * FILES.length)] as string;
        if (tags.has('sim:rate-limit') && s === 1) {
          const resetAt = new Date(Date.now() + 20_000 / this.speed()).toISOString();
          emit({ kind: 'rate_limit', resetAt, message: `Usage limit reached (simulated). Resets at ${resetAt}` });
          await wait(20_000);
        }
        if (tags.has('sim:error') && s === 2) {
          emit({ kind: 'stderr', line: 'Error: simulated crash (sim:error tag)' });
          return { ok: false, subtype: 'crashed', text: null, exitCode: 1 };
        }
        if ((tags.has('sim:delegate') || input.roster.length) && s === 1 && input.roster.length && input.agent.subagents.maxFanout > 0) {
          const fan = Math.min(input.agent.subagents.maxFanout, tags.has('sim:storm') ? 4 : 1 + Math.floor(rng() * 2));
          await say(`Delegating ${fan} sub-task${fan > 1 ? 's' : ''} to specialists.`);
          const results = await Promise.all(
            Array.from({ length: fan }, (_, k) => {
              const target = input.roster[k % input.roster.length];
              return target
                ? input.bridge.delegate({ agent: target.slug, task: `Sub-task ${k + 1}: ${sentence(8)}` })
                : Promise.resolve(null);
            }),
          );
          const summary = results.map((x) => x?.summary ?? x?.status ?? 'none').join('; ');
          context += Math.ceil(summary.length / 3.8);
          await say(`Sub-agents reported back: ${summary.slice(0, 160)}`);
          continue;
        }
        if (tags.has('sim:long')) context += 9_000 + Math.floor(rng() * 6_000);
        if (r < 0.35) await tool('Read', { file_path: file }, sentence(60), false);
        else if (r < 0.55) await tool('Grep', { pattern: 'handler', path: 'src' }, `${file}:42: export function handler()`, false);
        else if (r < 0.8 || tags.has('sim:approvals')) {
          await tool('Edit', { file_path: file, old_string: 'const a = 1', new_string: 'const a = 2' }, 'Edited 1 location', input.agent.permissions.mode === 'ask');
        } else await tool('Bash', { command: 'pnpm test --run' }, '✓ 42 tests passed', true);
        if (rng() < 0.5) await say(sentence(10 + Math.floor(rng() * 20)) + '.');
        if (context > window * 0.95) {
          emit({ kind: 'stderr', line: 'Context window nearly full (simulated compaction).' });
          context = Math.floor(window * 0.3);
        }
      }
      const final = `Done. ${sentence(24)}. Changed ${1 + Math.floor(rng() * 4)} files; tests pass.`;
      await say(final);
      return { ok: true, subtype: 'success', text: final, exitCode: 0 };
    };

    const done = script()
      .then((r) => {
        emit({ kind: 'result', ok: r.ok, subtype: r.subtype, numTurns: turns, durationMs: null, costUsd: null, usage: null, text: r.text });
        return r;
      })
      .catch((e: unknown) => ({ ok: false, subtype: ctl.signal.aborted ? 'cancelled' : 'crashed', text: e instanceof Error ? e.message : String(e), exitCode: null }));

    return {
      pid: null,
      argvRedacted: ['sim', `--model=${input.model}`, `--speed=${this.speed()}`],
      sendUserMessage: async (t) => {
        inbox.push(t);
      },
      interrupt: async () => ctl.abort('interrupted'),
      kill: async () => ctl.abort('killed'),
      done,
    };
  }
}

/** Plan built from the roster the planner was offered (slugs in the prompt). */
function simPlan(input: StartRunInput, rng: () => number): MissionPlan {
  const slugs = input.roster.map((r) => r.slug);
  const pick = (pref: string[]): string => pref.find((p) => slugs.includes(p)) ?? slugs[Math.floor(rng() * slugs.length)] ?? 'sim-worker';
  const builder = pick(['builder', 'sim-worker']);
  const scout = pick(['scout', 'sim-worker']);
  const tester = pick(['tester', 'builder', 'sim-worker']);
  const scribe = pick(['scribe', 'sim-worker']);
  return {
    summary: 'Survey the codebase, implement the change in two parallel lanes, add tests, then document.',
    tasks: [
      { id: 'T1', title: 'Survey affected modules', agent: scout, instructions: 'Map the modules involved and list risks.', dependsOn: [], worktree: 'readonly', acceptance: ['List of files to change'], review: false },
      { id: 'T2', title: 'Implement core change', agent: builder, instructions: 'Implement the main change.', dependsOn: ['T1'], worktree: 'new', acceptance: ['Builds', 'Feature works'], review: true },
      { id: 'T3', title: 'Implement UI wiring', agent: builder, instructions: 'Wire the UI to the new API.', dependsOn: ['T1'], worktree: 'new', acceptance: ['UI calls API'], review: true },
      { id: 'T4', title: 'Tests', agent: tester, instructions: 'Add tests for the change.', dependsOn: ['T2', 'T3'], worktree: 'new', acceptance: ['Tests pass'], review: true },
      { id: 'T5', title: 'Docs', agent: scribe, instructions: 'Update docs and changelog.', dependsOn: ['T4'], worktree: 'new', acceptance: ['Docs updated'], review: false },
    ],
  };
}
