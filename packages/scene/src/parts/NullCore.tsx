import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { MeshTransmissionMaterial } from '@react-three/drei';
import { COLORS, PROVIDER_META, type ProviderId } from '@null/protocol';
import { systemThroughput } from '@null/state';
import { LAYOUT } from '../layout';
import { useNullRef, useScene } from '../context';

const coreVertex = /* glsl */ `
varying vec3 vPos;
varying vec3 vView;
void main() {
  vPos = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vView = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

/**
 * Raymarched interior: a dense, slowly folding smoke lit from within.
 * uEnergy (0..1) = normalised system throughput; uTint blends the provider
 * accents in proportion to their share of the live token stream.
 */
const coreFragment = /* glsl */ `
precision highp float;
uniform float uTime;
uniform float uEnergy;
uniform vec3 uTint;
uniform int uSteps;
uniform vec3 uCamLocal;
varying vec3 vPos;

float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.02 + 0.13; a *= 0.5; } return v; }

void main() {
  vec3 ro = uCamLocal;
  vec3 rd = normalize(vPos - uCamLocal);
  // Intersect unit sphere
  float b = dot(ro, rd); float c = dot(ro, ro) - 1.0; float h = b * b - c;
  if (h < 0.0) discard;
  h = sqrt(h);
  float t0 = max(-b - h, 0.0); float t1 = -b + h;
  float stepLen = (t1 - t0) / float(uSteps);
  float t = t0 + stepLen * hash(vPos * 91.0 + uTime);
  vec3 acc = vec3(0.0); float trans = 1.0;
  float speed = 0.06 + uEnergy * 0.5;
  for (int i = 0; i < 64; i++) {
    if (i >= uSteps) break;
    vec3 p = ro + rd * t;
    float r = length(p);
    vec3 q = p * 2.1;
    float ang = uTime * speed;
    q.xz = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * q.xz;
    float d = fbm(q + vec3(0.0, uTime * speed * 0.7, 0.0) + fbm(q * 1.7 - uTime * 0.05));
    float shell = smoothstep(1.0, 0.55, r);
    float dens = max(0.0, d - 0.42) * 3.2 * shell;
    float coreGlow = exp(-r * r * (6.0 - uEnergy * 3.0)) * (0.25 + uEnergy * 1.6);
    vec3 col = mix(vec3(0.02), uTint, 0.55 + 0.45 * uEnergy) * (dens * (0.3 + 1.8 * uEnergy)) + uTint * coreGlow * 0.4;
    float a = clamp(dens * stepLen * 4.0, 0.0, 1.0);
    acc += trans * (col * stepLen * 3.0 + col * a);
    trans *= 1.0 - a * 0.85;
    if (trans < 0.02) break;
    t += stepLen;
  }
  gl_FragColor = vec4(acc, 1.0 - trans * 0.25);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function NullCore() {
  const { tier, onSelectCore } = useScene();
  const read = useNullRef();
  const inner = useRef<THREE.Mesh>(null);
  const ringPts = useRef<THREE.Points>(null);
  const glow = useRef<THREE.PointLight>(null);
  const smoothed = useRef({ energy: 0, tint: new THREE.Color(COLORS.xenon) });

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uEnergy: { value: 0 },
      uTint: { value: new THREE.Color(COLORS.xenon) },
      uSteps: { value: tier.coreSteps },
      uCamLocal: { value: new THREE.Vector3() },
    }),
    [tier.coreSteps],
  );

  // Accretion ring: particles on a tilted disc; angular speed follows throughput.
  const accretion = useMemo(() => {
    const n = tier.accretion;
    const pos = new Float32Array(n * 3);
    const seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = 1.25 + Math.random() ** 2 * 0.9;
      const a = Math.random() * Math.PI * 2;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 0.04 * r;
      pos[i * 3 + 2] = Math.sin(a) * r;
      seed[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    return g;
  }, [tier.accretion]);

  const tmp = useMemo(() => new THREE.Vector3(), []);
  const mixColor = useMemo(() => new THREE.Color(), []);

  useFrame((state, dt) => {
    const s = read();
    const tp = systemThroughput(s);
    // 400 tok/s across the system ≈ full energy.
    const target = Math.min(1, tp.total / 400);
    const k = 1 - Math.exp(-dt * 1.6);
    smoothed.current.energy += (target - smoothed.current.energy) * k;

    mixColor.setRGB(0, 0, 0);
    let wsum = 0;
    for (const [p, v] of Object.entries(tp.byProvider)) {
      if (!v) continue;
      const c = new THREE.Color(PROVIDER_META[p as ProviderId].accent);
      mixColor.r += c.r * v;
      mixColor.g += c.g * v;
      mixColor.b += c.b * v;
      wsum += v;
    }
    if (wsum > 0) mixColor.multiplyScalar(1 / wsum);
    else mixColor.set(COLORS.xenon).multiplyScalar(0.5);
    smoothed.current.tint.lerp(mixColor, k);

    uniforms.uTime.value = state.clock.elapsedTime;
    uniforms.uEnergy.value = smoothed.current.energy;
    uniforms.uTint.value.copy(smoothed.current.tint);
    if (inner.current) {
      tmp.copy(state.camera.position);
      inner.current.worldToLocal(tmp);
      uniforms.uCamLocal.value.copy(tmp);
    }
    if (ringPts.current) ringPts.current.rotation.y += dt * (0.05 + smoothed.current.energy * 0.9);
    if (glow.current) {
      glow.current.intensity = 2 + smoothed.current.energy * 18;
      glow.current.color.copy(smoothed.current.tint);
    }
  });

  return (
    <group position={[0, LAYOUT.coreY, 0]}>
      {/* Pedestal: titanium column with a copper collar */}
      <mesh position={[0, -LAYOUT.coreY / 2 - 0.1 + LAYOUT.daisHeight, 0]} castShadow>
        <cylinderGeometry args={[0.2, 0.36, LAYOUT.coreY - LAYOUT.coreRadius - 0.1, 48]} />
        <meshStandardMaterial color={COLORS.titanium} metalness={1} roughness={0.28} envMapIntensity={2.5} />
      </mesh>
      <mesh position={[0, -LAYOUT.coreRadius - 0.08, 0]}>
        <torusGeometry args={[0.42, 0.05, 16, 64]} />
        <meshStandardMaterial color={COLORS.copper} metalness={1} roughness={0.25} />
      </mesh>

      {/* Black glass shell */}
      <mesh castShadow onClick={(e) => { e.stopPropagation(); onSelectCore(); }}>
        <sphereGeometry args={[LAYOUT.coreRadius, 96, 64]} />
        {tier.transmissionSamples > 0 ? (
          <MeshTransmissionMaterial
            samples={tier.transmissionSamples}
            resolution={512}
            thickness={0.6}
            roughness={0.04}
            ior={1.52}
            chromaticAberration={0.04}
            anisotropy={0.1}
            distortion={0.08}
            distortionScale={0.4}
            temporalDistortion={0.05}
            attenuationColor="#0b0b0d"
            attenuationDistance={1.4}
            color="#cfd2d8"
            backside={false}
          />
        ) : (
          <meshPhysicalMaterial color="#0c0c0e" roughness={0.05} metalness={0} clearcoat={1} clearcoatRoughness={0.02} transparent opacity={0.55} />
        )}
      </mesh>

      {/* Interior volume (slightly inside the shell) */}
      <mesh ref={inner} scale={LAYOUT.coreRadius * 0.92}>
        <sphereGeometry args={[1, 64, 48]} />
        <shaderMaterial vertexShader={coreVertex} fragmentShader={coreFragment} uniforms={uniforms} transparent depthWrite={false} side={THREE.BackSide} />
      </mesh>

      <points ref={ringPts} geometry={accretion} rotation={[0.32, 0, 0.12]}>
        <pointsMaterial size={0.008} color={COLORS.xenon} transparent opacity={0.4} depthWrite={false} sizeAttenuation blending={THREE.AdditiveBlending} />
      </points>

      <pointLight ref={glow} intensity={3} distance={6} decay={2} color={COLORS.xenon} />
    </group>
  );
}
