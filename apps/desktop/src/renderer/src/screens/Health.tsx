import { useState } from 'react';
import { COLORS, PROVIDER_META, fmtDuration, type ProviderId } from '@null/protocol';
import type { QualityTierName } from '@null/scene';
import { bridge } from '../bridge';
import { Button, Field, Input, Legend, Panel, Segmented, run, useNull, useNullShallow } from '../ui';

const SCENARIOS: [string, string][] = [
  ['single-coder', 'One coder'],
  ['mission-6', 'Six-agent mission'],
  ['subagent-storm', 'Sub-agent storm'],
  ['approval-heavy', 'Many approvals'],
  ['rate-limit', 'Rate limit'],
  ['long-context', 'Long context'],
  ['error-cascade', 'Error cascade'],
  ['full-house', 'Full house'],
];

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
    <Panel
      className="h-full"
      title="Health"
      right={
        hb && (
          <span className="num text-[11px] text-ink-3" title="Core process">
            Up {fmtDuration(hb.uptimeSec * 1000)}, CPU {hb.cpuPct.toFixed(0)}%, {hb.rssMb.toFixed(0)} MB
          </span>
        )
      }
    >
      <div className="space-y-6 p-4">
        <section className="space-y-2">
          <Legend
            right={
              <Button tone="ghost" className="!h-6 !px-2 !text-[11.5px]" onClick={() => void bridge.command('probe.run', {})}>
                Check again
              </Button>
            }
          >
            Providers
          </Legend>
          {(Object.keys(PROVIDER_META) as ProviderId[])
            .filter((p) => providers[p])
            .map((p) => {
              const v = providers[p];
              if (!v) return null;
              const ready = v.installed && (v.headless || p === 'sim') && v.authState !== 'required';
              const lamp = !v.installed ? COLORS.textTertiary : ready ? COLORS.green : COLORS.sodium;
              const status = !v.installed ? 'Not installed' : v.authState === 'required' ? 'Sign-in needed' : !v.headless && p !== 'sim' ? 'No headless mode' : 'Ready';
              return (
                <div key={p} className="well rounded-[7px] p-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2.5">
                      <span className={v.installed ? 'led' : 'led led-off'} style={{ color: lamp }} />
                      <span className="text-[13px] font-bold" style={{ color: PROVIDER_META[p].accent }}>
                        {PROVIDER_META[p].label}
                      </span>
                    </span>
                    <span className="flex items-center gap-2 text-[11.5px]">
                      {v.version && <span className="num text-ink-3">{v.version}</span>}
                      <span style={{ color: lamp === COLORS.textTertiary ? undefined : lamp }} className={!v.installed ? 'text-ink-3' : undefined}>
                        {status}
                      </span>
                    </span>
                  </div>
                  {v.notes.map((n, i) => (
                    <div key={i} className="mt-1.5 pl-[18px] text-[11.5px] leading-snug text-ink-3">
                      {n}
                    </div>
                  ))}
                </div>
              );
            })}
          <p className="text-[11.5px] leading-relaxed text-ink-3">
            Null drives the official CLIs you are already signed in to and never reads their credential files. To sign in, run the CLI once in a terminal.
          </p>
        </section>

        <section className="space-y-2">
          <Legend>Workspaces</Legend>
          {workspaces.length === 0 && <div className="text-[12px] text-ink-3">No folders yet. Runs without one use a scratch directory.</div>}
          {workspaces.map((w) => (
            <div key={w.id} className="flex items-baseline justify-between gap-3 text-[12.5px] text-ink">
              {w.name} <span className="num truncate text-[11px] text-ink-3">{w.path}</span>
            </div>
          ))}
          <div className="flex gap-2">
            <Input value={path} onChange={(e) => setPath(e.target.value)} placeholder="Absolute path to a repo" className="num !text-[12px]" />
            <Button disabled={!path.trim()} onClick={() => void addWorkspace()}>
              Add folder
            </Button>
          </div>
          {msg && <div className="text-[12px] text-ink-2">{msg}</div>}
        </section>

        <section className="space-y-2.5">
          <Legend right={<span className="num text-[11.5px] text-xenon">{speed.toFixed(1)}×</span>}>Simulator</Legend>
          <p className="text-[11.5px] leading-relaxed text-ink-3">Scenarios fill the vault with synthetic agents. Their tokens are tagged and kept out of the real ledger.</p>
          <input aria-label="Simulator speed" type="range" min={0.5} max={10} step={0.5} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="fader w-full" />
          <div className="grid grid-cols-2 gap-1.5">
            {SCENARIOS.map(([id, label]) => (
              <Button key={id} className="justify-start" onClick={() => void bridge.command('sim.scenario', { scenario: id, speed })}>
                {label}
              </Button>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <Legend>Display</Legend>
          <Field label="Render quality">
            <Segmented
              value={props.tier}
              onChange={props.setTier}
              options={[
                ['auto', 'Auto'],
                ['ultra', 'Ultra'],
                ['high', 'High'],
                ['medium', 'Medium'],
                ['low', 'Low'],
              ]}
            />
          </Field>
          <Field label="Sound">
            <Segmented
              value={props.sound ? 'on' : 'off'}
              onChange={(v) => props.setSound(v === 'on')}
              options={[
                ['off', 'Off'],
                ['on', 'On'],
              ]}
            />
          </Field>
        </section>
      </div>
    </Panel>
  );
}
