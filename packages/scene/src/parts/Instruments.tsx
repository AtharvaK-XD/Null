import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import { COLORS, PROVIDER_META, fmtTokens, isTerminal, type ProviderId } from '@null/protocol';
import { contextPct, totalTokens, type RunView } from '@null/state';
import { LAYOUT, armorySlot, tankPosition } from '../layout';
import { useNullRef, useNullShallow, useScene } from '../context';
import { FONT_MONO, FONT_SANS, brushed, drawLabel } from '../textures';

/* ------------------------------------------------------------------ */
/* Context tanks: one glass cylinder per docked run, fill = context %  */
/* ------------------------------------------------------------------ */

const TANK_H = 0.8;
export function ContextTanks() {
  const docked = useNullShallow((s) =>
    s.runOrder
      .map((id) => s.runs[id])
      .filter((r): r is RunView => !!r && r.bay !== null)
      .map((r) => `${r.id}|${r.bay}`),
  );
  return (
    <group>
      {docked.map((k) => {
        const [id = '', bay = '0'] = k.split('|');
        return <Tank key={id} runId={id} bay={Number(bay)} />;
      })}
    </group>
  );
}

function Tank({ runId, bay }: { runId: string; bay: number }) {
  const read = useNullRef();
  const liquid = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const level = useRef(0);
  const [x, y, z] = tankPosition(bay);
  const col = useMemo(() => new THREE.Color(), []);

  useFrame((_, dt) => {
    const r = read().runs[runId];
    if (!r || !liquid.current || !mat.current) return;
    const pct = contextPct(r) ?? Math.min(1, r.context.used / 200_000);
    level.current += (pct - level.current) * Math.min(1, dt * 2);
    const h = Math.max(0.002, level.current) * (TANK_H - 0.06);
    liquid.current.scale.y = h;
    liquid.current.position.y = 0.04 + h / 2;
    // Amber → sodium → red as the window fills (master prompt §26.5).
    col.set(level.current > 0.9 ? COLORS.red : level.current > 0.7 ? COLORS.sodium : '#E8B04A');
    mat.current.color.copy(col);
    mat.current.emissive.copy(col);
    mat.current.emissiveIntensity = isTerminal(r.state) ? 0.15 : 0.6 + level.current * 0.8;
  });

  return (
    <group position={[x, y, z]}>
      <mesh position={[0, TANK_H / 2, 0]}>
        <cylinderGeometry args={[0.085, 0.085, TANK_H, 32, 1, true]} />
        <meshPhysicalMaterial color="#ffffff" transmission={1} roughness={0.04} thickness={0.02} ior={1.5} transparent opacity={0.25} side={THREE.DoubleSide} />
      </mesh>
      <mesh ref={liquid} position={[0, 0.04, 0]}>
        <cylinderGeometry args={[0.072, 0.072, 1, 24]} />
        <meshStandardMaterial ref={mat} color="#E8B04A" emissive="#E8B04A" emissiveIntensity={0.6} roughness={0.15} transparent opacity={0.85} toneMapped={false} />
      </mesh>
      {[0, TANK_H].map((yy) => (
        <mesh key={yy} position={[0, yy, 0]}>
          <cylinderGeometry args={[0.1, 0.1, 0.04, 32]} />
          <meshStandardMaterial color={COLORS.titanium} metalness={1} roughness={0.3} />
        </mesh>
      ))}
      {/* Graduation marks at 25/50/75/90 % */}
      {[0.25, 0.5, 0.75, 0.9].map((g) => (
        <mesh key={g} position={[0, 0.04 + g * (TANK_H - 0.06), 0.087]}>
          <planeGeometry args={[0.05, 0.004]} />
          <meshBasicMaterial color={g >= 0.9 ? COLORS.red : '#9a958e'} />
        </mesh>
      ))}
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Split-flap departure board (ticker + live runs)                     */
/* ------------------------------------------------------------------ */

const BOARD_COLS = 44;
const BOARD_ROWS = 10;
const FLAP_CHARS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:/-+%·→!?#()';

export function SolariBoard() {
  const read = useNullRef();
  const { canvas, texture } = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 2048;
    c.height = 560;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return { canvas: c, texture: t };
  }, []);
  // Current displayed characters and target characters; flaps step toward target.
  const metal = useMemo(() => brushed(256), []);
  const shown = useRef<string[]>(Array.from({ length: BOARD_ROWS }, () => ' '.repeat(BOARD_COLS)));
  const lastStep = useRef(0);

  const targetRows = (): string[] => {
    const s = read();
    const rows: string[] = [];
    const head = `NULL  ${new Date().toISOString().slice(11, 16)}  LIVE ${s.heartbeat?.liveRuns ?? 0}  QUEUED ${s.heartbeat?.queued ?? 0}`;
    rows.push(head);
    rows.push('-'.repeat(BOARD_COLS));
    const runs = s.runOrder
      .map((id) => s.runs[id])
      .filter((r): r is RunView => !!r && r.depth === 0)
      .slice(-5)
      .reverse();
    for (const r of runs) {
      const st = r.state.replace('_', ' ').toUpperCase().slice(0, 9).padEnd(9);
      rows.push(`${r.agentName.toUpperCase().slice(0, 12).padEnd(12)} ${PROVIDER_META[r.provider].short.padEnd(6)} ${st} ${fmtTokens(totalTokens(r.usage)).toUpperCase().padStart(6)}`);
    }
    while (rows.length < 7) rows.push('');
    for (const t of s.ticker.slice(-3).reverse()) rows.push(t.text.toUpperCase());
    return rows.slice(0, BOARD_ROWS).map((r) => sanitize(r).padEnd(BOARD_COLS).slice(0, BOARD_COLS));
  };

  const paint = () => {
    const a = canvas.getContext('2d');
    if (!a) return;
    a.fillStyle = '#060606';
    a.fillRect(0, 0, canvas.width, canvas.height);
    const cw = canvas.width / BOARD_COLS;
    const ch = canvas.height / BOARD_ROWS;
    a.font = `600 ${Math.floor(ch * 0.62)}px ${FONT_MONO}`;
    a.textAlign = 'center';
    a.textBaseline = 'middle';
    for (let r = 0; r < BOARD_ROWS; r++) {
      const line = shown.current[r] ?? '';
      for (let c = 0; c < BOARD_COLS; c++) {
        const x = c * cw;
        const y = r * ch;
        // Flap cell: upper flap catches the light, lower flap sits in its shadow, hairline split between.
        const wear = wearOf(r, c);
        const top = a.createLinearGradient(0, y + 3, 0, y + ch / 2);
        top.addColorStop(0, shade(30 + wear));
        top.addColorStop(1, shade(22 + wear));
        a.fillStyle = top;
        roundRect(a, x + 2.5, y + 3, cw - 5, ch / 2 - 3.5, 3);
        const bot = a.createLinearGradient(0, y + ch / 2, 0, y + ch - 3);
        bot.addColorStop(0, shade(15 + wear));
        bot.addColorStop(1, shade(19 + wear));
        a.fillStyle = bot;
        roundRect(a, x + 2.5, y + ch / 2 + 0.5, cw - 5, ch / 2 - 3.5, 3);
        const chr = line[c] ?? ' ';
        if (chr !== ' ') {
          const ink = r === 0 ? COLORS.sodium : r >= 7 ? '#b9b4ab' : '#ebe6dc';
          a.save();
          a.beginPath();
          a.rect(x, y, cw, ch / 2 - 0.5);
          a.clip();
          a.fillStyle = ink;
          a.fillText(chr, x + cw / 2, y + ch / 2 + 1);
          a.restore();
          a.save();
          a.beginPath();
          a.rect(x, y + ch / 2 + 0.5, cw, ch / 2);
          a.clip();
          a.globalAlpha = 0.82; // the lower half is a separate leaf, slightly in shade
          a.fillStyle = ink;
          a.fillText(chr, x + cw / 2, y + ch / 2 + 1.5);
          a.restore();
        }
        // Split: dark gap with a highlight on the lower leaf's lip
        a.fillStyle = '#000';
        a.fillRect(x + 2, y + ch / 2 - 0.5, cw - 4, 1.5);
        a.fillStyle = 'rgba(255,255,255,0.05)';
        a.fillRect(x + 2.5, y + ch / 2 + 1, cw - 5, 1);
        // Hinge pins at each side of the split
        a.fillStyle = '#2a2a2a';
        a.fillRect(x + 1, y + ch / 2 - 2, 2, 4);
        a.fillRect(x + cw - 3, y + ch / 2 - 2, 2, 4);
      }
    }
    texture.needsUpdate = true;
  };

  useEffect(paint, []);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (t - lastStep.current < 0.06) return;
    lastStep.current = t;
    const target = targetRows();
    let changed = false;
    shown.current = shown.current.map((line, r) => {
      const tgt = target[r] ?? '';
      let out = '';
      for (let c = 0; c < BOARD_COLS; c++) {
        const cur = line[c] ?? ' ';
        const want = tgt[c] ?? ' ';
        if (cur === want) {
          out += cur;
          continue;
        }
        changed = true;
        // Flip through a few random flaps, then land — like a real Solari unit.
        out += Math.random() < 0.3 ? want : FLAP_CHARS[Math.floor(Math.random() * FLAP_CHARS.length)] ?? ' ';
      }
      return out;
    });
    if (changed) paint();
  });

  const W = 7.2;
  const H = (W * canvas.height) / canvas.width;
  const D = 0.34;
  return (
    <group position={[0, 4.6, -LAYOUT.chamberRadius + 1.15]}>
      {/* Housing: black anodised aluminium case standing off the wall on two brackets */}
      <RoundedBox args={[W + 0.34, H + 0.34, D]} radius={0.025} smoothness={4} position={[0, 0, -D / 2 - 0.01]} castShadow receiveShadow>
        <meshStandardMaterial color="#141414" metalness={0.85} roughness={0.38} roughnessMap={metal.roughnessMap} envMapIntensity={1.2} />
      </RoundedBox>
      {[-1, 1].map((sx) => (
        <mesh key={sx} position={[sx * (W / 2 - 0.6), 0, -D - 0.25]} castShadow>
          <boxGeometry args={[0.08, H * 0.7, 0.5]} />
          <meshStandardMaterial color="#1b1b1b" metalness={0.8} roughness={0.5} />
        </mesh>
      ))}
      {/* Flap field, sunk behind the bezel */}
      <mesh position={[0, 0, 0.002]}>
        <planeGeometry args={[W, H]} />
        <meshStandardMaterial map={texture} emissiveMap={texture} emissive="#ffffff" emissiveIntensity={0.55} roughness={0.55} metalness={0.1} />
      </mesh>
      {/* Bezel: four bars with a chamfered inner lip */}
      {[
        [0, H / 2 + 0.085, W + 0.34, 0.17],
        [0, -H / 2 - 0.085, W + 0.34, 0.17],
        [-W / 2 - 0.085, 0, 0.17, H],
        [W / 2 + 0.085, 0, 0.17, H],
      ].map(([bx, by, bw, bh], k) => (
        <mesh key={k} position={[bx ?? 0, by ?? 0, 0.025]} castShadow>
          <boxGeometry args={[bw ?? 0, bh ?? 0, 0.05]} />
          <meshStandardMaterial color="#1a1a1a" metalness={0.9} roughness={0.32} roughnessMap={metal.roughnessMap} />
        </mesh>
      ))}
      {/* Corner screws */}
      {[
        [-1, 1],
        [1, 1],
        [-1, -1],
        [1, -1],
      ].map(([sx, sy], k) => (
        <mesh key={k} position={[(sx ?? 0) * (W / 2 + 0.085), (sy ?? 0) * (H / 2 + 0.085), 0.052]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.022, 0.022, 0.01, 16]} />
          <meshStandardMaterial color="#77736c" metalness={1} roughness={0.35} />
        </mesh>
      ))}
      {/* Front glass: catches the ring light as a soft reflection */}
      <mesh position={[0, 0, 0.03]}>
        <planeGeometry args={[W, H]} />
        <meshPhysicalMaterial color="#0b0b0b" roughness={0.1} metalness={0} transparent opacity={0.1} clearcoat={0.6} clearcoatRoughness={0.12} envMapIntensity={1.6} depthWrite={false} />
      </mesh>
      {/* Picture light: a slim bar on two arms, washing the flaps from above */}
      {[-1, 1].map((sx) => (
        <mesh key={sx} position={[sx * W * 0.32, H / 2 + 0.22, 0.2]} rotation={[0.9, 0, 0]}>
          <cylinderGeometry args={[0.012, 0.012, 0.5, 10]} />
          <meshStandardMaterial color="#2a2a2a" metalness={1} roughness={0.35} />
        </mesh>
      ))}
      <mesh position={[0, H / 2 + 0.36, 0.42]} rotation={[0, 0, Math.PI / 2]} castShadow>
        <cylinderGeometry args={[0.035, 0.035, W * 0.8, 24]} />
        <meshStandardMaterial color="#1c1c1c" metalness={1} roughness={0.3} />
      </mesh>
      <mesh position={[0, H / 2 + 0.33, 0.43]}>
        <boxGeometry args={[W * 0.78, 0.01, 0.03]} />
        <meshBasicMaterial color={new THREE.Color('#fff1dc').multiplyScalar(3)} toneMapped={false} />
      </mesh>
      <pointLight intensity={2} distance={4} decay={2} color="#fff1dc" position={[-W * 0.25, H / 2 + 0.2, 0.55]} />
      <pointLight intensity={2} distance={4} decay={2} color="#fff1dc" position={[W * 0.25, H / 2 + 0.2, 0.55]} />
    </group>
  );
}

