import { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { fmtPct, fmtTokens, fmtUsd, isTerminal, resolveStateColor } from '@null/protocol';
import { contextPct, totalTokens, type TimelineItem } from '@null/state';
import { Bar, Button, Card, Code, Field, Label, Mono, ProviderTag, Readout, StateBadge, Well, tick, Text } from '../components/ui';
import { command, useNull, useNullShallow } from '../lib/hooks';
import { T } from '../theme';

function Item({ it }: { it: TimelineItem }) {
  switch (it.kind) {
    case 'assistant':
      return (
        <Text style={st.assistant}>
          {it.blocks
            .map((b) => (b.type === 'text' ? b.text : b.type === 'thinking' ? `(thinking) ${b.text}` : ''))
            .filter(Boolean)
            .join('\n')}
        </Text>
      );
    case 'user':
      return <Text style={[st.assistant, { color: T.xenon }]}>› {it.text}</Text>;
    case 'tool.call':
      return (
        <Code style={{ color: T.ink }} numberOfLines={3}>
          {it.name} {JSON.stringify(it.input)}
        </Code>
      );
    case 'tool.result':
      return (
        <Code style={{ color: it.isError ? T.bad : T.ink3, paddingLeft: 10, borderLeftWidth: 1, borderLeftColor: it.isError ? `${T.bad}66` : T.line }} numberOfLines={4}>
          {it.preview}
        </Code>
      );
    case 'state':
      return <Mono style={{ color: T.ink3, fontSize: 11.5 }}>State: {it.state.replaceAll('_', ' ')}{it.reason ? `, ${it.reason}` : ''}</Mono>;
    case 'progress':
      return <Mono style={{ fontSize: 11.5 }}>{it.message}</Mono>;
    case 'approval':
      return <Mono style={{ color: T.sodium, fontSize: 12 }}>Approval for {it.tool}: {it.decision ?? 'waiting'}</Mono>;
    case 'error':
      return <Mono style={{ color: T.bad }}>{it.error.code}: {it.error.message}</Mono>;
    default:
      return null;
  }
}

export function RunDetail({ runId, onClose, onOpen }: { runId: string; onClose: () => void; onOpen: (id: string) => void }) {
  const r = useNull((s) => s.runs[runId]);
  const childIds = useNullShallow((s) => s.runs[runId]?.children ?? []);
  const runs = useNullShallow((s) => s.runs);
  const children = useMemo(() => childIds.map((id) => runs[id]).filter((x): x is NonNullable<typeof x> => !!x), [childIds, runs]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  if (!r) {
    return (
      <View style={{ flex: 1, padding: 20 }}>
        <Button title="Back" tone="ghost" onPress={onClose} style={{ alignSelf: 'flex-start' }} />
        <Text style={{ color: T.ink2, marginTop: 20 }}>This run is no longer available.</Text>
      </View>
    );
  }
  const live = !isTerminal(r.state);
  const act = async (label: string, fn: () => Promise<{ ok: boolean; error?: { message: string } }>) => {
    setBusy(label);
    const res = await fn();
    setBusy(null);
    if (!res.ok) Alert.alert('Null', res.error?.message ?? 'Failed');
  };
  const timeline = showAll ? r.timeline : r.timeline.slice(-60);
  const ctx = contextPct(r);

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <View style={st.top}>
        <Button title="Back" tone="ghost" onPress={onClose} />
        <StateBadge state={r.state} provider={r.provider} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <ProviderTag provider={r.provider} />
            <Text style={{ color: T.ink, fontSize: 21, fontWeight: '700' }}>{r.agentName}</Text>
          </View>
          <Text style={{ color: T.ink2, fontSize: 14, lineHeight: 20 }}>{r.title}</Text>
          <Mono style={{ color: T.ink3, fontSize: 12 }}>
            {r.modelReported ?? r.modelRequested}, {r.turns} turns, {r.toolCalls} tool calls{r.toolErrors ? `, ${r.toolErrors} failed` : ''}
            {r.depth > 0 ? `, depth ${r.depth}` : ''}
          </Mono>
        </View>

        <Card accent={resolveStateColor(r.state, r.provider)} style={{ gap: 12, paddingLeft: 16 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Readout label="Tokens" value={fmtTokens(totalTokens(r.usage))} />
            <Readout label="Cost" value={r.costBasis === 'none' ? '—' : fmtUsd(r.costUsd)} />
            <Readout label="Tokens/s" value={Math.round(r.tps)} />
          </View>
          <Mono style={{ fontSize: 12 }}>
            In {fmtTokens(r.usage.inputTokens)}, out {fmtTokens(r.usage.outputTokens)}, cache {fmtTokens(r.usage.cacheReadTokens)} read and {fmtTokens(r.usage.cacheWriteTokens)} written
          </Mono>
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Label>Context</Label>
              <Text style={{ color: T.ink2, fontSize: 12, fontVariant: ['tabular-nums'] }}>{ctx === null ? 'Unknown' : fmtPct(ctx)}</Text>
            </View>
            <Bar value={ctx ?? 0} color={ctx !== null && ctx > 0.85 ? T.bad : T.xenon} />
          </View>
          {r.progress && <Mono>{r.progress.message}</Mono>}
          {r.error && <Mono style={{ color: T.bad }}>{r.error.code}: {r.error.message}</Mono>}
        </Card>

        {children.length > 0 && (
          <View style={{ gap: 6 }}>
            <Label style={{ fontWeight: '700' }}>Sub-agents</Label>
            {children.map((c) => (
              <Pressable
                key={c.id}
                onPress={() => {
                  tick();
                  onOpen(c.id);
                }}
                style={({ pressed }) => [st.subRow, pressed && { opacity: 0.7 }]}
              >
                <Text style={{ color: T.ink, flex: 1, fontSize: 14 }} numberOfLines={1}>
                  {c.agentName}  <Text style={{ color: T.ink3, fontSize: 12 }}>{fmtTokens(totalTokens(c.usage))} tokens</Text>
                </Text>
                <StateBadge state={c.state} provider={c.provider} />
              </Pressable>
            ))}
          </View>
        )}

        {r.init && (
          <View style={{ gap: 6 }}>
            <Label style={{ fontWeight: '700' }}>Prompt and tools</Label>
            <Well style={{ gap: 8 }}>
              {r.init.promptParts.map((p, i) => (
                <View key={i} style={{ gap: 2 }}>
                  <Text style={{ color: T.ink3, fontSize: 11 }}>{p.source}</Text>
                  <Code numberOfLines={3}>{p.text}</Code>
                </View>
              ))}
              <View style={{ gap: 2 }}>
                <Text style={{ color: T.ink3, fontSize: 11 }}>Tools</Text>
                <Code numberOfLines={2}>{r.init.tools.join(', ') || 'None'}</Code>
              </View>
            </Well>
          </View>
        )}

        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Label style={{ fontWeight: '700' }}>Transcript</Label>
            {r.timeline.length > 60 && (
              <Pressable onPress={() => setShowAll((x) => !x)}>
                <Text style={{ color: T.ink2, fontSize: 12 }}>{showAll ? 'Latest only' : `Show all ${r.timeline.length}`}</Text>
              </Pressable>
            )}
          </View>
          {timeline.map((it, i) => (
            <Item key={i} it={it} />
          ))}
          {r.final && (
            <Card>
              <Label>Result</Label>
              <Text style={[st.assistant, { marginTop: 6 }]}>{r.final}</Text>
            </Card>
          )}
        </View>
      </ScrollView>

      {live && (
        <View style={st.composer}>
          <Field value={text} onChangeText={setText} placeholder="Tell this agent something" style={{ flex: 1 }} />
          <Button
            title="Send"
            tone="primary"
            busy={busy === 'send'}
            disabled={!text.trim()}
            onPress={() =>
              void act('send', async () => {
                const res = await command('run.message', { runId, text: text.trim() });
                if (res.ok) setText('');
                return res;
              })
            }
          />
        </View>
      )}
      {live && (
        <View style={[st.composer, { paddingTop: 0 }]}>
          <Button title="Interrupt" busy={busy === 'int'} onPress={() => void act('int', () => command('run.interrupt', { runId }))} style={{ flex: 1 }} />
          <Button
            title="Cancel run"
            tone="danger"
            busy={busy === 'cancel'}
            onPress={() =>
              Alert.alert('Cancel run?', 'The agent and its sub-agents will be stopped.', [
                { text: 'Keep running', style: 'cancel' },
                { text: 'Cancel run', style: 'destructive', onPress: () => void act('cancel', () => command('run.cancel', { runId })) },
              ])
            }
            style={{ flex: 1 }}
          />
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 8, paddingRight: 16 },
  assistant: { color: T.ink, fontSize: 14, lineHeight: 21 },
  composer: { flexDirection: 'row', gap: 8, padding: 12, borderTopWidth: 1, borderColor: T.edgeTop, backgroundColor: T.panel, boxShadow: '0 -10px 24px -10px rgba(0,0,0,0.9)' },
  subRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, backgroundColor: T.panel, borderWidth: 1, borderColor: T.edgeSide, borderTopColor: T.edgeTop },
});
