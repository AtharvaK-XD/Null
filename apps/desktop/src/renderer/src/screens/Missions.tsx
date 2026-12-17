import { useState } from 'react';
import { COLORS } from '@null/protocol';
import type { MissionView } from '@null/state';
import { bridge } from '../bridge';
import { Button, Empty, Field, Input, Legend, Panel, Select, Textarea, Toggle, cx, human, run, useNull, useNullShallow } from '../ui';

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
    <button onClick={onOpen} className="block w-full border-b border-black px-4 py-3 text-left shadow-[0_1px_0_rgba(255,248,236,0.03)] transition-colors hover:bg-white/[0.03]">
      <div className="flex items-start justify-between gap-3">
        <span className="line-clamp-2 text-[13.5px] leading-snug text-ink">{m.goal}</span>
        <MissionState state={m.state} />
      </div>
      <div className="mt-2 flex items-center gap-3">
        <div className="well h-[5px] flex-1 overflow-hidden rounded-full !border-0">
          <div className="h-full bg-ok/80" style={{ width: tasks.length ? `${(done / tasks.length) * 100}%` : '0%' }} />
        </div>
        <span className="num shrink-0 text-[11px] text-ink-3">
          {tasks.length ? `${done} of ${tasks.length} tasks` : 'Planning'}, {m.createdAt.slice(0, 16).replace('T', ' ')}
        </span>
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
    <Panel className="h-full" title="New mission" right={<Button tone="ghost" className="!h-7" onClick={() => onDone(null)}>Cancel</Button>}>
      <div className="space-y-4 p-4">
        <Field label="Goal">
          <Textarea rows={5} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="Add rate limiting to the public API and cover it with tests." />
        </Field>
        <Field label="Workspace" hint="Missions need a git repository to create worktrees in.">
          <Select value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
            <option value="">Pick a repository</option>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} ({w.path})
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
        <Toggle checked={autoApprove} onChange={setAutoApprove}>
          Start tasks without waiting for me to approve the plan
        </Toggle>
        {err && <div className="text-[12px] text-bad">{err}</div>}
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
      title={<span className="truncate">Mission <span className="num font-normal text-ink-3">{m.id.slice(0, 8)}</span></span>}
      right={
        <div className="flex gap-1">
          {!['completed', 'failed', 'cancelled'].includes(m.state) && (
            <Button tone="danger" onClick={() => void bridge.command('mission.cancel', { missionId: id })}>
              Cancel
            </Button>
          )}
          <Button tone="ghost" className="!h-7" onClick={onBack}>
            All missions
          </Button>
        </div>
      }
    >
      <div className="space-y-4 p-4">
        <div className="flex items-start justify-between gap-3">
          <p className="text-[15px] leading-snug font-bold text-ink">{m.goal}</p>
          <MissionState state={m.state} />
        </div>
        {m.plan && <p className="text-[12.5px] leading-relaxed text-ink-2">{m.plan.summary}</p>}
        {m.state === 'awaiting_plan_approval' && (
          <Button tone="primary" onClick={() => void bridge.command('mission.plan.approve', { missionId: id })}>
            Approve plan
          </Button>
        )}
        {(m.plan?.tasks ?? []).length > 0 && <Legend>Plan</Legend>}
        <div className="space-y-2">
          {(m.plan?.tasks ?? []).map((t) => {
            const st = m.tasks[t.id];
            const rv = m.reviews[t.id];
            return (
              <div key={t.id} className="well rounded-[7px] p-3">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-[13px] leading-snug text-ink">
                    <span className="num mr-1.5 text-[11px] text-ink-3">{t.id}</span>
                    {t.title}
                  </span>
                  <span className={cx('shrink-0 text-[11.5px]', st?.state === 'completed' ? 'text-ok' : st?.state === 'failed' ? 'text-bad' : 'text-ink-2')}>
                    {human(st?.state ?? 'pending')}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-ink-3">
                  <span>
                    Agent <span className="text-ink-2">{t.agent}</span>
                  </span>
                  {t.dependsOn.length > 0 && (
                    <span>
                      After <span className="num text-ink-2">{t.dependsOn.join(', ')}</span>
                    </span>
                  )}
                  {rv && (
                    <span>
                      Review <span className={rv.verdict === 'approve' ? 'text-ok' : 'text-sodium'}>{rv.verdict}</span>
                      {rv.issues ? `, ${rv.issues} issues` : ''}
                    </span>
                  )}
                  {st?.runId && (
                    <button className="ml-auto text-xenon hover:underline" onClick={() => onSelectRun(st.runId as string)}>
                      Open run
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {m.tests && (
          <div className={cx('text-[12.5px]', m.tests.passed ? 'text-ok' : 'text-bad')}>
            Tests {m.tests.passed ? 'passed' : 'failed'}: {m.tests.summary}
          </div>
        )}
        {m.report && <pre className="well rounded-[6px] p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-ink-2 select-text">{m.report}</pre>}
      </div>
    </Panel>
  );
}

function MissionState({ state }: { state: string }) {
  const c = STATE_COLOR[state] ?? COLORS.textSecondary;
  const live = ['planning', 'awaiting_plan_approval', 'running', 'merging', 'testing'].includes(state);
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-[11.5px] whitespace-nowrap" style={{ color: c }}>
      <span className={cx('led', live && 'led-pulse')} style={{ color: c }} />
      {state === 'awaiting_plan_approval' ? 'Plan ready' : human(state)}
    </span>
  );
}
