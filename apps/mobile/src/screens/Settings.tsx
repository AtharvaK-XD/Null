import { useEffect, useState } from 'react';
import { Alert, Platform, ScrollView, View } from 'react-native';
import { Button, Card, Code, Header, Label, Mono, Text } from '../components/ui';
import { useNull } from '../lib/hooks';
import { secure } from '../lib/secure';
import { deviceFingerprint, forget, useSession } from '../lib/session';
import { T } from '../theme';

export function Settings() {
  const vault = useSession((s) => s.vault);
  const link = useSession((s) => s.link);
  const detail = useSession((s) => s.linkDetail);
  const coreVersion = useNull((s) => s.coreVersion);
  const hb = useNull((s) => s.heartbeat);
  const [fp, setFp] = useState('');
  useEffect(() => {
    void deviceFingerprint().then(setFp);
  }, []);

  const unpair = () => {
    const go = () => void forget();
    if (Platform.OS === 'web') return go();
    Alert.alert('Forget this desktop?', 'This phone stops syncing. Also revoke it on the desktop under Devices.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Forget', style: 'destructive', onPress: go },
    ]);
  };

  return (
    <View style={{ flex: 1 }}>
      <Header title="Settings" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32, gap: 14 }}>
        <Card style={{ gap: 10 }}>
          <Label style={{ fontWeight: '700' }}>Desktop</Label>
          <Text style={{ color: T.ink, fontSize: 18, fontWeight: '700' }}>{vault?.core.name}</Text>
          <Row k="Link" v={`${link.charAt(0).toUpperCase() + link.slice(1)}${detail ? `, ${detail}` : ''}`} />
          {coreVersion && <Row k="Core" v={`${coreVersion}${hb ? `, ${hb.liveRuns} live, CPU ${hb.cpuPct.toFixed(0)}%` : ''}`} />}
          <Row k="Relay" v={`${vault?.kind ?? ''} ${vault?.relay ?? ''}`.trim()} code />
          <Row k="Allowed" v={(vault?.caps ?? []).map((c) => c.charAt(0).toUpperCase() + c.slice(1)).join(', ')} />
        </Card>
        <Card style={{ gap: 10 }}>
          <Label style={{ fontWeight: '700' }}>This phone</Label>
          <Row k="Key" v={fp} code />
          <Row k="Storage" v={secure.isHardwareBacked ? 'Device keychain' : 'Browser storage (web preview, not secure)'} />
          <Mono style={{ color: T.ink3, fontSize: 12 }}>The desktop lists this key under Devices. If the two differ, revoke the device there.</Mono>
        </Card>
        <Button title="Forget this desktop" tone="danger" onPress={unpair} />
      </ScrollView>
    </View>
  );
}

function Row({ k, v, code }: { k: string; v: string; code?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <Text style={{ color: T.ink3, fontSize: 12.5, width: 64 }}>{k}</Text>
      {code ? (
        <Code style={{ flex: 1, color: T.ink2 }} selectable>
          {v}
        </Code>
      ) : (
        <Text style={{ flex: 1, color: T.ink2, fontSize: 13 }}>{v}</Text>
      )}
    </View>
  );
}
