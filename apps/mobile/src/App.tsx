import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { pendingApprovals } from '@null/state';
import { Dot, tick } from './components/ui';
import { useNull } from './lib/hooks';
import { boot, useSession } from './lib/session';
import { Approvals } from './screens/Approvals';
import { Launch } from './screens/Launch';
import { Ledger } from './screens/Ledger';
import { Pair } from './screens/Pair';
import { RunDetail } from './screens/RunDetail';
import { Runs } from './screens/Runs';
import { Settings } from './screens/Settings';
import { Vault } from './screens/Vault';
import { T } from './theme';

type Tab = 'vault' | 'runs' | 'approvals' | 'launch' | 'ledger' | 'settings';
const TABS: { id: Tab; label: string }[] = [
  { id: 'vault', label: 'Vault' },
  { id: 'runs', label: 'Runs' },
  { id: 'approvals', label: 'Inbox' },
  { id: 'launch', label: 'Launch' },
  { id: 'ledger', label: 'Ledger' },
  { id: 'settings', label: 'More' },
];
const LINK_COLOR = { online: T.ok, connecting: T.sodium, offline: T.bad, unauthorized: T.bad } as const;

function initialTab(): Tab {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('tab') : null;
  return TABS.some((t) => t.id === q) ? (q as Tab) : 'vault';
}

function Shell() {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [stack, setStack] = useState<string[]>([]);
  const link = useSession((s) => s.link);
  const approvals = useNull((s) => pendingApprovals(s).length);
  const open = (id: string) => setStack((x) => [...x, id]);
  const top = stack[stack.length - 1];

  return (
    <View style={{ flex: 1 }}>
      <View style={st.bar}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
          <Image source={require('../assets/mark.png')} style={{ width: 20, height: 20 }} accessibilityIgnoresInvertColors />
          <Text style={st.brand}>NULL</Text>
        </View>
        <View style={st.linkPill} accessibilityLabel={`Desktop link ${link}`}>
          <Dot color={LINK_COLOR[link]} size={6} pulse={link === 'connecting'} />
          <Text style={st.link}>{link}</Text>
        </View>
      </View>
      <View style={{ flex: 1 }}>
        {top ? (
          <RunDetail key={top} runId={top} onClose={() => setStack((x) => x.slice(0, -1))} onOpen={open} />
        ) : (
          <>
            {tab === 'vault' && <Vault onOpenRun={open} onOpenApprovals={() => setTab('approvals')} />}
            {tab === 'runs' && <Runs onOpen={open} />}
            {tab === 'approvals' && <Approvals onOpenRun={open} />}
            {tab === 'launch' && <Launch onStarted={(id) => (id ? open(id) : setTab('runs'))} />}
            {tab === 'ledger' && <Ledger />}
            {tab === 'settings' && <Settings />}
          </>
        )}
      </View>
      <View style={st.tabs}>
        {TABS.map((t) => {
          const on = tab === t.id && !top;
          return (
            <Pressable
              key={t.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => {
                if (!on) tick();
                setStack([]);
                setTab(t.id);
              }}
              style={st.tab}
            >
              {/* Indicator lamp above the active tab */}
              <View style={[st.lamp, on && st.lampOn]} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text style={[st.tabText, on && { color: T.ink }]}>{t.label}</Text>
                {t.id === 'approvals' && approvals > 0 && <Text style={st.badge}>{approvals}</Text>}
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function App() {
  const phase = useSession((s) => s.phase);
  useEffect(() => {
    void boot();
  }, []);
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <SafeAreaView style={{ flex: 1, backgroundColor: T.bg }} edges={['top', 'bottom']}>
        {phase === 'loading' ? null : phase === 'paired' ? <Shell /> : <Pair />}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 10 },
  brand: { color: T.xenon, fontSize: 15, letterSpacing: 7, fontWeight: '300', textShadowColor: 'rgba(244,241,234,0.35)', textShadowRadius: 8 },
  linkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    backgroundColor: T.panel,
    borderWidth: 1,
    borderColor: T.edgeSide,
    borderTopColor: T.edgeTop,
    borderBottomColor: T.edgeBottom,
  },
  link: { color: T.ink2, fontFamily: T.mono, fontSize: 9.5, letterSpacing: 1.3, textTransform: 'uppercase' },
  tabs: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderColor: T.edgeTop,
    backgroundColor: '#0B0B0A',
    boxShadow: '0 -10px 24px -8px rgba(0,0,0,0.9), inset 0 1px 0 rgba(255,248,236,0.04)',
  },
  tab: { flex: 1, alignItems: 'center', paddingTop: 0, paddingBottom: 12, gap: 9 },
  lamp: { width: 22, height: 2, borderBottomLeftRadius: 2, borderBottomRightRadius: 2, backgroundColor: 'rgba(255,255,255,0.04)' },
  lampOn: { backgroundColor: T.xenon, boxShadow: '0 0 10px rgba(244,241,234,0.9), 0 2px 14px rgba(244,241,234,0.5)' },
  tabText: { color: T.ink3, fontFamily: T.mono, fontSize: 9.5, letterSpacing: 1, textTransform: 'uppercase' },
  badge: {
    color: '#120a02',
    backgroundColor: T.sodium,
    fontFamily: T.mono,
    fontSize: 9,
    fontWeight: '700',
    minWidth: 15,
    textAlign: 'center',
    paddingHorizontal: 4,
    borderRadius: 8,
    overflow: 'hidden',
    boxShadow: `0 0 8px ${T.sodium}`,
  },
});
