import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import { COLORS, PROVIDER_META, STATE_STYLE, fmtTokens, isTerminal, ledIntensity, resolveStateColor } from '@null/protocol';
import { descendants, subtreeTokens, totalTokens, type RunView } from '@null/state';
import { LAYOUT, bayAngle, bayPosition, satellitePosition } from '../layout';
import { useNullRef, useNullShallow, useScene } from '../context';
import { brushed, drawLabel, radial } from '../textures';

const LEDS = 12;
const MAX_SATELLITES = 8;
const POD_H = 1.05;

/** Twelve docking cradles; always present, dim when empty. */
export function Bays() {
  const metal = useMemo(() => brushed(256), []);
  return (
    <group>
      {Array.from({ length: LAYOUT.bayCount }, (_, i) => {
        const [x, y, z] = bayPosition(i);
        const a = bayAngle(i);
        return (
          <group key={i} position={[x, y, z]} rotation={[0, -a + Math.PI / 2, 0]}>
            <mesh position={[0, 0.03, 0]} receiveShadow castShadow>
              <cylinderGeometry args={[0.5, 0.54, 0.06, 48]} />
              <meshStandardMaterial color={COLORS.aluminiumBlack} metalness={0.95} roughness={0.35} roughnessMap={metal.roughnessMap} />
            </mesh>
            <mesh position={[0, 0.062, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.4, 0.42, 64]} />
              <meshBasicMaterial color="#3a3835" />
            </mesh>
            <BayNumber index={i} />
          </group>
        );
      })}
    </group>
  );
}

function BayNumber({ index }: { index: number }) {
  const tex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    drawLabel(c, [{ text: String(index + 1).padStart(2, '0'), size: 40, color: '#6f6b66', weight: 600, tracking: 4 }]);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [index]);
  return (
    <mesh position={[0, 0.064, 0.47]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[0.2, 0.1]} />
      <meshBasicMaterial map={tex} transparent toneMapped={false} />
    </mesh>
  );
}

interface PodKey {
  id: string;
  bay: number;
  sats: string[];
}

/** Docked runs and their descendants, as a stable structural key list. */
export function Pods() {
  const keys = useNullShallow((s) =>
    s.runOrder
      .map((id) => s.runs[id])
      .filter((r): r is RunView => !!r && r.bay !== null)
      .map((r) => `${r.id}|${r.bay}|${descendants(s, r.id).slice(0, MAX_SATELLITES).map((d) => d.id).join(',')}`),
  );
  const pods: PodKey[] = keys.map((k) => {
    const [id = '', bay = '0', sats = ''] = k.split('|');
    return { id, bay: Number(bay), sats: sats ? sats.split(',') : [] };
  });
  return (
    <group>
      {pods.map((p) => (
        <group key={p.id}>
          <AgentPod runId={p.id} bay={p.bay} />
          <Tether fromBay={p.bay} runId={p.id} toCore />
          {p.sats.map((sid, k) => (
            <group key={sid}>
              <SubPod runId={sid} position={satellitePosition(p.bay, k)} />
              <Tether fromBay={p.bay} runId={sid} toSatellite={k} />
            </group>
          ))}
        </group>
      ))}
    </group>
  );
}

/** Animated nameplate on a canvas texture (redrawn at ~4 Hz, not per frame). */
function useNameplate(runId: string, width = 512, height = 256) {
  const read = useNullRef();
  const { canvas, texture } = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return { canvas: c, texture: t };
  }, [width, height]);
  const last = useRef(0);
  const draw = (force = false) => {
    const now = performance.now();
    if (!force && now - last.current < 250) return;
    last.current = now;
    const s = read();
    const r = s.runs[runId];
    if (!r) return;
    const color = resolveStateColor(r.state, r.provider);
    const meta = PROVIDER_META[r.provider];
    const tokens = r.depth === 0 ? subtreeTokens(s, r.id) : totalTokens(r.usage);
    drawLabel(canvas, [
      { text: r.agentName.toUpperCase().slice(0, 18), size: 44, color: COLORS.textPrimary, weight: 600, font: 'sans', tracking: 3 },
      { text: `${meta.short} · ${(r.modelReported ?? r.modelRequested).slice(0, 22)}`, size: 24, color: meta.accent, tracking: 1 },
      { text: `${STATE_STYLE[r.state].badge} ${STATE_STYLE[r.state].label.toUpperCase()}`, size: 26, color, weight: 600, tracking: 2 },
      { text: `${fmtTokens(tokens)} tok  ${r.tps > 0 ? `${Math.round(r.tps)} t/s` : ''}`, size: 26, color: COLORS.textSecondary },
    ]);
    texture.needsUpdate = true;
  };
  useEffect(() => draw(true));
  return { texture, draw };
}

