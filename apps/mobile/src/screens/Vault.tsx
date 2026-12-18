import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { COLORS, fmtCountdown, fmtTokens, planWindowStatus, resolveStateColor } from '@null/protocol';
import { liveRuns, pendingApprovals, systemThroughput, type NullState } from '@null/state';
import VaultDom from '../dom/VaultDom';
import { Card, Dot, Fade, Label, Lamp, Mono, Segmented, StatStrip, StateBadge, tick, Text } from '../components/ui';
import { useNull, useNullShallow } from '../lib/hooks';
import { useSession } from '../lib/session';
import { T } from '../theme';

const SHOTS = ['wide', 'core', 'board', 'meters'] as const;

/** Throttled copy of the state without transcripts, for the 3D view. */
function useSceneState(hz: number): NullState | null {
  const client = useSession((s) => s.client);
  const [snap, setSnap] = useState<NullState | null>(null);
  const last = useRef(0);
  useEffect(() => {
    if (!client) return;
    const slim = (s: NullState): NullState => ({
      ...s,
      runs: Object.fromEntries(Object.entries(s.runs).map(([k, r]) => [k, { ...r, timeline: [], textTail: '', final: null, init: null }])),
      ticker: s.ticker.slice(-8),
    });
    let timer: ReturnType<typeof setTimeout> | null = null;
    const push = () => {
      last.current = Date.now();
      setSnap(slim(client.store.getState().state));
    };
    push();
    const unsub = client.store.subscribe(() => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        push();
      }, Math.max(0, 1000 / hz - (Date.now() - last.current)));
    });
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, [client, hz]);
  return snap;
}

export function Vault({ onOpenRun, onOpenApprovals }: { onOpenRun: (id: string) => void; onOpenApprovals: () => void }) {
  const scene = useSceneState(Platform.OS === 'web' ? 4 : 1.5);
  const [shot, setShot] = useState<(typeof SHOTS)[number]>('wide');
  const live = useNullShallow((s) => liveRuns(s));
  const approvals = useNull((s) => pendingApprovals(s).length);
  const tps = useNull((s) => systemThroughput(s).total);
  const tokens = useNull((s) => s.ledger.totalTokens);
  const claude = useNull((s) => s.quota['claude-code']);
  const win = planWindowStatus(claude);
  const sim = useNull((s) => !!s.providers.sim?.installed && Object.values(s.runs).some((r) => r.provider === 'sim'));

  return (
    <View style={{ flex: 1 }}>
      <View style={st.scene}>
        {scene && <VaultDom state={scene} shot={shot === 'wide' ? 'overview' : shot} quality="medium" onSelectRun={async (id) => {
          if (id) onOpenRun(id);
        }} dom={{ scrollEnabled: false, style: { flex: 1, backgroundColor: COLORS.void } }} />}
        <Fade height={70} />
        <Segmented value={shot} options={SHOTS} onChange={setShot} style={st.shots} />
        {sim && <Lamp color={COLORS.sim} style={st.sim}>Simulated</Lamp>}
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <StatStrip
          items={[
            { label: 'Live', value: live.length },
            { label: 'Tokens/s', value: Math.round(tps) },
            { label: 'Tokens', value: fmtTokens(tokens) },
            { label: win.kind === 'limited' ? 'Claude limit' : 'Claude 5h', value: win.kind === 'fresh' ? 'Fresh' : fmtCountdown(win.msLeft), accent: win.kind === 'limited' ? T.sodium : undefined },
          ]}
        />
        {approvals > 0 && (
          <Pressable
            onPress={() => {
              tick();
              onOpenApprovals();
            }}
            style={({ pressed }) => [st.approvals, pressed && { opacity: 0.8 }]}
          >
            <Dot color={T.sodium} size={8} pulse />
            <Text style={st.approvalsText}>
              {approvals} approval{approvals > 1 ? 's' : ''} waiting
            </Text>
            <Text style={[st.approvalsText, { flex: 0, color: `${T.sodium}aa`, fontWeight: 'normal' }]}>Review</Text>
          </Pressable>
        )}
        <Label style={{ marginTop: 4, fontWeight: '700' }}>Live agents</Label>
        {live.length === 0 && <Mono>No agents running. Start one from the Launch tab.</Mono>}
        <View style={{ gap: 8 }}>
          {live.slice(0, 8).map((r) => (
            <Card key={r.id} accent={resolveStateColor(r.state, r.provider)} onPress={() => onOpenRun(r.id)} style={st.liveRow}>
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ color: T.ink, fontSize: 14.5, fontWeight: '700' }} numberOfLines={1}>
                  {r.agentName}
                </Text>
                <Text style={{ color: T.ink2, fontSize: 12.5 }} numberOfLines={1}>
                  {r.title}
                </Text>
                <Mono numberOfLines={1} style={{ color: T.ink3, fontSize: 12 }}>{r.progress?.message ?? r.modelReported ?? r.modelRequested}</Mono>
              </View>
              <StateBadge state={r.state} provider={r.provider} />
            </Card>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  scene: { height: 380, position: 'relative', overflow: 'hidden', backgroundColor: COLORS.void },
  shots: { position: 'absolute', bottom: 12, alignSelf: 'center' },
  sim: { position: 'absolute', top: 10, right: 10 },
  approvals: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: `${T.sodium}44`,
    borderTopColor: `${T.sodium}88`,
    backgroundColor: '#160f08',
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 13,
    boxShadow: `0 0 24px -6px ${T.sodium}55, 0 10px 24px -12px rgba(0,0,0,0.9)`,
  },
  approvalsText: { color: T.sodium, fontSize: 14, fontWeight: '700', flex: 1 },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingLeft: 16 },
});