const shade = (v: number): string => `rgb(${v | 0},${v | 0},${(v + 1) | 0})`;
/** A fixed, per-cell tone offset: real boards have flaps of slightly different age. */
const wearOf = (r: number, c: number): number => {
  const h = Math.sin(r * 127.1 + c * 311.7) * 43758.5453;
  return (h - Math.floor(h)) * 5 - 2;
};
function roundRect(a: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rad: number): void {
  a.beginPath();
  a.moveTo(x + rad, y);
  a.arcTo(x + w, y, x + w, y + h, rad);
  a.arcTo(x + w, y + h, x, y + h, rad);
  a.arcTo(x, y + h, x, y, rad);
  a.arcTo(x, y, x + w, y, rad);
  a.closePath();
  a.fill();
}

function sanitize(s: string): string {
  let out = '';
  for (const ch of s.toUpperCase()) out += FLAP_CHARS.includes(ch) ? ch : ch === '_' ? ' ' : '·';
  return out;
}

/* ------------------------------------------------------------------ */
/* Quota meters: analogue gauges, one per provider                     */
/* ------------------------------------------------------------------ */

const METER_PROVIDERS: ProviderId[] = ['claude-code', 'gemini-cli', 'antigravity', 'sim'];

export function QuotaMeters() {
  return (
    <group position={[0, 2.9, -LAYOUT.chamberRadius + 1.15]}>
      {METER_PROVIDERS.map((p, i) => (
        <Gauge key={p} provider={p} x={(i - (METER_PROVIDERS.length - 1) / 2) * 1.35} />
      ))}
    </group>
  );
}

