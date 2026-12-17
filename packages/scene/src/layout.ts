/** World layout in metres (master prompt §26.2). Shared with the Schematic view. */
export const LAYOUT = {
  chamberRadius: 11,
  chamberHeight: 8,
  ribCount: 24,
  ceilingRingRadius: 6,
  ceilingRingY: 7.6,
  daisRadius: 6.2,
  daisHeight: 0.25,
  coreY: 2.4,
  coreRadius: 0.9,
  bayRadius: 4.2,
  bayCount: 12,
  tankRadius: 4.95,
  railY: 7.0,
  armoryX: 10.2,
  armorySlots: 48,
} as const;

export const bayAngle = (i: number): number => -Math.PI / 2 + (i * Math.PI * 2) / LAYOUT.bayCount;

export const bayPosition = (i: number): [number, number, number] => {
  const a = bayAngle(i);
  return [Math.cos(a) * LAYOUT.bayRadius, LAYOUT.daisHeight, Math.sin(a) * LAYOUT.bayRadius];
};

/** Satellite cradle positions around a bay for sub-agents (3 on the floor, then a vertical mast). */
export const satellitePosition = (bay: number, sat: number): [number, number, number] => {
  const [x, y, z] = bayPosition(bay);
  const base = bayAngle(bay);
  if (sat < 3) {
    const a = base + (sat - 1) * 0.42;
    const r = LAYOUT.bayRadius + 1.05;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  }
  const out = 1.05;
  return [x + Math.cos(base) * out, y + 0.32 * (sat - 2), z + Math.sin(base) * out];
};

export const tankPosition = (bay: number): [number, number, number] => {
  const a = bayAngle(bay) + 0.26;
  return [Math.cos(a) * LAYOUT.tankRadius, LAYOUT.daisHeight, Math.sin(a) * LAYOUT.tankRadius];
};

/** Armory rack slots: east and west walls, 2 racks × 4 rows × 6 columns. */
export const armorySlot = (slot: number): { position: [number, number, number]; rotationY: number } => {
  const side = slot < 24 ? 1 : -1;
  const s = slot % 24;
  const row = Math.floor(s / 6);
  const col = s % 6;
  const x = side * LAYOUT.armoryX;
  const z = (col - 2.5) * 0.62;
  const y = 0.85 + row * 0.85;
  return { position: [x, y, z], rotationY: side > 0 ? -Math.PI / 2 : Math.PI / 2 };
};

export const SHOTS: Record<string, { position: [number, number, number]; target: [number, number, number] }> = {
  overview: { position: [0, 4.4, 9.7], target: [0, 1.5, 0] },
  core: { position: [0, 2.8, 5.4], target: [0, 2.3, 0] },
  armory: { position: [4.5, 2.6, 1.8], target: [10, 2.2, 0] },
  'armory-west': { position: [-4.5, 2.6, 1.8], target: [-10, 2.2, 0] },
  board: { position: [0, 4.3, -3.2], target: [0, 4.6, -9.85] },
  meters: { position: [0, 3.1, -6.2], target: [0, 2.9, -9.85] },
};

export function bayShot(i: number): { position: [number, number, number]; target: [number, number, number] } {
  const [x, , z] = bayPosition(i);
  const a = bayAngle(i);
  // Pods face the core, so the camera sits on the inner side looking out at the face.
  const back = 2.7;
  return { position: [x - Math.cos(a) * back, 1.55, z - Math.sin(a) * back], target: [x, 0.6, z] };
}
