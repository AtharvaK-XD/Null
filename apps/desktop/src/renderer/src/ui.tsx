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
    <section className={cx('glass flex min-h-0 flex-col rounded-[10px]', className)}>
      {title !== undefined && (
        <header className="plate flex h-10 shrink-0 items-center justify-between gap-3 rounded-t-[10px] px-4">
          <h2 className="title truncate">{title}</h2>
          {right}
        </header>
      )}
      <div className="scroll min-h-0 flex-1 overflow-auto">{children}</div>
    </section>
  );
}

/** A section legend inside a panel: small, sentence case, printed on the metal. */
export function Legend({ children, right, className }: { children: ReactNode; right?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex items-baseline justify-between gap-2', className)}>
      <h3 className="label font-bold !text-ink-2">{children}</h3>
      {right}
    </div>
  );
}

export function Button({ tone = 'default', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: 'default' | 'primary' | 'danger' | 'ghost' }) {
  return (
    <button
      {...p}
      className={cx(
        'no-drag inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-[6px] px-3 text-[12px] font-bold whitespace-nowrap disabled:pointer-events-none disabled:opacity-35',
        tone === 'primary' && 'key key-primary',
        tone === 'danger' && 'key key-danger',
        tone === 'default' && 'key',
        tone === 'ghost' && 'text-ink-2 transition-colors hover:bg-white/[0.05] hover:text-ink',
        className,
      )}
    />
  );
}

const fieldCls =
  'well w-full rounded-[6px] px-2.5 py-1.5 text-[13px] text-ink placeholder:text-ink-3 transition-[border-color] focus:border-white/25 focus:outline-none';
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(fieldCls, p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(fieldCls, 'font-mono text-[12px] leading-relaxed', p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => (
  <div className="relative">
    <select {...p} className={cx(fieldCls, 'appearance-none pr-7', p.className)} />
    <svg className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-ink-3" width="9" height="6" viewBox="0 0 9 6" aria-hidden>
      <path d="M1 1l3.5 3.5L8 1" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  </div>
);

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="label block">{label}</span>
      {children}
      {hint && <span className="block text-[11px] leading-snug text-ink-3">{hint}</span>}
    </label>
  );
}

/** An instrument readout: legend above, tabular figures in a recessed window. */
export function Stat({ label, value, sub, accent }: { label: string; value: ReactNode; sub?: ReactNode; accent?: string }) {
  return (
    <div className="min-w-0">
      <div className="label mb-1">{label}</div>
      <div className="well rounded-[5px] px-2 py-1">
        <div className="num truncate text-[17px] leading-tight text-ink" style={accent ? { color: accent, textShadow: `0 0 10px ${accent}44` } : undefined}>
          {value}
        </div>
      </div>
      {sub && <div className="num mt-1 truncate text-[11px] text-ink-3">{sub}</div>}
    </div>
  );
}

const LIVE: RunState[] = ['starting', 'thinking', 'tool', 'delegating', 'awaiting_approval'];

export function StateBadge({ state, provider }: { state: RunState; provider: ProviderId }) {
  const c = resolveStateColor(state, provider);
  const st = STATE_STYLE[state];
  const live = LIVE.includes(state);
  return (
    <span className="inline-flex items-center gap-1.5 text-[11.5px] whitespace-nowrap" style={{ color: c }} title={st.description}>
      <span className={cx('led', live && 'led-pulse')} style={{ color: c }} />
      {st.label}
    </span>
  );
}

/** Provider as a small enamel badge in its own colour. */
export function ProviderTag({ provider }: { provider: ProviderId }) {
  const m = PROVIDER_META[provider];
  return (
    <span
      className="inline-flex h-[18px] items-center rounded-[4px] px-1.5 text-[10px] font-bold"
      style={{ color: m.accent, background: `color-mix(in srgb, ${m.accent} 12%, #0b0b0a)`, boxShadow: `inset 0 0 0 1px ${m.accent}40, inset 0 1px 0 rgba(255,255,255,0.06)` }}
      title={m.label}
    >
      {m.short}
    </span>
  );
}

/** Bar gauge in a sunk channel. */
export function Bar({ value, color = '#F4F1EA' }: { value: number; color?: string }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="well h-[6px] w-full overflow-hidden rounded-full !border-0">
      <div
        className="h-full rounded-full transition-[width] duration-500"
        style={{ width: `${v * 100}%`, background: `linear-gradient(180deg, ${color}, color-mix(in srgb, ${color} 70%, black))`, boxShadow: v > 0 ? `0 0 6px ${color}66` : undefined }}
      />
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="mx-4 my-6 rounded-[8px] border border-dashed border-white/[0.07] px-5 py-8 text-center text-[12.5px] leading-relaxed text-ink-3">{children}</div>;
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

/** A row of interlocked keys where exactly one stays down: tabs, filters, modes. */
export function Segmented<T extends string>({ value, options, onChange, className }: { value: T; options: readonly (readonly [T, ReactNode])[]; onChange: (v: T) => void; className?: string }) {
  return (
    <div role="tablist" className={cx('well flex gap-[3px] rounded-[7px] p-[3px]', className)}>
      {options.map(([id, label]) => {
        const on = id === value;
        return (
          <button
            key={id}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(id)}
            className={cx(
              'h-7 flex-1 rounded-[5px] px-2.5 text-[12px] whitespace-nowrap transition-colors',
              on ? 'key font-bold text-xenon' : 'text-ink-3 hover:text-ink-2',
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

/** snake_case state to a sentence-case legend. */
export const human = (s: string): string => {
  const t = s.replaceAll('_', ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** A toggle switch: a lever in a slot, lit when on. */
export function Toggle({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 text-[12.5px] text-ink-2">
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="well relative h-[18px] w-[32px] shrink-0 rounded-full peer-focus-visible:outline peer-focus-visible:outline-1 peer-focus-visible:outline-xenon">
        <span
          className={cx('key absolute top-[1px] h-[14px] w-[14px] rounded-full transition-[left] duration-150', checked ? 'left-[15px]' : 'left-[1px]')}
          style={checked ? { boxShadow: '0 0 8px rgba(244,241,234,0.5), inset 0 1px 0 rgba(255,255,255,0.3)', background: '#e9e4d9' } : undefined}
        />
      </span>
      <span>{children}</span>
    </label>
  );
}
