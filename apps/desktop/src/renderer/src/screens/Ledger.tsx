import { useMemo } from 'react';
import { COLORS, PLAN_PROVIDERS, PROVIDER_META, fmtCountdown, fmtTokens, planWindowStatus, type ProviderId } from '@null/protocol';
import { totalTokens } from '@null/state';
import { Bar, Legend, Panel, ProviderTag, Stat, useNull, useNullShallow } from '../ui';

/** Plan windows and token ledger. Null runs only on subscription plans, so everything is tokens and reset times, never money. */
export function Ledger() {
  const ledger = useNullShallow((s) => s.ledger);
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
        <div className="space-y-2">
          <Legend>Plan windows</Legend>
          {PLAN_PROVIDERS.map((p) => (
            <PlanCard key={p} provider={p} />
          ))}
          <p className="text-[11.5px] leading-relaxed text-ink-3">
            Both plans run in 5-hour windows. Antigravity reports how much is left (and its weekly limit) through <span className="num text-ink-2">agy usage</span>. Claude only says where the
            limit is once you reach it, so its token count is Null's own tally.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Stat label="All tokens" value={fmtTokens(ledger.totalTokens)} />
          <Stat label="Real" value={fmtTokens(ledger.realTokens)} sub="Simulator excluded" />
        </div>

        <div className="space-y-3">
          <Legend>By provider</Legend>
          {entries.length === 0 && <div className="text-[12.5px] text-ink-3">Nothing recorded yet. Usage appears as soon as a run reports tokens.</div>}
          {entries.map(([p, u]) => {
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
                  <span className="text-right">{PROVIDER_META[p].plan ? 'Plan' : 'Simulated'}</span>
                </div>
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

function PlanCard({ provider }: { provider: ProviderId }) {
  const q = useNull((s) => s.quota[provider]);
  const installed = useNull((s) => !!s.providers[provider]?.installed);
  const meta = PROVIDER_META[provider];
  const w = planWindowStatus(q);
  const lamp = w.kind === 'limited' ? COLORS.sodium : w.kind === 'open' ? COLORS.green : COLORS.textTertiary;
  const span = (meta.plan?.hours ?? 5) * 3600_000;
  return (
    <div className={installed ? 'well rounded-[7px] p-3' : 'well rounded-[7px] p-3 opacity-50'}>
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2.5">
          <span className={w.kind === 'fresh' || !installed ? 'led led-off' : 'led'} style={{ color: lamp }} />
          <span className="text-[13px] font-bold" style={{ color: meta.accent }}>
            {meta.label}
          </span>
          <span className="text-[11.5px] text-ink-3">{meta.plan?.label}</span>
        </span>
        <span className="num text-[12.5px]" style={{ color: w.kind === 'limited' ? COLORS.sodium : undefined }}>
          {!installed ? 'Not installed' : w.kind === 'fresh' ? 'Fresh' : w.kind === 'limited' ? `Limit hit, resets in ${fmtCountdown(w.msLeft)}` : `Resets in ${fmtCountdown(w.msLeft)}`}
        </span>
      </div>
      {installed && (
        <>
          <div className="mt-2.5">
            <Bar
              value={q?.remainingPct != null ? 1 - q.remainingPct / 100 : w.kind === 'fresh' ? 0 : w.kind === 'limited' ? 1 : q?.limit ? q.tokensUsed / q.limit : 1 - w.msLeft / span}
              color={w.kind === 'limited' ? COLORS.sodium : meta.accent}
            />
          </div>
          {q?.remainingPct != null ? (
            <div className="mt-1.5 flex justify-between text-[11px] text-ink-3">
              <span>
                <span className="num text-ink-2">{q.remainingPct}%</span> of the 5-hour limit left
              </span>
              {q.weekly && (
                <span>
                  Weekly <span className="num text-ink-2">{q.weekly.remainingPct}%</span> left, resets {new Date(q.weekly.resetsAt).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}
                </span>
              )}
            </div>
          ) : (
            <div className="mt-1.5 flex justify-between text-[11px] text-ink-3">
              <span>
                <span className="num text-ink-2">{fmtTokens(q?.tokensUsed ?? 0)}</span> tokens this window{q?.limit ? <> of <span className="num">{fmtTokens(q.limit)}</span></> : ''}
              </span>
              <span>{w.kind === 'fresh' ? 'Starts with your next run' : q?.limit ? 'Of your set limit' : 'Bar shows time elapsed'}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
