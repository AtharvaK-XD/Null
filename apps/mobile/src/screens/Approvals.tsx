import { useEffect, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { COLORS } from '@null/protocol';
import { pendingApprovals } from '@null/state';
import { Button, Card, Code, Empty, Header, Lamp, Mono, Well, Text } from '../components/ui';
import { confirmWithBiometrics } from '../lib/biometric';
import { command, useNullShallow } from '../lib/hooks';
import { T } from '../theme';

const RISK = { low: COLORS.green, medium: COLORS.sodium, high: COLORS.red } as const;

/** Pending tool approvals. First answer wins (desktop or any phone). */
export function Approvals({ onOpenRun }: { onOpenRun: (id: string) => void }) {
  const list = useNullShallow((s) => pendingApprovals(s));
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const resolve = async (id: string, risk: 'low' | 'medium' | 'high', decision: 'allow' | 'deny', remember: 'once' | 'run' = 'once') => {
    let biometric = false;
    if (decision === 'allow' && risk === 'high') {
      const b = await confirmWithBiometrics('Approve a high-risk action');
      if (!b.ok) return Alert.alert('Not approved', b.message ?? '');
      biometric = true;
    }
    setBusy(id + decision);
    const r = await command('approval.resolve', { approvalId: id, decision, remember, biometric }, { biometric });
    setBusy(null);
    if (!r.ok) Alert.alert('Null', r.error?.message ?? 'Failed');
    else void Haptics.impactAsync(decision === 'allow' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
  };

  return (
    <View style={{ flex: 1 }}>
      <Header title="Approvals" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 12 }}>
        {list.length === 0 && <Empty>Nothing waiting. Agents that need permission will appear here.</Empty>}
        {list.map((a) => {
          const left = Math.max(0, Math.round((Date.parse(a.expiresAt) - now) / 1000));
          return (
            <Card key={a.id} accent={RISK[a.risk]} style={{ gap: 10, paddingLeft: 16 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Lamp color={RISK[a.risk]}>{a.risk === 'high' ? 'High risk' : a.risk === 'medium' ? 'Medium risk' : 'Low risk'}</Lamp>
                <Text style={{ color: T.ink3, fontSize: 12, fontVariant: ['tabular-nums'] }}>
                  Auto-deny {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
                </Text>
              </View>
              <Text style={{ color: T.ink, fontSize: 16, fontWeight: '700', lineHeight: 22 }}>
                {a.agentName} wants to use <Text style={{ color: T.xenon, fontFamily: T.mono, fontSize: 15 }}>{a.tool}</Text>
              </Text>
              <Well>
                <Code style={{ color: T.ink }} numberOfLines={12} selectable>
                  {a.preview}
                </Code>
              </Well>
              {a.reason ? <Mono style={{ color: T.ink3 }}>{a.reason}</Mono> : null}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button title={a.risk === 'high' ? 'Allow with biometrics' : 'Allow once'} tone="primary" busy={busy === a.id + 'allow'} onPress={() => void resolve(a.id, a.risk, 'allow')} style={{ flex: 1.3 }} />
                <Button title="Deny" tone="danger" busy={busy === a.id + 'deny'} onPress={() => void resolve(a.id, a.risk, 'deny')} style={{ flex: 1 }} />
              </View>
              {a.risk !== 'high' && <Button title="Allow for this run" tone="ghost" onPress={() => void resolve(a.id, a.risk, 'allow', 'run')} />}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Mono style={{ color: T.ink3, fontSize: 11.5, flex: 1 }}>Standing rules are set on the desktop.</Mono>
                <Text style={{ color: T.ink2, fontSize: 12.5 }} onPress={() => onOpenRun(a.runId)}>
                  Open run
                </Text>
              </View>
            </Card>
          );
        })}
      </ScrollView>
    </View>
  );
}
