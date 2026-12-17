import { useState } from 'react';
import { PROVIDER_META, fmtDuration, type ProviderId } from '@null/protocol';
import type { QualityTierName } from '@null/scene';
import { bridge } from '../bridge';
import { Button, Field, Input, Panel, Select, run, useNull, useNullShallow } from '../ui';

const SCENARIOS = ['single-coder', 'mission-6', 'subagent-storm', 'approval-heavy', 'rate-limit', 'long-context', 'error-cascade', 'full-house'];

/** Providers, workspaces, simulator and display settings. */
export function Health(props: { tier: QualityTierName | 'auto'; setTier: (t: QualityTierName | 'auto') => void; sound: boolean; setSound: (on: boolean) => void }) {
  const providers = useNullShallow((s) => s.providers);
  const hb = useNull((s) => s.heartbeat);
  const [path, setPath] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [speed, setSpeed] = useState(2);
  const [, force] = useState(0);
  const workspaces = bridge.snapshot?.workspaces ?? [];

  const addWorkspace = async () => {
    const r = await run(bridge.command('workspace.add', { path }), setMsg);
    if (r !== null) {
      await bridge.refresh();
      setPath('');
      setMsg('Workspace added.');
      force((x) => x + 1);
    }
  };

  return (
    <Panel className="h-full" title="Health">
      <div className="space-y-5 p-4">
        {hb && (
          <div className="font-mono text-[11px] text-ink-2">
            core up {fmtDuration(hb.uptimeSec * 1000)} · cpu {hb.cpuPct.toFixed(0)}% · rss {hb.rssMb.toFixed(0)} MB
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="label">Providers</span>
            <Button tone="ghost" onClick={() => void bridge.command('probe.run', {})}>
              Re-probe
            </Button>
          </div>
          {(Object.keys(PROVIDER_META) as ProviderId[])
            .filter((p) => providers[p])
            .map((p) => {
              const v = providers[p];
              if (!v) return null;
              return (
                <div key={p} className="rounded-lg border border-white/[0.06] bg-black/30 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px]" style={{ color: PROVIDER_META[p].accent }}>
                      {PROVIDER_META[p].label}
                    </span>
                    <span className="font-mono text-[10.5px] text-ink-2">
                      {v.installed ? `✓ ${v.version ?? ''}` : '✗ not installed'}
                      {v.installed && !v.headless && ' · no headless mode'}
                      {v.authState === 'required' && ' · sign-in needed'}
                    </span>
                  </div>
                  {v.notes.map((n, i) => (
                    <div key={i} className="mt-1 text-[11px] text-ink-3">
                      {n}
                    </div>
                  ))}
                </div>
              );
            })}
          <div className="text-[11px] leading-relaxed text-ink-3">
            Null runs the official CLIs you are already signed in to. It never reads their credential files or tokens. To sign in, run the CLI once in a terminal.
          </div>
        </div>

        <div className="space-y-2">
          <span className="label">Workspaces</span>
          {workspaces.map((w) => (
            <div key={w.id} className="font-mono text-[11px] text-ink-2">
              {w.name} <span className="text-ink-3">{w.path}</span>
            </div>
          ))}
          <div className="flex gap-2">
            <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder="/absolute/path/to/repo" />
            <Button disabled={!path.trim()} onClick={() => void addWorkspace()}>
              Add
            </Button>
          </div>
          {msg && <div className="font-mono text-[11px] text-ink-2">{msg}</div>}
        </div>

        <div className="space-y-2">
          <span className="label">Simulator</span>
          <div className="text-[11px] text-ink-3">Scenarios drive the whole vault with synthetic agents. Their tokens are tagged and excluded from the real ledger.</div>
          <Field label={`Speed ×${speed}`}>
            <input type="range" min={0.5} max={10} step={0.5} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="w-full" />
          </Field>
          <div className="flex flex-wrap gap-1.5">
            {SCENARIOS.map((s) => (
              <Button key={s} onClick={() => void bridge.command('sim.scenario', { scenario: s, speed })}>
                {s}
              </Button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Render quality">
            <Select value={props.tier} onChange={(e) => props.setTier(e.target.value as QualityTierName | 'auto')}>
              {['auto', 'ultra', 'high', 'medium', 'low'].map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Sound">
            <Button onClick={() => props.setSound(!props.sound)}>{props.sound ? 'On' : 'Off'}</Button>
          </Field>
        </div>
      </div>
    </Panel>
  );
}
