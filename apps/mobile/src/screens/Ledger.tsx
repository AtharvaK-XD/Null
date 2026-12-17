import { useMemo } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { PROVIDER_META, fmtTokens, fmtUsd, type ProviderId } from '@null/protocol';
import { totalTokens } from '@null/state';
import { Bar, Card, Header, Label, Mono, Stat } from '../components/ui';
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
        <Card style={{ flexDirection: 'row' }}>
          <Stat label="All tokens" value={fmtTokens(ledger.totalTokens)} />
          <Stat label="Real" value={fmtTokens(real)} />
          <Stat label="API cost" value={fmtUsd(cost)} />
        </Card>
        <Mono style={{ color: T.ink3 }}>Subscription CLIs (Claude Code, Gemini CLI) count tokens against your plan; only API providers cost money here. Simulator tokens are excluded from “real”.</Mono>

        <Label>By provider</Label>
        {(Object.entries(ledger.byProvider) as [ProviderId, NonNullable<(typeof ledger.byProvider)[ProviderId]>][]).map(([p, u]) => (
          <View key={p} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: PROVIDER_META[p].accent }}>{PROVIDER_META[p].label}</Text>
              <Mono>
                {fmtTokens(totalTokens(u))} · {fmtUsd(u.costUsd)}
              </Mono>
            </View>
            <Bar value={totalTokens(u) / Math.max(1, ledger.totalTokens)} color={PROVIDER_META[p].accent} />
          </View>
        ))}

        <Label>By model</Label>
        {byModel.map(([model, v]) => (
          <View key={model} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: T.ink, fontFamily: T.mono, fontSize: 12.5 }}>{model}</Text>
              <Mono>
                {v.runs} runs · {fmtTokens(v.tokens)}
              </Mono>
            </View>
            <Bar value={v.tokens / max} color={PROVIDER_META[v.provider].accent} />
          </View>
        ))}

        {Object.values(quota).length > 0 && <Label>Plan windows</Label>}
        {Object.values(quota).map((q) =>
          q ? (
            <Card key={q.provider} style={{ gap: 6 }}>
              <Text style={{ color: PROVIDER_META[q.provider].accent }}>{PROVIDER_META[q.provider].label}</Text>
              <Mono>
                {fmtTokens(q.tokensUsed)}
                {q.limit ? ` / ${fmtTokens(q.limit)}` : ''} this window{q.estimated ? ' (estimated)' : ''} · resets {new Date(q.windowEnd).toLocaleTimeString()}
              </Mono>
              {q.limit ? <Bar value={q.tokensUsed / q.limit} color={q.tokensUsed / q.limit > 0.85 ? T.bad : T.xenon} /> : null}
              {q.rateLimitedUntil && <Mono style={{ color: T.bad }}>rate limited until {new Date(q.rateLimitedUntil).toLocaleTimeString()}</Mono>}
            </Card>
          ) : null,
        )}
      </ScrollView>
    </View>
  );
}
