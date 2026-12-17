import { useEffect, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { COLORS } from '@null/protocol';
import { pendingApprovals } from '@null/state';
import { Button, Card, Empty, Header, Label, Mono } from '../components/ui';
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
            <Card key={a.id} accent={RISK[a.risk]} style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ color: RISK[a.risk], fontFamily: T.mono, fontSize: 11, letterSpacing: 1.2 }}>
                  {a.risk.toUpperCase()} RISK · {a.tool}
                </Text>
                <Mono>auto-deny {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</Mono>
              </View>
              <Text style={{ color: T.ink, fontSize: 14 }} onPress={() => onOpenRun(a.runId)}>
                {a.agentName} <Text style={{ color: T.ink3 }}>· open run ›</Text>
              </Text>
              <View style={{ backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 8, padding: 10 }}>
                <Mono style={{ color: T.ink }} numberOfLines={12}>
                  {a.preview}
                </Mono>
              </View>
              <Label>{a.reason}</Label>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button title={a.risk === 'high' ? 'Allow (Face ID)' : 'Allow once'} tone="primary" busy={busy === a.id + 'allow'} onPress={() => void resolve(a.id, a.risk, 'allow')} style={{ flex: 1.3 }} />
                <Button title="Deny" tone="danger" busy={busy === a.id + 'deny'} onPress={() => void resolve(a.id, a.risk, 'deny')} style={{ flex: 1 }} />
              </View>
              {a.risk !== 'high' && <Button title="Allow for this run" tone="ghost" onPress={() => void resolve(a.id, a.risk, 'allow', 'run')} />}
              <Mono style={{ color: T.ink3 }}>“Always allow” rules can only be set on the desktop.</Mono>
            </Card>
          );
        })}
      </ScrollView>
    </View>
  );
}
