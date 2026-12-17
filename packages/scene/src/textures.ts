import * as THREE from 'three';

/**
 * Procedural textures generated on a 2D canvas. Null ships no image assets:
 * the build network cannot reach HDRI or texture CDNs, and procedural maps keep the bundle small.
 */

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Value noise in 2D, tileable over `period`. */
function makeNoise(seed: number, period: number): (x: number, y: number) => number {
  const r = rng(seed);
  const g = new Float32Array(period * period).map(() => r());
  const at = (x: number, y: number) => g[(((y % period) + period) % period) * period + (((x % period) + period) % period)] ?? 0;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = smooth(x - xi);
    const yf = smooth(y - yi);
    const a = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * xf;
    const b = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * xf;
    return a + (b - a) * yf;
  };
}

function fbm(n: (x: number, y: number) => number, x: number, y: number, oct: number): number {
  let v = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < oct; i++) {
    v += n(x * f, y * f) * amp;
    f *= 2;
    amp *= 0.5;
  }
  return v;
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

function toTexture(c: HTMLCanvasElement, srgb: boolean, repeat = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

const cache = new Map<string, unknown>();
function memo<T>(key: string, f: () => T): T {
  if (!cache.has(key)) cache.set(key, f());
  return cache.get(key) as T;
}

export interface PbrSet {
  map: THREE.Texture;
  roughnessMap: THREE.Texture;
  bumpMap: THREE.Texture;
}

/** Board-formed concrete: low-frequency stains, pores, horizontal formwork seams. */
export function concrete(size = 512): PbrSet {
  return memo(`concrete${size}`, () => {
    const n = makeNoise(11, 64);
    const [c1, a] = canvas(size);
    const [c2, b] = canvas(size);
    const [c3, h] = canvas(size);
    const ia = a.createImageData(size, size);
    const ib = b.createImageData(size, size);
    const ih = h.createImageData(size, size);
    const r = rng(5);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x / size) * 64;
        const v = (y / size) * 64;
        const stain = fbm(n, u * 0.08, v * 0.08, 5);
        const grain = fbm(n, u * 1.7, v * 1.7, 3);
        const seam = Math.abs(((y / size) * 6) % 1 - 0.5) < 0.004 ? 1 : 0;
        const pore = r() > 0.9975 ? 1 : 0;
        const base = 0.36 + stain * 0.22 + grain * 0.07 - seam * 0.12 - pore * 0.2;
        const i = (y * size + x) * 4;
        const cv = Math.max(0, Math.min(255, base * 255));
        ia.data[i] = cv * 1.02;
        ia.data[i + 1] = cv;
        ia.data[i + 2] = cv * 0.96;
        ia.data[i + 3] = 255;
        const rough = 0.78 + grain * 0.18 - stain * 0.1;
        ib.data[i] = ib.data[i + 1] = ib.data[i + 2] = Math.max(0, Math.min(255, rough * 255));
        ib.data[i + 3] = 255;
        const hv = (grain * 0.7 + stain * 0.3 - pore * 0.6 - seam * 0.5) * 255;
        ih.data[i] = ih.data[i + 1] = ih.data[i + 2] = Math.max(0, Math.min(255, hv));
        ih.data[i + 3] = 255;
      }
    }
    a.putImageData(ia, 0, 0);
    b.putImageData(ib, 0, 0);
    h.putImageData(ih, 0, 0);
    return { map: toTexture(c1, true), roughnessMap: toTexture(c2, false), bumpMap: toTexture(c3, false) };
  });
}

