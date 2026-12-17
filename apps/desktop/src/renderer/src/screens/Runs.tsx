import { fmtDuration, fmtTokens, isTerminal } from '@null/protocol';
import { subtreeTokens, type RunView } from '@null/state';
import { Empty, MOD, Panel, ProviderTag, StateBadge, cx, useNull, useNullShallow } from '../ui';

/** Every run as a tree, newest first. */
export function Runs({ selectedRunId, onSelect }: { selectedRunId: string | null; onSelect: (id: string) => void }) {
  const roots = useNullShallow((s) =>
    s.runOrder
      .map((id) => s.runs[id])
      .filter((r): r is RunView => !!r && r.parentRunId === null)
      .reverse()
      .slice(0, 60)
      .map((r) => r.id),
  );
  return (
    <Panel className="h-full" title="Runs" right={<span className="font-mono text-[10px] text-ink-3">{roots.length} trees</span>}>
      {roots.length === 0 && <Empty>No runs yet. Press {MOD}K to launch one, or start a simulator scenario in Health.</Empty>}
      <div className="py-1">
        {roots.map((id) => (
          <RunRow key={id} id={id} depth={0} selectedRunId={selectedRunId} onSelect={onSelect} />
        ))}
      </div>
    </Panel>
  );
}

function RunRow({ id, depth, selectedRunId, onSelect }: { id: string; depth: number; selectedRunId: string | null; onSelect: (id: string) => void }) {
  const r = useNull((s) => s.runs[id]);
  const tokens = useNull((s) => subtreeTokens(s, id));
  if (!r) return null;
  const elapsed = r.startedAt ? (r.endedAt ? Date.parse(r.endedAt) : Date.now()) - Date.parse(r.startedAt) : 0;
  return (
    <>
      <button
        onClick={() => onSelect(id)}
        className={cx('flex w-full items-center gap-2 px-4 py-2 text-left hover:bg-white/[0.04]', selectedRunId === id && 'bg-white/[0.07]', isTerminal(r.state) && 'opacity-60')}
        style={{ paddingLeft: 16 + depth * 16 }}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {depth > 0 && <span className="text-ink-3">↳</span>}
            <span className="truncate text-[13px] text-ink">{r.agentName}</span>
            <ProviderTag provider={r.provider} />
          </div>
          <div className="truncate font-mono text-[10.5px] text-ink-3">{r.progress?.message ?? r.title}</div>
        </div>
        <div className="shrink-0 text-right">
          <StateBadge state={r.state} provider={r.provider} />
          <div className="font-mono text-[10.5px] text-ink-2">
            {fmtTokens(tokens)} · {fmtDuration(elapsed)}
          </div>
        </div>
      </button>
      {r.children.map((c) => (
        <RunRow key={c} id={c} depth={depth + 1} selectedRunId={selectedRunId} onSelect={onSelect} />
      ))}
    </>
  );
}
