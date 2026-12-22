#!/usr/bin/env node
/**
 * Generates high-resolution static reference SVG maps from normalized quiz JSON:
 *   1. output/spain-phone-codes-all.svg (all 48 codes grouped by 2-digit prefix)
 *   2. output/spain-phone-codes-by-group.svg (3x2 grid of 92x, 94x, 95x, 96x, 97x, 98x)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DISTINCT_PALETTE,
  buildGroups,
  buildProjectionLayout,
  getFeatureColor,
} from '../lib/map-core.js';

function renderAllMapSvg(quiz, groups) {
  const width = 1800;
  const height = 1350;
  const layout = buildProjectionLayout(quiz.features, {
    width,
    height,
    padding: { top: 100, right: 48, bottom: 130, left: 48 },
    includeInset: true,
    insetBox: { x: 52, y: height - 130 - 255, w: 430, h: 245 },
  });

  const paths = [];
  const labels = [];

  for (const feat of quiz.features) {
    const d = layout.featurePaths.get(feat.key);
    if (!d) continue;
    const fill = getFeatureColor(feat, groups, 'all');
    paths.push(
      `<path d="${d}" fill="${fill}" stroke="#ffffff" stroke-width="2" stroke-linejoin="round" />`
    );

    const pos = layout.labelPositions.get(feat.key);
    const fontSize = pos.radiusPx < 16 ? 13 : pos.radiusPx < 24 ? 15 : pos.radiusPx > 45 ? 20 : 17;
    labels.push(
      `<text x="${pos.x.toFixed(1)}" y="${pos.y.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-weight="800" font-size="${fontSize}" fill="#0f172a" paint-order="stroke" stroke="#ffffff" stroke-width="4.5" stroke-linejoin="round">${feat.code}</text>`
    );
  }

  let insetMarkup = '';
  if (layout.insetRect) {
    const { x, y, w, h } = layout.insetRect;
    insetMarkup = `
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="#f8fafc" stroke="#94a3b8" stroke-width="2" stroke-dasharray="6 5" />
      <text x="${x + 14}" y="${y + 22}" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="13" font-weight="800" fill="#64748b" letter-spacing="0.06em">CANARY ISLANDS</text>
    `;
  }

  // Bottom Legend Bar (custom column x-offsets so long code lists like 92x and 97x have plenty of breathing room)
  const colX = [55, 430, 895, 1365];
  const legendItems = groups.map((g, idx) => {
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    const lx = colX[col];
    const ly = height - 102 + row * 42;
    return `
      <rect x="${lx}" y="${ly}" width="20" height="20" rx="5" fill="${g.color}" />
      <text x="${lx + 28}" y="${ly + 15}" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="16" font-weight="800" fill="#0f172a">${g.label}</text>
      <text x="${lx + 72}" y="${ly + 15}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13.5" fill="#475569">${g.codes.join(', ')}</text>
    `;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
    <rect width="${width}" height="${height}" fill="#ffffff" />
    <text x="${width / 2}" y="46" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="32" font-weight="900" fill="#0f172a">Spain Phone Codes (3 Digits) — All 48 Regions</text>
    <text x="${width / 2}" y="76" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="16" font-weight="500" fill="#64748b">Color-coded by 2-digit prefix · learnphonecodes.com</text>
    ${insetMarkup}
    <g>${paths.join('')}</g>
    <g>${labels.join('')}</g>
    <line x1="52" y1="${height - 122}" x2="${width - 52}" y2="${height - 122}" stroke="#e2e8f0" stroke-width="1.5" />
    <g>${legendItems.join('')}</g>
  </svg>`;
}

function renderByGroupSvg(quiz, groups) {
  const width = 2100;
  const height = 1520;
  const multiGroups = groups.filter((g) => g.features.length > 1); // 92x, 94x, 95x, 96x, 97x, 98x
  const singleGroups = groups.filter((g) => g.features.length === 1); // 91, 93

  const cols = 3;
  const marginX = 48;
  const topHeader = 112;
  const gap = 28;
  const cardW = Math.floor((width - marginX * 2 - gap * (cols - 1)) / cols);
  const cardH = Math.floor((height - topHeader - 44 - gap) / 2);

  const panels = multiGroups.map((g, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x0 = marginX + col * (cardW + gap);
    const y0 = topHeader + row * (cardH + gap);

    const hasInset = g.features.some((f) => f.inset);
    const mapH = cardH - 110;
    const layout = buildProjectionLayout(quiz.features, {
      width: cardW,
      height: mapH,
      padding: { top: 14, right: 16, bottom: 14, left: 16 },
      includeInset: hasInset,
      insetBox: { x: 16, y: mapH - 122, w: 185, h: 108 },
    });

    const paths = [];
    const labels = [];
    const ordered = [...quiz.features].sort(
      (a, b) => (a.prefix === g.prefix ? 1 : 0) - (b.prefix === g.prefix ? 1 : 0)
    );

    for (const feat of ordered) {
      const d = layout.featurePaths.get(feat.key);
      if (!d) continue;
      const isTarget = feat.prefix === g.prefix;
      const fill = getFeatureColor(feat, groups, g.prefix);

      paths.push(
        `<path d="${d}" fill="${isTarget ? fill : '#eef1f5'}" stroke="${
          isTarget ? '#ffffff' : '#cbd5e1'
        }" stroke-width="${isTarget ? 1.8 : 0.9}" stroke-linejoin="round" />`
      );

      if (isTarget) {
        const pos = layout.labelPositions.get(feat.key);
        const fontSize =
          pos.radiusPx < 9 ? 11.5 : pos.radiusPx < 13 ? 13 : pos.radiusPx > 30 ? 17.5 : 15;
        labels.push(
          `<text x="${pos.x.toFixed(1)}" y="${pos.y.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-weight="900" font-size="${fontSize}" fill="#0f172a" paint-order="stroke" stroke="#ffffff" stroke-width="3.4" stroke-linejoin="round">${feat.code}</text>`
        );
      }
    }

    let insetMarkup = '';
    if (layout.insetRect) {
      const ir = layout.insetRect;
      insetMarkup = `
        <rect x="${ir.x}" y="${ir.y}" width="${ir.w}" height="${ir.h}" rx="8" fill="#ffffff" stroke="#94a3b8" stroke-width="1.3" stroke-dasharray="4 3" />
        <text x="${ir.x + 8}" y="${ir.y + 15}" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="9.5" font-weight="800" fill="#64748b">CANARY ISLANDS</text>
      `;
    }

    // Color-coded code chips inside footer of card
    const chipStartY = cardH - 44;
    const chipSpacing = Math.min(70, Math.floor((cardW - 36) / g.features.length));
    const chips = g.features
      .map((f, fIdx) => {
        const cx = 20 + fIdx * chipSpacing;
        const c = DISTINCT_PALETTE[fIdx % DISTINCT_PALETTE.length];
        return `
          <rect x="${cx}" y="${chipStartY}" width="13" height="13" rx="3.5" fill="${c}" />
          <text x="${cx + 18}" y="${chipStartY + 11}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="13.5" font-weight="800" fill="#0f172a">${f.code}</text>
        `;
      })
      .join('');

    return `
      <g transform="translate(${x0}, ${y0})">
        <rect width="${cardW}" height="${cardH}" rx="16" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.8" />
        <circle cx="28" cy="30" r="9" fill="${g.color}" />
        <text x="45" y="36" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="22" font-weight="900" fill="#0f172a">${g.label}</text>
        <text x="${cardW - 20}" y="35" text-anchor="end" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="14" font-weight="600" fill="#64748b">${g.features.length} codes</text>
        <g transform="translate(0, 52)">
          <rect x="12" y="0" width="${cardW - 24}" height="${mapH}" rx="10" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1" />
          ${insetMarkup}
          <g>${paths.join('')}</g>
          <g>${labels.join('')}</g>
        </g>
        <g>${chips}</g>
      </g>
    `;
  });

  const singleNote = singleGroups.map((g) => `${g.label} (${g.prefix === '91' ? 'Madrid' : 'Barcelona'})`).join('  ·  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
    <rect width="${width}" height="${height}" fill="#f1f5f9" />
    <text x="${width / 2}" y="46" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="32" font-weight="900" fill="#0f172a">Spain Phone Codes by Prefix Group (92x – 98x)</text>
    <text x="${width / 2}" y="78" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="16.5" font-weight="600" fill="#475569">2-digit metro codes: ${singleNote}  ·  learnphonecodes.com</text>
    ${panels.join('')}
  </svg>`;
}

async function main() {
  const raw = await fs.readFile(path.resolve(process.cwd(), 'data/es-3digit.json'), 'utf8');
  const quiz = JSON.parse(raw);
  const groups = buildGroups(quiz.features);

  const outDir = path.resolve(process.cwd(), 'output');
  await fs.mkdir(outDir, { recursive: true });

  const allSvg = renderAllMapSvg(quiz, groups);
  const byGroupSvg = renderByGroupSvg(quiz, groups);

  await fs.writeFile(path.join(outDir, 'spain-phone-codes-all.svg'), allSvg);
  await fs.writeFile(path.join(outDir, 'spain-phone-codes-by-group.svg'), byGroupSvg);
  console.log('Generated output/spain-phone-codes-all.svg and output/spain-phone-codes-by-group.svg');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
