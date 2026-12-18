import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { execa } from 'execa';
import {
  fmtTokens,
  MissionPlanSchema,
  NullError,
  toErrorInfo,
  topoOrder,
  validatePlanGraph,
  type AgentDefinition,
  type MissionPlan,
  type MissionTask,
} from '@null/protocol';
import type { EventBus } from '../bus/event-bus';
import type { AgentRegistry } from '../agents/definitions';
import { extractJson, PLAN_CONTRACT, REVIEW_CONTRACT } from '../agents/prompt-assembly';
import type { RunManager, RunOutcome } from '../runs/run-manager';
import { Worktrees } from '../git/worktrees';
import { preview, uuid } from '../util';

export interface MissionArgs {
  goal: string;
  workspace: { path: string; testCommand: string | null } | null;
  plannerAgentId?: string;
  autoApprovePlan: boolean;
  concurrency: number;
  budgetTokens?: number;
  simulate?: boolean;
}

interface TaskResult {
  outcome: RunOutcome;
  branch: string | null;
  path: string;
}

const ReviewSchema = {
  parse(v: unknown): { verdict: 'approve' | 'changes'; issues: { severity: 'blocker' | 'major' | 'minor'; file: string; message: string }[] } {
    const o = v as { verdict?: unknown; issues?: unknown };
    if (o?.verdict !== 'approve' && o?.verdict !== 'changes') throw new Error('verdict must be approve|changes');
    const issues = Array.isArray(o.issues) ? o.issues : [];
    return {
      verdict: o.verdict,
      issues: issues.map((i: { severity?: string; file?: string; message?: string }) => ({
        severity: i.severity === 'blocker' || i.severity === 'major' ? i.severity : 'minor',
        file: String(i.file ?? '?'),
        message: String(i.message ?? ''),
      })),
    };
  },
};

/** Mission orchestration (master prompt §18.2). */
export class Missions {
  private approvals = new Map<string, (plan: MissionPlan) => void>();
  private cancelled = new Set<string>();

  constructor(
    private readonly bus: EventBus,
    private readonly agents: AgentRegistry,
    private readonly runs: RunManager,
    private readonly scratchDir: string,
  ) {}

  start(args: MissionArgs): string {
    const missionId = uuid();
    void this.execute(missionId, args).catch((e: unknown) => {
      this.bus.emit('mission.failed', { error: toErrorInfo(e) }, { missionId });
    });
    return missionId;
  }

  approvePlan(missionId: string, plan?: MissionPlan): void {
    const r = this.approvals.get(missionId);
    if (!r) throw new NullError('NOT_FOUND', 'No plan is waiting for approval for this mission.');
    const cur = this.bus.getState().missions[missionId]?.plan;
    const final = plan ?? cur;
    if (!final) throw new NullError('NOT_FOUND', 'Plan missing.');
    this.approvals.delete(missionId);
    r(final);
  }

  cancel(missionId: string): void {
    this.cancelled.add(missionId);
    const s = this.bus.getState();
    for (const r of Object.values(s.runs))
      if (r.missionId === missionId && !['completed', 'failed', 'cancelled'].includes(r.state)) void this.runs.cancel(r.id, 'mission cancelled').catch(() => undefined);
    const pending = this.approvals.get(missionId);
    if (pending) this.approvals.delete(missionId);
    this.bus.emit('mission.cancelled', { reason: 'cancelled by user' }, { missionId });
  }

  private check(missionId: string): void {
    if (this.cancelled.has(missionId)) throw new NullError('INVALID_COMMAND', 'mission cancelled');
  }

