#!/usr/bin/env node
/**
 * Builds data/calling-codes-world.json combining all 55 area-code countries
 * (from data/world-countries.json) plus Official Google Street View countries
 * and territories from Natural Earth 50m (/tmp/ne_50m_admin_0_countries.geojson).
 *
 * Run: node scripts/build-calling-codes-world.mjs
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCountryContinent } from '../src/regions.js';
import { roundCoords, normalizeMultiPolygon, computeBbox, round4 } from './import-emily.mjs';
import { simplifyClosedRing } from './build-world-index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const NE50_CACHE = '/tmp/ne_50m_admin_0_countries.geojson';
const NE50_URL =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson';

const EXTRA_SV_COUNTRIES = [
  // Europe (+12 SV-only; ba/me/al/mk/xk now come from world-countries.json)
  { slug: 'dk', iso: 'DK', country: 'Denmark', shortName: 'Denmark', flag: '🇩🇰', callingCode: '+45' },
  { slug: 'ee', iso: 'EE', country: 'Estonia', shortName: 'Estonia', flag: '🇪🇪', callingCode: '+372' },
  { slug: 'lv', iso: 'LV', country: 'Latvia', shortName: 'Latvia', flag: '🇱🇻', callingCode: '+371' },
  { slug: 'is', iso: 'IS', country: 'Iceland', shortName: 'Iceland', flag: '🇮🇸', callingCode: '+354' },
  { slug: 'lu', iso: 'LU', country: 'Luxembourg', shortName: 'Luxembourg', flag: '🇱🇺', callingCode: '+352' },
  { slug: 'mt', iso: 'MT', country: 'Malta', shortName: 'Malta', flag: '🇲🇹', callingCode: '+356' },
  { slug: 'ad', iso: 'AD', country: 'Andorra', shortName: 'Andorra', flag: '🇦🇩', callingCode: '+376' },
  { slug: 'mc', iso: 'MC', country: 'Monaco', shortName: 'Monaco', flag: '🇲🇨', callingCode: '+377' },
  { slug: 'sm', iso: 'SM', country: 'San Marino', shortName: 'San Marino', flag: '🇸🇲', callingCode: '+378' },
  { slug: 'fo', iso: 'FO', country: 'Faroe Islands', shortName: 'Faroe Is.', flag: '🇫🇴', callingCode: '+298' },
  { slug: 'gi', iso: 'GI', country: 'Gibraltar', shortName: 'Gibraltar', flag: '🇬🇮', callingCode: '+350', fallbackCenter: [-5.3536, 36.1408] },
  { slug: 'ge', iso: 'GE', country: 'Georgia', shortName: 'Georgia', flag: '🇬🇪', callingCode: '+995' },

  // Asia-Pacific (+16)
  { slug: 'sg', iso: 'SG', country: 'Singapore', shortName: 'Singapore', flag: '🇸🇬', callingCode: '+65' },
  { slug: 'hk', iso: 'HK', country: 'Hong Kong', shortName: 'Hong Kong', flag: '🇭🇰', callingCode: '+852' },
  { slug: 'mo', iso: 'MO', country: 'Macau', shortName: 'Macau', flag: '🇲🇴', callingCode: '+853' },
  { slug: 'in', iso: 'IN', country: 'India', shortName: 'India', flag: '🇮🇳', callingCode: '+91' },
  { slug: 'bd', iso: 'BD', country: 'Bangladesh', shortName: 'Bangladesh', flag: '🇧🇩', callingCode: '+880' },
  { slug: 'bt', iso: 'BT', country: 'Bhutan', shortName: 'Bhutan', flag: '🇧🇹', callingCode: '+975' },
  { slug: 'np', iso: 'NP', country: 'Nepal', shortName: 'Nepal', flag: '🇳🇵', callingCode: '+977' },
  { slug: 'la', iso: 'LA', country: 'Laos', shortName: 'Laos', flag: '🇱🇦', callingCode: '+856' },
  { slug: 'vn', iso: 'VN', country: 'Vietnam', shortName: 'Vietnam', flag: '🇻🇳', callingCode: '+84' },
  { slug: 'mn', iso: 'MN', country: 'Mongolia', shortName: 'Mongolia', flag: '🇲🇳', callingCode: '+976' },
  { slug: 'kg', iso: 'KG', country: 'Kyrgyzstan', shortName: 'Kyrgyzstan', flag: '🇰🇬', callingCode: '+996' },
  { slug: 'il', iso: 'IL', country: 'Israel', shortName: 'Israel', flag: '🇮🇱', callingCode: '+972' },
  { slug: 'jo', iso: 'JO', country: 'Jordan', shortName: 'Jordan', flag: '🇯🇴', callingCode: '+962' },
  { slug: 'qa', iso: 'QA', country: 'Qatar', shortName: 'Qatar', flag: '🇶🇦', callingCode: '+974' },
  { slug: 'om', iso: 'OM', country: 'Oman', shortName: 'Oman', flag: '🇴🇲', callingCode: '+968' },
  { slug: 'lb', iso: 'LB', country: 'Lebanon', shortName: 'Lebanon', flag: '🇱🇧', callingCode: '+961' },

  // Americas (+6)
  { slug: 'gt', iso: 'GT', country: 'Guatemala', shortName: 'Guatemala', flag: '🇬🇹', callingCode: '+502' },
  { slug: 'pa', iso: 'PA', country: 'Panama', shortName: 'Panama', flag: '🇵🇦', callingCode: '+507' },
  { slug: 'cr', iso: 'CR', country: 'Costa Rica', shortName: 'Costa Rica', flag: '🇨🇷', callingCode: '+506' },
  { slug: 'py', iso: 'PY', country: 'Paraguay', shortName: 'Paraguay', flag: '🇵🇾', callingCode: '+595' },
  { slug: 'gl', iso: 'GL', country: 'Greenland', shortName: 'Greenland', flag: '🇬🇱', callingCode: '+299' },
  { slug: 'cw', iso: 'CW', country: 'Curaçao', shortName: 'Curaçao', flag: '🇨🇼', callingCode: '+599' },

  // Africa (+13)
  { slug: 'bw', iso: 'BW', country: 'Botswana', shortName: 'Botswana', flag: '🇧🇼', callingCode: '+267' },
  { slug: 'sz', iso: 'SZ', country: 'Eswatini', shortName: 'Eswatini', flag: '🇸🇿', callingCode: '+268' },
  { slug: 'ls', iso: 'LS', country: 'Lesotho', shortName: 'Lesotho', flag: '🇱🇸', callingCode: '+266' },
  { slug: 'na', iso: 'NA', country: 'Namibia', shortName: 'Namibia', flag: '🇳🇦', callingCode: '+264' },
  { slug: 'gh', iso: 'GH', country: 'Ghana', shortName: 'Ghana', flag: '🇬🇭', callingCode: '+233' },
  { slug: 'ng', iso: 'NG', country: 'Nigeria', shortName: 'Nigeria', flag: '🇳🇬', callingCode: '+234' },
  { slug: 'ke', iso: 'KE', country: 'Kenya', shortName: 'Kenya', flag: '🇰🇪', callingCode: '+254' },
  { slug: 'ug', iso: 'UG', country: 'Uganda', shortName: 'Uganda', flag: '🇺🇬', callingCode: '+256' },
  { slug: 'rw', iso: 'RW', country: 'Rwanda', shortName: 'Rwanda', flag: '🇷🇼', callingCode: '+250' },
  { slug: 'sn', iso: 'SN', country: 'Senegal', shortName: 'Senegal', flag: '🇸🇳', callingCode: '+221' },
  { slug: 'tn', iso: 'TN', country: 'Tunisia', shortName: 'Tunisia', flag: '🇹🇳', callingCode: '+216' },
  { slug: 'mg', iso: 'MG', country: 'Madagascar', shortName: 'Madagascar', flag: '🇲🇬', callingCode: '+261' },
  { slug: 'st', iso: 'ST', country: 'São Tomé & Príncipe', shortName: 'São Tomé', flag: '🇸🇹', callingCode: '+239' },
];

async function loadNe50() {
  try {
    return JSON.parse(await fs.readFile(NE50_CACHE, 'utf8'));
  } catch {
    console.log(`Fetching ${NE50_URL}...`);
    const res = await fetch(NE50_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${NE50_URL}`);
    const text = await res.text();
    await fs.writeFile(NE50_CACHE, text);
    return JSON.parse(text);
  }
}

function makeCircleMultiPolygon(lon, lat, degRadius = 0.22, sides = 16) {
  const cosLat = Math.max(0.25, Math.cos((lat * Math.PI) / 180));
  const rx = degRadius / cosLat;
  const ry = degRadius;
  const ring = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    ring.push([round4(lon + rx * Math.cos(a)), round4(lat + ry * Math.sin(a))]);
  }
  ring.push([...ring[0]]);
  return [[ring]];
}

function simplifyNeGeometry(rawGeometry) {
  const multi = normalizeMultiPolygon(rawGeometry);
  const out = [];
  for (const poly of multi) {
    const rings = [];
    for (let r = 0; r < poly.length; r++) {
      const ring = poly[r];
      if (!Array.isArray(ring) || ring.length < 4) continue;
      if (ring.length > 120) {
        const s = simplifyClosedRing(ring, 0.04);
        if (s && s.length >= 4) rings.push(s);
        else if (r === 0) rings.push(ring);
      } else {
        rings.push(ring);
      }
    }
    if (rings.length > 0) out.push(rings);
  }
  return roundCoords(out, false);
}

function clampBbox(b) {
  return [
    Math.max(-179.9, round4(b[0])),
    Math.max(-84, round4(b[1])),
    Math.min(179.9, round4(b[2])),
    Math.min(84, round4(b[3])),
  ];
}

async function main() {
  const worldCountries = JSON.parse(
    await fs.readFile(path.join(root, 'data', 'world-countries.json'), 'utf8')
  );
  const ne = await loadNe50();

  const out = [];
  const seenSlugs = new Set();

  for (const wc of worldCountries) {
    seenSlugs.add(wc.slug);
    out.push({
      slug: wc.slug,
      country: wc.country,
      shortName: wc.shortName || wc.country,
      flag: wc.flag || '',
      callingCode: wc.callingCode,
      continent: getCountryContinent(wc.slug),
      hasAreaCodes: true,
      center: wc.center,
      bbox: clampBbox(wc.bbox),
      geometry: wc.geometry,
    });
  }

  for (const spec of EXTRA_SV_COUNTRIES) {
    if (seenSlugs.has(spec.slug)) {
      throw new Error(`Duplicate slug in EXTRA_SV_COUNTRIES: ${spec.slug}`);
    }
    seenSlugs.add(spec.slug);
    const feat = (ne.features || []).find(
      (f) => f.properties?.ISO_A2 === spec.iso || f.properties?.ISO_A2_EH === spec.iso
    );
    let coords;
    let center;
    if (feat?.geometry) {
      coords = simplifyNeGeometry(feat.geometry);
      const b = computeBbox(coords);
      const lx = Number(feat.properties?.LABEL_X);
      const ly = Number(feat.properties?.LABEL_Y);
      center =
        Number.isFinite(lx) && Number.isFinite(ly)
          ? [round4(lx), round4(ly)]
          : [round4((b[0] + b[2]) / 2), round4((b[1] + b[3]) / 2)];
      const span = Math.max(b[2] - b[0], b[3] - b[1]);
      if (span < 0.35) {
        coords = makeCircleMultiPolygon(center[0], center[1], 0.22);
      }
    } else if (spec.fallbackCenter) {
      center = spec.fallbackCenter;
      coords = makeCircleMultiPolygon(center[0], center[1], 0.22);
    } else {
      throw new Error(`Missing NE polygon for ${spec.slug} (${spec.iso})`);
    }

    const bbox = clampBbox(computeBbox(coords));
    out.push({
      slug: spec.slug,
      country: spec.country,
      shortName: spec.shortName,
      flag: spec.flag,
      callingCode: spec.callingCode,
      continent: getCountryContinent(spec.slug),
      hasAreaCodes: false,
      center,
      bbox,
      geometry: {
        type: 'MultiPolygon',
        coordinates: coords,
      },
    });
  }

  const outPath = path.join(root, 'data', 'calling-codes-world.json');
  await fs.writeFile(outPath, JSON.stringify(out));
  const bytes = (await fs.stat(outPath)).size;

  const byCont = {};
  for (const c of out) {
    byCont[c.continent] = (byCont[c.continent] || 0) + 1;
  }
  console.log(
    `Built ${outPath}: ${out.length} countries (${(bytes / 1024).toFixed(1)} KB) · ${JSON.stringify(byCont)}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
