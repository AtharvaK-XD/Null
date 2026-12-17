import { Bloom, ChromaticAberration, DepthOfField, EffectComposer, N8AO, Noise, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode, type DepthOfFieldEffect } from 'postprocessing';
import { Vector2, Vector3 } from 'three';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import { LAYOUT } from '../layout';
import { useScene } from '../context';

type Controls = { getTarget?: (out: Vector3) => Vector3 };

/** Filmic pipeline: AO → depth of field → bloom → AgX tone map → grain/vignette → SMAA. */
export function Effects() {
  const { tier } = useScene();
  const ca = useMemo(() => new Vector2(0.00035, 0.00035), []);
  const dof = useRef<DepthOfFieldEffect>(null);
  const focus = useMemo(() => new Vector3(0, LAYOUT.coreY, 0), []);

  // Focus follows whatever the camera is looking at (the core, a pod, the board).
  useFrame((state) => {
    if (!dof.current) return;
    const c = state.controls as Controls | null;
    if (c?.getTarget) c.getTarget(focus);
    dof.current.target = focus;
  });

  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      {tier.ao !== 'off' ? <N8AO aoRadius={0.7} intensity={1.8} distanceFalloff={0.5} halfRes={tier.ao === 'half'} quality={tier.ao === 'full' ? 'medium' : 'low'} /> : <></>}
      {tier.dof ? <DepthOfField ref={dof} worldFocusRange={8} bokehScale={1.6} resolutionScale={0.5} /> : <></>}
      <Bloom mipmapBlur intensity={tier.bloomIntensity * 0.8} luminanceThreshold={0.95} luminanceSmoothing={0.1} radius={0.65} />
      {tier.chromatic ? <ChromaticAberration offset={ca} radialModulation modulationOffset={0.45} blendFunction={BlendFunction.NORMAL} /> : <></>}
      <ToneMapping mode={ToneMappingMode.AGX} />
      <Vignette offset={0.3} darkness={0.68} />
      <Noise premultiply opacity={tier.grain * 7} blendFunction={BlendFunction.SOFT_LIGHT} />
      <SMAA />
    </EffectComposer>
  );
}
