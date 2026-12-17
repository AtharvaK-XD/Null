import type React from 'react';
import { useEffect, useRef } from 'react';
import { CameraControls } from '@react-three/drei';

type CameraControlsImpl = React.ComponentRef<typeof CameraControls>;
import { useFrame } from '@react-three/fiber';
import { SHOTS, bayShot } from '../layout';
import { useScene } from '../context';

/**
 * Cinematic camera: named shots, a slow breathing drift when idle, and
 * user orbit with limits so the chamber never clips.
 */
export function CameraRig() {
  const { shot, selectedRunId, store, reducedMotion } = useScene();
  const ref = useRef<CameraControlsImpl>(null);
  const idleSince = useRef(performance.now());

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    let target = SHOTS[shot] ?? SHOTS.overview;
    if (shot === 'run' && selectedRunId) {
      const r = store.getState().state.runs[selectedRunId];
      let root = r;
      while (root && root.parentRunId) root = store.getState().state.runs[root.parentRunId];
      if (root && root.bay !== null) target = bayShot(root.bay);
    }
    // `bayN` frames a docking bay directly (used by the shot list and screenshot tests).
    const bay = /^bay(\d+)$/.exec(shot);
    if (bay) target = bayShot(Number(bay[1]) % 12);
    if (!target) return;
    void c.setLookAt(...target.position, ...target.target, !reducedMotion);
    idleSince.current = performance.now();
  }, [shot, selectedRunId, store, reducedMotion]);

  useFrame((state, dt) => {
    const c = ref.current;
    if (!c || reducedMotion) return;
    // After 20 s without interaction, drift slowly around the chamber.
    if (performance.now() - idleSince.current > 20_000 && shot === 'overview') c.azimuthAngle += dt * 0.02;
    void state;
  });

  return (
    <CameraControls
      ref={ref}
      makeDefault
      minDistance={1.2}
      maxDistance={9.6}
      maxPolarAngle={Math.PI * 0.49}
      minPolarAngle={0.15}
      smoothTime={0.6}
      draggingSmoothTime={0.15}
      onStart={() => {
        idleSince.current = performance.now();
      }}
    />
  );
}
