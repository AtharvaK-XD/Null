import { useMemo } from 'react';
import { ScrollView, View } from 'react-native';
import { PLAN_PROVIDERS, PROVIDER_META, fmtCountdown, fmtTokens, planWindowStatus, type ProviderId } from '@null/protocol';
import { totalTokens } from '@null/state';
import { Bar, Card, Header, Label, Mono, StatStrip, Text } from '../components/ui';
import { useNull, useNullShallow } from '../lib/hooks';
import { T } from '../theme';

/** Plan windows first, then tokens by provider and model. Plans only: no money anywhere. */
export function Ledger() {
  const ledger = useNullShallow((s) => s.ledger);
  const quota = useNullShallow((s) => s.quota);
  const providers = useNullShallow((s) => s.providers);
  const runs = useNullShallow((s) => s.runs);
  const real = useNull((s) => s.ledger.realTokens);
  const byModel = useMemo(() => {
    const m = new Map<string, { provider: ProviderId; tokens: number; runs: number }>();
    for (const r of Object.values(runs)) {
      const k = r.modelReported ?? r.modelRequested;
      const e = m.get(k) ?? { provider: r.provider, tokens: 0, runs: 0 };
      e.tokens += totalTokens(r.usage);
      e.runs++;
      m.set(k, e);
    }
    return [...m.entries()].sort((a, b) => b[1].tokens - a[1].tokens);
  }, [runs]);
  const max = Math.max(1, ...byModel.map(([, v]) => v.tokens));

  return (
    <View style={{ flex: 1 }}>
      <Header title="Ledger" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32, gap: 14 }}>
        <Label style={{ fontWeight: '700' }}>Plan windows</Label>
        {PLAN_PROVIDERS.map((p) => {
          const q = quota[p];
          const installed = !!providers[p]?.installed;
          const w = planWindowStatus(q);
          const meta = PROVIDER_META[p];
          const span = (meta.plan?.hours ?? 5) * 3600_000;
          return (
            <Card key={p} style={{ gap: 8, opacity: installed ? 1 : 0.5 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ color: meta.accent, fontWeight: '700' }}>
                  {meta.label} <Text style={{ color: T.ink3, fontSize: 12 }}>{meta.plan?.label}</Text>
                </Text>
                <Text style={{ color: w.kind === 'limited' ? T.sodium : T.ink2, fontSize: 12.5, fontVariant: ['tabular-nums'] }}>
                  {!installed ? 'Not installed' : w.kind === 'fresh' ? 'Fresh' : w.kind === 'limited' ? `Limit, ${fmtCountdown(w.msLeft)}` : `Resets ${fmtCountdown(w.msLeft)}`}
                </Text>
              </View>
              {installed && (
                <>
                  <Bar
                    value={q?.remainingPct != null ? 1 - q.remainingPct / 100 : w.kind === 'fresh' ? 0 : w.kind === 'limited' ? 1 : q?.limit ? q.tokensUsed / q.limit : 1 - w.msLeft / span}
                    color={w.kind === 'limited' ? T.sodium : meta.accent}
                  />
                  <Mono style={{ fontSize: 12 }}>
                    {q?.remainingPct != null
                      ? `${q.remainingPct}% of the 5-hour limit left.${q.weekly ? ` Weekly: ${q.weekly.remainingPct}% left.` : ''}`
                      : w.kind === 'fresh'
                        ? 'No window open. Your next run starts one.'
                        : `${fmtTokens(q?.tokensUsed ?? 0)} tokens used in this window${q?.limit ? ` of ${fmtTokens(q.limit)}` : ''}.`}
                  </Mono>
                </>
              )}
            </Card>
          );
        })}

        <StatStrip
          items={[
            { label: 'All tokens', value: fmtTokens(ledger.totalTokens) },
            { label: 'Real', value: fmtTokens(real) },
          ]}
        />
        <Mono style={{ color: T.ink3, fontSize: 12 }}>Everything runs on your plans. Real excludes the simulator.</Mono>

        <Label style={{ fontWeight: '700', marginTop: 4 }}>By provider</Label>
        {(Object.entries(ledger.byProvider) as [ProviderId, NonNullable<(typeof ledger.byProvider)[ProviderId]>][]).map(([p, u]) => (
          <View key={p} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: PROVIDER_META[p].accent, fontWeight: '700' }}>{PROVIDER_META[p].label}</Text>
              <Text style={{ color: T.ink2, fontSize: 12.5, fontVariant: ['tabular-nums'] }}>
                {fmtTokens(totalTokens(u))}
              </Text>
            </View>
            <Bar value={totalTokens(u) / Math.max(1, ledger.totalTokens)} color={PROVIDER_META[p].accent} />
          </View>
        ))}

        <Label style={{ fontWeight: '700', marginTop: 4 }}>By model</Label>
        {byModel.map(([model, v]) => (
          <View key={model} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: T.ink, fontSize: 13 }}>{model}</Text>
              <Text style={{ color: T.ink2, fontSize: 12.5, fontVariant: ['tabular-nums'] }}>
                {fmtTokens(v.tokens)} <Text style={{ color: T.ink3, fontSize: 11.5 }}>in {v.runs} {v.runs === 1 ? 'run' : 'runs'}</Text>
              </Text>
            </View>
            <Bar value={v.tokens / max} color={PROVIDER_META[v.provider].accent} />
          </View>
        ))}

      </ScrollView>
    </View>
  );
}
