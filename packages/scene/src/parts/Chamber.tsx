import { useMemo } from 'react';
import * as THREE from 'three';
import { Environment, MeshReflectorMaterial, SoftShadows } from '@react-three/drei';
import { COLORS } from '@null/protocol';
import { LAYOUT } from '../layout';
import { basalt, brushed, concrete, terrazzo } from '../textures';
import { useScene } from '../context';

const WARM = new THREE.Color('#ffb36b'); // 2700 K floor cove
const XENON = new THREE.Color(COLORS.xenon); // 5600 K ceiling

/**
 * Architectural wash lights that no forward renderer can afford as real lights:
 * a line source in the ceiling cove raking down the walls, and a warm line in the
 * floor cove raking up. They use the bump-perturbed normal, so the light grazes
 * the board marks, tie holes and pour lines the way it does in a real room.
 */
function withWash(m: THREE.MeshStandardMaterial, top: number, bottom: number): THREE.MeshStandardMaterial {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTopColor = { value: XENON.clone().multiplyScalar(top) };
    sh.uniforms.uBottomColor = { value: WARM.clone().multiplyScalar(bottom) };
    sh.uniforms.uTop = { value: LAYOUT.chamberHeight };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWashPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWashPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWashPos;\nuniform vec3 uTopColor;\nuniform vec3 uBottomColor;\nuniform float uTop;')
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `#include <lights_fragment_end>
        {
          vec3 inward = normalize(vec3(-vWashPos.x, 0.0, -vWashPos.z) + 1e-5);
          vec3 nW = inverseTransformDirection(normal, viewMatrix);
          vec3 Lt = normalize(vec3(0.0, 1.0, 0.0) + inward * 0.22);
          vec3 Lb = normalize(vec3(0.0, -1.0, 0.0) + inward * 0.3);
          float topFall = exp(-clamp((uTop - vWashPos.y) / uTop, 0.0, 1.0) * 3.4);
          float bottomFall = exp(-max(vWashPos.y, 0.0) * 2.2);
          vec3 wash = uTopColor * max(dot(nW, Lt), 0.0) * topFall + uBottomColor * max(dot(nW, Lb), 0.0) * bottomFall;
          reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * wash * PI;
        }`,
      );
  };
  m.customProgramCacheKey = () => `wash-${top}-${bottom}`;
  return m;
}

