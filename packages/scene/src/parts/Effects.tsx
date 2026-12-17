import { Bloom, ChromaticAberration, EffectComposer, N8AO, Noise, SMAA, ToneMapping, Vignette } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode } from 'postprocessing';
import { Vector2 } from 'three';
import { useMemo } from 'react';
import { useScene } from '../context';

/** Filmic pipeline: AO → bloom → AgX tone map → grain/vignette → SMAA. */
export function Effects() {
  const { tier } = useScene();
  const ca = useMemo(() => new Vector2(0.0004, 0.0004), []);
  return (
    <EffectComposer multisampling={0} enableNormalPass={false}>
      {tier.ao !== 'off' ? <N8AO aoRadius={0.9} intensity={2.2} distanceFalloff={0.6} halfRes={tier.ao === 'half'} quality={tier.ao === 'full' ? 'medium' : 'low'} /> : <></>}
      <Bloom mipmapBlur intensity={tier.bloomIntensity} luminanceThreshold={0.9} luminanceSmoothing={0.15} radius={0.72} />
      {tier.chromatic ? <ChromaticAberration offset={ca} radialModulation modulationOffset={0.4} blendFunction={BlendFunction.NORMAL} /> : <></>}
      <ToneMapping mode={ToneMappingMode.AGX} />
      <Vignette offset={0.28} darkness={0.72} />
      <Noise premultiply opacity={tier.grain * 8} blendFunction={BlendFunction.SOFT_LIGHT} />
      <SMAA />
    </EffectComposer>
  );
}
