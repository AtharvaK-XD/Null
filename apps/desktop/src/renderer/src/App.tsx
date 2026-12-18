import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { VaultScene, VaultAudio, type QualityTierName } from '@null/scene';
import { COLORS, fmtCountdown, fmtTokens, planWindowStatus } from '@null/protocol';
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

      {/* Left rail: the key bank. Screens on top, camera presets below. */}
      <nav className="glass no-drag absolute top-[68px] left-4 flex w-[124px] flex-col gap-1.5 rounded-[10px] p-2" aria-label="Screens">
        {NAV.map((n) => {
          const on = screen === n.id;
          return (
            <button
              key={n.id}
              onClick={() => setScreen(n.id)}
              data-down={on}
              aria-current={on ? 'page' : undefined}
              className={cx('key flex h-8 items-center gap-2 rounded-[6px] px-2 text-[12px]', on ? 'font-bold text-xenon' : 'text-ink-2 hover:text-ink')}
            >
              <span className={cx('led !h-[5px] !w-[5px]', !on && 'led-off')} style={{ color: '#f4f1ea' }} />
              <span className="flex-1 text-left">{n.label}</span>
              <kbd className="num text-[10px] text-ink-3">{n.key}</kbd>
            </button>
          );
        })}
        <ShotButtons shot={shot} setShot={setShot} />
      </nav>

      {screen !== 'vault' && (
        <div className="absolute top-[68px] bottom-4 left-[152px] w-[460px]">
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
        <div className="absolute top-[68px] right-4 bottom-4 w-[480px]">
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
    <div className="mt-1.5 border-t border-black pt-2 shadow-[inset_0_1px_0_rgba(255,248,236,0.04)]">
      <div className="label mb-1.5 px-0.5">Camera</div>
      <div className="grid grid-cols-2 gap-1">
        {shots.map(([id, label]) => {
          const on = shot === id;
          return (
            <button
              key={id}
              onClick={() => setShot(id)}
              data-down={on}
              className={cx('key h-7 rounded-[5px] text-[11px]', id === 'overview' && 'col-span-2', on ? 'font-bold text-xenon' : 'text-ink-3 hover:text-ink')}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const OVERLAY_INSET = PLATFORM === 'win32' || PLATFORM === 'linux' ? 150 : 0;

function TopBar({ status, onLaunch }: { status: string; onLaunch: () => void }) {
  const live = useNull((s) => liveRuns(s).length);
  const queued = useNull((s) => s.heartbeat?.queued ?? 0);
  const tokens = useNull((s) => s.ledger.totalTokens);
  const real = useNull((s) => s.ledger.realTokens);
  const claude = useNull((s) => s.quota['claude-code']);
  const win = planWindowStatus(claude);
  const tps = useNull((s) => Math.round(systemThroughput(s).total));
  const approvals = useNull((s) => pendingApprovals(s).length);
  const relay = useNull((s) => s.relay.state);
  const sim = useNull((s) => Object.values(s.runs).some((r) => r.provider === 'sim'));
  const coreLamp = status === 'online' ? COLORS.green : status === 'connecting' ? COLORS.sodium : COLORS.red;
  const relayUp = relay === 'online';

  return (
    <header className="drag absolute top-0 right-0 left-0 flex h-[60px] items-center gap-3 pr-4 pl-20">
      <div className="mr-1 flex items-center gap-2">
        <img src={mark} alt="" width={24} height={24} className="pointer-events-none select-none" draggable={false} />
        <span className="text-[16px] font-bold tracking-[0.2em] text-xenon">NULL</span>
      </div>

      {/* The instrument strip: one recessed window, readouts separated by etched lines. */}
      <div className="glass no-drag flex h-10 items-stretch rounded-[8px] p-1">
        <div className="well flex items-stretch rounded-[5px]">
          <Readout label="Live" value={String(live)} />
          <Readout label="Queued" value={String(queued)} />
          <Readout label="Tokens/s" value={String(tps)} />
          <Readout label="Tokens" value={fmtTokens(tokens)} title={`${fmtTokens(real)} real, ${fmtTokens(tokens - real)} simulated`} />
          <Readout
            label={win.kind === 'limited' ? 'Claude limit' : 'Claude 5h'}
            value={win.kind === 'fresh' ? 'Fresh' : fmtCountdown(win.msLeft)}
            title={
              win.kind === 'fresh'
                ? 'No 5-hour window open. Your next Claude run starts one.'
                : win.kind === 'limited'
                  ? 'Claude plan limit reached. Runs wait until it resets.'
                  : `Window resets in ${fmtCountdown(win.msLeft)}. ${fmtTokens(claude?.tokensUsed ?? 0)} tokens used in it.`
            }
            accent={win.kind === 'limited' ? COLORS.sodium : undefined}
            last
          />
        </div>
      </div>

      {/* Annunciator panel: lamps light only when they have something to say. */}
      <div className="glass no-drag flex h-10 items-center gap-1 rounded-[8px] px-1.5">
        <span className="lamp lamp-on" style={{ ['--lamp' as string]: coreLamp }} title={`Core ${status}`}>
          Core
        </span>
        <span className={cx('lamp', relayUp && 'lamp-on')} style={{ ['--lamp' as string]: COLORS.green }} title={`Relay ${relay}`}>
          Relay
        </span>
        <span className={cx('lamp', approvals > 0 && 'lamp-on led-pulse')} title={approvals > 0 ? `${approvals} waiting for you` : 'Nothing waiting'}>
          {approvals > 0 ? `Approve ${approvals}` : 'Approve'}
        </span>
        <span className={cx('lamp', sim && 'lamp-on')} style={{ ['--lamp' as string]: COLORS.sim }} title={sim ? 'Some runs are simulated' : 'All data is real'}>
          Sim
        </span>
      </div>

      <div className="flex-1" />
      {/* Windows/Linux draw the native window buttons (about 138px) over the top-right corner. */}
      <Button tone="primary" className="h-9 px-4 text-[12.5px]" style={{ marginRight: OVERLAY_INSET }} onClick={onLaunch}>
        Launch run
        <kbd className="num rounded-[3px] border border-black/20 bg-black/[0.07] px-1 text-[10px] font-normal">{MOD}K</kbd>
      </Button>
    </header>
  );
}

function Readout({ label, value, title, last, accent }: { label: string; value: string; title?: string; last?: boolean; accent?: string }) {
  return (
    <div className={cx('flex min-w-[64px] flex-col justify-center px-3', !last && 'border-r border-black shadow-[1px_0_0_rgba(255,248,236,0.04)]')} title={title}>
      <span className="text-[9.5px] leading-none text-ink-3">{label}</span>
      <span className="num mt-[3px] text-[13px] leading-none text-xenon" style={accent ? { color: accent, textShadow: `0 0 8px ${accent}66` } : { textShadow: '0 0 8px rgba(244,241,234,0.25)' }}>
        {value}
      </span>
    </div>
  );
}
