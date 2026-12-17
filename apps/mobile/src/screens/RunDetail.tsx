import { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { fmtPct, fmtTokens, fmtUsd, isTerminal, resolveStateColor } from '@null/protocol';
import { contextPct, totalTokens, type TimelineItem } from '@null/state';
import { Bar, Button, Card, Field, Label, Mono, ProviderTag, StateBadge, Stat, Well, tick } from '../components/ui';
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
        <Mono style={{ color: T.ink }} numberOfLines={3}>
          ⚙ {it.name} {JSON.stringify(it.input)}
        </Mono>
      );
    case 'tool.result':
      return (
        <Mono style={{ color: it.isError ? T.bad : T.ink3 }} numberOfLines={4}>
          {it.isError ? '✗' : '↳'} {it.preview}
        </Mono>
      );
    case 'state':
      return <Mono style={{ color: T.ink3 }}>— {it.state}{it.reason ? ` · ${it.reason}` : ''}</Mono>;
    case 'progress':
      return <Mono>◷ {it.message}</Mono>;
    case 'approval':
      return <Mono style={{ color: T.sodium }}>⚑ approval {it.tool} {it.decision ?? 'pending'}</Mono>;
    case 'error':
      return <Mono style={{ color: T.bad }}>! {it.error.code}: {it.error.message}</Mono>;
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
        <Button title="‹ Back" tone="ghost" onPress={onClose} style={{ alignSelf: 'flex-start' }} />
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
        <Button title="‹ Back" tone="ghost" onPress={onClose} />
        <StateBadge state={r.state} provider={r.provider} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <ProviderTag provider={r.provider} />
            <Text style={{ color: T.ink, fontSize: 20, fontWeight: '300' }}>{r.agentName}</Text>
          </View>
          <Text style={{ color: T.ink2, fontSize: 14 }}>{r.title}</Text>
          <Mono>
            {r.modelReported ?? r.modelRequested} · depth {r.depth} · {r.turns} turns · {r.toolCalls} tools{r.toolErrors ? ` (${r.toolErrors} err)` : ''}
          </Mono>
        </View>

        <Card accent={resolveStateColor(r.state, r.provider)} style={{ gap: 12, paddingLeft: 16 }}>
          <View style={{ flexDirection: 'row' }}>
            <Stat label="Tokens" value={fmtTokens(totalTokens(r.usage))} />
            <Stat label="Cost" value={fmtUsd(r.costUsd)} />
            <Stat label="Tok/s" value={Math.round(r.tps)} />
          </View>
          <Mono>
            in {fmtTokens(r.usage.inputTokens)} · out {fmtTokens(r.usage.outputTokens)} · cache {fmtTokens(r.usage.cacheReadTokens)}r/{fmtTokens(r.usage.cacheWriteTokens)}w · {r.costBasis}
          </Mono>
          <View style={{ gap: 4 }}>
            <Label>Context {ctx === null ? '' : fmtPct(ctx)}</Label>
            <Bar value={ctx ?? 0} color={ctx !== null && ctx > 0.85 ? T.bad : T.xenon} />
          </View>
          {r.progress && <Mono>◷ {r.progress.message}</Mono>}
          {r.error && <Mono style={{ color: T.bad }}>{r.error.code}: {r.error.message}</Mono>}
        </Card>

        {children.length > 0 && (
          <View style={{ gap: 6 }}>
            <Label>Sub-agents</Label>
            {children.map((c) => (
              <Pressable
                key={c.id}
                onPress={() => {
                  tick();
                  onOpen(c.id);
                }}
                style={({ pressed }) => [st.subRow, pressed && { opacity: 0.7 }]}
              >
                <Text style={{ color: T.ink, flex: 1 }} numberOfLines={1}>
                  {c.agentName} <Text style={{ color: T.ink3 }}>· {fmtTokens(totalTokens(c.usage))}</Text>
                </Text>
                <StateBadge state={c.state} provider={c.provider} />
              </Pressable>
            ))}
          </View>
        )}

        {r.init && (
          <Well style={{ gap: 4 }}>
            <Label>Prompt & tools</Label>
            {r.init.promptParts.map((p, i) => (
              <Mono key={i} numberOfLines={3}>
                [{p.source}] {p.text}
              </Mono>
            ))}
            <Mono numberOfLines={2}>tools: {r.init.tools.join(', ') || '—'}</Mono>
          </Well>
        )}

        <View style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Label>Transcript</Label>
            {r.timeline.length > 60 && (
              <Pressable onPress={() => setShowAll((x) => !x)}>
                <Text style={{ color: T.ink2, fontFamily: T.mono, fontSize: 10 }}>{showAll ? 'LATEST' : `ALL ${r.timeline.length}`}</Text>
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
          <Field value={text} onChangeText={setText} placeholder="Message this agent…" style={{ flex: 1 }} />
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
