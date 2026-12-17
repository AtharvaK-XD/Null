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
const PLINTH = 0.05;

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
            {/* Flush landing plate: dark anodised, set into the stone with a thin shadow gap */}
            <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.5, 0.515, 96]} />
              <meshBasicMaterial color="#030303" />
            </mesh>
            <mesh position={[0, 0.007, 0]} receiveShadow>
              <cylinderGeometry args={[0.5, 0.5, 0.014, 96]} />
              <meshStandardMaterial color="#3a3936" metalness={0.75} roughness={0.42} roughnessMap={metal.roughnessMap} envMapIntensity={0.9} />
            </mesh>
            <mesh position={[0, 0.0145, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.38, 0.388, 96]} />
              <meshStandardMaterial color="#141414" metalness={0.5} roughness={0.6} />
            </mesh>
            {[0, 1, 2, 3].map((k) => {
              const pa = Math.PI / 4 + (k * Math.PI) / 2;
              return (
                <mesh key={k} position={[Math.cos(pa) * 0.44, 0.019, Math.sin(pa) * 0.44]}>
                  <cylinderGeometry args={[0.016, 0.018, 0.01, 16]} />
                  <meshStandardMaterial color={COLORS.copper} metalness={1} roughness={0.3} />
                </mesh>
              );
            })}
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
    <mesh position={[0, 0.0152, 0.44]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[0.16, 0.08]} />
      <meshStandardMaterial map={tex} transparent metalness={0.4} roughness={0.5} />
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
  const light = useRef<THREE.SpotLight>(null);
  const spillTarget = useMemo(() => new THREE.Object3D(), []);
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
    group.current.position.y = y + 0.014 + (1 - ease) * 2.2;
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
      light.current.intensity = terminal ? 0.6 : 2.4 + tpsN * 4;
    }
    if (halo.current) {
      const m = halo.current.material as THREE.MeshBasicMaterial;
      m.color.copy(col);
      m.opacity = (terminal ? 0.03 : 0.08 + tpsN * 0.14) * (selected ? 1.8 : 1);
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
      <mesh ref={halo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0.15]}>
        <planeGeometry args={[1.3, 1.3]} />
        <meshBasicMaterial map={haloTex} transparent opacity={0.1} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      {/* Recessed black plinth: the body floats on a shadow line */}
      <mesh position={[0, PLINTH / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.54, PLINTH, 0.38]} />
        <meshStandardMaterial color="#0b0b0b" metalness={0.6} roughness={0.55} />
      </mesh>
      {/* Body: bead-blasted aluminium monolith with radiused edges */}
      <RoundedBox args={[0.62, POD_H - PLINTH, 0.46]} radius={0.05} smoothness={6} position={[0, PLINTH + (POD_H - PLINTH) / 2, 0]} castShadow receiveShadow>
        <meshStandardMaterial color="#a19d97" metalness={0.72} roughness={0.42} roughnessMap={metal.roughnessMap} envMapIntensity={2.2} />
      </RoundedBox>
      {/* Parting line around the body, as on a machined two-part housing */}
      <mesh position={[0, POD_H * 0.84, 0]}>
        <boxGeometry args={[0.624, 0.004, 0.464]} />
        <meshStandardMaterial color="#121212" metalness={0.4} roughness={0.7} />
      </mesh>
      {/* Display well: a black glass pane sunk into the face, framed by a titanium bezel */}
      <mesh position={[0, POD_H * 0.6, 0.229]}>
        <boxGeometry args={[0.55, 0.3, 0.006]} />
        <meshStandardMaterial color="#1d1c1b" metalness={1} roughness={0.25} />
      </mesh>
      <mesh position={[0, POD_H * 0.6, 0.2325]}>
        <planeGeometry args={[0.53, 0.28]} />
        <meshStandardMaterial color="#020203" roughness={0.3} metalness={0} />
      </mesh>
      <mesh position={[0, POD_H * 0.6, 0.233]}>
        <planeGeometry args={[0.5, 0.25]} />
        <meshBasicMaterial map={plate.texture} transparent toneMapped={false} />
      </mesh>
      <mesh position={[0, POD_H * 0.6, 0.235]}>
        <planeGeometry args={[0.53, 0.28]} />
        <meshPhysicalMaterial color="#0a0a0b" roughness={0.04} metalness={0} transparent opacity={0.22} clearcoat={1} clearcoatRoughness={0.02} envMapIntensity={1.4} />
      </mesh>
      {/* LED strip: 12 cells in a black channel */}
      <mesh position={[0, POD_H * 0.36, 0.2305]}>
        <boxGeometry args={[0.53, 0.026, 0.004]} />
        <meshStandardMaterial color="#050505" roughness={0.6} />
      </mesh>
      {leds.map((m, i) => (
        <mesh key={i} position={[-0.24 + (i * 0.48) / (LEDS - 1), POD_H * 0.36, 0.2325]} material={m}>
          <boxGeometry args={[0.028, 0.008, 0.002]} />
        </mesh>
      ))}
      {/* Engraved serial on the lower face */}
      <mesh position={[0, POD_H * 0.2, 0.2305]}>
        <boxGeometry args={[0.18, 0.003, 0.002]} />
        <meshStandardMaterial color="#2a2928" roughness={0.6} />
      </mesh>
      {/* Black anodised cap with cooling slots */}
      <mesh position={[0, POD_H + 0.01, 0]} castShadow>
        <boxGeometry args={[0.56, 0.02, 0.4]} />
        <meshStandardMaterial color={COLORS.aluminiumBlack} metalness={0.85} roughness={0.45} />
      </mesh>
      {Array.from({ length: 9 }, (_, k) => (
        <mesh key={k} position={[-0.2 + k * 0.05, POD_H + 0.0205, 0]}>
          <boxGeometry args={[0.016, 0.002, 0.28]} />
          <meshBasicMaterial color="#000" />
        </mesh>
      ))}
      <mesh position={[0, 0.18, -0.235]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.045, 0.045, 0.03, 24]} />
        <meshStandardMaterial color={COLORS.copper} metalness={1} roughness={0.25} />
      </mesh>
      {/* Spill light: a downward cone off the face's lower edge. It never lights the face itself, so no hot glint in the metal. */}
      <primitive object={spillTarget} position={[0, 0, 0.95]} />
      <spotLight ref={light} target={spillTarget} position={[0, 0.2, 0.3]} angle={1.0} penumbra={1} intensity={1} distance={2.2} decay={2} />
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
varying vec3 vN;
varying vec3 vV;
void main() {
  vU = uv.x;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const tetherFragment = /* glsl */ `
uniform float uTime; uniform float uFlow; uniform vec3 uColor; uniform float uAlive;
varying float vU;
varying vec3 vN;
varying vec3 vV;
void main() {
  vec3 n = normalize(vN);
  vec3 L = normalize(vec3(0.0, 1.0, 0.15));
  float diff = 0.25 + 0.75 * max(dot(n, L), 0.0);
  float spec = pow(max(dot(reflect(-L, n), normalize(vV)), 0.0), 28.0);
  // Braided sheath: fine diagonal weave modulating the sheen.
  float weave = 0.85 + 0.15 * sin(vU * 900.0 + atan(n.z, n.x) * 6.0);
  float pulses = smoothstep(0.86, 1.0, fract(vU * 6.0 - uTime * (0.4 + uFlow * 2.6)));
  vec3 copper = vec3(0.71, 0.42, 0.24) * 0.22;
  vec3 c = copper * diff * weave + vec3(1.0, 0.78, 0.6) * spec * 0.35 + uColor * pulses * (0.4 + uFlow * 3.5) * uAlive;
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