function Gauge({ provider, x }: { provider: ProviderId; x: number }) {
  const read = useNullRef();
  const needle = useRef<THREE.Group>(null);
  const val = useRef(0);
  const face = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const a = c.getContext('2d');
    if (a) {
      const g = a.createRadialGradient(256, 256, 20, 256, 256, 256);
      g.addColorStop(0, '#e9e4d8');
      g.addColorStop(1, '#c9c2b2');
      a.fillStyle = g;
      a.beginPath();
      a.arc(256, 256, 250, 0, Math.PI * 2);
      a.fill();
      a.strokeStyle = '#1a1a1a';
      a.lineCap = 'butt';
      for (let i = 0; i <= 50; i++) {
        const ang = Math.PI * 0.75 + (i / 50) * Math.PI * 1.5;
        const major = i % 10 === 0;
        a.lineWidth = major ? 5 : 2;
        const r0 = major ? 180 : 196;
        a.beginPath();
        a.moveTo(256 + Math.cos(ang) * r0, 256 + Math.sin(ang) * r0);
        a.lineTo(256 + Math.cos(ang) * 220, 256 + Math.sin(ang) * 220);
        a.stroke();
      }
      // Red zone
      a.strokeStyle = '#c8321f';
      a.lineWidth = 12;
      a.beginPath();
      a.arc(256, 256, 214, Math.PI * 0.75 + Math.PI * 1.5 * 0.85, Math.PI * 2.25);
      a.stroke();
      a.fillStyle = '#1a1a1a';
      a.textAlign = 'center';
      a.font = `600 34px ${FONT_SANS}`;
      a.fillText(PROVIDER_META[provider].short, 256, 350);
      a.font = `500 20px ${FONT_MONO}`;
      a.fillText('5H WINDOW', 256, 382);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [provider]);
  const readout = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return { c, t };
  }, []);
  const lastLabel = useRef('');

  useFrame((state, dt) => {
    const s = read();
    const q = s.quota[provider];
    const used = q?.tokensUsed ?? s.ledger.byProvider[provider]?.inputTokens ?? 0;
    const limit = q?.limit ?? null;
    // With no known limit the dial is logarithmic up to 10M tokens and says "EST".
    const target = limit ? Math.min(1, used / limit) : Math.min(1, Math.log10(1 + used) / 7);
    val.current += (target - val.current) * Math.min(1, dt * 3);
    const jitter = Math.sin(state.clock.elapsedTime * 23 + x) * 0.002;
    if (needle.current) needle.current.rotation.z = -(Math.PI * 0.75 + (val.current + jitter) * Math.PI * 1.5) + Math.PI / 2 - Math.PI;
    const label = `${fmtTokens(used)}${limit ? ` / ${fmtTokens(limit)}` : ' EST'}`;
    if (label !== lastLabel.current) {
      lastLabel.current = label;
      drawLabel(readout.c, [{ text: label, size: 30, color: COLORS.xenon, weight: 600 }]);
      readout.t.needsUpdate = true;
    }
  });

  return (
    <group position={[x, 0, 0]}>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, -0.04]}>
        <cylinderGeometry args={[0.52, 0.52, 0.08, 64]} />
        <meshStandardMaterial color={COLORS.titanium} metalness={1} roughness={0.28} />
      </mesh>
      <mesh position={[0, 0, 0.002]}>
        <circleGeometry args={[0.47, 64]} />
        <meshStandardMaterial map={face} color="#a8a297" roughness={0.6} />
      </mesh>
      <group ref={needle} position={[0, 0, 0.012]}>
        <mesh position={[0, 0.17, 0]}>
          <boxGeometry args={[0.012, 0.38, 0.004]} />
          <meshStandardMaterial color="#b4271a" roughness={0.4} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.03, 0.03, 0.02, 24]} />
          <meshStandardMaterial color="#111" metalness={0.8} roughness={0.3} />
        </mesh>
      </group>
      {/* Domed glass */}
      <mesh position={[0, 0, 0.03]} scale={[1, 1, 0.18]}>
        <sphereGeometry args={[0.47, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2]} />
        <meshPhysicalMaterial color="#fff" roughness={0.02} transmission={1} thickness={0.01} transparent opacity={0.15} clearcoat={1} />
      </mesh>
      <mesh position={[0, -0.66, 0]}>
        <planeGeometry args={[0.8, 0.2]} />
        <meshBasicMaterial map={readout.t} transparent toneMapped={false} />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Armory: wall racks holding one cartridge per agent definition       */
