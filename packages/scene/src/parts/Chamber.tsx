import { useMemo } from 'react';
import * as THREE from 'three';
import { Environment, Lightformer, MeshReflectorMaterial } from '@react-three/drei';
import { COLORS } from '@null/protocol';
import { LAYOUT } from '../layout';
import { brushed, concrete, terrazzo } from '../textures';
import { useScene } from '../context';

/** The vault: board-formed concrete drum, ribbed walls, terrazzo floor, xenon ceiling ring. */
export function Chamber() {
  const { tier } = useScene();
  const wall = useMemo(() => concrete(512), []);
  const floor = useMemo(() => terrazzo(1024), []);
  const metal = useMemo(() => brushed(256), []);

  const wallTex = useMemo(() => {
    const m = wall.map.clone();
    m.repeat.set(8, 2);
    m.needsUpdate = true;
    const r = wall.roughnessMap.clone();
    r.repeat.set(8, 2);
    r.needsUpdate = true;
    const b = wall.bumpMap.clone();
    b.repeat.set(8, 2);
    b.needsUpdate = true;
    return { map: m, roughnessMap: r, bumpMap: b };
  }, [wall]);

  const ribs = useMemo(
    () =>
      Array.from({ length: LAYOUT.ribCount }, (_, i) => {
        const a = (i / LAYOUT.ribCount) * Math.PI * 2;
        const r = LAYOUT.chamberRadius - 0.22;
        return { x: Math.cos(a) * r, z: Math.sin(a) * r, rot: -a };
      }),
    [],
  );

  return (
    <group>
      {/* Image-based lighting built from area-light cards: no HDRI download needed. */}
      <Environment resolution={256} frames={1} background={false}>
        <color attach="background" args={['#020203']} />
        <Lightformer form="ring" intensity={3.2} color={COLORS.xenon} position={[0, 7.6, 0]} rotation={[Math.PI / 2, 0, 0]} scale={6} />
        <Lightformer form="rect" intensity={0.6} color="#d8d4cc" position={[0, 3, -10]} scale={[14, 2, 1]} />
        <Lightformer form="rect" intensity={0.35} color="#ffb37a" position={[10, 2, 0]} rotation={[0, -Math.PI / 2, 0]} scale={[10, 1.2, 1]} />
        <Lightformer form="rect" intensity={0.35} color="#9fb8ff" position={[-10, 2, 0]} rotation={[0, Math.PI / 2, 0]} scale={[10, 1.2, 1]} />
        <Lightformer form="circle" intensity={1.2} color="#ffffff" position={[0, 2.4, 6]} scale={1.2} />
      </Environment>

      <fog attach="fog" args={['#060607', 12, 34]} />

      {/* Floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[LAYOUT.chamberRadius, 96]} />
        {tier.reflectorRes > 0 ? (
          <MeshReflectorMaterial
            map={floor.map}
            roughnessMap={floor.roughnessMap}
            color="#6a6a6a"
            roughness={0.9}
            metalness={0.1}
            blur={[320, 90]}
            resolution={tier.reflectorRes}
            mixBlur={1.1}
            mixStrength={1.4}
            mixContrast={1.05}
            depthScale={0.9}
            minDepthThreshold={0.4}
            maxDepthThreshold={1.3}
            mirror={0.55}
          />
        ) : (
          <meshStandardMaterial map={floor.map} roughnessMap={floor.roughnessMap} roughness={0.35} metalness={0.05} envMapIntensity={0.7} />
        )}
      </mesh>

      {/* Brass inlay ring marking the dais edge */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]}>
        <ringGeometry args={[LAYOUT.daisRadius + 0.35, LAYOUT.daisRadius + 0.38, 160]} />
        <meshStandardMaterial color={COLORS.copper} metalness={1} roughness={0.3} />
      </mesh>

      {/* Dais: black anodised aluminium, chamfered edge */}
      <mesh position={[0, LAYOUT.daisHeight / 2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[LAYOUT.daisRadius, LAYOUT.daisRadius + 0.08, LAYOUT.daisHeight, 128, 1]} />
        <meshStandardMaterial color={COLORS.aluminiumBlack} metalness={0.9} roughness={0.38} roughnessMap={metal.roughnessMap} envMapIntensity={0.9} />
      </mesh>
      <mesh position={[0, LAYOUT.daisHeight + 0.001, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.6, LAYOUT.daisRadius - 0.05, 128]} />
        <meshStandardMaterial color="#121315" metalness={0.85} roughness={0.22} envMapIntensity={1} />
      </mesh>
      {/* Engraved radial lines from the core to each bay */}
      {Array.from({ length: LAYOUT.bayCount }, (_, i) => {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / LAYOUT.bayCount;
        const mid = (1.7 + LAYOUT.bayRadius - 0.7) / 2;
        return (
          <mesh key={i} position={[Math.cos(a) * mid, LAYOUT.daisHeight + 0.003, Math.sin(a) * mid]} rotation={[-Math.PI / 2, 0, -a]}>
            <planeGeometry args={[LAYOUT.bayRadius - 2.4, 0.012]} />
            <meshBasicMaterial color="#2c2a28" />
          </mesh>
        );
      })}

      {/* Walls */}
      <mesh position={[0, LAYOUT.chamberHeight / 2, 0]} receiveShadow>
        <cylinderGeometry args={[LAYOUT.chamberRadius, LAYOUT.chamberRadius, LAYOUT.chamberHeight, 96, 1, true]} />
        <meshStandardMaterial
          side={THREE.BackSide}
          color="#8a8680"
          map={wallTex.map}
          roughnessMap={wallTex.roughnessMap}
          bumpMap={wallTex.bumpMap}
          bumpScale={1.6}
          envMapIntensity={0.25}
        />
      </mesh>

      {/* Ceiling slab */}
      <mesh position={[0, LAYOUT.chamberHeight, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <circleGeometry args={[LAYOUT.chamberRadius, 96]} />
        <meshStandardMaterial color="#2a2927" map={wall.map} roughness={0.95} envMapIntensity={0.15} />
      </mesh>

      {/* Ribs */}
      {ribs.map((r, i) => (
        <mesh key={i} position={[r.x, LAYOUT.chamberHeight / 2, r.z]} rotation={[0, r.rot, 0]} castShadow>
          <boxGeometry args={[0.44, LAYOUT.chamberHeight, 0.26]} />
          <meshStandardMaterial color="#6d6a65" map={wall.map} roughnessMap={wall.roughnessMap} bumpMap={wall.bumpMap} bumpScale={1.2} envMapIntensity={0.2} />
        </mesh>
      ))}

      {/* Xenon ceiling ring: the key light, visible as a luminous torus */}
      <mesh position={[0, LAYOUT.ceilingRingY, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[LAYOUT.ceilingRingRadius, 0.045, 12, 192]} />
        <meshBasicMaterial color={COLORS.xenon} toneMapped={false} />
      </mesh>
      <mesh position={[0, LAYOUT.ceilingRingY + 0.06, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[LAYOUT.ceilingRingRadius, 0.11, 12, 192]} />
        <meshStandardMaterial color="#1a1a1b" metalness={0.9} roughness={0.4} />
      </mesh>

      <ambientLight intensity={0.04} />
      <spotLight
        position={[0, LAYOUT.ceilingRingY - 0.1, 0]}
        angle={0.95}
        penumbra={0.9}
        intensity={90}
        distance={22}
        decay={2}
        color={COLORS.xenon}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0004}
      />
      {tier.pointLights >= 4 &&
        [0, 1, 2, 3].map((i) => {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
          return (
            <pointLight
              key={i}
              position={[Math.cos(a) * LAYOUT.ceilingRingRadius, LAYOUT.ceilingRingY - 0.3, Math.sin(a) * LAYOUT.ceilingRingRadius]}
              intensity={9}
              distance={9}
              decay={2}
              color={COLORS.xenon}
            />
          );
        })}
    </group>
  );
}
