import { Suspense, useMemo, useState } from 'react';
import * as THREE from 'three';
import { Canvas } from '@react-three/fiber';
import { AdaptiveDpr, PerformanceMonitor } from '@react-three/drei';
import type { StoreApi } from 'zustand/vanilla';
import type { NullStore } from '@null/state';
import { SceneContext, type SceneApi } from './context';
import { TIERS, stepTier, type QualityTierName } from './quality';
import { Chamber } from './parts/Chamber';
import { NullCore } from './parts/NullCore';
import { Bays, Pods } from './parts/Pods';
import { Armory, ContextTanks, QuotaMeters, SolariBoard } from './parts/Instruments';
import { Atmosphere } from './parts/Atmosphere';
import { CameraRig } from './parts/CameraRig';
import { Effects } from './parts/Effects';

export interface VaultSceneProps {
  store: StoreApi<NullStore>;
  quality?: QualityTierName | 'auto';
  selectedRunId?: string | null;
  shot?: string;
  reducedMotion?: boolean;
  /** Keep the drawing buffer so screenshots/tests can read pixels. */
  preserveDrawingBuffer?: boolean;
  onSelectRun?: (runId: string | null) => void;
  onSelectAgent?: (agentId: string) => void;
  onSelectCore?: () => void;
  onTierChange?: (tier: QualityTierName) => void;
  /** Debug: skip named parts (core, pods, effects, board, meters, armory, atmosphere, tanks, chamber). */
  hide?: string[];
}

/**
 * The Vault (master prompt §26). All live values are read from the store inside
 * useFrame; React only re-renders when the set of pods/agents changes.
 */
export function VaultScene(props: VaultSceneProps) {
  const initial: QualityTierName = props.quality && props.quality !== 'auto' ? props.quality : 'high';
  const [tierName, setTierName] = useState<QualityTierName>(initial);
  const hidden = new Set(props.hide ?? []);
  const tier = TIERS[props.quality && props.quality !== 'auto' ? props.quality : tierName];

  const api: SceneApi = useMemo(
    () => ({
      store: props.store,
      tier,
      selectedRunId: props.selectedRunId ?? null,
      onSelectRun: props.onSelectRun ?? (() => undefined),
      onSelectAgent: props.onSelectAgent ?? (() => undefined),
      onSelectCore: props.onSelectCore ?? (() => undefined),
      reducedMotion: props.reducedMotion ?? false,
      shot: props.shot ?? 'overview',
    }),
    [props.store, tier, props.selectedRunId, props.onSelectRun, props.onSelectAgent, props.onSelectCore, props.reducedMotion, props.shot],
  );

  const change = (dir: 1 | -1) => {
    if (props.quality && props.quality !== 'auto') return;
    setTierName((t) => {
      const n = stepTier(t, dir);
      if (n !== t) props.onTierChange?.(n);
      return n;
    });
  };

  return (
    <Canvas
      shadows="soft"
      dpr={tier.dpr}
      camera={{ position: [0, 4.4, 9.7], fov: 44, near: 0.05, far: 80 }}
      gl={{
        antialias: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: props.preserveDrawingBuffer ?? false,
        toneMapping: THREE.NoToneMapping,
        outputColorSpace: THREE.SRGBColorSpace,
      }}
      onPointerMissed={() => api.onSelectRun(null)}
      style={{ position: 'absolute', inset: 0, background: '#050506' }}
    >
      <SceneContext.Provider value={api}>
        <color attach="background" args={['#050506']} />
        <PerformanceMonitor onIncline={() => change(1)} onDecline={() => change(-1)} flipflops={3} onFallback={() => change(-1)} />
        <AdaptiveDpr pixelated={false} />
        <Suspense fallback={null}>
          {!hidden.has('chamber') && <Chamber />}
          {!hidden.has('core') && <NullCore />}
          <Bays />
          {!hidden.has('pods') && <Pods />}
          {!hidden.has('tanks') && <ContextTanks />}
          {!hidden.has('board') && <SolariBoard />}
          {!hidden.has('meters') && <QuotaMeters />}
          {!hidden.has('armory') && <Armory />}
          {!hidden.has('atmosphere') && <Atmosphere />}
          {!hidden.has('effects') && <Effects />}
        </Suspense>
        <CameraRig />
      </SceneContext.Provider>
    </Canvas>
  );
}
