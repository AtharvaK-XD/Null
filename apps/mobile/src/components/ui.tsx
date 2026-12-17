import { useEffect, useRef, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { PROVIDER_META, STATE_STYLE, resolveStateColor, type ProviderId, type RunState } from '@null/protocol';
import { T } from '../theme';

/** A light tap under the finger, on devices that have a haptic engine. */
export const tick = (): void => {
  if (Platform.OS !== 'web') void Haptics.selectionAsync().catch(() => undefined);
};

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

/** Smoked glass panel. `accent` tints the edge and adds a lit stripe down the left side. */
export function Card({ children, style, onPress, accent }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accent?: string }) {
  const inner = (pressed: boolean) => (
    <View style={[s.card, accent ? { borderColor: `${accent}40`, borderTopColor: `${accent}66` } : null, pressed && s.cardPressed, style]}>
      {accent ? <View style={[s.stripe, { backgroundColor: accent, boxShadow: `0 0 10px ${accent}` }]} /> : null}
      {children}
    </View>
  );
  return onPress ? (
    <Pressable
      onPress={() => {
        tick();
        onPress();
      }}
    >
      {({ pressed }) => inner(pressed)}
    </Pressable>
  ) : (
    inner(false)
  );
}

/** Recessed well for code, previews and inputs: dark and sunk below the glass. */
export function Well({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.well, style]}>{children}</View>;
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
  const fg = tone === 'primary' ? '#0A0A0A' : tone === 'danger' ? T.bad : tone === 'ghost' ? T.ink2 : T.ink;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        tick();
        onPress();
      }}
      disabled={disabled || busy}
      style={({ pressed }) => [
        s.btn,
        tone === 'primary' && s.btnPrimary,
        tone === 'danger' && s.btnDanger,
        tone === 'ghost' && s.btnGhost,
        (disabled || busy) && { opacity: 0.4 },
        pressed && tone !== 'ghost' && s.btnPressed,
        pressed && tone === 'ghost' && { opacity: 0.6 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={fg} size="small" /> : <Text style={[s.btnText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field(p: TextInputProps) {
  return <TextInput placeholderTextColor={T.ink3} selectionColor={T.xenon} {...p} style={[s.input, p.multiline && { minHeight: 96, textAlignVertical: 'top' }, p.style]} />;
}

/** An LED: lit core, glow around it, and a pin-prick highlight. `pulse` breathes it, unless the user prefers less motion. */
export function Dot({ color, size = 7, pulse }: { color: string; size?: number; pulse?: boolean }) {
  const a = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!pulse) return;
    let loop: Animated.CompositeAnimation | null = null;
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce || cancelled) return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(a, { toValue: 0.35, duration: 900, useNativeDriver: Platform.OS !== 'web' }),
          Animated.timing(a, { toValue: 1, duration: 900, useNativeDriver: Platform.OS !== 'web' }),
        ]),
      );
      loop.start();
    });
    return () => {
      cancelled = true;
      loop?.stop();
    };
  }, [pulse, a]);
  return (
    <Animated.View
      style={{
        width: size,
        height: size,
        borderRadius: size,
        backgroundColor: color,
        opacity: a,
        boxShadow: `0 0 ${size + 2}px ${color}, 0 0 ${Math.round(size / 2)}px ${color}`,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View style={{ width: size * 0.34, height: size * 0.34, borderRadius: size, backgroundColor: 'rgba(255,255,255,0.75)', marginTop: -size * 0.2, marginLeft: -size * 0.2 }} />
    </Animated.View>
  );
}

const LIVE_STATES: ReadonlySet<RunState> = new Set<RunState>(['starting', 'thinking', 'tool', 'delegating', 'awaiting_approval']);

export function StateBadge({ state, provider }: { state: RunState; provider: ProviderId }) {
  const c = resolveStateColor(state, provider);
  return (
    <View style={s.row}>
      <Dot color={c} size={6} pulse={LIVE_STATES.has(state)} />
      <Text style={[s.badge, { color: c }]}>{STATE_STYLE[state].label}</Text>
    </View>
  );
}

/** Provider plate: engraved short name on a tinted chip. */
export function ProviderTag({ provider }: { provider: ProviderId }) {
  const m = PROVIDER_META[provider];
  return <Text style={[s.tag, { color: m.accent, borderColor: `${m.accent}55`, backgroundColor: `${m.accent}12` }]}>{m.short}</Text>;
}

export function Stat({ label, value, accent }: { label: string; value: ReactNode; accent?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Label>{label}</Label>
      <Text style={[s.stat, accent ? { color: accent } : null]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

/** Instrument strip: stats side by side in one glass panel, separated by hairlines. */
export function StatStrip({ items }: { items: { label: string; value: ReactNode; accent?: string }[] }) {
  return (
    <View style={[s.card, { flexDirection: 'row', paddingVertical: 12, paddingHorizontal: 0 }]}>
      {items.map((it, i) => (
        <View key={it.label} style={[{ flex: 1, paddingHorizontal: 12 }, i > 0 && { borderLeftWidth: 1, borderColor: T.line }]}>
          <Stat label={it.label} value={it.value} accent={it.accent} />
        </View>
      ))}
    </View>
  );
}

/** A thin glass tube with a lit fill. */
export function Bar({ value, color = T.xenon }: { value: number; color?: string }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <View style={s.barTrack}>
      <View style={{ width: `${v * 100}%`, height: '100%', backgroundColor: color, borderRadius: 3, boxShadow: v > 0 ? `0 0 8px ${color}88` : undefined }} />
    </View>
  );
}

/** Segmented selector cut into one glass bar, the active segment lit from inside. */
export function Segmented<V extends string>({ value, options, onChange, style }: { value: V; options: readonly V[]; onChange: (v: V) => void; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[s.seg, style]}>
      {options.map((o) => {
        const on = o === value;
        return (
          <Pressable
            key={o}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => {
              if (!on) tick();
              onChange(o);
            }}
            style={[s.segItem, on && s.segOn]}
          >
            <Text style={[s.segText, on && { color: T.ink }]}>{o}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Vertical fade to the background, stacked from thin bands (no gradient dependency). */
export function Fade({ height = 48, to = T.bg, style }: { height?: number; to?: string; style?: StyleProp<ViewStyle> }) {
  const bands = 12;
  return (
    <View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, bottom: 0, height }, style]}>
      {Array.from({ length: bands }, (_, i) => (
        <View key={i} style={{ flex: 1, backgroundColor: to, opacity: ((i + 1) / bands) ** 1.6 }} />
      ))}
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
  card: {
    backgroundColor: T.panel,
    borderWidth: 1,
    borderColor: T.edgeSide,
    borderTopColor: T.edgeTop,
    borderBottomColor: T.edgeBottom,
    borderRadius: 14,
    padding: 14,
    overflow: 'hidden',
    boxShadow: T.glassShadow,
  },
  cardPressed: { backgroundColor: T.panel2, transform: [{ scale: 0.99 }] },
  stripe: { position: 'absolute', left: 0, top: 10, bottom: 10, width: 2, borderRadius: 2 },
  well: { backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 9, padding: 10, borderWidth: 1, borderColor: 'rgba(0,0,0,0.8)', borderBottomColor: 'rgba(255,255,255,0.05)', boxShadow: T.wellShadow },
  btn: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    borderTopColor: 'rgba(255,248,236,0.16)',
    borderBottomColor: 'rgba(0,0,0,0.8)',
    backgroundColor: '#1A1918',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 1px 0 rgba(0,0,0,0.8), 0 6px 14px -6px rgba(0,0,0,0.9)',
  },
  btnPrimary: {
    backgroundColor: T.xenon,
    borderColor: '#d9d4c9',
    borderTopColor: '#ffffff',
    borderBottomColor: '#a39d92',
    boxShadow: '0 0 18px rgba(244,241,234,0.18), 0 6px 14px -6px rgba(0,0,0,0.9)',
  },
  btnDanger: { borderColor: `${T.bad}55`, borderTopColor: `${T.bad}88`, backgroundColor: '#1a1110' },
  btnGhost: { borderColor: 'transparent', borderTopColor: 'transparent', borderBottomColor: 'transparent', backgroundColor: 'transparent', boxShadow: 'none' },
  btnPressed: { transform: [{ translateY: 1 }], boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.6)', opacity: 0.92 },
  btnText: { fontFamily: T.mono, fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase' },
  input: {
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.85)',
    borderBottomColor: 'rgba(255,255,255,0.07)',
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: T.ink,
    fontSize: 15,
    boxShadow: T.wellShadow,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badge: { fontFamily: T.mono, fontSize: 10, letterSpacing: 1.2, textTransform: 'uppercase' },
  tag: { fontFamily: T.mono, fontSize: 9.5, letterSpacing: 1.2, borderWidth: 1, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1, overflow: 'hidden' },
  stat: { fontFamily: T.mono, fontSize: 19, color: T.ink, marginTop: 3 },
  barTrack: { height: 6, borderRadius: 3, backgroundColor: 'rgba(0,0,0,0.6)', borderWidth: 1, borderColor: 'rgba(0,0,0,0.8)', borderBottomColor: 'rgba(255,255,255,0.06)', overflow: 'hidden', boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.8)' },
  seg: { flexDirection: 'row', padding: 3, gap: 2, borderRadius: 10, backgroundColor: 'rgba(8,8,8,0.72)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)', borderTopColor: 'rgba(255,248,236,0.12)' },
  segItem: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 7 },
  segOn: { backgroundColor: '#23221F', borderWidth: 1, borderColor: 'rgba(255,248,236,0.08)', borderTopColor: 'rgba(255,248,236,0.2)', margin: -1, boxShadow: '0 2px 6px rgba(0,0,0,0.7)' },
  segText: { color: T.ink3, fontFamily: T.mono, fontSize: 10, letterSpacing: 1.2, textTransform: 'uppercase' },
  empty: { color: T.ink3, textAlign: 'center', paddingVertical: 36, paddingHorizontal: 20, fontSize: 13, lineHeight: 19 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 8, paddingBottom: 12 },
  h1: { color: T.ink, fontSize: 26, fontWeight: '300', letterSpacing: 4, textTransform: 'uppercase' },
});
