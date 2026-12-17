import { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { PROVIDER_META } from '@null/protocol';
import { Button, Card, Field, Header, Label, Mono, ProviderTag } from '../components/ui';
import { command, useNullShallow } from '../lib/hooks';
import { useSession } from '../lib/session';
import { T } from '../theme';

/** Start a single agent run or a multi-agent mission on the desktop. */
export function Launch({ onStarted }: { onStarted: (runId: string | null) => void }) {
  const agentsMap = useNullShallow((s) => s.agents);
  const providers = useNullShallow((s) => s.providers);
  const agents = useMemo(() => Object.values(agentsMap).filter((a) => !a.slug.startsWith('sim-')).sort((a, b) => a.name.localeCompare(b.name)), [agentsMap]);
  const workspaces = useSession((s) => s.client?.workspaces ?? []);
  const [mode, setMode] = useState<'agent' | 'mission'>('agent');
  const [agentId, setAgentId] = useState<string | null>(null);
  const [wsId, setWsId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const agent = agents.find((a) => a.id === agentId) ?? agents[0];

  const start = async () => {
    setBusy(true);
    const r =
      mode === 'agent'
        ? await command('run.start', { agentId: agent?.id ?? '', workspaceId: wsId, prompt: prompt.trim() })
        : await command('mission.start', { workspaceId: wsId, goal: prompt.trim() });
    setBusy(false);
    if (!r.ok) return Alert.alert('Could not start', r.error?.message ?? 'Failed');
    setPrompt('');
    onStarted(mode === 'agent' ? ((r.data as { runId?: string } | undefined)?.runId ?? null) : null);
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <Header title="Launch" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32, gap: 14 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(['agent', 'mission'] as const).map((m) => (
            <Button key={m} title={m === 'agent' ? 'One agent' : 'Mission'} tone={mode === m ? 'primary' : 'default'} onPress={() => setMode(m)} style={{ flex: 1 }} />
          ))}
        </View>
        {mode === 'mission' && <Mono>A planner splits the goal into tasks, you approve the plan, and agents work in parallel git worktrees.</Mono>}

        {mode === 'agent' && (
          <View style={{ gap: 8 }}>
            <Label>Agent</Label>
            {agents.map((a) => {
              const p = providers[a.provider];
              const ready = !!p?.installed && p.authState !== 'required';
              const on = agent?.id === a.id;
              return (
                <Card key={a.id} onPress={() => setAgentId(a.id)} accent={on ? PROVIDER_META[a.provider].accent : undefined} style={{ gap: 4, padding: 12 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <ProviderTag provider={a.provider} />
                    <Text style={{ color: T.ink, fontSize: 15, flex: 1 }}>{a.name}</Text>
                    {!ready && <Mono style={{ color: T.sodium }}>{p?.installed ? 'sign-in' : 'not installed'}</Mono>}
                  </View>
                  <Mono numberOfLines={on ? 4 : 1}>
                    {a.model} · {a.description}
                  </Mono>
                </Card>
              );
            })}
          </View>
        )}

        <View style={{ gap: 6 }}>
          <Label>Workspace</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {[{ id: null as string | null, name: 'Scratch' }, ...workspaces].map((w) => (
              <Pressable key={w.id ?? 'none'} onPress={() => setWsId(w.id)}>
                <Text
                  style={{
                    color: wsId === w.id ? T.ink : T.ink2,
                    fontFamily: T.mono,
                    fontSize: 12,
                    borderWidth: 1,
                    borderColor: wsId === w.id ? 'rgba(255,248,236,0.12)' : T.edgeSide,
                    borderTopColor: wsId === w.id ? 'rgba(255,248,236,0.3)' : T.edgeTop,
                    backgroundColor: wsId === w.id ? '#23221F' : T.panel,
                    borderRadius: 9,
                    paddingHorizontal: 11,
                    paddingVertical: 7,
                    overflow: 'hidden',
                  }}
                >
                  {w.name}
                </Text>
              </Pressable>
            ))}
          </View>
          {mode === 'mission' && !wsId && <Mono style={{ color: T.sodium }}>Missions need a git workspace.</Mono>}
        </View>

        <Field value={prompt} onChangeText={setPrompt} placeholder={mode === 'agent' ? 'What should it do?' : 'Describe the goal…'} multiline />
        <Button title={mode === 'agent' ? 'Start run' : 'Start mission'} tone="primary" busy={busy} disabled={!prompt.trim() || (mode === 'agent' ? !agent : !wsId)} onPress={() => void start()} />
        <Mono style={{ color: T.ink3 }}>Runs use the CLIs signed in on your desktop: your existing Claude and Gemini plans. Agents and policies are edited on the desktop (Forge).</Mono>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
