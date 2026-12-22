#!/usr/bin/env node
/**
 * Generates a crisp 1200x630 Lichess Warm Charcoal OG / Discord preview SVG
 * featuring real Brazil area-code polygons (data/br.json) and the iconic
 * 1x -> 9x sequential pattern path, plus an HTML canvas rasterizer at
 * scripts/og-card-render.html.
 *
 * Run: node scripts/build-og-card.mjs
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toMercator } from '../lib/map-core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const W = 1200;
const H = 630;

// Brazil bounding box in Mercator, placed cleanly on the right half (x: 595..1152, y: 22..558)
const BR_BOX = { x0: 595, y0: 22, x1: 1152, y1: 558 };
const [MIN_X, MIN_Y] = toMercator(-74.0, 5.4);
const [MAX_X, MAX_Y] = toMercator(-34.6, -33.9);
const SCALE = Math.min((BR_BOX.x1 - BR_BOX.x0) / (MAX_X - MIN_X), (BR_BOX.y1 - BR_BOX.y0) / (MAX_Y - MIN_Y));
const OFF_X = BR_BOX.x0 + ((BR_BOX.x1 - BR_BOX.x0) - (MAX_X - MIN_X) * SCALE) / 2;
const OFF_Y = BR_BOX.y0 + ((BR_BOX.y1 - BR_BOX.y0) - (MAX_Y - MIN_Y) * SCALE) / 2;

function project(lon, lat) {
  const [mx, my] = toMercator(lon, lat);
  return [OFF_X + (mx - MIN_X) * SCALE, OFF_Y + (my - MIN_Y) * SCALE];
}

function multiPolyToPath(multiCoords) {
  const parts = [];
  for (const poly of multiCoords || []) {
    for (const ring of poly || []) {
      if (!ring || ring.length < 3) continue;
      let seg = '';
      for (let i = 0; i < ring.length; i++) {
        const [x, y] = project(ring[i][0], ring[i][1]);
        seg += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      }
      parts.push(seg + 'Z');
    }
  }
  return parts.join('');
}

// High-contrast, non-red, cartographic palette harmonized with Lichess Warm Charcoal (#161512)
// Adjacent Brazilian zones jump distinctly in hue so 1x..9x read cleanly at thumbnail size
const BR_ZONE_COLORS = {
  '1': '#2b6cb0', // 1x Sao Paulo — cobalt blue
  '2': '#0d9488', // 2x Rio / ES — crisp teal
  '3': '#2e8b57', // 3x Minas Gerais — emerald green
  '4': '#689f38', // 4x Parana / SC — olive-sage
  '5': '#c9971c', // 5x Rio Grande do Sul — warm ochre
  '6': '#b8621b', // 6x Center-West / Goias — burnt orange
  '7': '#7d5438', // 7x Bahia / Sergipe — warm umber
  '8': '#4b55a8', // 8x Northeast — slate steel-blue
  '9': '#6b4f8c', // 9x Amazon / North — muted plum-slate
};

// Hand-tuned visual anchors inside each 1x..9x zone so badges sit cleanly inside polygons without colliding
const BR_NODE_ANCHORS = [
  { digit: '1', lon: -48.6, lat: -22.4 }, // 1x Sao Paulo
  { digit: '2', lon: -41.6, lat: -21.6 }, // 2x Rio / ES
  { digit: '3', lon: -44.6, lat: -18.4 }, // 3x Minas Gerais
  { digit: '4', lon: -51.4, lat: -25.6 }, // 4x Parana / SC
  { digit: '5', lon: -53.5, lat: -29.8 }, // 5x Rio Grande do Sul
  { digit: '6', lon: -55.8, lat: -14.0 }, // 6x Center-West / Goias / MT
  { digit: '7', lon: -41.2, lat: -12.1 }, // 7x Bahia
  { digit: '8', lon: -38.8, lat: -6.7 },  // 8x Northeast
  { digit: '9', lon: -55.5, lat: -4.2 },  // 9x Amazon / North
];

async function main() {
  const brazil = JSON.parse(await fs.readFile(path.join(root, 'data', 'br.json'), 'utf8'));
  const decks = JSON.parse(await fs.readFile(path.join(root, 'data', 'decks.json'), 'utf8')).decks;
  const countries = JSON.parse(await fs.readFile(path.join(root, 'data', 'countries.json'), 'utf8'));
  const totalCodes = countries.reduce((s, c) => s + (c.featureCount || 0), 0);

  // Subtle square cartographic grid across background
  const gridLines = [];
  for (let x = 40; x < W; x += 48) {
    gridLines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="#201e1b" stroke-width="1" />`);
  }
  for (let y = 40; y < H; y += 48) {
    gridLines.push(`<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#201e1b" stroke-width="1" />`);
  }

  // Real Brazilian area-code polygons
  const brPaths = [];
  for (const f of brazil.features) {
    const d = multiPolyToPath(f.geometry?.coordinates);
    if (!d) continue;
    const d1 = (f.codeDigits || f.code || '')[0];
    const fill = BR_ZONE_COLORS[d1] || '#4a5568';
    brPaths.push(
      `<path d="${d}" fill="${fill}" fill-opacity="0.92" stroke="#161512" stroke-width="1.35" stroke-linejoin="round" />`
    );
  }

  // Pattern zigzag path 1x -> 2x -> ... -> 9x
  const pts = BR_NODE_ANCHORS.map((n) => {
    const [x, y] = project(n.lon, n.lat);
    return { ...n, x, y };
  });

  const pathD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const nodeBadges = pts
    .map(
      (p) => `
      <g transform="translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})">
        <circle r="19" fill="#161512" fill-opacity="0.94" stroke="#e2a029" stroke-width="2.6" />
        <text x="0" y="1" text-anchor="middle" dominant-baseline="central" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="14" font-weight="900" fill="#f2efe9">${p.digit}x</text>
      </g>`
    )
    .join('');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
  <!-- Flat Lichess Warm Charcoal base + subtle cartographic grid -->
  <rect width="${W}" height="${H}" fill="#161512" />
  <g>${gridLines.join('')}</g>

  <!-- Subtle top sage rule -->
  <rect x="0" y="0" width="${W}" height="4" fill="#629924" />

  <!-- Left column: Brand, copy, sign sample, flat feature cards -->
  <g transform="translate(56, 78)">
    <!-- Brand mark + wordmark (flat 4px sage-green pin) -->
    <rect x="0" y="0" width="58" height="58" rx="6" fill="#629924" />
    <path fill="#ffffff" transform="translate(11, 11) scale(1.0)" d="M18 4C12.2 4 7.5 8.7 7.5 14.5c0 7.1 8.8 15.1 9.9 16.1a.9.9 0 0 0 1.2 0c1.1-1 9.9-9 9.9-16.1C28.5 8.7 23.8 4 18 4zm0 14.8a4.3 4.3 0 1 1 0-8.6 4.3 4.3 0 0 1 0 8.6z" />
    <text x="76" y="40" font-family="-apple-system,BlinkMacSystemFont,Inter,Segoe UI,sans-serif" font-size="38" font-weight="900" fill="#f0ede8" letter-spacing="1.6">PHONECODES<tspan fill="#81b64c">.CC</tspan></text>

    <!-- Subtitle -->
    <text x="2" y="96" font-family="-apple-system,BlinkMacSystemFont,Inter,Segoe UI,sans-serif" font-size="25" font-weight="700" fill="#81b64c">Phone Code Atlas &amp; Trainer</text>

    <!-- Short plain pitch -->
    <text x="2" y="142" font-family="-apple-system,BlinkMacSystemFont,Inter,Segoe UI,sans-serif" font-size="19" font-weight="500" fill="#c7c2ba">Ranked for moving duels — comp map weights, real sign</text>
    <text x="2" y="169" font-family="-apple-system,BlinkMacSystemFont,Inter,Segoe UI,sans-serif" font-size="19" font-weight="500" fill="#c7c2ba">findability, map-matched labels &amp; tuned difficulty.</text>

    <!-- Street-sign plate example tying into Brazil 6x -->
    <g transform="translate(2, 204)">
      <rect width="236" height="46" rx="3" fill="#f4d03f" stroke="#161512" stroke-width="2" />
      <rect x="2" y="2" width="232" height="42" rx="2" fill="none" stroke="#161512" stroke-width="1.4" />
      <text x="14" y="28" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11.5" font-weight="900" fill="#161512" letter-spacing="0.8">TEL</text>
      <line x1="46" y1="10" x2="46" y2="36" stroke="#161512" stroke-width="1.2" stroke-opacity="0.35" />
      <text x="58" y="30" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="20" font-weight="900" fill="#161512">(62) 3214-8900</text>

      <text x="252" y="20" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13" font-weight="800" fill="#e2a029">6x · GOIÁS / CENTER-WEST</text>
      <text x="252" y="38" font-family="-apple-system,BlinkMacSystemFont,Inter,Segoe UI,sans-serif" font-size="14" font-weight="600" fill="#9b968e">Goiânia · Brazil (+55)</text>
    </g>

    <!-- Flat Lichess stat chips (sharp 4px corners, no purple, no emojis) -->
    <g transform="translate(2, 282)">
      <!-- Chip 1 -->
      <rect x="0" y="0" width="256" height="44" rx="4" fill="#262421" stroke="#3d3a36" stroke-width="1.4" />
      <rect x="0" y="0" width="4" height="44" rx="2" fill="#629924" />
      <text x="18" y="27" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="14.5" font-weight="800" fill="#e6e3de">${countries.length} Countries · ${totalCodes.toLocaleString('en-US')} Codes</text>

      <!-- Chip 2 -->
      <rect x="270" y="0" width="218" height="44" rx="4" fill="#262421" stroke="#3d3a36" stroke-width="1.4" />
      <rect x="270" y="0" width="4" height="44" rx="2" fill="#629924" />
      <text x="288" y="27" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="14.5" font-weight="800" fill="#e6e3de">${decks.length} Ranked Decks</text>

      <!-- Chip 3 -->
      <rect x="0" y="56" width="256" height="44" rx="4" fill="#262421" stroke="#5c4724" stroke-width="1.4" />
      <rect x="0" y="56" width="4" height="44" rx="2" fill="#d59020" />
      <text x="18" y="83" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="14.5" font-weight="800" fill="#e8b24c">Goiás Cow Millionaire</text>

      <!-- Chip 4 -->
      <rect x="270" y="56" width="218" height="44" rx="4" fill="#262421" stroke="#3d3a36" stroke-width="1.4" />
      <text x="288" y="83" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="14.5" font-weight="700" fill="#c7c2ba">Open Source · MIT</text>
    </g>

    <!-- Footer -->
    <text x="2" y="430" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13" font-weight="600" fill="#9b968e">Data: geo.emily.bz · HelloQuiz · ACW/slashP · GADM · GeoNames</text>
    <text x="2" y="454" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="14.5" font-weight="700" fill="#9b968e">Free · Fork &amp; improve · <tspan fill="#81b64c">phonecodes.cc</tspan></text>
  </g>

  <!-- Right half: Real Brazil map + 1x -> 9x dashed pattern zigzag -->
  <g>
    ${brPaths.join('\n    ')}
    <!-- Dark halo under dashed line for maximum legibility over bright zones -->
    <path d="${pathD}" fill="none" stroke="#161512" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.65" />
    <path d="${pathD}" fill="none" stroke="#e8b24c" stroke-width="3.6" stroke-dasharray="10 8" stroke-linecap="round" stroke-linejoin="round" />
    ${nodeBadges}
  </g>

  <!-- Subtle legend pill bottom-right -->
  <g transform="translate(894, 572)">
    <rect width="272" height="34" rx="4" fill="#262421" fill-opacity="0.94" stroke="#3d3a36" stroke-width="1.2" />
    <circle cx="17" cy="17" r="4.5" fill="#e2a029" />
    <text x="31" y="21.5" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="12.5" font-weight="800" fill="#d6d2ca">BRAZIL (+55) · 1x → 9x PATTERN</text>
  </g>
</svg>`;

  const svgPath = path.join(root, 'scripts', 'og-card.svg');
  await fs.writeFile(svgPath, svg);

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>OG Card Rasterizer</title></head>
<body style="margin:0;background:#000;display:flex;flex-direction:column;align-items:center;gap:12px;padding:12px;">
  <canvas id="c" width="${W}" height="${H}" style="width:1200px;height:630px;display:block;"></canvas>
  <button id="dl" style="padding:10px 18px;font-size:15px;font-weight:700;cursor:pointer;">Download og-card.png</button>
  <script>
    const svgText = ${JSON.stringify(svg)};
    const canvas = document.getElementById('c');
    const ctx = canvas.getContext('2d');
    const img = new Image();
    img.onload = () => {
      ctx.fillStyle = '#161512';
      ctx.fillRect(0, 0, ${W}, ${H});
      ctx.drawImage(img, 0, 0, ${W}, ${H});
      window.__ogReady = true;
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
    document.getElementById('dl').addEventListener('click', () => {
      const a = document.createElement('a');
      a.download = 'og-card.png';
      a.href = canvas.toDataURL('image/png');
      a.click();
    });
  </script>
</body>
</html>`;

  const htmlPath = path.join(root, 'scripts', 'og-card-render.html');
  await fs.writeFile(htmlPath, html);
  console.log(`Wrote ${svgPath} and ${htmlPath} (${countries.length} countries · ${totalCodes} codes · ${decks.length} decks)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
