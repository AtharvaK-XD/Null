import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { COLORS, fmtTokens, fmtUsd } from '@null/protocol';
import { liveRuns, pendingApprovals, systemThroughput, type NullState } from '@null/state';
import VaultDom from '../dom/VaultDom';
import { Label, Mono, Stat, StateBadge } from '../components/ui';
import { useNull, useNullShallow } from '../lib/hooks';
import { useSession } from '../lib/session';
import { T } from '../theme';

const SHOTS = ['overview', 'core', 'board', 'meters'] as const;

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
  const [shot, setShot] = useState<(typeof SHOTS)[number]>('overview');
  const live = useNullShallow((s) => liveRuns(s));
  const approvals = useNull((s) => pendingApprovals(s).length);
  const tps = useNull((s) => systemThroughput(s).total);
  const tokens = useNull((s) => s.ledger.totalTokens);
  const cost = useNull((s) => Object.values(s.ledger.byProvider).reduce((a, p) => a + (p?.costUsd ?? 0), 0));
  const sim = useNull((s) => !!s.providers.sim?.installed && Object.values(s.runs).some((r) => r.provider === 'sim'));

  return (
    <View style={{ flex: 1 }}>
      <View style={st.scene}>
        {scene && <VaultDom state={scene} shot={shot} quality="medium" onSelectRun={async (id) => {
          if (id) onOpenRun(id);
        }} dom={{ scrollEnabled: false, style: { flex: 1, backgroundColor: COLORS.void } }} />}
        <View style={st.shots}>
          {SHOTS.map((s) => (
            <Pressable key={s} onPress={() => setShot(s)} style={[st.shot, shot === s && st.shotOn]}>
              <Text style={[st.shotText, shot === s && { color: T.xenon }]}>{s}</Text>
            </Pressable>
          ))}
        </View>
        {sim && <Text style={st.sim}>SIMULATED DATA</Text>}
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Stat label="Live" value={live.length} />
          <Stat label="Tok/s" value={Math.round(tps)} />
          <Stat label="Tokens" value={fmtTokens(tokens)} />
          <Stat label="API cost" value={fmtUsd(cost)} />
        </View>
        {approvals > 0 && (
          <Pressable onPress={onOpenApprovals} style={st.approvals}>
            <Text style={{ color: T.sodium, fontFamily: T.mono, fontSize: 12, letterSpacing: 1.2 }}>
              {approvals} APPROVAL{approvals > 1 ? 'S' : ''} WAITING →
            </Text>
          </Pressable>
        )}
        <Label>Live agents</Label>
        {live.length === 0 && <Mono>No agents running.</Mono>}
        {live.slice(0, 8).map((r) => (
          <Pressable key={r.id} onPress={() => onOpenRun(r.id)} style={st.liveRow}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: T.ink, fontSize: 14 }} numberOfLines={1}>
                {r.agentName} <Text style={{ color: T.ink3 }}>· {r.title}</Text>
              </Text>
              <Mono numberOfLines={1}>{r.progress?.message ?? r.modelReported ?? r.modelRequested}</Mono>
            </View>
            <StateBadge state={r.state} provider={r.provider} />
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  scene: { height: 360, position: 'relative', overflow: 'hidden', backgroundColor: COLORS.void, borderBottomWidth: 1, borderColor: T.line },
  shots: { position: 'absolute', bottom: 10, left: 10, flexDirection: 'row', gap: 6 },
  shot: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 7, backgroundColor: 'rgba(0,0,0,0.55)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  shotOn: { borderColor: 'rgba(244,241,234,0.5)' },
  shotText: { color: T.ink2, fontFamily: T.mono, fontSize: 10, letterSpacing: 1.2, textTransform: 'uppercase' },
  sim: { position: 'absolute', top: 10, right: 10, color: COLORS.sim, fontFamily: T.mono, fontSize: 9.5, letterSpacing: 1.4, borderWidth: 1, borderColor: `${COLORS.sim}66`, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  approvals: { borderWidth: 1, borderColor: `${T.sodium}66`, backgroundColor: `${T.sodium}12`, padding: 12, borderRadius: 12 },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderColor: T.line },
});
