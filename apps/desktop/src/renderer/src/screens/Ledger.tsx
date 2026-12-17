import { useMemo } from 'react';
import { PROVIDER_META, fmtTokens, fmtUsd, type ProviderId } from '@null/protocol';
import { totalTokens } from '@null/state';
import { Bar, Panel, Stat, useNull, useNullShallow } from '../ui';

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
          <Stat label="Real" value={fmtTokens(ledger.realTokens)} sub="excl. simulator" />
          <Stat label="API cost" value={fmtUsd(entries.reduce((a, [, u]) => a + u.costUsd, 0))} />
        </div>

        <div className="space-y-3">
          <span className="label">By provider</span>
          {entries.length === 0 && <div className="text-[12px] text-ink-3">Nothing recorded yet.</div>}
          {entries.map(([p, u]) => {
            const q = quota[p];
            return (
              <div key={p} className="space-y-1">
                <div className="flex items-baseline justify-between">
                  <span className="text-[12.5px]" style={{ color: PROVIDER_META[p].accent }}>
                    {PROVIDER_META[p].label}
                  </span>
                  <span className="font-mono text-[11px] text-ink-2">{fmtTokens(totalTokens(u))}</span>
                </div>
                <Bar value={totalTokens(u) / max} color={PROVIDER_META[p].accent} />
                <div className="grid grid-cols-4 gap-2 font-mono text-[10.5px] text-ink-3">
                  <span>in {fmtTokens(u.inputTokens)}</span>
                  <span>out {fmtTokens(u.outputTokens)}</span>
                  <span>cache {fmtTokens(u.cacheReadTokens)}</span>
                  <span>{PROVIDER_META[p].billing === 'api' ? fmtUsd(u.costUsd) : PROVIDER_META[p].billing === 'subscription' ? 'subscription' : '—'}</span>
                </div>
                {q && (
                  <div className="font-mono text-[10.5px] text-ink-3">
                    window {q.windowStart.slice(11, 16)}–{q.windowEnd.slice(11, 16)} · {fmtTokens(q.tokensUsed)}
                    {q.limit ? ` / ${fmtTokens(q.limit)}` : ' (no published limit — estimate)'}
                    {q.rateLimitedUntil && <span className="text-sodium"> · limited until {q.rateLimitedUntil.slice(11, 16)}</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="space-y-1.5">
          <span className="label">Heaviest runs</span>
          {top.map((r) => (
            <div key={r.id} className="flex justify-between font-mono text-[11px]">
              <span className="truncate text-ink-2">
                {r.name} <span style={{ color: PROVIDER_META[r.provider].accent }}>{PROVIDER_META[r.provider].short}</span>
              </span>
              <span className="text-ink">{fmtTokens(r.tokens)}</span>
            </div>
          ))}
        </div>

        <div className="space-y-1">
          <span className="label">Ticker</span>
          {ticker.map((t, i) => (
            <div key={i} className="font-mono text-[10.5px] text-ink-3">
              {t.ts.slice(11, 19)} {t.text}
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
}
