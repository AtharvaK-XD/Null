import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { VaultScene, VaultAudio, type QualityTierName } from '@null/scene';
import { COLORS, fmtTokens, fmtUsd } from '@null/protocol';
import { liveRuns, pendingApprovals, systemThroughput } from '@null/state';
import { bridge } from './bridge';
import { Button, MOD, PLATFORM, cx, useNull } from './ui';
import { Inspector } from './screens/Inspector';
import { Approvals } from './screens/Approvals';
import { Agents } from './screens/Agents';
import { Missions } from './screens/Missions';
import { Ledger } from './screens/Ledger';
import { Health } from './screens/Health';
import { Launch } from './screens/Launch';
import { Runs } from './screens/Runs';
import { Devices } from './screens/Devices';
import mark from './assets/mark.png';

export type Screen = 'vault' | 'runs' | 'agents' | 'missions' | 'ledger' | 'devices' | 'health';

const NAV: { id: Screen; label: string; key: string }[] = [
  { id: 'vault', label: 'Vault', key: '1' },
  { id: 'runs', label: 'Runs', key: '2' },
  { id: 'agents', label: 'Forge', key: '3' },
  { id: 'missions', label: 'Missions', key: '4' },
  { id: 'ledger', label: 'Ledger', key: '5' },
  { id: 'devices', label: 'Devices', key: '6' },
  { id: 'health', label: 'Health', key: '7' },
];

const audio = new VaultAudio();

