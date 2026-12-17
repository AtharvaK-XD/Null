import { useMemo } from 'react';
import { PROVIDER_META, fmtTokens, fmtUsd, type ProviderId } from '@null/protocol';
import { totalTokens } from '@null/state';
import { Bar, Legend, Panel, ProviderTag, Stat, useNull, useNullShallow } from '../ui';

/** Token and cost ledger. Subscription CLIs are counted in tokens; only metered APIs carry dollars. */
export function Ledger() {
  const ledger = useNullShallow((s) => s.ledger);
  const quota = useNullShallow((s) => s.quota);
  const runs = useNull((s) => s.runs);
  const top = useMemo(
    () =>
      Object.values(runs)
        .filter((r) => r.parentRunId === null)
        .map((r) => ({ id: r.id, name: r.agentName, provider: r.provider, tokens: totalTokens(r.usage) }))
        .sort((a, b) => b.tokens - a.tokens)
        .slice(0, 8),
    [runs],
  );
  const ticker = useNullShallow((s) => s.ticker.slice(-12).reverse());
  const entries = Object.entries(ledger.byProvider) as [ProviderId, NonNullable<(typeof ledger.byProvider)[ProviderId]>][];
  const max = Math.max(1, ...entries.map(([, u]) => totalTokens(u)));

  return (
    <Panel className="h-full" title="Ledger">
      <div className="space-y-5 p-4">
        <div className="grid grid-cols-3 gap-3">
          <Stat label="All tokens" value={fmtTokens(ledger.totalTokens)} />
          <Stat label="Real" value={fmtTokens(ledger.realTokens)} sub="Simulator excluded" />
          <Stat label="API cost" value={fmtUsd(entries.reduce((a, [, u]) => a + u.costUsd, 0))} />
        </div>

        <div className="space-y-3">
          <Legend>By provider</Legend>
          {entries.length === 0 && <div className="text-[12.5px] text-ink-3">Nothing recorded yet. Usage appears as soon as a run reports tokens.</div>}
          {entries.map(([p, u]) => {
            const q = quota[p];
            return (
              <div key={p} className="space-y-1">
                <div className="flex items-baseline justify-between">
                  <span className="text-[13px] font-bold" style={{ color: PROVIDER_META[p].accent }}>
                    {PROVIDER_META[p].label}
                  </span>
                  <span className="num text-[12px] text-ink">{fmtTokens(totalTokens(u))}</span>
                </div>
                <Bar value={totalTokens(u) / max} color={PROVIDER_META[p].accent} />
                <div className="grid grid-cols-4 gap-2 text-[11px] text-ink-3">
                  <span>In <span className="num text-ink-2">{fmtTokens(u.inputTokens)}</span></span>
                  <span>Out <span className="num text-ink-2">{fmtTokens(u.outputTokens)}</span></span>
                  <span>Cache <span className="num text-ink-2">{fmtTokens(u.cacheReadTokens)}</span></span>
                  <span className="text-right">{PROVIDER_META[p].billing === 'api' ? <span className="num text-ink-2">{fmtUsd(u.costUsd)}</span> : PROVIDER_META[p].billing === 'subscription' ? 'Subscription' : 'Free'}</span>
                </div>
                {q && (
                  <div className="text-[11px] text-ink-3">
                    Window <span className="num">{q.windowStart.slice(11, 16)}–{q.windowEnd.slice(11, 16)}</span>, <span className="num text-ink-2">{fmtTokens(q.tokensUsed)}</span>
                    {q.limit ? <> of <span className="num">{fmtTokens(q.limit)}</span></> : ' used (no published limit, so this is an estimate)'}
                    {q.rateLimitedUntil && <span className="text-sodium">. Limited until <span className="num">{q.rateLimitedUntil.slice(11, 16)}</span></span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="space-y-1.5">
          <Legend>Heaviest runs</Legend>
          {top.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-2 text-[12.5px]">
              <span className="flex min-w-0 items-center gap-2 text-ink-2">
                <span className="truncate">{r.name}</span> <ProviderTag provider={r.provider} />
              </span>
              <span className="num text-[12px] text-ink">{fmtTokens(r.tokens)}</span>
            </div>
          ))}
        </div>

        <div className="space-y-1.5">
          <Legend>Ticker</Legend>
          <div className="well space-y-0.5 rounded-[6px] p-2.5">
            {ticker.length === 0 && <div className="text-[11.5px] text-ink-3">Quiet.</div>}
            {ticker.map((t, i) => (
              <div key={i} className="flex gap-2.5 font-mono text-[11px]">
                <span className="shrink-0 text-ink-3">{t.ts.slice(11, 19)}</span>
                <span className="truncate text-ink-2">{t.text}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Panel>
  );
}
