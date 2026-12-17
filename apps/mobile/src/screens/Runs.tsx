import { useMemo, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { fmtDuration, fmtTokens, fmtUsd, isTerminal, resolveStateColor } from '@null/protocol';
import { totalTokens } from '@null/state';
import { Card, Empty, Header, Mono, ProviderTag, Segmented, StateBadge } from '../components/ui';
import { useNullShallow } from '../lib/hooks';
import { T } from '../theme';

export function Runs({ onOpen }: { onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState<'live' | 'all'>('live');
  const order = useNullShallow((s) => s.runOrder);
  const runs = useNullShallow((s) => s.runs);
  const list = useMemo(
    () =>
      order
        .map((id) => runs[id])
        .filter((r): r is NonNullable<typeof r> => !!r && !r.parentRunId && (filter === 'all' || !isTerminal(r.state)))
        .reverse()
        .slice(0, 100),
    [order, runs, filter],
  );
  const now = Date.now();
  return (
    <View style={{ flex: 1 }}>
      <Header
        title="Runs"
        right={
          <Segmented value={filter} options={['live', 'all'] as const} onChange={setFilter} />
        }
      />
      <FlatList
        data={list}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 9 }}
        ListEmptyComponent={<Empty>{filter === 'live' ? 'Nothing running. Launch an agent from the Launch tab.' : 'No runs yet.'}</Empty>}
        renderItem={({ item: r }) => (
          <Card accent={isTerminal(r.state) ? undefined : resolveStateColor(r.state, r.provider)} onPress={() => onOpen(r.id)} style={{ gap: 6, paddingLeft: 16, opacity: isTerminal(r.state) ? 0.78 : 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ProviderTag provider={r.provider} />
              <Text style={{ color: T.ink, fontSize: 15, flex: 1 }} numberOfLines={1}>
                {r.agentName}
              </Text>
              <StateBadge state={r.state} provider={r.provider} />
            </View>
            <Text style={{ color: T.ink2, fontSize: 13 }} numberOfLines={2}>
              {r.title}
            </Text>
            <Mono>
              {fmtTokens(totalTokens(r.usage))} tok · {fmtUsd(r.costUsd)} · {r.children.length} sub · {fmtDuration((r.endedAt ? Date.parse(r.endedAt) : now) - Date.parse(r.startedAt ?? r.queuedAt))}
            </Mono>
          </Card>
        )}
      />
    </View>
  );
}