export function App() {
  const q = new URLSearchParams(location.search);
  const [screen, setScreen] = useState<Screen>((q.get('screen') as Screen) ?? 'vault');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [shot, setShot] = useState(q.get('shot') ?? 'overview');
  const [launchOpen, setLaunchOpen] = useState(false);
  const [tier, setTier] = useState<QualityTierName | 'auto'>((q.get('quality') as QualityTierName) ?? 'auto');
  const [sound, setSound] = useState(false);
  const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const status = useSyncExternalStore(
    (cb) => bridge.onStatus(cb),
    () => bridge.status,
  );

  useEffect(() => bridge.onEvents((ev) => audio.onEvents(ev)), []);

  // Deep link: ?run=<id> or ?run=first selects a run once it exists (used by demos and screenshots).
  useEffect(() => {
    const want = q.get('run');
    if (!want) return;
    const pick = () => {
      const s = bridge.store.getState().state;
      const docked = s.runOrder.map((id) => s.runs[id]).filter((x) => x && x.bay !== null);
      const r = want === 'first' ? (docked.find((x) => x && x.children.length > 0) ?? docked.find((x) => x && x.tps > 0) ?? docked[0]) : s.runs[want];
      if (r) {
        setSelectedRunId(r.id);
        setShot('run');
        return true;
      }
      return false;
    };
    if (pick()) return;
    const unsub = bridge.store.subscribe(() => {
      if (pick()) unsub();
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setLaunchOpen((o) => !o);
        return;
      }
      if (typing) return;
      if (e.key === 'Escape') {
        setLaunchOpen(false);
        setSelectedRunId(null);
        setShot('overview');
      }
      const n = NAV.find((x) => x.key === e.key);
      if (n) setScreen(n.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const selectRun = useCallback((id: string | null) => {
    setSelectedRunId(id);
    setShot(id ? 'run' : 'overview');
  }, []);
  const selectAgent = useCallback(() => {
    setScreen('agents');
    setShot('armory');
  }, []);
  const selectCore = useCallback(() => {
    setShot('core');
    setScreen('ledger');
  }, []);

  return (
    <div className="relative h-full w-full select-none">
      <VaultScene
        store={bridge.store}
        quality={tier}
        selectedRunId={selectedRunId}
        shot={shot}
        reducedMotion={reducedMotion}
        preserveDrawingBuffer={q.has('capture')}
        onSelectRun={selectRun}
        onSelectAgent={selectAgent}
        onSelectCore={selectCore}
        hide={q.get('hide')?.split(',')}
      />

      <TopBar status={status} onLaunch={() => setLaunchOpen(true)} />

      {/* Left rail */}
      <nav className="glass no-drag absolute top-16 left-4 flex flex-col gap-1 rounded-xl p-1.5">
        {NAV.map((n) => (
          <button
            key={n.id}
            onClick={() => setScreen(n.id)}
            className={cx(
              'flex w-[92px] items-center justify-between rounded-md px-2.5 py-2 font-mono text-[10.5px] tracking-[0.12em] uppercase transition-colors',
              screen === n.id ? 'bg-white/[0.1] text-xenon' : 'text-ink-2 hover:bg-white/[0.05] hover:text-ink',
            )}
          >
            {n.label}
            <span className="text-ink-3">{n.key}</span>
          </button>
        ))}
        <div className="my-1 h-px bg-white/[0.06]" />
        <ShotButtons shot={shot} setShot={setShot} />
      </nav>

      {screen !== 'vault' && (
        <div className="absolute top-16 bottom-4 left-[132px] w-[460px]">
          {screen === 'runs' && <Runs selectedRunId={selectedRunId} onSelect={selectRun} />}
          {screen === 'agents' && <Agents />}
          {screen === 'missions' && <Missions onSelectRun={selectRun} />}
          {screen === 'ledger' && <Ledger />}
          {screen === 'devices' && <Devices />}
          {screen === 'health' && (
            <Health
              tier={tier}
              setTier={setTier}
              sound={sound}
              setSound={(on) => {
                setSound(on);
                if (on) audio.enable();
                else audio.disable();
              }}
            />
          )}
        </div>
      )}

      {selectedRunId && (
        <div className="absolute top-16 right-4 bottom-4 w-[480px]">
          <Inspector runId={selectedRunId} onClose={() => selectRun(null)} onSelect={selectRun} />
        </div>
      )}

      <Approvals beside={screen !== 'vault'} />
      {launchOpen && <Launch onClose={() => setLaunchOpen(false)} onStarted={(id) => selectRun(id)} />}
    </div>
  );
}

function ShotButtons({ shot, setShot }: { shot: string; setShot: (s: string) => void }) {
  const shots = [
    ['overview', 'Wide'],
    ['core', 'Core'],
    ['board', 'Board'],
    ['meters', 'Meters'],
    ['armory', 'Armory'],
  ] as const;
  return (
    <div className="flex flex-col gap-0.5">
      <span className="label px-2.5 pt-1 !text-[9px]">Camera</span>
      {shots.map(([id, label]) => (
        <button
          key={id}
          onClick={() => setShot(id)}
          className={cx('rounded px-2.5 py-1 text-left font-mono text-[10px] tracking-[0.1em] uppercase', shot === id ? 'text-xenon' : 'text-ink-3 hover:text-ink')}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const OVERLAY_INSET = PLATFORM === 'win32' || PLATFORM === 'linux' ? 150 : 0;

function TopBar({ status, onLaunch }: { status: string; onLaunch: () => void }) {
  const live = useNull((s) => liveRuns(s).length);
  const queued = useNull((s) => s.heartbeat?.queued ?? 0);
  const tokens = useNull((s) => s.ledger.totalTokens);
  const real = useNull((s) => s.ledger.realTokens);
  const cost = useNull((s) => Object.values(s.ledger.byProvider).reduce((a, p) => a + (p?.costUsd ?? 0), 0));
  const tps = useNull((s) => Math.round(systemThroughput(s).total));
  const approvals = useNull((s) => pendingApprovals(s).length);
  const relay = useNull((s) => s.relay.state);
  const sim = useNull((s) => Object.values(s.runs).some((r) => r.provider === 'sim'));
  const dot = status === 'online' ? COLORS.green : status === 'connecting' ? COLORS.sodium : COLORS.red;

  return (
    <header className="drag absolute top-0 right-0 left-0 flex h-12 items-center gap-6 px-5 pl-20">
      <div className="flex items-center gap-2.5">
        <img src={mark} alt="" width={22} height={22} className="pointer-events-none select-none" draggable={false} />
        <span className="text-[17px] font-semibold tracking-[0.32em] text-xenon">NULL</span>
        <span className="font-mono text-[10px] tracking-[0.14em] text-ink-3">BLACK VAULT</span>
      </div>
      <div className="flex items-center gap-1.5 font-mono text-[10.5px] tracking-[0.1em] text-ink-2 uppercase">
        <span className="h-1.5 w-1.5 rounded-full" style={{ background: dot, boxShadow: `0 0 8px ${dot}` }} />
        core {status}
      </div>
      <Metric label="Live" value={String(live)} />
      <Metric label="Queued" value={String(queued)} />
      <Metric label="Tok/s" value={String(tps)} />
      <Metric label="Tokens" value={fmtTokens(tokens)} title={`${fmtTokens(real)} real · ${fmtTokens(tokens - real)} simulated`} />
      <Metric label="API cost" value={fmtUsd(cost)} title="Only metered API usage. Subscription CLIs show tokens, not dollars." />
      {approvals > 0 && <Metric label="Approvals" value={String(approvals)} accent={COLORS.sodium} />}
      {sim && <span className="rounded border border-sim/40 px-1.5 py-0.5 font-mono text-[9.5px] tracking-[0.14em] text-sim">SIMULATED DATA</span>}
      <div className="flex-1" />
      <span className="font-mono text-[10px] tracking-[0.12em] text-ink-3 uppercase">relay {relay}</span>
      {/* Windows/Linux draw the native window buttons (≈138px) over the top-right corner. */}
      <Button tone="primary" style={{ marginRight: OVERLAY_INSET }} onClick={onLaunch}>
        Launch {MOD}K
      </Button>
    </header>
  );
}

function Metric({ label, value, accent, title }: { label: string; value: string; accent?: string; title?: string }) {
  return (
    <div className="flex items-baseline gap-1.5" title={title}>
      <span className="label !text-[9.5px]">{label}</span>
      <span className="font-mono text-[13px] text-ink" style={accent ? { color: accent } : undefined}>
        {value}
      </span>
    </div>
  );
}
