import { execa } from 'execa';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { NullEvent } from '@null/protocol';
import { NullCore } from '../src/core';

const cores: NullCore[] = [];
const mk = async (over: Partial<ConstructorParameters<typeof NullCore>[0]> = {}): Promise<NullCore> => {
  const c = new NullCore({ dataDir: mkdtempSync(join(tmpdir(), 'null-core-')), version: 'test', simSpeed: 20, forceSim: true, ...over });
  await c.start();
  cores.push(c);
  return c;
};
afterAll(async () => {
  for (const c of cores) await c.stop().catch(() => undefined);
});

const autoApprove = (core: NullCore): void => {
  core.onEvents((evs: NullEvent[]) => {
    for (const e of evs) if (e.type === 'approval.requested') void core.command('approval.resolve', { approvalId: e.payload.approvalId, decision: 'allow' });
  });
};

const until = async (fn: () => boolean, ms = 30_000, what = 'condition'): Promise<void> => {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};

describe('core (simulated)', () => {
  it('seeds templates and probes providers', async () => {
    const core = await mk();
    const s = core.bus.getState();
    expect(Object.values(s.agents).map((a) => a.slug)).toEqual(expect.arrayContaining(['architect', 'builder', 'scout', 'reviewer']));
    expect(s.providers.sim?.installed).toBe(true);
  });

  it('runs a direct agent to completion with usage and ledger accounting', async () => {
    const core = await mk();
    autoApprove(core);
    const res = await core.command('run.start', { agentId: 'builder', workspaceId: null, prompt: 'do a thing' });
    expect(res.ok).toBe(true);
    const runId = (res.data as { runId: string }).runId;
    await until(() => core.bus.getState().runs[runId]?.state === 'completed');
    const r = core.bus.getState().runs[runId]!;
    expect(r.provider).toBe('sim');
    expect(r.usage.outputTokens).toBeGreaterThan(0);
    expect(r.init?.promptParts.map((p) => p.tag)).toEqual(expect.arrayContaining(['null.preamble', 'null.policy', 'agent.system', 'task.spec']));
    const s = core.bus.getState();
    const sum = Object.values(s.runs).reduce((a, x) => a + x.usage.inputTokens + x.usage.outputTokens + x.usage.cacheReadTokens + x.usage.cacheWriteTokens, 0);
    expect(s.ledger.totalTokens).toBe(sum);
    expect(s.ledger.realTokens).toBe(0);
  });

  it('denies on approval timeout and cancels cleanly', async () => {
    const core = await mk();
    await core.command('settings.update', { key: 'approvalTimeoutSec', value: 1 });
    const res = await core.command('sim.scenario', { scenario: 'approval-heavy', speed: 20 });
    expect(res.ok).toBe(true);
    await until(() => Object.values(core.bus.getState().approvals).some((a) => a.state === 'expired'), 15_000, 'an approval to expire');
    const terminal = ['completed', 'failed', 'cancelled'];
    const live = Object.values(core.bus.getState().runs).find((r) => !terminal.includes(r.state));
    if (live) {
      // The run may finish on its own between reading state and cancelling it;
      // then cancel answers NOT_FOUND and the run must already be terminal.
      const res = await core.command('run.cancel', { runId: live.id });
      if (res.ok) await until(() => core.bus.getState().runs[live.id]?.state === 'cancelled', 10_000, 'the run to be cancelled');
      else {
        expect(res.error?.code).toBe('NOT_FOUND');
        await until(() => terminal.includes(core.bus.getState().runs[live.id]?.state ?? ''), 10_000, 'the run to end');
      }
    }
  }, 30_000);

  it('delegates to sub-agents with parent/child links', async () => {
    const core = await mk();
    autoApprove(core);
    await core.command('sim.scenario', { scenario: 'subagent-storm', speed: 20 });
    await until(() => Object.values(core.bus.getState().runs).some((r) => r.depth === 1 && r.state === 'completed'));
    const s = core.bus.getState();
    const lead = Object.values(s.runs).find((r) => r.agentName === 'Storm Lead')!;
    expect(lead.children.length).toBeGreaterThan(0);
    expect(s.runs[lead.children[0]!]?.parentRunId).toBe(lead.id);
  });

  it('enforces token budgets on the subtree', async () => {
    const core = await mk();
    autoApprove(core);
    const draft = { ...core.agents.bySlug('builder')!, limits: { maxTurns: 60, timeoutSec: 600, maxTokens: 2000, inheritToSubagents: true } };
    const { id: _id, version: _v, createdAt: _c, updatedAt: _u, ...rest } = draft;
    const saved = await core.command('agent.upsert', { agentId: draft.id, draft: rest });
    expect(saved.ok).toBe(true);
    const res = await core.command('run.start', { agentId: 'builder', workspaceId: null, prompt: 'go' });
    const runId = (res.data as { runId: string }).runId;
    await until(() => ['failed', 'cancelled', 'completed'].includes(core.bus.getState().runs[runId]?.state ?? ''));
    expect(core.bus.getState().runs[runId]?.error?.code).toBe('BUDGET_EXCEEDED');
  });

  it('runs a mission in a real git workspace: worktrees, reviews, merge, tests, report', async () => {
    const core = await mk();
    autoApprove(core);
    const repo = mkdtempSync(join(tmpdir(), 'null-repo-'));
    await execa('git', ['init', '-q', '-b', 'main'], { cwd: repo });
    writeFileSync(join(repo, 'README.md'), '# demo\n');
    await execa('git', ['add', '.'], { cwd: repo });
    await execa('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init'], { cwd: repo });
    const ws = await core.command('workspace.add', { path: repo });
    const wsId = (ws.data as { id: string }).id;
    core.db.prepare("update workspaces set test_command = 'git status --short' where id = ?").run(wsId);
    const m = await core.command('mission.start', { workspaceId: wsId, goal: 'demo goal', autoApprovePlan: false, concurrency: 3 });
    const missionId = (m.data as { missionId: string }).missionId;
    await until(() => core.bus.getState().missions[missionId]?.state === 'awaiting_plan_approval');
    expect((await core.command('mission.plan.approve', { missionId })).ok).toBe(true);
    await until(() => ['completed', 'failed'].includes(core.bus.getState().missions[missionId]?.state ?? ''), 60_000);
    const mission = core.bus.getState().missions[missionId]!;
    expect(mission.state).toBe('completed');
    expect(mission.tests?.passed).toBe(true);
    expect(mission.report).toContain('Merged into');
    const branches = await execa('git', ['branch', '--list', 'null/*'], { cwd: repo });
    expect(String(branches.stdout)).toContain('null/mission/');
  }, 90_000);

  it('rejects invalid commands', async () => {
    const core = await mk();
    const r = await core.command('run.start', { agentId: 'nope', workspaceId: null, prompt: '' });
    expect(r.ok).toBe(false);
    const r2 = await core.command('approval.resolve', { approvalId: 'missing', decision: 'allow' });
    expect(r2.error?.code).toBe('ALREADY_RESOLVED');
  });

  it('IPC rejects wrong run tokens', async () => {
    const core = await mk();
    const path = (core as unknown as { ipc: { path: string } }).ipc.path;
    const reply = await new Promise<string>((resolve) => {
      const s = connect(path, () => s.write(`${JSON.stringify({ id: 1, runId: 'r', token: 'a'.repeat(64), method: 'tool', params: {} })}\n`));
      s.on('data', (d) => {
        resolve(d.toString());
        s.destroy();
      });
    });
    expect(reply).toContain('unauthorized');
  });

  it('survives restart: state is rebuilt from the event log and live runs are marked interrupted', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'null-restart-'));
    const a = new NullCore({ dataDir, version: 't', forceSim: true, simSpeed: 0.2 });
    await a.start();
    const res = await a.command('run.start', { agentId: 'builder', workspaceId: null, prompt: 'x' });
    const runId = (res.data as { runId: string }).runId;
    await until(() => a.bus.getState().runs[runId]?.state !== 'queued');
    a.bus.close();
    (a as unknown as { timers: NodeJS.Timeout[] }).timers.forEach(clearInterval);
    await (a as unknown as { ipc: { close(): Promise<void> } }).ipc.close();
    a.db.close();
    const b = await mk({ dataDir });
    expect(b.bus.getState().runs[runId]?.state).toBe('failed');
    expect(b.bus.getState().runs[runId]?.error?.code).toBe('CORE_CRASHED');
  });
});
