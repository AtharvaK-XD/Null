import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { PROVIDER_META, STATE_STYLE, resolveStateColor, type ProviderId, type RunState } from '@null/protocol';
import type { NullState, NullStore } from '@null/state';
import { bridge } from './bridge';

export const useNull = <T,>(sel: (s: NullState) => T): T => useStore(bridge.store, (s: NullStore) => sel(s.state));
export const useNullShallow = <T extends object>(sel: (s: NullState) => T): T => useStore(bridge.store, useShallow((s: NullStore) => sel(s.state)));

export const cx = (...c: (string | false | null | undefined)[]): string => c.filter(Boolean).join(' ');

export function Panel({ title, right, children, className }: { title?: ReactNode; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('glass flex min-h-0 flex-col rounded-xl', className)}>
      {title !== undefined && (
        <header className="hair flex items-center justify-between border-b px-4 py-2.5">
          <h2 className="label !text-ink">{title}</h2>
          {right}
        </header>
      )}
      <div className="scroll min-h-0 flex-1 overflow-auto">{children}</div>
    </section>
  );
}

export function Button({ tone = 'default', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'default' | 'primary' | 'danger' | 'ghost' }) {
  return (
    <button
      {...p}
      className={cx(
        'no-drag inline-flex h-8 items-center justify-center gap-1.5 rounded-md px-3 font-mono text-[11px] tracking-[0.08em] uppercase transition-colors disabled:opacity-40',
        tone === 'primary' && 'bg-xenon text-black hover:bg-white',
        tone === 'danger' && 'border border-bad/40 text-bad hover:bg-bad/10',
        tone === 'default' && 'border border-white/10 bg-white/[0.04] text-ink hover:bg-white/[0.09]',
        tone === 'ghost' && 'text-ink-2 hover:bg-white/[0.06] hover:text-ink',
        className,
      )}
    />
  );
}

const fieldCls = 'w-full rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 text-[13px] text-ink placeholder:text-ink-3 focus:border-white/30 focus:outline-none';
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(fieldCls, p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(fieldCls, 'font-mono text-[12px] leading-relaxed', p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(fieldCls, 'appearance-none', p.className)} />;

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-ink-3">{hint}</span>}
    </label>
  );
}

export function Stat({ label, value, sub, accent }: { label: string; value: ReactNode; sub?: ReactNode; accent?: string }) {
  return (
    <div className="min-w-0">
      <div className="label">{label}</div>
      <div className="font-mono text-[20px] leading-tight text-ink" style={accent ? { color: accent } : undefined}>
        {value}
      </div>
      {sub && <div className="font-mono text-[11px] text-ink-3">{sub}</div>}
    </div>
  );
}

export function StateBadge({ state, provider }: { state: RunState; provider: ProviderId }) {
  const c = resolveStateColor(state, provider);
  const st = STATE_STYLE[state];
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] tracking-[0.12em] uppercase" style={{ color: c }} title={st.description}>
      <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: c, boxShadow: `0 0 8px ${c}` }} />
      {st.label}
    </span>
  );
}

export function ProviderTag({ provider }: { provider: ProviderId }) {
  const m = PROVIDER_META[provider];
  return (
    <span className="rounded border px-1.5 py-px font-mono text-[9.5px] tracking-[0.12em]" style={{ color: m.accent, borderColor: `${m.accent}55` }}>
      {m.short}
    </span>
  );
}

export function Bar({ value, color = '#F4F1EA' }: { value: number; color?: string }) {
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, background: color }} />
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="px-4 py-10 text-center text-[12px] text-ink-3">{children}</div>;
}

export async function run<T>(p: Promise<{ ok: boolean; data?: unknown; error?: { message: string } }>, onError?: (m: string) => void): Promise<T | null> {
  const r = await p;
  if (!r.ok) {
    onError?.(r.error?.message ?? 'failed');
    return null;
  }
  return (r.data ?? null) as T | null;
}

/** Host platform: 'darwin' | 'win32' | 'linux' in the desktop app, a guess in a plain browser. */
export const PLATFORM: string =
  (window as unknown as { nullDesktop?: { platform?: string } }).nullDesktop?.platform ?? (/mac/i.test(navigator.platform) ? 'darwin' : 'web');
/** Shortcut modifier as people expect to read it on this platform. */
export const MOD = PLATFORM === 'darwin' ? '⌘' : 'Ctrl ';
