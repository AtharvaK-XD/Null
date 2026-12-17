import { COLORS } from '@null/protocol';

/**
 * The phone is a pocket instrument for the vault: smoked glass panels, engraved mono labels,
 * small LEDs for state. Every surface is lit from above, so tops catch light and bottoms fall into shadow.
 */
export const T = {
  bg: COLORS.void,
  panel: '#0E0E0D',
  panel2: '#141413',
  line: 'rgba(255,255,255,0.07)',
  ink: COLORS.textPrimary,
  ink2: COLORS.textSecondary,
  ink3: COLORS.textTertiary,
  xenon: COLORS.xenon,
  sodium: COLORS.sodium,
  ok: COLORS.green,
  bad: COLORS.red,
  mono: 'Menlo, ui-monospace, SFMono-Regular, monospace',
  /** Glass: light catches the top edge, the bottom edge sinks. */
  edgeTop: 'rgba(255,248,236,0.13)',
  edgeSide: 'rgba(255,255,255,0.06)',
  edgeBottom: 'rgba(0,0,0,0.7)',
  glassShadow: 'inset 0 1px 0 rgba(255,248,236,0.05), 0 1px 1px rgba(0,0,0,0.6), 0 14px 30px -14px rgba(0,0,0,0.95)',
  wellShadow: 'inset 0 2px 6px rgba(0,0,0,0.8), inset 0 -1px 0 rgba(255,255,255,0.04)',
} as const;
