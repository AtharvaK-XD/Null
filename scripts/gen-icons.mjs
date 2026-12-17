// Regenerates the Null app icon from SVG: node scripts/gen-icons.mjs <out-dir> (needs Playwright's Chromium).
// The installed files live in apps/mobile/assets and apps/desktop/build.
import { createRequire } from 'node:module'; const { chromium } = createRequire(import.meta.url)('playwright');
import { writeFileSync } from 'node:fs';
const OUT = process.argv[2];

/** The core: smoked glass sphere, ember inside, the ceiling ring reflected near its crown. */
function core({ cx, cy, r, id }) {
  return `
  <defs>
    <radialGradient id="${id}body" cx="0.42" cy="0.36" r="0.75">
      <stop offset="0" stop-color="#1d1a16"/>
      <stop offset="0.55" stop-color="#0b0a09"/>
      <stop offset="1" stop-color="#020202"/>
    </radialGradient>
    <radialGradient id="${id}ember" cx="0.5" cy="0.56" r="0.5">
      <stop offset="0" stop-color="#ffd7a3" stop-opacity="0.95"/>
      <stop offset="0.18" stop-color="#f2a35a" stop-opacity="0.55"/>
      <stop offset="0.5" stop-color="#9a4a1c" stop-opacity="0.18"/>
      <stop offset="1" stop-color="#000" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${id}rim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff6e8" stop-opacity="0.35"/>
      <stop offset="0.45" stop-color="#fff6e8" stop-opacity="0.04"/>
      <stop offset="0.8" stop-color="#ffb36b" stop-opacity="0.1"/>
      <stop offset="1" stop-color="#ffb36b" stop-opacity="0.55"/>
    </linearGradient>
    <filter id="${id}smoke" x="0" y="0" width="1" height="1">
      <feTurbulence type="fractalNoise" baseFrequency="0.011" numOctaves="4" seed="7"/>
      <feColorMatrix values="0 0 0 0 1  0 0 0 0 0.72  0 0 0 0 0.45  0 0 0 1.6 -0.75"/>
      <feGaussianBlur stdDeviation="${r * 0.012}"/>
    </filter>
    <filter id="${id}glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${r * 0.035}"/></filter>
    <filter id="${id}soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${r * 0.012}"/></filter>
    <clipPath id="${id}clip"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>
    <radialGradient id="${id}fade" cx="0.5" cy="0.55" r="0.5">
      <stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset="0.7" stop-color="#fff" stop-opacity="0.6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <mask id="${id}mask"><circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${id}fade)"/></mask>
  </defs>
  <!-- contact shadow -->
  <ellipse cx="${cx}" cy="${cy + r * 1.02}" rx="${r * 0.8}" ry="${r * 0.11}" fill="#000" opacity="0.7" filter="url(#${id}glow)"/>
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${id}body)"/>
  <g clip-path="url(#${id}clip)">
    <rect x="${cx - r}" y="${cy - r}" width="${2 * r}" height="${2 * r}" filter="url(#${id}smoke)" mask="url(#${id}mask)" opacity="0.4"/>
    <circle cx="${cx}" cy="${cy + r * 0.08}" r="${r * 0.9}" fill="url(#${id}ember)"/>
  </g>
  <circle cx="${cx}" cy="${cy}" r="${r - r * 0.008}" fill="none" stroke="url(#${id}rim)" stroke-width="${r * 0.016}"/>
  <path d="M ${cx - r * 0.8} ${cy + r * 0.52} A ${r} ${r} 0 0 0 ${cx + r * 0.8} ${cy + r * 0.52}" fill="none" stroke="#ffb36b" stroke-opacity="0.35" stroke-width="${r * 0.03}" filter="url(#${id}soft)"/>
  <!-- the ceiling ring, reflected on the crown -->
  <ellipse cx="${cx}" cy="${cy - r * 0.56}" rx="${r * 0.38}" ry="${r * 0.12}" fill="none" stroke="#fff4e2" stroke-width="${r * 0.05}" opacity="0.5" filter="url(#${id}glow)"/>
  <ellipse cx="${cx}" cy="${cy - r * 0.56}" rx="${r * 0.38}" ry="${r * 0.12}" fill="none" stroke="#fffaf2" stroke-width="${r * 0.02}"/>
  <circle cx="${cx}" cy="${cy - r * 0.56}" r="${r * 0.028}" fill="#fffaf2" filter="url(#${id}soft)"/>
  `;
}

function background(S, rounded) {
  const rad = rounded ? S * 0.2237 : 0;
  return `
  <defs>
    <radialGradient id="bg" cx="0.5" cy="0.18" r="0.95">
      <stop offset="0" stop-color="#2a2825"/>
      <stop offset="0.5" stop-color="#121110"/>
      <stop offset="1" stop-color="#060606"/>
    </radialGradient>
    <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="3"/><feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.06 0"/></filter>
    <linearGradient id="edge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff6e8" stop-opacity="0.16"/><stop offset="0.25" stop-color="#fff6e8" stop-opacity="0"/></linearGradient>
    <clipPath id="tile"><rect x="0" y="0" width="${S}" height="${S}" rx="${rad}"/></clipPath>
  </defs>
  <g clip-path="url(#tile)">
    <rect width="${S}" height="${S}" fill="url(#bg)"/>
    <rect width="${S}" height="${S}" filter="url(#grain)"/>
    <!-- the warm floor cove, a horizon glow behind the core -->
    <ellipse cx="${S / 2}" cy="${S * 0.86}" rx="${S * 0.6}" ry="${S * 0.05}" fill="#ffb36b" opacity="0.18" style="filter: blur(${S * 0.03}px)"/>
  </g>
  ${rounded ? `<rect x="1.5" y="1.5" width="${S - 3}" height="${S - 3}" rx="${rad}" fill="none" stroke="url(#edge)" stroke-width="3"/>` : ''}`;
}

const svg = (S, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">${body}</svg>`;
const S = 1024;
const variants = {
  // Full-bleed square (iOS / Expo legacy icon; platforms mask it themselves)
  'icon.png': svg(S, background(S, false) + core({ cx: 512, cy: 500, r: 300, id: 'a' })),
  // Desktop: macOS-style rounded tile with margin, also used for Windows/Linux
  'desktop.png': svg(S, `<g transform="translate(100 100) scale(0.8046875)">${background(S, true)}${core({ cx: 512, cy: 500, r: 290, id: 'b' })}</g>`),
  // Android adaptive: background layer and a foreground kept inside the 66% safe zone
  'adaptive-bg.png': svg(S, background(S, false)),
  'adaptive-fg.png': svg(S, core({ cx: 512, cy: 505, r: 230, id: 'c' })),
  // Android 13 themed icon: a single-colour silhouette
  'monochrome.png': svg(S, `<circle cx="512" cy="512" r="230" fill="none" stroke="#fff" stroke-width="34"/><ellipse cx="512" cy="383" rx="92" ry="35" fill="none" stroke="#fff" stroke-width="22"/><circle cx="512" cy="540" r="58" fill="#fff"/>`),
  'favicon.png': svg(S, `<g transform="translate(32 32) scale(0.9375)">${background(S, true)}${core({ cx: 512, cy: 505, r: 330, id: 'd' })}</g>`),
};
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: S, height: S } });
for (const [name, s] of Object.entries(variants)) {
  await p.setContent(`<html><body style="margin:0;background:transparent">${s}</body></html>`);
  await p.waitForTimeout(150);
  await p.screenshot({ path: `${OUT}/${name}`, omitBackground: true, clip: { x: 0, y: 0, width: S, height: S } });
}
await b.close();
console.log('ok');
