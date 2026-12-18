/**
 * Status vocabulary — single source of truth (master prompt §6.11).
 * Every surface (3D LEDs, 2D badges, sounds, screen-reader text) derives from this file.
 */

export const RUN_STATES = [
  'dormant',
  'queued',
  'starting',
  'thinking',
  'tool',
  'delegating',
  'awaiting_approval',
  'rate_limited',
  'paused',
  'completed',
  'failed',
  'cancelled',
  'unknown',
] as const;

export type RunState = (typeof RUN_STATES)[number];

export const TERMINAL_STATES: ReadonlySet<RunState> = new Set(['completed', 'failed', 'cancelled']);

export const isTerminal = (s: RunState): boolean => TERMINAL_STATES.has(s);

export const COLORS = {
  void: '#050506',
  concrete: '#5E5B57',
  terrazzo: '#0B0B0C',
  aluminiumRaw: '#C9CBCF',
  aluminiumBlack: '#1A1B1E',
  titanium: '#8D8A86',
  copper: '#B66A3C',
  xenon: '#F4F1EA',
  sodium: '#FF9A3C',
  claude: '#E2774A',
  gemini: '#7FA8FF',
  antigravity: '#B8F2CF',
  sim: '#7CFF6B',
  red: '#FF3B30',
  green: '#3DDC84',
  textPrimary: '#E8E6E3',
  textSecondary: '#8A8782',
  textTertiary: '#56534F',
} as const;

/** Null runs only on subscription CLIs signed in with the user's own plan. There are no API providers. */
export type ProviderId = 'claude-code' | 'gemini-cli' | 'antigravity' | 'sim';

export const PROVIDER_IDS: readonly ProviderId[] = [
  'claude-code',
  'gemini-cli',
  'antigravity',
  'sim',
];

export interface PlanWindow {
  /** Hours from the first message of a window until it resets. */
  hours: number;
  /** How the plan describes it, for labels. */
  label: string;
}

export const PROVIDER_META: Record<ProviderId, { label: string; short: string; accent: string; plan: PlanWindow | null }> = {
  // Claude Pro/Max: usage resets 5 hours after the first message of a session.
  'claude-code': { label: 'Claude Code', short: 'CLAUDE', accent: COLORS.claude, plan: { hours: 5, label: '5-hour window' } },
  // Gemini CLI signed in with Google: quotas are per day.
  // Retired by Google for individual accounts; its agents move to Antigravity.
  'gemini-cli': { label: 'Gemini CLI (retired)', short: 'GEMINI', accent: COLORS.gemini, plan: null },
  // Antigravity on Google AI Pro: limits refresh every 5 hours.
  antigravity: { label: 'Antigravity', short: 'AGY', accent: COLORS.antigravity, plan: { hours: 5, label: '5-hour window' } },
  sim: { label: 'Simulator', short: 'SIM', accent: COLORS.sim, plan: null },
};

/** Providers that draw on a plan window. */
export const PLAN_PROVIDERS: readonly ProviderId[] = ['claude-code', 'antigravity'];

export interface StateStyle {
  label: string;
  /** Colour token; `accent` means "use the provider accent". */
  color: string | 'accent';
  sound: 'dock' | 'click' | 'chime' | 'tone' | 'thud' | null;
  badge: string; // short glyph for 2D
  description: string;
}

export const STATE_STYLE: Record<RunState, StateStyle> = {
  dormant: { label: 'Dormant', color: COLORS.textTertiary, sound: null, badge: '·', description: 'Definition at rest' },
  queued: { label: 'Queued', color: COLORS.xenon, sound: null, badge: '○', description: 'Waiting for a slot' },
  starting: { label: 'Starting', color: COLORS.xenon, sound: 'dock', badge: '◌', description: 'Process spawning' },
  thinking: { label: 'Thinking', color: 'accent', sound: null, badge: '●', description: 'Model generating' },
  tool: { label: 'Tool', color: 'accent', sound: 'click', badge: '⚙', description: 'Tool executing' },
  delegating: { label: 'Delegating', color: 'accent', sound: null, badge: '⑂', description: 'Waiting on a sub-agent' },
  awaiting_approval: { label: 'Approval', color: COLORS.sodium, sound: 'chime', badge: '!', description: 'Blocked on a human' },
  rate_limited: { label: 'Rate limited', color: COLORS.sodium, sound: null, badge: '◷', description: 'Provider limit; waiting' },
  paused: { label: 'Paused', color: COLORS.xenon, sound: null, badge: '❚❚', description: 'Paused by user' },
  completed: { label: 'Completed', color: COLORS.green, sound: 'tone', badge: '✓', description: 'Finished successfully' },
  failed: { label: 'Failed', color: COLORS.red, sound: 'thud', badge: '✕', description: 'Error' },
  cancelled: { label: 'Cancelled', color: COLORS.textSecondary, sound: null, badge: '⊘', description: 'Cancelled' },
  unknown: { label: 'Unknown', color: COLORS.antigravity, sound: null, badge: '?', description: 'Not observable' },
};

export const resolveStateColor = (state: RunState, provider: ProviderId): string => {
  const c = STATE_STYLE[state].color;
  return c === 'accent' ? PROVIDER_META[provider].accent : c;
};

/**
 * LED pattern: intensity 0..1 for LED `i` of `n` at time `t` (seconds).
 * `tps` = normalised throughput 0..1 (used by `thinking`). Pure and deterministic.
 */
export function ledIntensity(state: RunState, t: number, i: number, n: number, tps = 0): number {
  const TAU = Math.PI * 2;
  switch (state) {
    case 'dormant':
      return 0;
    case 'queued': {
      const pos = ((t / 2) % 1) * n;
      return Math.abs(i - pos) < 0.75 ? 0.3 : 0.02;
    }
    case 'starting':
      return Math.min(0.6, (t % 3) / 3);
    case 'thinking': {
      const base = 0.5 + 0.5 * Math.sin((t / 1.2) * TAU);
      return 0.25 + base * (0.35 + 0.4 * tps);
    }
    case 'tool': {
      const pos = ((t / 0.35) % 1) * n;
      const d = Math.min(Math.abs(i - pos), n - Math.abs(i - pos));
      return Math.max(0.08, 1 - d / 2.5);
    }
    case 'delegating': {
      const half = Math.floor((t / 0.8) % 2);
      return (i < n / 2 ? half === 0 : half === 1) ? 0.8 : 0.1;
    }
    case 'awaiting_approval':
      return t % 1 < 0.5 ? 1 : 0.04;
    case 'rate_limited': {
      const p = t % 2;
      return (p < 0.15 || (p > 0.3 && p < 0.45)) ? 0.6 : 0.03;
    }
    case 'paused':
      return 0.25;
    case 'completed':
      return 0.9;
    case 'failed':
      return t % 1.2 < 0.6 ? 1 : 0.5;
    case 'cancelled':
      return 0.05;
    case 'unknown':
      return 0.35;
  }
}