/** The vault: board-formed concrete drum, honed basalt dais, polished terrazzo, one xenon ring light. */
export function Chamber() {
  const { tier } = useScene();
  const hiRes = tier.name === 'ultra' || tier.name === 'high';
  const wall = useMemo(() => concrete(hiRes ? 1024 : 512), [hiRes]);
  const floor = useMemo(() => terrazzo(1024), []);
  const stone = useMemo(() => basalt(512), []);
  const metal = useMemo(() => brushed(256), []);

  // One tile ≈ 4 m square: 17 around the drum, 2 up the wall.
  const wallTex = useMemo(() => {
    const rep = <T extends THREE.Texture>(t: T, x: number, y: number) => {
      const c = t.clone();
      c.repeat.set(x, y);
      c.needsUpdate = true;
      return c;
    };
    return {
      wall: { map: rep(wall.map, 17, 2), roughnessMap: rep(wall.roughnessMap, 17, 2), bumpMap: rep(wall.bumpMap, 17, 2) },
      rib: { map: rep(wall.map, 0.12, 2), roughnessMap: rep(wall.roughnessMap, 0.12, 2), bumpMap: rep(wall.bumpMap, 0.12, 2) },
    };
  }, [wall]);

  const wallMat = useMemo(
    () =>
      withWash(
        new THREE.MeshStandardMaterial({ side: THREE.BackSide, color: '#b3ada4', ...wallTex.wall, bumpScale: 2.2, envMapIntensity: 0.35 }),
        0.55,
        0.5,
      ),
    [wallTex],
  );
  const ribMat = useMemo(
    () => withWash(new THREE.MeshStandardMaterial({ color: '#a39d94', ...wallTex.rib, bumpScale: 2, envMapIntensity: 0.3 }), 0.55, 0.5),
    [wallTex],
  );

  const ribs = useMemo(
    () =>
      Array.from({ length: LAYOUT.ribCount }, (_, i) => {
        const a = (i / LAYOUT.ribCount) * Math.PI * 2;
        const r = LAYOUT.chamberRadius - 0.22;
        return { x: Math.cos(a) * r, z: Math.sin(a) * r, rot: -a };
      }),
    [],
  );
  const R = LAYOUT.chamberRadius;

  return (
    <group>
      {/* Contact-hardening shadows: sharp where a pod meets the floor, soft further away. */}
      {hiRes && <SoftShadows size={22} samples={12} focus={0.6} />}

      {/*
        Image-based lighting rendered from a proxy of the room itself, so polished
        metal and glass reflect concrete, the ring light and the floor cove rather
        than a studio void.
      */}
      <Environment resolution={256} frames={1} background={false}>
        <color attach="background" args={['#010101']} />
        <mesh position={[0, LAYOUT.chamberHeight / 2, 0]}>
          <cylinderGeometry args={[R, R, LAYOUT.chamberHeight, 48, 1, true]} />
          <meshBasicMaterial side={THREE.BackSide} map={wallTex.wall.map} color={new THREE.Color(0.16, 0.155, 0.15)} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
          <circleGeometry args={[R, 48]} />
          <meshBasicMaterial color={new THREE.Color(0.012, 0.012, 0.012)} />
        </mesh>
        <mesh position={[0, LAYOUT.ceilingRingY, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[LAYOUT.ceilingRingRadius, 0.14, 8, 128]} />
          <meshBasicMaterial color={XENON.clone().multiplyScalar(26)} />
        </mesh>
        <mesh position={[0, 0.04, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[R - 0.1, 0.06, 6, 96]} />
          <meshBasicMaterial color={WARM.clone().multiplyScalar(6)} />
        </mesh>
      </Environment>

      <fog attach="fog" args={['#070707', 16, 40]} />

      {/* Floor: polished black terrazzo with smudged, uneven reflections */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[R, 128]} />
        {tier.reflectorRes > 0 ? (
          <MeshReflectorMaterial
            map={floor.map}
            roughnessMap={floor.roughnessMap}
            distortionMap={floor.roughnessMap}
            distortion={0.18}
            color="#7a7a7a"
            roughness={1}
            metalness={0.05}
            blur={[420, 140]}
            resolution={tier.reflectorRes}
            mixBlur={1.4}
            mixStrength={2.2}
            mixContrast={1.1}
            depthScale={1.1}
            minDepthThreshold={0.35}
            maxDepthThreshold={1.4}
            mirror={0.6}
          />
        ) : (
          <meshStandardMaterial map={floor.map} roughnessMap={floor.roughnessMap} roughness={0.35} metalness={0.05} envMapIntensity={0.7} />
        )}
      </mesh>

      {/* Shadow gap where the floor meets the wall, with the warm cove light inside it */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0]}>
        <ringGeometry args={[R - 0.16, R - 0.02, 192]} />
        <meshBasicMaterial color="#020202" />
      </mesh>
      <mesh position={[0, 0.02, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[R - 0.09, 0.012, 6, 256]} />
        <meshBasicMaterial color={WARM.clone().multiplyScalar(2.2)} toneMapped={false} />
      </mesh>

      {/* Brass inlay marking the dais edge */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
        <ringGeometry args={[LAYOUT.daisRadius + 0.35, LAYOUT.daisRadius + 0.375, 192]} />
        <meshStandardMaterial color={COLORS.copper} metalness={1} roughness={0.28} />
      </mesh>

      {/* Dais: one honed basalt slab with an arrised edge */}
      <mesh position={[0, LAYOUT.daisHeight / 2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[LAYOUT.daisRadius, LAYOUT.daisRadius + 0.03, LAYOUT.daisHeight, 160, 1]} />
        <meshStandardMaterial map={stone.map} roughnessMap={stone.roughnessMap} bumpMap={stone.bumpMap} bumpScale={0.4} roughness={1} metalness={0} color="#7a7672" envMapIntensity={0.7} />
      </mesh>
      {/* Turntable plate under the core: dark brushed titanium */}
      <mesh position={[0, LAYOUT.daisHeight + 0.006, 0]} receiveShadow>
        <cylinderGeometry args={[1.55, 1.58, 0.012, 128]} />
        <meshStandardMaterial color="#5f5b56" metalness={0.65} roughness={0.32} roughnessMap={metal.roughnessMap} envMapIntensity={1.4} />
      </mesh>
      {/* Brass inlays from the core to each bay */}
      {Array.from({ length: LAYOUT.bayCount }, (_, i) => {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / LAYOUT.bayCount;
        const mid = (1.7 + LAYOUT.bayRadius - 0.7) / 2;
        return (
          <mesh key={i} position={[Math.cos(a) * mid, LAYOUT.daisHeight + 0.001, Math.sin(a) * mid]} rotation={[-Math.PI / 2, 0, -a]}>
            <planeGeometry args={[LAYOUT.bayRadius - 2.4, 0.01]} />
            <meshStandardMaterial color={COLORS.copper} metalness={1} roughness={0.35} />
          </mesh>
        );
      })}

      {/* Walls */}
      <mesh position={[0, LAYOUT.chamberHeight / 2, 0]} receiveShadow material={wallMat}>
        <cylinderGeometry args={[R, R, LAYOUT.chamberHeight, 128, 1, true]} />
      </mesh>

      {/* Ceiling slab, with a recessed slot the ring light sits in */}
      <mesh position={[0, LAYOUT.chamberHeight, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <circleGeometry args={[R, 96]} />
        <meshStandardMaterial color="#2f2d2a" map={wall.map} roughness={0.95} envMapIntensity={0.15} />
      </mesh>

      {/* Ribs */}
      {ribs.map((r, i) => (
        <mesh key={i} position={[r.x, LAYOUT.chamberHeight / 2, r.z]} rotation={[0, r.rot, 0]} castShadow receiveShadow material={ribMat}>
          <boxGeometry args={[0.44, LAYOUT.chamberHeight, 0.26]} />
        </mesh>
      ))}

      {/* Xenon ring: the key light, seen as a luminous tube in a black housing */}
      <mesh position={[0, LAYOUT.ceilingRingY, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[LAYOUT.ceilingRingRadius, 0.04, 12, 256]} />
        <meshBasicMaterial color={XENON.clone().multiplyScalar(4)} toneMapped={false} />
      </mesh>
      <mesh position={[0, LAYOUT.ceilingRingY + 0.07, 0]}>
        <cylinderGeometry args={[LAYOUT.ceilingRingRadius + 0.13, LAYOUT.ceilingRingRadius + 0.13, 0.12, 192, 1, true]} />
        <meshStandardMaterial color="#141414" metalness={0.8} roughness={0.45} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, LAYOUT.ceilingRingY + 0.07, 0]}>
        <cylinderGeometry args={[LAYOUT.ceilingRingRadius - 0.13, LAYOUT.ceilingRingRadius - 0.13, 0.12, 192, 1, true]} />
        <meshStandardMaterial color="#141414" metalness={0.8} roughness={0.45} side={THREE.DoubleSide} />
      </mesh>

      {/* Bounce: warm from the floor, cool from the concrete above */}
      <hemisphereLight args={['#3a3d42', '#2a231c', 0.55]} />
      <spotLight
        position={[0, LAYOUT.ceilingRingY - 0.1, 0]}
        angle={0.95}
        penumbra={1}
        intensity={75}
        distance={24}
        decay={2}
        color={COLORS.xenon}
        castShadow
        shadow-mapSize={hiRes ? [2048, 2048] : [1024, 1024]}
        shadow-bias={-0.0003}
        shadow-normalBias={0.02}
      />
    </group>
  );
}
