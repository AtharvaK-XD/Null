import { useState } from 'react';
import { COLORS } from '@null/protocol';
import type { MissionView } from '@null/state';
import { bridge } from '../bridge';
import { Button, Empty, Field, Input, Panel, Select, Textarea, cx, run, useNull, useNullShallow } from '../ui';

const STATE_COLOR: Record<string, string> = {
  planning: COLORS.xenon,
  awaiting_plan_approval: COLORS.sodium,
  running: COLORS.claude,
  merging: COLORS.gemini,
  testing: COLORS.gemini,
  completed: COLORS.green,
  failed: COLORS.red,
  cancelled: COLORS.textSecondary,
};

/** Missions: goal → plan → approve → DAG of tasks with reviews → merge → report. */
export function Missions({ onSelectRun }: { onSelectRun: (id: string) => void }) {
  const ids = useNullShallow((s) => s.missionOrder.slice().reverse());
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  if (creating) return <NewMission onDone={(id) => { setCreating(false); if (id) setOpen(id); }} />;
  if (open) return <MissionDetail id={open} onBack={() => setOpen(null)} onSelectRun={onSelectRun} />;

  return (
    <Panel className="h-full" title="Missions" right={<Button tone="primary" onClick={() => setCreating(true)}>New mission</Button>}>
      {ids.length === 0 && <Empty>No missions yet. A mission plans a goal into tasks, runs them in parallel worktrees, reviews each with the other provider and merges the result into a local branch.</Empty>}
      {ids.map((id) => (
        <MissionRow key={id} id={id} onOpen={() => setOpen(id)} />
      ))}
    </Panel>
  );
}

function MissionRow({ id, onOpen }: { id: string; onOpen: () => void }) {
  const m = useNull((s) => s.missions[id]);
  if (!m) return null;
  const tasks = Object.values(m.tasks);
  const done = tasks.filter((t) => t.state === 'completed').length;
  return (
    <button onClick={onOpen} className="block w-full border-b border-white/[0.04] px-4 py-3 text-left hover:bg-white/[0.04]">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-[13px] text-ink">{m.goal}</span>
        <span className="shrink-0 font-mono text-[10px] tracking-[0.12em] uppercase" style={{ color: STATE_COLOR[m.state] }}>
          {m.state.replaceAll('_', ' ')}
        </span>
      </div>
      <div className="mt-1 font-mono text-[10.5px] text-ink-3">
        {tasks.length ? `${done}/${tasks.length} tasks` : 'planning…'} · {m.createdAt.slice(0, 16).replace('T', ' ')}
      </div>
    </button>
  );
}

function NewMission({ onDone }: { onDone: (id: string | null) => void }) {
  const workspaces = bridge.snapshot?.workspaces ?? [];
  const agents = useNullShallow((s) => Object.values(s.agents).filter((a) => a.outputContract.kind === 'json' || a.slug.includes('architect')));
  const [goal, setGoal] = useState('');
  const [workspaceId, setWorkspaceId] = useState(workspaces[0]?.id ?? '');
  const [planner, setPlanner] = useState('');
  const [concurrency, setConcurrency] = useState(4);
  const [autoApprove, setAutoApprove] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const start = async () => {
    const r = await run<{ missionId: string }>(
      bridge.command('mission.start', {
        goal,
        workspaceId: workspaceId || null,
        concurrency,
        autoApprovePlan: autoApprove,
        ...(planner ? { plannerAgentId: planner } : {}),
      }),
      setErr,
    );
    if (r) onDone(r.missionId);
  };

  return (
    <Panel className="h-full" title="New mission" right={<Button tone="ghost" onClick={() => onDone(null)}>✕</Button>}>
      <div className="space-y-3 p-4">
        <Field label="Goal">
          <Textarea rows={5} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Add rate limiting to the public API and cover it with tests." />
        </Field>
        <Field label="Workspace" hint="Missions need a git repository to create worktrees in.">
          <Select value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
            <option value="">— none —</option>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} · {w.path}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Planner">
            <Select value={planner} onChange={(e) => setPlanner(e.target.value)}>
              <option value="">Default (Architect)</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Parallel tasks">
            <Input type="number" min={1} max={12} value={concurrency} onChange={(e) => setConcurrency(Number(e.target.value))} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-[12px] text-ink-2">
          <input type="checkbox" checked={autoApprove} onChange={(e) => setAutoApprove(e.target.checked)} /> Start tasks without waiting for me to approve the plan
        </label>
        {err && <div className="font-mono text-[11px] text-bad">{err}</div>}
        <Button tone="primary" disabled={!goal.trim()} onClick={() => void start()}>
          Plan mission
        </Button>
      </div>
    </Panel>
  );
}

function MissionDetail({ id, onBack, onSelectRun }: { id: string; onBack: () => void; onSelectRun: (id: string) => void }) {
  const m = useNull((s) => s.missions[id]) as MissionView | undefined;
  if (!m) return null;
  return (
    <Panel
      className="h-full"
      title={<span className="truncate">Mission · {m.id.slice(0, 8)}</span>}
      right={
        <div className="flex gap-1">
          {!['completed', 'failed', 'cancelled'].includes(m.state) && (
            <Button tone="danger" onClick={() => void bridge.command('mission.cancel', { missionId: id })}>
              Cancel
            </Button>
          )}
          <Button tone="ghost" onClick={onBack}>
            ←
          </Button>
        </div>
      }
    >
      <div className="space-y-4 p-4">
        <div className="text-[14px] text-ink">{m.goal}</div>
        <div className="font-mono text-[11px] tracking-[0.12em] uppercase" style={{ color: STATE_COLOR[m.state] }}>
          {m.state.replaceAll('_', ' ')}
        </div>
        {m.plan && <div className="text-[12px] leading-relaxed text-ink-2">{m.plan.summary}</div>}
        {m.state === 'awaiting_plan_approval' && (
          <Button tone="primary" onClick={() => void bridge.command('mission.plan.approve', { missionId: id })}>
            Approve plan
          </Button>
        )}
        <div className="space-y-2">
          {(m.plan?.tasks ?? []).map((t) => {
            const st = m.tasks[t.id];
            const rv = m.reviews[t.id];
            return (
              <div key={t.id} className="rounded-lg border border-white/[0.06] bg-black/30 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] text-ink">
                    <span className="font-mono text-ink-3">{t.id}</span> {t.title}
                  </span>
                  <span className={cx('font-mono text-[10px] tracking-[0.1em] uppercase', st?.state === 'completed' ? 'text-ok' : st?.state === 'failed' ? 'text-bad' : 'text-ink-2')}>
                    {st?.state ?? 'pending'}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[10.5px] text-ink-3">
                  @{t.agent}
                  {t.dependsOn.length > 0 && ` · after ${t.dependsOn.join(', ')}`}
                  {rv && ` · review: ${rv.verdict}${rv.issues ? ` (${rv.issues} issues)` : ''}`}
                </div>
                {st?.runId && (
                  <button className="mt-1 font-mono text-[10.5px] text-xenon hover:underline" onClick={() => onSelectRun(st.runId as string)}>
                    open run →
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {m.tests && (
          <div className={cx('font-mono text-[11px]', m.tests.passed ? 'text-ok' : 'text-bad')}>
            Tests {m.tests.passed ? 'passed' : 'failed'}: {m.tests.summary}
          </div>
        )}
        {m.report && <pre className="rounded-md bg-black/40 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-ink-2 select-text">{m.report}</pre>}
      </div>
    </Panel>
  );
}