function useLedStrip(count: number) {
  return useMemo(() => {
    const mats = Array.from(
      { length: count },
      () => new THREE.MeshStandardMaterial({ color: '#000', emissive: new THREE.Color(COLORS.xenon), emissiveIntensity: 0, toneMapped: false }),
    );
    return mats;
  }, [count]);
}

export function AgentPod({ runId, bay }: { runId: string; bay: number }) {
  const { onSelectRun, selectedRunId, reducedMotion } = useScene();
  const read = useNullRef();
  const group = useRef<THREE.Group>(null);
  const light = useRef<THREE.PointLight>(null);
  const halo = useRef<THREE.Mesh>(null);
  const plate = useNameplate(runId);
  const leds = useLedStrip(LEDS);
  const metal = useMemo(() => brushed(256), []);
  const born = useRef<number | null>(null);
  const col = useMemo(() => new THREE.Color(), []);
  const haloTex = useMemo(() => radial(128), []);
  const [x, y, z] = bayPosition(bay);
  const a = bayAngle(bay);
  const selected = selectedRunId === runId;

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (born.current === null) born.current = t;
    const s = read();
    const r = s.runs[runId];
    if (!r || !group.current) return;
    // Docking animation: descend from above over 1.2 s.
    const age = t - born.current;
    const k = reducedMotion ? 1 : Math.min(1, age / 1.2);
    const ease = 1 - (1 - k) ** 3;
    group.current.position.y = y + 0.06 + (1 - ease) * 2.2;
    // Terminal runs sink slightly and dim.
    const terminal = isTerminal(r.state);
    const tpsN = Math.min(1, r.tps / 120);
    col.set(resolveStateColor(r.state, r.provider));
    for (let i = 0; i < LEDS; i++) {
      const m = leds[i];
      if (!m) continue;
      m.emissive.copy(col);
      m.emissiveIntensity = (reducedMotion ? 0.6 : ledIntensity(r.state, t + bay * 0.37, i, LEDS, tpsN)) * 6 * (terminal ? 0.4 : 1);
    }
    if (light.current) {
      light.current.color.copy(col);
      light.current.intensity = terminal ? 0.4 : 1.2 + tpsN * 3;
    }
    if (halo.current) {
      const m = halo.current.material as THREE.MeshBasicMaterial;
      m.color.copy(col);
      m.opacity = (terminal ? 0.08 : 0.22 + tpsN * 0.3) * (selected ? 1.8 : 1);
    }
    plate.draw();
  });

  return (
    <group
      ref={group}
      position={[x, y + 2.2, z]}
      rotation={[0, -Math.PI / 2 - a, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onSelectRun(runId);
      }}
    >
      {/* Light pool on the floor */}
      <mesh ref={halo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
        <planeGeometry args={[1.8, 1.8]} />
        <meshBasicMaterial map={haloTex} transparent opacity={0.2} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      {/* Body: raw brushed aluminium monolith with radiused edges */}
      <RoundedBox args={[0.62, POD_H, 0.46]} radius={0.06} smoothness={5} position={[0, POD_H / 2, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={COLORS.aluminiumRaw} metalness={1} roughness={0.32} roughnessMap={metal.roughnessMap} bumpMap={metal.bumpMap} bumpScale={0.15} envMapIntensity={2.4} />
      </RoundedBox>
      {/* Smoked glass face with the nameplate behind it */}
      <mesh position={[0, POD_H * 0.6, 0.232]}>
        <planeGeometry args={[0.52, 0.26]} />
        <meshBasicMaterial map={plate.texture} transparent toneMapped={false} />
      </mesh>
      <mesh position={[0, POD_H * 0.6, 0.236]}>
        <planeGeometry args={[0.54, 0.28]} />
        <meshPhysicalMaterial color="#0a0a0b" roughness={0.05} metalness={0} transparent opacity={0.32} clearcoat={1} clearcoatRoughness={0.03} />
      </mesh>
      {/* LED strip: 12 cells down the face */}
      {leds.map((m, i) => (
        <mesh key={i} position={[-0.24 + (i * 0.48) / (LEDS - 1), POD_H * 0.36, 0.232]} material={m}>
          <boxGeometry args={[0.026, 0.012, 0.006]} />
        </mesh>
      ))}
      {/* Black anodised cap and copper tether port */}
      <mesh position={[0, POD_H + 0.012, 0]} castShadow>
        <boxGeometry args={[0.56, 0.024, 0.4]} />
        <meshStandardMaterial color={COLORS.aluminiumBlack} metalness={0.9} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.18, -0.235]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.045, 0.045, 0.03, 24]} />
        <meshStandardMaterial color={COLORS.copper} metalness={1} roughness={0.25} />
      </mesh>
      <pointLight ref={light} position={[0, 0.5, 0.6]} intensity={1} distance={2.2} decay={2} />
      {selected && (
        <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.56, 0.585, 64]} />
          <meshBasicMaterial color={COLORS.xenon} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}

