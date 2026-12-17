import { useEffect, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Button, Card, Dot, Field, Label, Mono, Text } from '../components/ui';
import { abortPairing, pair, useSession } from '../lib/session';
import { T } from '../theme';

/** Pair with a desktop: scan the QR from Devices, compare the 6-digit code, wait for approval. */
export function Pair() {
  const phase = useSession((s) => s.phase);
  const sas = useSession((s) => s.sas);
  const error = useSession((s) => s.error);
  const pairLink = useSession((s) => s.pairLink);
  const pairRelay = useSession((s) => s.pairRelay);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (phase !== 'pairing' || pairLink === 'online') return;
    const t = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(t);
  }, [phase, pairLink]);
  const [code, setCode] = useState('');
  const [name, setName] = useState(Platform.OS === 'ios' ? 'iPhone' : Platform.OS === 'android' ? 'Android' : 'Browser');
  const [scanning, setScanning] = useState(false);
  const [perm, requestPerm] = useCameraPermissions();

  const go = (c: string) => {
    setScanning(false);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    void pair(c, name);
  };

  if (phase === 'pairing') {
    const reached = pairLink === 'online';
    return (
      <View style={st.center}>
        <Label>{reached ? 'Compare with your desktop' : 'Reaching your desktop'}</Label>
        {/* The code on split-flap tiles, like the board in the vault */}
        <View style={[st.flaps, !reached && { opacity: 0.25 }]} accessible accessibilityLabel={`Code ${sas?.split('').join(' ') ?? 'not ready'}`}>
          {(sas ?? '      ').split('').map((ch, i) => (
            <View key={i} style={[st.flap, i === 3 && { marginLeft: 10 }]}>
              <View style={st.flapTop} />
              <Text style={st.flapText}>{ch.trim() || '·'}</Text>
              <View style={st.flapSplit} />
            </View>
          ))}
        </View>
        <View style={st.status}>
          <Dot color={reached ? T.ok : pairLink === 'offline' ? T.bad : T.sodium} size={8} pulse={!reached} />
          <Text style={st.statusText}>
            {reached ? 'Connected to the relay' : pairLink === 'offline' ? "Can't reach the relay. Retrying…" : 'Connecting to the relay…'}
          </Text>
        </View>
        <Mono style={{ marginTop: 6, textAlign: 'center' }}>{pairRelay}</Mono>
        <Text style={st.copy}>
          {reached
            ? `The desktop now shows a request from “${name}”. Approve it only if both screens show this same code. If they differ, reject it: someone else may be trying to pair.`
            : slow
              ? 'Still not through. Check that this phone is on the same Wi-Fi as the desktop (or both are on Tailscale), and that the desktop firewall allows Null. Opening the address above in the phone browser with http:// should show “Upgrade Required”.'
              : 'The desktop will show this code once the phone gets through.'}
        </Text>
        {reached && <Mono style={{ marginTop: 18 }}>Waiting for the desktop to approve</Mono>}
        <Button title="Cancel" tone="ghost" onPress={abortPairing} style={{ marginTop: 24 }} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={st.wrap} keyboardShouldPersistTaps="handled">
        <Image source={require('../../assets/mark.png')} style={st.mark} accessibilityIgnoresInvertColors />
        <Text style={st.logo}>NULL</Text>
        <Text style={st.tag}>Your agents, from anywhere.</Text>

        <Card style={{ gap: 12 }}>
          <Label style={{ fontWeight: '700' }}>1. On the desktop</Label>
          <Text style={st.copy}>Open Null, go to Devices, turn on the relay and press Show pairing code.</Text>

          <Label style={{ fontWeight: '700' }}>2. Scan or paste the code</Label>
          {scanning && perm?.granted ? (
            <View style={st.camera}>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={({ data }) => {
                  if (data.startsWith('null1:')) go(data);
                }}
              />
              <View style={st.reticle} pointerEvents="none" />
            </View>
          ) : (
            Platform.OS !== 'web' && (
              <Button
                title="Scan QR code"
                tone="primary"
                onPress={async () => {
                  const p = perm?.granted ? perm : await requestPerm();
                  if (p.granted) setScanning(true);
                }}
              />
            )
          )}
          <Field value={code} onChangeText={setCode} placeholder="null1:…" autoCapitalize="none" autoCorrect={false} multiline style={{ fontFamily: T.mono, fontSize: 12 }} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              title="Paste"
              onPress={async () => setCode((await Clipboard.getStringAsync()).trim())}
              style={{ flex: 1 }}
            />
            <Button title="Pair" tone={Platform.OS === 'web' ? 'primary' : 'default'} disabled={!code.trim().startsWith('null1:')} onPress={() => go(code)} style={{ flex: 1 }} />
          </View>

          <Label style={{ fontWeight: '700' }}>Name this phone</Label>
          <Field value={name} onChangeText={setName} maxLength={60} />
        </Card>

        {error && <Text style={st.error}>{error}</Text>}

        <Text style={st.fine}>
          Pairing exchanges public keys only. Everything between this phone and your desktop is end-to-end encrypted; the relay forwards ciphertext. Your AI subscriptions and their
          logins never leave the desktop.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  wrap: { padding: 20, gap: 16, paddingTop: 40 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  mark: { width: 72, height: 72, marginBottom: 14 },
  logo: { color: T.xenon, fontSize: 40, fontWeight: '700', letterSpacing: 10, textShadowColor: 'rgba(244,241,234,0.3)', textShadowRadius: 14 },
  tag: { color: T.ink2, fontSize: 14, marginTop: -8, marginBottom: 8 },
  copy: { color: T.ink2, fontSize: 13.5, lineHeight: 20, marginTop: 14 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flaps: { flexDirection: 'row', gap: 5, marginVertical: 20 },
  flap: {
    width: 40,
    height: 56,
    borderRadius: 6,
    backgroundColor: '#121211',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.9)',
    borderTopColor: 'rgba(255,248,236,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    boxShadow: '0 6px 12px -4px rgba(0,0,0,0.9)',
  },
  flapTop: { position: 'absolute', left: 0, right: 0, top: 0, height: '50%', backgroundColor: 'rgba(255,248,236,0.035)' },
  flapText: { color: T.xenon, fontFamily: T.mono, fontSize: 32 },
  flapSplit: { position: 'absolute', left: 0, right: 0, top: '50%', height: 1.5, marginTop: -0.75, backgroundColor: '#000' },
  statusText: { color: T.ink, fontSize: 14 },
  camera: { height: 260, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000' },
  reticle: { position: 'absolute', left: '20%', right: '20%', top: '15%', bottom: '15%', borderWidth: 2, borderColor: 'rgba(244,241,234,0.7)', borderRadius: 14 },
  error: { color: T.bad, fontSize: 13, lineHeight: 19 },
  fine: { color: T.ink3, fontSize: 11.5, lineHeight: 17 },
});
