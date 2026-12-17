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
  float e = uEnergy;
  float speed = 0.05 + e * 0.5;
  for (int i = 0; i < 64; i++) {
    if (i >= uSteps) break;
    vec3 p = ro + rd * t;
    float r = length(p);
    vec3 q = p * 2.1;
    float ang = uTime * speed;
    q.xz = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * q.xz;
    float d = fbm(q + vec3(0.0, uTime * speed * 0.7, 0.0) + fbm(q * 1.7 - uTime * 0.05));
    float shell = smoothstep(1.0, 0.6, r);
    float dens = max(0.0, d - 0.48) * 4.0 * shell;
    // Smoke lit by an ember at the centre: never fully dark, brighter with throughput.
    float lit = exp(-r * r * 4.5);
    vec3 tint = mix(uTint, vec3(1.0, 0.94, 0.86), 0.3);
    vec3 smoke = tint * dens * lit * (0.9 + 3.0 * e);
    vec3 ember = tint * exp(-r * r * (14.0 - e * 6.0)) * (0.5 + e * 2.4);
    vec3 col = smoke + ember;
    float a = clamp(dens * stepLen * 3.0, 0.0, 1.0);
    acc += trans * col * stepLen * 2.4;
    trans *= 1.0 - a * 0.7;
    if (trans < 0.02) break;
    t += stepLen;
  }
  gl_FragColor = vec4(acc, (1.0 - trans) * 0.8);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const ringVertex = /* glsl */ `
varying vec3 vP;
void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** A fine banded disc of suspended dust, like a planetary ring: reads as an object, not noise. */
const ringFragment = /* glsl */ `
uniform float uTime;
uniform float uEnergy;
uniform vec3 uTint;
varying vec3 vP;
float h1(float n) { return fract(sin(n) * 43758.5453); }
float n1(float x) { float i = floor(x); float f = fract(x); return mix(h1(i), h1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
void main() {
  float r = length(vP.xy);
  float t = (r - 1.2) / 0.85;
  float ang = atan(vP.y, vP.x);
  float bands = n1(t * 70.0) * 0.6 + n1(t * 190.0) * 0.4;
  bands = pow(bands, 2.2);
  float gaps = smoothstep(0.05, 0.12, abs(t - 0.38)) * smoothstep(0.02, 0.06, abs(t - 0.71));
  float clump = 0.65 + 0.35 * n1(ang * 9.0 + t * 12.0 - uTime * (0.05 + uEnergy * 0.6));
  float edge = smoothstep(0.0, 0.12, t) * smoothstep(1.0, 0.55, t);
  float a = bands * gaps * clump * edge * (0.05 + 0.3 * uEnergy);
  gl_FragColor = vec4(uTint * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Lathe profile of the cup that holds the sphere: machined titanium, seated just below the equator line. */
const CRADLE = [
  [0.27, -1.06],
  [0.36, -1.02],
  [0.5, -0.95],
  [0.63, -0.84],
  [0.71, -0.71],
  [0.735, -0.64],
  [0.72, -0.615],
  [0.665, -0.6],
  [0.6, -0.68],
  [0.45, -0.8],
].map(([x, y]) => new THREE.Vector2(x, y));

export function NullCore() {
  const { tier, onSelectCore } = useScene();
  const read = useNullRef();
  const inner = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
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

  const ringUniforms = useMemo(() => ({ uTime: { value: 0 }, uEnergy: { value: 0 }, uTint: { value: new THREE.Color(COLORS.xenon) } }), []);
  const cradle = useMemo(() => new THREE.LatheGeometry(CRADLE, 128), []);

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
    else mixColor.set('#ead9c2').multiplyScalar(0.6); // idle: a warm ember
    smoothed.current.tint.lerp(mixColor, k);

    uniforms.uTime.value = state.clock.elapsedTime;
    uniforms.uEnergy.value = smoothed.current.energy;
    uniforms.uTint.value.copy(smoothed.current.tint);
    if (inner.current) {
      tmp.copy(state.camera.position);
      inner.current.worldToLocal(tmp);
      uniforms.uCamLocal.value.copy(tmp);
    }
    ringUniforms.uTime.value = state.clock.elapsedTime;
    ringUniforms.uEnergy.value = smoothed.current.energy;
    ringUniforms.uTint.value.copy(smoothed.current.tint);
    if (ring.current) ring.current.rotation.z += dt * (0.02 + smoothed.current.energy * 0.5);
    if (glow.current) {
      glow.current.intensity = 2.5 + smoothed.current.energy * 18;
      glow.current.color.copy(smoothed.current.tint);
    }
  });

  const base = LAYOUT.daisHeight - LAYOUT.coreY; // dais top, in core space
  const colTop = -1.06 * LAYOUT.coreRadius;
  return (
    <group position={[0, LAYOUT.coreY, 0]}>
      {/* Foot flange bolted to the turntable */}
      <mesh position={[0, base + 0.03, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.5, 0.54, 0.06, 96]} />
        <meshStandardMaterial color={COLORS.titanium} metalness={1} roughness={0.3} envMapIntensity={1.6} />
      </mesh>
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2;
        return (
          <mesh key={i} position={[Math.cos(a) * 0.44, base + 0.065, Math.sin(a) * 0.44]}>
            <cylinderGeometry args={[0.018, 0.018, 0.012, 12]} />
            <meshStandardMaterial color="#5c5955" metalness={1} roughness={0.4} />
          </mesh>
        );
      })}
      {/* Column: satin titanium, slightly tapered */}
      <mesh position={[0, (base + 0.06 + colTop) / 2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.26, 0.31, colTop - base - 0.06, 64]} />
        <meshStandardMaterial color={COLORS.titanium} metalness={1} roughness={0.24} envMapIntensity={1.8} />
      </mesh>
      {/* Cradle cup and the copper seat band the glass rests on */}
      <group scale={LAYOUT.coreRadius}>
        <mesh geometry={cradle} castShadow receiveShadow>
          <meshStandardMaterial color={COLORS.titanium} metalness={1} roughness={0.2} envMapIntensity={2} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, -0.61, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.69, 0.012, 12, 128]} />
          <meshStandardMaterial color={COLORS.copper} metalness={1} roughness={0.22} />
        </mesh>
      </group>

      {/* Smoked obsidian glass shell */}
      <mesh castShadow onClick={(e) => { e.stopPropagation(); onSelectCore(); }}>
        <sphereGeometry args={[LAYOUT.coreRadius, 128, 96]} />
        {tier.transmissionSamples > 0 ? (
          <MeshTransmissionMaterial
            samples={tier.transmissionSamples}
            resolution={512}
            thickness={0.9}
            roughness={0.015}
            ior={1.5}
            chromaticAberration={0.025}
            anisotropicBlur={0.04}
            distortion={0}
            attenuationColor="#6e6252"
            attenuationDistance={2.4}
            color="#f3f1ec"
            clearcoat={1}
            clearcoatRoughness={0}
            envMapIntensity={1.3}
            backside={false}
          />
        ) : (
          <meshPhysicalMaterial color="#0c0c0e" roughness={0.03} metalness={0} clearcoat={1} clearcoatRoughness={0.02} transparent opacity={0.6} />
        )}
      </mesh>

      {/* Interior volume (slightly inside the shell) */}
      <mesh ref={inner} scale={LAYOUT.coreRadius * 0.92}>
        <sphereGeometry args={[1, 64, 48]} />
        <shaderMaterial vertexShader={coreVertex} fragmentShader={coreFragment} uniforms={uniforms} transparent depthWrite={false} side={THREE.BackSide} />
      </mesh>

      {tier.accretion > 0 && (
        <group rotation={[Math.PI / 2 - 0.3, 0.12, 0]}>
          <mesh ref={ring}>
            <ringGeometry args={[1.2, 2.05, 256, 1]} />
            <shaderMaterial vertexShader={ringVertex} fragmentShader={ringFragment} uniforms={ringUniforms} transparent depthWrite={false} side={THREE.DoubleSide} blending={THREE.AdditiveBlending} />
          </mesh>
        </group>
      )}

      <pointLight ref={glow} intensity={3} distance={6} decay={2} color={COLORS.xenon} />
    </group>
  );
}
