import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { pendingApprovals } from '@null/state';
import { Dot } from './components/ui';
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
        <Text style={st.brand}>NULL</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Dot color={LINK_COLOR[link]} size={6} />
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
        {TABS.map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.id }}
            onPress={() => {
              setStack([]);
              setTab(t.id);
            }}
            style={st.tab}
          >
            <Text style={[st.tabText, tab === t.id && !top && { color: T.xenon }]}>
              {t.label}
              {t.id === 'approvals' && approvals > 0 && <Text style={st.badge}> {approvals}</Text>}
            </Text>
          </Pressable>
        ))}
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
  brand: { color: T.xenon, fontSize: 15, letterSpacing: 7, fontWeight: '300' },
  link: { color: T.ink2, fontFamily: T.mono, fontSize: 10, letterSpacing: 1.2, textTransform: 'uppercase' },
  tabs: { flexDirection: 'row', borderTopWidth: 1, borderColor: T.line, backgroundColor: '#08090A' },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 12 },
  tabText: { color: T.ink3, fontFamily: T.mono, fontSize: 10, letterSpacing: 1, textTransform: 'uppercase' },
  badge: { color: T.sodium, fontWeight: '700' },
});