  private async execute(missionId: string, a: MissionArgs): Promise<void> {
    const planner = (a.plannerAgentId ? this.agents.get(a.plannerAgentId) : null) ?? this.agents.bySlug('architect') ?? this.agents.list()[0];
    if (!planner) throw new NullError('NOT_FOUND', 'No planner agent available.');
    const ctx = { missionId };
    const repoPath = a.workspace?.path ?? join(this.scratchDir, missionId.slice(0, 8));
    mkdirSync(repoPath, { recursive: true });
    this.bus.emit('mission.created', { goal: a.goal, workspace: repoPath, plannerSlug: planner.slug }, ctx);

    const wt = new Worktrees(repoPath);
    const git = a.workspace ? await wt.isRepo() : false;

    // 1–3. plan + validate (+ one repair turn)
    const all = this.agents.list();
    const slugs = new Set(all.map((x) => x.slug));
    let plan: MissionPlan | null = null;
    let feedback = '';
    for (let attempt = 0; attempt < 2 && !plan; attempt++) {
      const { runId, done } = this.runs.start({
        agent: planner,
        task: `Goal: ${a.goal}${feedback ? `\n\nYour previous plan was invalid:\n${feedback}\nReturn a corrected plan.` : ''}`,
        context: await repoSummary(repoPath, git),
        contract: PLAN_CONTRACT,
        cwd: repoPath,
        kind: 'planner',
        title: attempt ? 'Re-plan (repair)' : 'Plan mission',
        missionId,
        ...(a.simulate ? { simulate: true } : {}),
      });
      this.bus.emit('mission.planning', { plannerRunId: runId }, ctx);
      const out = await done;
      this.check(missionId);
      if (out.status !== 'completed' || !out.text) throw new NullError('CRASHED', `Planner ${out.status}: ${out.error?.message ?? 'no output'}`);
      try {
        const parsed = MissionPlanSchema.parse(extractJson(out.text));
        const issues = validatePlanGraph(parsed, slugs);
        if (issues.length) throw new Error(issues.map((i) => `${i.path}: ${i.message}`).join('\n'));
        plan = parsed;
      } catch (e) {
        feedback = e instanceof Error ? e.message : String(e);
      }
    }
    if (!plan) throw new NullError('PARSE_ERROR', 'Planner did not produce a valid plan after one repair attempt.', { detail: feedback });
    this.bus.emit('mission.plan_ready', { plan }, ctx);

    // 4. approval
    if (!a.autoApprovePlan) plan = await new Promise<MissionPlan>((resolve) => this.approvals.set(missionId, resolve));
    this.check(missionId);
    this.bus.emit('mission.plan_approved', { byDevice: a.autoApprovePlan ? 'auto' : 'user' }, ctx);

    // 5–6. execute DAG with reviews
    const missionWt = git ? await wt.missionBranch(missionId) : null;
    const base = git ? await wt.head() : '';
    const results = new Map<string, TaskResult>();
    const order = topoOrder(plan);
    const byId = new Map(plan.tasks.map((t) => [t.id, t]));
    const running = new Map<string, Promise<void>>();
    const failed = new Set<string>();
    let totalTokens = 0;

    const runTask = async (task: MissionTask): Promise<void> => {
      const agent = this.agents.bySlug(task.agent);
      if (!agent) throw new NullError('NOT_FOUND', `agent ${task.agent} missing`);
      let cwd = repoPath;
      let branch: string | null = null;
      if (git && task.worktree === 'new') ({ path: cwd, branch } = await wt.taskWorktree(missionId, task.id, missionWt?.branch ?? base));
      else if (task.worktree.startsWith('inherit:')) {
        const prev = results.get(task.worktree.slice(8));
        if (prev) ({ path: cwd, branch } = prev);
      } else if (missionWt) cwd = missionWt.path;
      const context = task.dependsOn
        .map((d) => {
          const r = results.get(d);
          const t = byId.get(d);
          return r ? `Output of ${d} (${t?.title}):\n${preview(r.outcome.text ?? '(no output)', 4000)}` : '';
        })
        .filter(Boolean)
        .join('\n\n');
      let issuesNote = '';
      for (let attempt = 0; attempt < 2; attempt++) {
        this.bus.emit('mission.task.state', { taskId: task.id, state: 'running', runId: null }, ctx);
        const { runId, done } = this.runs.start({
          agent,
          task: `${task.instructions}\n\nAcceptance criteria:\n${task.acceptance.map((x) => `- ${x}`).join('\n')}${issuesNote}`,
          ...(context ? { context } : {}),
          cwd,
          kind: 'task',
          title: `${task.id} ${task.title}`,
          missionId,
          taskId: task.id,
          ...(a.budgetTokens ? { tokenBudget: Math.max(1, a.budgetTokens - totalTokens) } : {}),
          ...(a.simulate ? { simulate: true } : {}),
        });
        this.bus.emit('mission.task.state', { taskId: task.id, state: 'running', runId }, ctx);
        const outcome = await done;
        totalTokens += outcome.usageTokens;
        this.check(missionId);
        if (outcome.status !== 'completed') {
          this.bus.emit('mission.task.state', { taskId: task.id, state: 'failed', runId }, ctx);
          failed.add(task.id);
          results.set(task.id, { outcome, branch, path: cwd });
          return;
        }
        if (git && branch) await wt.commitAll(cwd, `null ${task.id}: ${task.title}`);
        results.set(task.id, { outcome, branch, path: cwd });
        if (!task.review) break;

        // cross-model review
        this.bus.emit('mission.task.state', { taskId: task.id, state: 'review', runId }, ctx);
        const reviewer = pickReviewer(agent, this.agents);
        if (!reviewer) break;
        const diff = git && branch ? await wt.diff(cwd, missionWt?.branch ?? base) : `(no git diff available)\nAgent report:\n${outcome.text ?? ''}`;
        const rv = this.runs.start({
          agent: reviewer,
          task: `Review the change for task ${task.id} "${task.title}".\nAcceptance criteria:\n${task.acceptance.map((x) => `- ${x}`).join('\n')}`,
          context: `Diff:\n${preview(diff, 60_000)}`,
          contract: REVIEW_CONTRACT,
          cwd,
          kind: 'review',
          title: `Review ${task.id}`,
          missionId,
          taskId: task.id,
          ...(a.simulate ? { simulate: true } : {}),
        });
        const rOut = await rv.done;
        totalTokens += rOut.usageTokens;
        let verdict: ReturnType<typeof ReviewSchema.parse> = { verdict: 'approve', issues: [] };
        try {
          if (rOut.text) verdict = ReviewSchema.parse(extractJson(rOut.text));
        } catch {
          verdict = { verdict: 'approve', issues: [{ severity: 'minor', file: '-', message: 'Reviewer output was not valid JSON; treated as approve.' }] };
        }
        this.bus.emit('mission.review.result', { taskId: task.id, verdict: verdict.verdict, issues: verdict.issues }, ctx);
        const blocking = verdict.issues.filter((i) => i.severity !== 'minor');
        if (verdict.verdict === 'approve' || blocking.length === 0) break;
        if (attempt === 1) {
          this.bus.emit('mission.task.state', { taskId: task.id, state: 'needs_human', runId }, ctx);
          return;
        }
        this.bus.emit('mission.task.state', { taskId: task.id, state: 'changes', runId }, ctx);
        issuesNote = `\n\nA reviewer requested changes. Fix these issues:\n${blocking.map((i) => `- [${i.severity}] ${i.file}: ${i.message}`).join('\n')}`;
      }
      this.bus.emit('mission.task.state', { taskId: task.id, state: 'done', runId: results.get(task.id)?.outcome.runId ?? null }, ctx);
    };

    // Scheduler: start ready tasks up to concurrency.
    const pending = new Set(order);
    while (pending.size || running.size) {
      this.check(missionId);
      for (const id of [...pending]) {
        if (running.size >= a.concurrency) break;
        const t = byId.get(id) as MissionTask;
        if (t.dependsOn.some((d) => failed.has(d))) {
          pending.delete(id);
          failed.add(id);
          this.bus.emit('mission.task.state', { taskId: id, state: 'failed', runId: null }, ctx);
          continue;
        }
        if (t.dependsOn.every((d) => results.has(d) && !running.has(d))) {
          pending.delete(id);
          this.bus.emit('mission.task.state', { taskId: id, state: 'ready', runId: null }, ctx);
          const p = runTask(t)
            .catch((e: unknown) => {
              failed.add(id);
              this.bus.emit('mission.task.state', { taskId: id, state: 'failed', runId: null }, ctx);
              this.bus.emit('run.stderr', { line: `task ${id}: ${e instanceof Error ? e.message : String(e)}` }, ctx);
            })
            .finally(() => running.delete(id));
          running.set(id, p);
        }
      }
      if (running.size) await Promise.race(running.values());
      else if (pending.size) break; // nothing runnable (blocked by failures)
    }

    // 7. merge
    let mergeNote = 'No git workspace: nothing to merge.';
    if (git && missionWt) {
      this.bus.emit('mission.merge.state', { state: 'merging' }, ctx);
      const conflicts: string[] = [];
      for (const id of order) {
        const r = results.get(id);
        if (!r?.branch || failed.has(id) || r.branch === missionWt.branch) continue;
        const c = await wt.merge(missionWt.path, r.branch);
        if (c.length) {
          conflicts.push(`${id}: ${c.join(', ')}`);
          await wt.abortMerge(missionWt.path);
        }
      }
      this.bus.emit('mission.merge.state', conflicts.length ? { state: 'conflict', detail: conflicts.join('; ') } : { state: 'merged' }, ctx);
      mergeNote = conflicts.length ? `Conflicts (not merged): ${conflicts.join('; ')}` : `Merged into \`${missionWt.branch}\` (not pushed).`;
    }

    // 8. tests
    let tests: { passed: boolean; summary: string } = { passed: false, summary: 'Not run: no test command configured for this workspace.' };
    let testsRan = false;
    if (a.workspace?.testCommand && missionWt) {
      const r = await execa(a.workspace.testCommand, { shell: true, cwd: missionWt.path, reject: false, all: true, timeout: 15 * 60_000 });
      const out = String(r.all ?? '');
      testsRan = true;
      tests = { passed: r.exitCode === 0, summary: `${a.workspace.testCommand} → exit ${r.exitCode}\n${out.split('\n').slice(-15).join('\n')}` };
    }
    this.bus.emit('mission.tests.result', tests, ctx);

    // 9. report (assembled by Null from recorded facts; no model invents it)
    const s = this.bus.getState();
    const lines = [
      `# Mission report`,
      ``,
      `**Goal:** ${a.goal}`,
      ``,
      `**Plan:** ${plan.summary}`,
      ``,
      `| Task | Agent | State | Review | Tokens |`,
      `|---|---|---|---|---|`,
      ...order.map((id) => {
        const t = byId.get(id) as MissionTask;
        const r = results.get(id);
        const rv = s.missions[missionId]?.reviews[id];
        return `| ${id} ${t.title} | ${t.agent} | ${s.missions[missionId]?.tasks[id]?.state ?? '?'} | ${rv ? `${rv.verdict} (${rv.issues})` : '—'} | ${fmtTokens(r?.outcome.usageTokens ?? 0)} |`;
      }),
      ``,
      `**Merge:** ${mergeNote}`,
      ``,
      `**Tests:** ${!testsRan ? 'not run' : tests.passed ? 'passed' : 'failed'} — ${tests.summary.split('\n')[0]}`,
      ``,
      `**Total tokens:** ${fmtTokens(totalTokens)}`,
      ``,
      `Null never pushes or opens pull requests automatically.`,
    ];
    this.bus.emit('mission.report_ready', { markdown: lines.join('\n') }, ctx);
    if (failed.size) this.bus.emit('mission.failed', { error: new NullError('CRASHED', `${failed.size} task(s) failed: ${[...failed].join(', ')}`).toInfo() }, ctx);
    else this.bus.emit('mission.completed', {}, ctx);
  }
}

/** Opposite-provider reviewer: Gemini reviews Claude, Claude reviews Gemini (configurable later). */
function pickReviewer(author: AgentDefinition, agents: AgentRegistry): AgentDefinition | null {
  if (author.provider === 'sim') return agents.bySlug('reviewer') ?? agents.bySlug('critic');
  return author.provider === 'antigravity' || author.provider === 'gemini-cli' ? (agents.bySlug('critic') ?? agents.bySlug('reviewer')) : (agents.bySlug('reviewer') ?? agents.bySlug('critic'));
}

async function repoSummary(path: string, git: boolean): Promise<string> {
  if (!git) return `Working directory: ${path} (not a git repository).`;
  const files = await execa('git', ['ls-files'], { cwd: path, reject: false });
  const list = String(files.stdout ?? '').split('\n').filter(Boolean);
  return `Repository: ${path}\nFiles (${list.length}${list.length > 400 ? ', first 400' : ''}):\n${list.slice(0, 400).join('\n')}`;
}