/* ------------------------------------------------------------------ */

export function Armory() {
  const { onSelectAgent } = useScene();
  const agents = useNullShallow((s) =>
    Object.values(s.agents)
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, LAYOUT.armorySlots)
      .map((a) => `${a.id}|${a.name}|${a.provider}|${a.model}`),
  );
  const metal = useMemo(() => brushed(256), []);
  return (
    <group>
      {[1, -1].map((side) => (
        <group key={side} position={[side * (LAYOUT.armoryX + 0.18), 2.15, 0]} rotation={[0, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0]}>
          <mesh position={[0, 0, -0.02]}>
            <boxGeometry args={[4.1, 3.7, 0.08]} />
            <meshStandardMaterial color={COLORS.aluminiumBlack} metalness={0.85} roughness={0.5} roughnessMap={metal.roughnessMap} />
          </mesh>
          {[0, 1, 2, 3].map((row) => (
            <mesh key={row} position={[0, -1.3 + row * 0.85 - 0.3, 0.12]}>
              <boxGeometry args={[4.0, 0.03, 0.26]} />
              <meshStandardMaterial color={COLORS.titanium} metalness={1} roughness={0.3} />
            </mesh>
          ))}
        </group>
      ))}
      {agents.map((k, i) => {
        const [id = '', name = '', provider = 'sim', model = ''] = k.split('|');
        return <Cartridge key={id} slot={i} name={name} provider={provider as ProviderId} model={model} onClick={() => onSelectAgent(id)} />;
      })}
    </group>
  );
}

