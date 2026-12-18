/** Shared number/time formatting so every surface reads the same. */

export function fmtTokens(n: number): string {
  if (!Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  if (a < 1000) return `${Math.round(n)}`;
  if (a < 1_000_000) return `${(n / 1000).toFixed(a < 10_000 ? 2 : a < 100_000 ? 1 : 0)}k`;
  return `${(n / 1_000_000).toFixed(a < 10_000_000 ? 2 : 1)}M`;
}

export function fmtUsd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  if (n < 0.01) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(2)}`;
}

export function fmtDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, '0')}m`;
}

export function fmtPct(x: number | null | undefined): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—';
  return `${Math.round(x * 100)}%`;
}

/** Rough token estimate used only where labelled `≈` (master prompt §12.4). */
export const approxTokens = (text: string): number => Math.ceil(text.length / 3.8);

/** Where a plan window stands: not opened yet, counting down to its reset, or hit its limit. */
export function planWindowStatus(
  q: { windowStart: string; windowEnd: string; rateLimitedUntil: string | null } | undefined,
  now: number = Date.now(),
): { kind: 'fresh' | 'open' | 'limited'; resetsAt: number | null; msLeft: number } {
  if (!q) return { kind: 'fresh', resetsAt: null, msLeft: 0 };
  const limited = q.rateLimitedUntil ? Date.parse(q.rateLimitedUntil) : 0;
  if (limited > now) return { kind: 'limited', resetsAt: limited, msLeft: limited - now };
  const end = Date.parse(q.windowEnd);
  if (end > now + 1000) return { kind: 'open', resetsAt: end, msLeft: end - now };
  return { kind: 'fresh', resetsAt: null, msLeft: 0 };
}

/** "3h 12m" style countdown, minutes resolution. */
export function fmtCountdown(ms: number): string {
  const m = Math.max(0, Math.ceil(ms / 60_000));
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
}