/** Polished black terrazzo: dark matrix with sparse grey/white aggregate chips. */
export function terrazzo(size = 1024): PbrSet {
  return memo(`terrazzo${size}`, () => {
    const [c1, a] = canvas(size);
    const [c2, b] = canvas(size);
    const [c3, h] = canvas(size);
    a.fillStyle = '#0b0b0c';
    a.fillRect(0, 0, size, size);
    b.fillStyle = '#1c1c1c'; // roughness ≈ 0.11: polished
    b.fillRect(0, 0, size, size);
    h.fillStyle = '#808080';
    h.fillRect(0, 0, size, size);
    const r = rng(42);
    const chips = Math.floor(size * size * 0.0045);
    for (let k = 0; k < chips; k++) {
      const x = r() * size;
      const y = r() * size;
      const rad = 0.6 + r() ** 3 * 4.2;
      const tone = r();
      const col = tone > 0.92 ? '#d8d5cf' : tone > 0.7 ? '#4a4846' : '#232323';
      a.fillStyle = col;
      a.beginPath();
      const sides = 5 + Math.floor(r() * 3);
      for (let s = 0; s < sides; s++) {
        const ang = (s / sides) * Math.PI * 2 + r() * 0.5;
        const rr = rad * (0.7 + r() * 0.5);
        const px = x + Math.cos(ang) * rr;
        const py = y + Math.sin(ang) * rr;
        if (s === 0) a.moveTo(px, py);
        else a.lineTo(px, py);
      }
      a.closePath();
      a.fill();
      b.fillStyle = tone > 0.92 ? '#262626' : '#181818';
      b.beginPath();
      b.arc(x, y, rad, 0, Math.PI * 2);
      b.fill();
    }
    // Micro-scratches catch the reflections.
    b.globalAlpha = 0.18;
    b.strokeStyle = '#5a5a5a';
    for (let k = 0; k < 220; k++) {
      const x = r() * size;
      const y = r() * size;
      const len = 20 + r() * 120;
      const ang = r() * Math.PI;
      b.lineWidth = 0.6;
      b.beginPath();
      b.moveTo(x, y);
      b.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      b.stroke();
    }
    return { map: toTexture(c1, true, 3), roughnessMap: toTexture(c2, false, 3), bumpMap: toTexture(c3, false, 3) };
  });
}

/** Brushed aluminium: anisotropic horizontal streaks in the roughness map. */
export function brushed(size = 512): { roughnessMap: THREE.Texture; bumpMap: THREE.Texture } {
  return memo(`brushed${size}`, () => {
    const [c1, a] = canvas(size);
    const [c2, b] = canvas(size);
    const r = rng(7);
    const id = a.createImageData(size, size);
    const hd = b.createImageData(size, size);
    const rows = new Float32Array(size).map(() => r());
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const streak = (rows[y] ?? 0) * 0.6 + r() * 0.4;
        const i = (y * size + x) * 4;
        const rough = 0.26 + streak * 0.16;
        id.data[i] = id.data[i + 1] = id.data[i + 2] = rough * 255;
        id.data[i + 3] = 255;
        hd.data[i] = hd.data[i + 1] = hd.data[i + 2] = streak * 255;
        hd.data[i + 3] = 255;
      }
    }
    a.putImageData(id, 0, 0);
    b.putImageData(hd, 0, 0);
    return { roughnessMap: toTexture(c1, false), bumpMap: toTexture(c2, false) };
  });
}

/** Soft radial gradient used for light pools, dust sprites and glows. */
export function radial(size = 128, inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)'): THREE.Texture {
  return memo(`radial${size}${inner}${outer}`, () => {
    const [c, a] = canvas(size);
    const g = a.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    a.fillStyle = g;
    a.fillRect(0, 0, size, size);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}

/** A label texture: engraved/printed text on a transparent background. */
export function labelTexture(
  lines: { text: string; size: number; color: string; weight?: number; font?: 'mono' | 'sans'; tracking?: number }[],
  width = 512,
  height = 128,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  drawLabel(c, lines);
  return t;
}

export function drawLabel(
  c: HTMLCanvasElement,
  lines: { text: string; size: number; color: string; weight?: number; font?: 'mono' | 'sans'; tracking?: number }[],
): void {
  const a = c.getContext('2d');
  if (!a) return;
  a.clearRect(0, 0, c.width, c.height);
  let y = 0;
  const total = lines.reduce((s, l) => s + l.size * 1.25, 0);
  y = (c.height - total) / 2;
  for (const l of lines) {
    const fam = l.font === 'sans' ? FONT_SANS : FONT_MONO;
    a.font = `${l.weight ?? 500} ${l.size}px ${fam}`;
    a.fillStyle = l.color;
    a.textBaseline = 'top';
    const tracking = l.tracking ?? 0;
    if ('letterSpacing' in a) (a as unknown as { letterSpacing: string }).letterSpacing = `${tracking}px`;
    a.fillText(l.text, 12, y + l.size * 0.1);
    y += l.size * 1.25;
  }
}

export const FONT_MONO = '"JetBrains Mono", "SF Mono", "Cascadia Mono", ui-monospace, Menlo, Consolas, monospace';
export const FONT_SANS = '"Inter Tight", "Inter", "Helvetica Neue", system-ui, sans-serif';
