import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { LAYOUT } from '../layout';
import { radial } from '../textures';
import { useScene } from '../context';

/** Dust motes drifting in the key light, plus a faint light shaft under the ceiling ring. */
export function Atmosphere() {
  const { tier, reducedMotion } = useScene();
  const pts = useRef<THREE.Points>(null);
  const sprite = useMemo(() => radial(64, 'rgba(255,250,240,1)', 'rgba(255,250,240,0)'), []);
  const geom = useMemo(() => {
    // A few motes, only inside the cone of the ceiling ring where the key light would catch them.
    const n = Math.round(tier.dust / 4);
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = Math.sqrt(Math.random()) * LAYOUT.ceilingRingRadius * 0.85;
      const a = Math.random() * Math.PI * 2;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = 0.3 + Math.random() * (LAYOUT.chamberHeight - 0.8);
      pos[i * 3 + 2] = Math.sin(a) * r;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, [tier.dust]);

  useFrame((state, dt) => {
    if (reducedMotion || !pts.current) return;
    const p = geom.getAttribute('position') as THREE.BufferAttribute;
    const arr = p.array as Float32Array;
    const t = state.clock.elapsedTime;
    for (let i = 0; i < arr.length; i += 3) {
      const x = arr[i] ?? 0;
      const y = arr[i + 1] ?? 0;
      const z = arr[i + 2] ?? 0;
      arr[i] = x + Math.sin(t * 0.1 + y * 1.3) * dt * 0.02;
      arr[i + 1] = y + (Math.sin(t * 0.07 + x) * 0.5 - 0.15) * dt * 0.03;
      arr[i + 2] = z + Math.cos(t * 0.09 + y) * dt * 0.02;
      if ((arr[i + 1] ?? 0) < 0.2) arr[i + 1] = LAYOUT.chamberHeight - 0.5;
    }
    p.needsUpdate = true;
  });

  if (tier.dust === 0) return null;
  return (
    <group>
      <points ref={pts} geometry={geom}>
        <pointsMaterial map={sprite} size={0.012} transparent opacity={0.22} depthWrite={false} sizeAttenuation blending={THREE.AdditiveBlending} />
      </points>
      {tier.volumetric && (
        <mesh position={[0, LAYOUT.chamberHeight / 2, 0]}>
          <cylinderGeometry args={[LAYOUT.ceilingRingRadius * 0.95, LAYOUT.ceilingRingRadius * 1.25, LAYOUT.chamberHeight - 0.5, 64, 1, true]} />
          <shaderMaterial
            transparent
            depthWrite={false}
            side={THREE.DoubleSide}
            blending={THREE.AdditiveBlending}
            vertexShader={`varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.0); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }`}
            fragmentShader={`varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float rim = pow(1.0 - abs(dot(vN, vV)), 2.0); float fall = smoothstep(0.0, 1.0, vUv.y); gl_FragColor = vec4(vec3(1.0,0.97,0.92) * rim * fall * 0.022, 1.0); }`}
          />
        </mesh>
      )}
    </group>
  );
}
