import { useMemo } from 'react';
import { ScrollView, View } from 'react-native';
import { PROVIDER_META, fmtTokens, fmtUsd, type ProviderId } from '@null/protocol';
import { totalTokens } from '@null/state';
import { Bar, Card, Header, Label, Mono, StatStrip, Text } from '../components/ui';
import { useNull, useNullShallow } from '../lib/hooks';
import { T } from '../theme';

/** Tokens and cost by provider and model; subscription quota windows. */
export function Ledger() {
  const ledger = useNullShallow((s) => s.ledger);
  const quota = useNullShallow((s) => s.quota);
  const runs = useNullShallow((s) => s.runs);
  const real = useNull((s) => s.ledger.realTokens);
  const byModel = useMemo(() => {
    const m = new Map<string, { provider: ProviderId; tokens: number; cost: number; runs: number }>();
    for (const r of Object.values(runs)) {
      const k = r.modelReported ?? r.modelRequested;
      const e = m.get(k) ?? { provider: r.provider, tokens: 0, cost: 0, runs: 0 };
      e.tokens += totalTokens(r.usage);
      e.cost += r.costUsd ?? 0;
      e.runs++;
      m.set(k, e);
    }
    return [...m.entries()].sort((a, b) => b[1].tokens - a[1].tokens);
  }, [runs]);
  const max = Math.max(1, ...byModel.map(([, v]) => v.tokens));
  const cost = Object.values(ledger.byProvider).reduce((a, p) => a + (p?.costUsd ?? 0), 0);

  return (
    <View style={{ flex: 1 }}>
      <Header title="Ledger" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32, gap: 14 }}>
        <StatStrip
          items={[
            { label: 'All tokens', value: fmtTokens(ledger.totalTokens) },
            { label: 'Real', value: fmtTokens(real) },
            { label: 'API cost', value: cost > 0 && cost < 0.01 ? '<$0.01' : `$${cost.toFixed(2)}` },
          ]}
        />
        <Mono style={{ color: T.ink3, fontSize: 12 }}>Claude Code and Gemini CLI count against your plan, so only API providers cost money here. Real excludes the simulator.</Mono>

        <Label style={{ fontWeight: '700', marginTop: 4 }}>By provider</Label>
        {(Object.entries(ledger.byProvider) as [ProviderId, NonNullable<(typeof ledger.byProvider)[ProviderId]>][]).map(([p, u]) => (
          <View key={p} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: PROVIDER_META[p].accent, fontWeight: '700' }}>{PROVIDER_META[p].label}</Text>
              <Text style={{ color: T.ink2, fontSize: 12.5, fontVariant: ['tabular-nums'] }}>
                {fmtTokens(totalTokens(u))}
                {u.costUsd > 0 ? `, ${fmtUsd(u.costUsd)}` : ''}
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

        {Object.values(quota).length > 0 && <Label style={{ fontWeight: '700', marginTop: 4 }}>Plan windows</Label>}
        {Object.values(quota).map((q) =>
          q ? (
            <Card key={q.provider} style={{ gap: 6 }}>
              <Text style={{ color: PROVIDER_META[q.provider].accent, fontWeight: '700' }}>{PROVIDER_META[q.provider].label}</Text>
              <Mono>
                {fmtTokens(q.tokensUsed)}
                {q.limit ? ` of ${fmtTokens(q.limit)}` : ''} this window{q.estimated ? ' (estimated)' : ''}. Resets at {new Date(q.windowEnd).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </Mono>
              {q.limit ? <Bar value={q.tokensUsed / q.limit} color={q.tokensUsed / q.limit > 0.85 ? T.bad : T.xenon} /> : null}
              {q.rateLimitedUntil && <Mono style={{ color: T.bad }}>Rate limited until {new Date(q.rateLimitedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Mono>}
            </Card>
          ) : null,
        )}
      </ScrollView>
    </View>
  );
}
