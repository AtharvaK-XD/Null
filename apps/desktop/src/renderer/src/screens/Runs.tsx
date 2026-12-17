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
    <Panel className="h-full" title="Runs" right={<span className="num text-[11px] text-ink-3">{roots.length} {roots.length === 1 ? 'tree' : 'trees'}</span>}>
      {roots.length === 0 && <Empty>No runs yet. Press {MOD}K to launch one, or start a simulator scenario in Health.</Empty>}
      <div className="py-1.5">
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
  const selected = selectedRunId === id;
  return (
    <>
      <button
        onClick={() => onSelect(id)}
        aria-current={selected || undefined}
        className={cx(
          'relative flex w-full items-center gap-3 py-2 pr-4 text-left transition-colors hover:bg-white/[0.03]',
          selected && 'bg-black/40 shadow-[inset_0_1px_3px_rgba(0,0,0,0.6)]',
          isTerminal(r.state) && !selected && 'opacity-55',
        )}
        style={{ paddingLeft: 16 + depth * 18 }}
      >
        {selected && <span className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-r-full bg-xenon shadow-[0_0_8px_rgba(244,241,234,0.6)]" />}
        {depth > 0 && <span aria-hidden className="absolute top-0 bottom-1/2 w-2.5 rounded-bl-[4px] border-b border-l border-white/[0.12]" style={{ left: 16 + (depth - 1) * 18 + 4 }} />}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className={cx('truncate text-ink', depth === 0 ? 'text-[13.5px] font-bold' : 'text-[13px]')}>{r.agentName}</span>
            <ProviderTag provider={r.provider} />
          </div>
          <div className="mt-0.5 truncate text-[11.5px] text-ink-3">{r.progress?.message ?? r.title}</div>
        </div>
        <div className="shrink-0 text-right">
          <StateBadge state={r.state} provider={r.provider} />
          <div className="num mt-0.5 text-[11px] text-ink-2">
            {fmtTokens(tokens)} <span className="text-ink-3">tok</span> {fmtDuration(elapsed)}
          </div>
        </div>
      </button>
      {r.children.map((c) => (
        <RunRow key={c} id={c} depth={depth + 1} selectedRunId={selectedRunId} onSelect={onSelect} />
      ))}
    </>
  );
}