function Cartridge({ slot, name, provider, model, onClick }: { slot: number; name: string; provider: ProviderId; model: string; onClick: () => void }) {
  const { position, rotationY } = armorySlot(slot);
  const label = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    drawLabel(c, [
      { text: name.toUpperCase().slice(0, 12), size: 30, color: '#1b1b1b', weight: 700, font: 'sans', tracking: 2 },
      { text: model.slice(0, 16), size: 18, color: '#3a3a3a' },
    ]);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [name, model]);
  const accent = PROVIDER_META[provider]?.accent ?? COLORS.xenon;
  return (
    <group
      position={position}
      rotation={[0, rotationY, 0]}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <RoundedBox args={[0.5, 0.62, 0.16]} radius={0.02} smoothness={3} position={[0, 0.0, 0.14]} castShadow>
        <meshStandardMaterial color={COLORS.aluminiumRaw} metalness={1} roughness={0.34} />
      </RoundedBox>
      <mesh position={[0, 0.08, 0.222]}>
        <planeGeometry args={[0.42, 0.21]} />
        <meshStandardMaterial map={label} color="#e6e1d6" roughness={0.7} />
      </mesh>
      <mesh position={[0, -0.22, 0.222]}>
        <planeGeometry args={[0.42, 0.025]} />
        <meshBasicMaterial color={accent} toneMapped={false} />
      </mesh>
    </group>
  );
}
