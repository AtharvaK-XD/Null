import { useState } from 'react';
import { COLORS, fmtDuration, fmtPct, fmtTokens, isTerminal } from '@null/protocol';
import { contextPct, subtreeTokens, totalTokens, type RunView, type TimelineItem } from '@null/state';
import { bridge } from '../bridge';
import { Bar, Button, Panel, ProviderTag, Segmented, StateBadge, Stat, Textarea, useNull, useNullShallow } from '../ui';

type Tab = 'live' | 'prompt' | 'timeline' | 'process';

/** Everything Null knows about one run (master prompt §27.4). */
export function Inspector({ runId, onClose, onSelect }: { runId: string; onClose: () => void; onSelect: (id: string) => void }) {
  const r = useNull((s) => s.runs[runId]);
  const subtree = useNull((s) => subtreeTokens(s, runId));
  const parent = useNull((s) => (r?.parentRunId ? s.runs[r.parentRunId] : undefined));
  const children = useNullShallow((s) => s.runs[runId]?.children.map((c) => s.runs[c]).filter((x): x is RunView => !!x) ?? []);
  const [tab, setTab] = useState<Tab>('live');
  const [msg, setMsg] = useState('');

  if (!r) return null;
  const ctx = contextPct(r);
  const elapsed = r.startedAt ? (r.endedAt ? Date.parse(r.endedAt) : Date.now()) - Date.parse(r.startedAt) : 0;

  return (
    <Panel
      className="h-full"
      title={
        <span className="flex items-center gap-2">
          {r.agentName} <ProviderTag provider={r.provider} />
        </span>
      }
      right={
        <Button tone="ghost" className="!h-7 !px-2" onClick={onClose} aria-label="Close inspector" title="Close (Esc)">
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
            <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </Button>
      }
    >
      <div className="space-y-4 p-4">
        <div className="flex items-center justify-between">
          <StateBadge state={r.state} provider={r.provider} />
          <span className="num text-[11px] text-ink-3 select-text" title={r.id}>{r.id.slice(0, 8)}</span>
        </div>
        <p className="text-[14px] leading-snug text-ink">{r.title}</p>
        {r.stateReason && <div className="text-[12px] text-sodium">{r.stateReason}</div>}

        <div className="grid grid-cols-3 gap-3">
          <Stat label="Tokens" value={fmtTokens(totalTokens(r.usage))} sub={r.children.length ? `${fmtTokens(subtree)} with subtree` : undefined} />
          <Stat label="Tokens/s" value={Math.round(r.tps)} sub={r.ttftMs !== null ? `TTFT ${fmtDuration(r.ttftMs)}` : undefined} />
          <Stat label="Elapsed" value={fmtDuration(elapsed)} sub={`${r.turns} turns`} />
          <Stat label="In / out" value={<span className="text-[14px]">{fmtTokens(r.usage.inputTokens)} / {fmtTokens(r.usage.outputTokens)}</span>} />
          <Stat label="Cache read / write" value={<span className="text-[14px]">{fmtTokens(r.usage.cacheReadTokens)} / {fmtTokens(r.usage.cacheWriteTokens)}</span>} />
          <Stat label="Tool calls" value={<span className="text-[14px]">{r.toolCalls}</span>} sub={r.toolErrors ? `${r.toolErrors} failed` : undefined} />
        </div>

        <div className="space-y-1">
          <div className="flex justify-between">
            <span className="label">Context</span>
            <span className="num text-[11px] text-ink-2">
              {fmtTokens(r.context.used)} of {r.context.window ? fmtTokens(r.context.window) : '?'}, {fmtPct(ctx)}
            </span>
          </div>
          <Bar value={ctx ?? 0} color={ctx && ctx > 0.9 ? COLORS.red : ctx && ctx > 0.7 ? COLORS.sodium : '#E8B04A'} />
        </div>

        <div className="grid grid-cols-2 gap-3 text-[12px] text-ink">
          <div>
            <span className="label block">Model</span>
            <span className="num text-[12px]">{r.modelReported ?? r.modelRequested}</span>
            {r.modelReported && r.modelReported !== r.modelRequested && <span className="text-ink-3"> (asked {r.modelRequested})</span>}
          </div>
          <div>
            <span className="label block">Tools</span>
            <span className="num">{r.toolCalls}</span> calls, <span className={r.toolErrors ? 'num text-bad' : 'num'}>{r.toolErrors}</span> errors
          </div>
        </div>

        {(parent || children.length > 0) && (
          <div className="space-y-1">
            <span className="label">Hierarchy</span>
            {parent && (
              <button className="block text-[12.5px] text-ink-2 hover:text-xenon" onClick={() => onSelect(parent.id)}>
                <span className="text-ink-3">Parent</span> {parent.agentName}
              </button>
            )}
            {children.map((c) => (
              <button key={c.id} className="flex w-full items-center justify-between rounded-[4px] py-0.5 text-[12.5px] text-ink-2 hover:text-xenon" onClick={() => onSelect(c.id)}>
                <span><span className="text-ink-3">Sub-agent</span> {c.agentName}</span>
                <StateBadge state={c.state} provider={c.provider} />
              </button>
            ))}
          </div>
        )}

        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            ['live', 'Live output'],
            ['prompt', 'Prompt'],
            ['timeline', 'Timeline'],
            ['process', 'Process'],
          ]}
        />

        {tab === 'live' && (
          <div className="space-y-2">
            {r.progress && (
              <div className="space-y-1">
                <div className="text-[12px] text-ink-2">{r.progress.message}</div>
                {r.progress.percent !== undefined && <Bar value={r.progress.percent / 100} />}
              </div>
            )}
            <pre className="well max-h-72 overflow-auto rounded-[6px] p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-ink select-text">
              {r.final ?? (r.textTail || '…')}
            </pre>
            {r.error && <div className="rounded-[6px] border border-bad/30 bg-bad/10 p-2.5 text-[12px] text-bad">{r.error.code}: {r.error.message}</div>}
            {!isTerminal(r.state) && (
              <div className="space-y-2">
                <Textarea rows={2} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Tell this agent something while it works" />
                <div className="flex gap-2">
                  <Button
                    disabled={!msg.trim()}
                    onClick={() => {
                      void bridge.command('run.message', { runId, text: msg });
                      setMsg('');
                    }}
                  >
                    Send
                  </Button>
                  <Button onClick={() => void bridge.command('run.interrupt', { runId })}>Interrupt</Button>
                  <Button tone="danger" onClick={() => void bridge.command('run.cancel', { runId })}>
                    Cancel tree
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'prompt' && (
          <div className="space-y-3">
            {(r.init?.promptParts ?? []).length === 0 && <div className="text-[12.5px] text-ink-3">The assembled prompt appears here once the run starts.</div>}
            {(r.init?.promptParts ?? []).map((p, i) => (
              <div key={i} className="space-y-1">
                <div className="flex justify-between">
                  <span className="label">{p.source}</span>
                  <span className="num text-[11px] text-ink-3">about {fmtTokens(p.approxTokens)} tokens</span>
                </div>
                <pre className="well max-h-56 overflow-auto rounded-[6px] p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-ink-2 select-text">{p.text}</pre>
              </div>
            ))}
          </div>
        )}

        {tab === 'timeline' && (
          <div className="space-y-1.5">
            {r.timeline
              .slice()
              .reverse()
              .slice(0, 150)
              .map((t, i) => (
                <TimelineRow key={i} t={t} />
              ))}
          </div>
        )}

        {tab === 'process' && (
          <div className="space-y-3 text-[12px] text-ink-2">
            <KV k="CLI version" v={r.init?.cliVersion ?? '—'} />
            <KV k="Session" v={r.init?.sessionId ?? '—'} />
            <KV k="Permission mode" v={r.init?.permissionMode ?? '—'} />
            <KV k="Working dir" v={r.init?.cwd ?? '—'} />
            <KV k="MCP servers" v={(r.init?.mcpServers ?? []).map((m) => `${m.name} (${m.status})`).join(', ') || '—'} />
            <KV k="Tools" v={(r.init?.tools ?? []).join(', ') || '—'} />
            <div>
              <span className="label block">Command line, secrets redacted</span>
              <pre className="well num mt-1 overflow-auto rounded-[6px] p-2.5 text-[11px] whitespace-pre-wrap select-text">{(r.init?.argv ?? []).join(' ') || '—'}</pre>
            </div>
            {r.files.length > 0 && (
              <div>
                <span className="label block">Files changed</span>
                {r.files.map((f) => (
                  <div key={f.path} className="flex justify-between">
                    <span className="num truncate text-[11px]">{f.path}</span>
                    <span>
                      <span className="text-ok">+{f.added}</span> <span className="text-bad">−{f.removed}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <span className="label block">{k}</span>
      <span className="num text-[11.5px] break-all text-ink select-text">{v}</span>
    </div>
  );
}

function TimelineRow({ t }: { t: TimelineItem }) {
  const time = t.ts.slice(11, 19);
  let body: string;
  let color = '#8A8782';
  switch (t.kind) {
    case 'assistant':
      body = t.blocks.map((b) => ('text' in b && typeof b.text === 'string' ? b.text : `[${b.type}]`)).join(' ').slice(0, 220);
      color = '#E8E6E3';
      break;
    case 'user':
      body = `you: ${t.text.slice(0, 200)}`;
      color = '#F4F1EA';
      break;
    case 'tool.call':
      body = `→ ${t.name} ${JSON.stringify(t.input).slice(0, 160)}`;
      break;
    case 'tool.result':
      body = `← ${t.isError ? 'error ' : ''}${t.preview.slice(0, 180)}${t.durationMs !== null ? ` (${t.durationMs} ms)` : ''}`;
      color = t.isError ? COLORS.red : '#8A8782';
      break;
    case 'state':
      body = `state → ${t.state}${t.reason ? ` · ${t.reason}` : ''}`;
      color = '#56534F';
      break;
    case 'progress':
      body = `progress: ${t.message}${t.percent !== undefined ? ` ${t.percent}%` : ''}`;
      break;
    case 'approval':
      body = `approval ${t.tool}${t.decision ? ` → ${t.decision}` : ' requested'}`;
      color = COLORS.sodium;
      break;
    case 'usage':
      body = `usage +${t.delta.inputTokens} in / +${t.delta.outputTokens} out`;
      color = '#56534F';
      break;
    case 'error':
      body = `${t.error.code}: ${t.error.message}`;
      color = COLORS.red;
      break;
    case 'raw':
      body = `${t.note}: ${t.line.slice(0, 200)}`;
      color = '#56534F';
      break;
  }
  return (
    <div className="flex gap-2.5 border-b border-white/[0.03] pb-1.5 font-mono text-[11px] leading-snug">
      <span className="shrink-0 text-ink-3">{time}</span>
      <span className="break-words select-text" style={{ color }}>
        {body}
      </span>
    </div>
  );
}
