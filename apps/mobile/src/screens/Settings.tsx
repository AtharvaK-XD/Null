import { useEffect, useState } from 'react';
import { Alert, Platform, ScrollView, Text, View } from 'react-native';
import { Button, Card, Header, Label, Mono } from '../components/ui';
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
        <Card style={{ gap: 6 }}>
          <Label>Desktop</Label>
          <Text style={{ color: T.ink, fontSize: 16 }}>{vault?.core.name}</Text>
          <Mono>
            link {link}
            {detail ? ` · ${detail}` : ''}
          </Mono>
          {coreVersion && <Mono>core {coreVersion}{hb ? ` · ${hb.liveRuns} live · cpu ${hb.cpuPct.toFixed(0)}%` : ''}</Mono>}
          <Mono>relay {vault?.kind} · {vault?.relay}</Mono>
          <Mono>permissions {vault?.caps.join(' · ')}</Mono>
        </Card>
        <Card style={{ gap: 6 }}>
          <Label>This phone</Label>
          <Mono>key {fp}</Mono>
          <Mono>{secure.isHardwareBacked ? 'keys in the device keychain' : 'web preview: keys in browser storage (not secure)'}</Mono>
          <Mono style={{ color: T.ink3 }}>The desktop shows this key under Devices. If they differ, revoke the device there.</Mono>
        </Card>
        <Button title="Forget this desktop" tone="danger" onPress={unpair} />
      </ScrollView>
    </View>
  );
}