export function SubPod({ runId, position }: { runId: string; position: [number, number, number] }) {
  const { onSelectRun, reducedMotion } = useScene();
  const read = useNullRef();
  const ref = useRef<THREE.Group>(null);
  const led = useRef<THREE.MeshStandardMaterial>(null);
  const metal = useMemo(() => brushed(128), []);
  const col = useMemo(() => new THREE.Color(), []);
  const born = useRef<number | null>(null);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (born.current === null) born.current = t;
    const r = read().runs[runId];
    if (!r || !ref.current) return;
    const k = reducedMotion ? 1 : Math.min(1, (t - born.current) / 0.7);
    ref.current.scale.setScalar(0.2 + 0.8 * (1 - (1 - k) ** 3));
    col.set(resolveStateColor(r.state, r.provider));
    if (led.current) {
      led.current.emissive.copy(col);
      led.current.emissiveIntensity = (reducedMotion ? 0.6 : ledIntensity(r.state, t, 0, 1, Math.min(1, r.tps / 120))) * 5 * (isTerminal(r.state) ? 0.4 : 1);
    }
  });

  return (
    <group
      ref={ref}
      position={[position[0], position[1] + 0.02, position[2]]}
      onClick={(e) => {
        e.stopPropagation();
        onSelectRun(runId);
      }}
    >
      <RoundedBox args={[0.22, 0.3, 0.22]} radius={0.025} smoothness={3} position={[0, 0.15, 0]} castShadow>
        <meshStandardMaterial color={COLORS.titanium} metalness={1} roughness={0.36} roughnessMap={metal.roughnessMap} />
      </RoundedBox>
      <mesh position={[0, 0.31, 0]}>
        <cylinderGeometry args={[0.07, 0.07, 0.012, 24]} />
        <meshStandardMaterial ref={led} color="#000" emissive={COLORS.xenon} emissiveIntensity={1} toneMapped={false} />
      </mesh>
    </group>
  );
}

const tetherVertex = /* glsl */ `
varying float vU;
void main() { vU = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const tetherFragment = /* glsl */ `
uniform float uTime; uniform float uFlow; uniform vec3 uColor; uniform float uAlive;
varying float vU;
void main() {
  float pulses = smoothstep(0.86, 1.0, fract(vU * 6.0 - uTime * (0.4 + uFlow * 2.6)));
  vec3 copper = vec3(0.71, 0.42, 0.24) * 0.22;
  vec3 c = copper + uColor * pulses * (0.4 + uFlow * 3.5) * uAlive;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Copper cable lying on the floor: pod → core, or pod → satellite. Pulses travel at the token rate. */
export function Tether({ fromBay, runId, toCore, toSatellite }: { fromBay: number; runId: string; toCore?: boolean; toSatellite?: number }) {
  const read = useNullRef();
  const uniforms = useMemo(
    () => ({ uTime: { value: 0 }, uFlow: { value: 0 }, uColor: { value: new THREE.Color(COLORS.xenon) }, uAlive: { value: 1 } }),
    [],
  );
  const geom = useMemo(() => {
    const [bx, by, bz] = bayPosition(fromBay);
    const a = bayAngle(fromBay);
    const y = by + 0.025;
    let pts: THREE.Vector3[];
    if (toCore) {
      const start = new THREE.Vector3(bx - Math.cos(a) * 0.3, y + 0.15, bz - Math.sin(a) * 0.3);
      const end = new THREE.Vector3(Math.cos(a) * 0.5, LAYOUT.daisHeight + 0.4, Math.sin(a) * 0.5);
      const mid = start.clone().lerp(end, 0.5);
      mid.y = y;
      const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.18);
      pts = [start, start.clone().lerp(mid, 0.5).add(side).setY(y), mid, mid.clone().lerp(end, 0.6).sub(side).setY(y + 0.02), end];
    } else {
      const [sx, sy, sz] = satellitePosition(fromBay, toSatellite ?? 0);
      const start = new THREE.Vector3(bx, y, bz);
      const end = new THREE.Vector3(sx, sy + 0.02, sz);
      const mid = start.clone().lerp(end, 0.5).setY(y);
      pts = [start, mid, end];
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    return new THREE.TubeGeometry(curve, 64, toCore ? 0.018 : 0.01, 8, false);
  }, [fromBay, toCore, toSatellite]);

  useFrame((state) => {
    const r = read().runs[runId];
    uniforms.uTime.value = state.clock.elapsedTime;
    if (!r) return;
    const target = Math.min(1, r.tps / 120);
    uniforms.uFlow.value += (target - uniforms.uFlow.value) * 0.05;
    uniforms.uColor.value.set(PROVIDER_META[r.provider].accent);
    uniforms.uAlive.value = isTerminal(r.state) ? 0.05 : 1;
  });

  return (
    <mesh geometry={geom} castShadow>
      <shaderMaterial vertexShader={tetherVertex} fragmentShader={tetherFragment} uniforms={uniforms} />
    </mesh>
  );
}
