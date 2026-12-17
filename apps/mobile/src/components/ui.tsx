import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { PROVIDER_META, STATE_STYLE, resolveStateColor, type ProviderId, type RunState } from '@null/protocol';
import { T } from '../theme';

export function Label({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.label, style]}>{children}</Text>;
}

export function Mono({ children, style, numberOfLines }: { children: ReactNode; style?: StyleProp<TextStyle>; numberOfLines?: number }) {
  return (
    <Text style={[s.mono, style]} numberOfLines={numberOfLines}>
      {children}
    </Text>
  );
}

export function Card({ children, style, onPress, accent }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accent?: string }) {
  const body = <View style={[s.card, accent ? { borderColor: `${accent}55` } : null, style]}>{children}</View>;
  return onPress ? (
    <Pressable onPress={onPress} style={({ pressed }) => (pressed ? { opacity: 0.7 } : null)}>
      {body}
    </Pressable>
  ) : (
    body
  );
}

export function Button({
  title,
  onPress,
  tone = 'default',
  disabled,
  busy,
  style,
}: {
  title: string;
  onPress: () => void;
  tone?: 'default' | 'primary' | 'danger' | 'ghost';
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const fg = tone === 'primary' ? '#000' : tone === 'danger' ? T.bad : tone === 'ghost' ? T.ink2 : T.ink;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        s.btn,
        tone === 'primary' && { backgroundColor: T.xenon, borderColor: T.xenon },
        tone === 'danger' && { borderColor: `${T.bad}66` },
        tone === 'ghost' && { borderColor: 'transparent', backgroundColor: 'transparent' },
        (disabled || busy) && { opacity: 0.4 },
        pressed && { opacity: 0.7 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={fg} size="small" /> : <Text style={[s.btnText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field(p: TextInputProps) {
  return <TextInput placeholderTextColor={T.ink3} {...p} style={[s.input, p.multiline && { minHeight: 96, textAlignVertical: 'top' }, p.style]} />;
}

export function Dot({ color, size = 7 }: { color: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size, backgroundColor: color, shadowColor: color, shadowOpacity: 0.9, shadowRadius: 6 }} />;
}

export function StateBadge({ state, provider }: { state: RunState; provider: ProviderId }) {
  const c = resolveStateColor(state, provider);
  return (
    <View style={s.row}>
      <Dot color={c} size={6} />
      <Text style={[s.badge, { color: c }]}>{STATE_STYLE[state].label}</Text>
    </View>
  );
}

export function ProviderTag({ provider }: { provider: ProviderId }) {
  const m = PROVIDER_META[provider];
  return <Text style={[s.tag, { color: m.accent, borderColor: `${m.accent}55` }]}>{m.short}</Text>;
}

export function Stat({ label, value, accent }: { label: string; value: ReactNode; accent?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Label>{label}</Label>
      <Text style={[s.stat, accent ? { color: accent } : null]}>{value}</Text>
    </View>
  );
}

export function Bar({ value, color = T.xenon }: { value: number; color?: string }) {
  return (
    <View style={s.barTrack}>
      <View style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, height: '100%', backgroundColor: color, borderRadius: 2 }} />
    </View>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <Text style={s.empty}>{children}</Text>;
}

export function Header({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View style={s.header}>
      <Text style={s.h1}>{title}</Text>
      {right}
    </View>
  );
}

export const s = StyleSheet.create({
  label: { fontFamily: T.mono, fontSize: 10, letterSpacing: 1.4, textTransform: 'uppercase', color: T.ink2 },
  mono: { fontFamily: T.mono, fontSize: 11.5, color: T.ink2 },
  card: { backgroundColor: T.panel, borderColor: T.line, borderWidth: StyleSheet.hairlineWidth * 2, borderRadius: 14, padding: 14 },
  btn: { minHeight: 42, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: 'rgba(255,255,255,0.05)', alignItems: 'center', justifyContent: 'center' },
  btnText: { fontFamily: T.mono, fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase' },
  input: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: 'rgba(0,0,0,0.4)', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: T.ink, fontSize: 15 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { fontFamily: T.mono, fontSize: 10, letterSpacing: 1.2, textTransform: 'uppercase' },
  tag: { fontFamily: T.mono, fontSize: 9.5, letterSpacing: 1.2, borderWidth: 1, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  stat: { fontFamily: T.mono, fontSize: 19, color: T.ink, marginTop: 2 },
  barTrack: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.07)', overflow: 'hidden' },
  empty: { color: T.ink3, textAlign: 'center', paddingVertical: 36, fontSize: 13 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 8, paddingBottom: 12 },
  h1: { color: T.ink, fontSize: 26, fontWeight: '300', letterSpacing: 4, textTransform: 'uppercase' },
});
