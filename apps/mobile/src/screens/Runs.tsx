import { useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { fmtDuration, fmtTokens, fmtUsd, isTerminal } from '@null/protocol';
import { totalTokens } from '@null/state';
import { Empty, Header, Mono, ProviderTag, StateBadge, s as ui } from '../components/ui';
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
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {(['live', 'all'] as const).map((f) => (
              <Pressable key={f} onPress={() => setFilter(f)}>
                <Text style={[ui.label, filter === f && { color: T.xenon }]}>{f}</Text>
              </Pressable>
            ))}
          </View>
        }
      />
      <FlatList
        data={list}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
        ListEmptyComponent={<Empty>{filter === 'live' ? 'Nothing running. Launch an agent from the Launch tab.' : 'No runs yet.'}</Empty>}
        renderItem={({ item: r }) => (
          <Pressable onPress={() => onOpen(r.id)} style={({ pressed }) => [{ paddingVertical: 12, borderBottomWidth: 1, borderColor: T.line, gap: 5 }, pressed && { opacity: 0.6 }]}>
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
          </Pressable>
        )}
      />
    </View>
  );
}
