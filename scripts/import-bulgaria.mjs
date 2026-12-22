#!/usr/bin/env node
/**
 * Synthesizes Bulgaria (bg, +359) 28 official oblast area-code regions using
 * vertex-aligned GADM 4.1 Level-1 oblast polygons.
 *
 * Reads /tmp/gadm41_BGR_1.json if present, or downloads it from UC Davis GADM.
 * Run: node scripts/import-bulgaria.mjs
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  computeBbox,
  findLabelPoint,
  normalizeMultiPolygon,
  round4,
  roundCoords,
} from './import-emily.mjs';
import { simplifyClosedRing } from './build-world-index.mjs';

const BGR1_CACHE = '/tmp/gadm41_BGR_1.json';
const BGR1_URL = 'https://geodata.ucdavis.edu/gadm/gadm4.1/json/gadm41_BGR_1.json';

function normKey(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s\-_.'’]/g, '');
}

const OBLAST_TO_CODE = new Map([
  ['gradsofiya', '02'],
  ['sofiagrad', '02'],
  ['sofiacity', '02'],
  ['smolyan', '030'],
  ['plovdiv', '032/031'],
  ['pazardzhik', '034/035'],
  ['kardzhali', '036'],
  ['kurdzhali', '036'],
  ['haskovo', '038/037'],
  ['starazagora', '042/041'],
  ['sliven', '044/045'],
  ['yambol', '046/047'],
  ['varna', '052/051'],
  ['shumen', '054/053'],
  ['burgas', '056/055'],
  ['dobrich', '058/057'],
  ['targovishte', '060'],
  ['turgovishte', '060'],
  ['velikotarnovo', '062/061'],
  ['velikoturnovo', '062/061'],
  ['pleven', '064/065'],
  ['gabrovo', '066/067'],
  ['lovech', '068/069'],
  ['sofia', '072/071'],
  ['sofiya', '072/071'],
  ['blagoevgrad', '073/074'],
  ['pernik', '076/077'],
  ['kyustendil', '078/070'],
  ['ruse', '082/081'],
  ['rousse', '082/081'],
  ['razgrad', '084'],
  ['silistra', '086'],
  ['vratsa', '092/091'],
  ['vidin', '094/093'],
  ['montana', '096/095'],
]);

const EXPECTED_CODES = [
  '02',
  '030', '032/031', '034/035', '036', '038/037',
  '042/041', '044/045', '046/047',
  '052/051', '054/053', '056/055', '058/057',
  '060', '062/061', '064/065', '066/067', '068/069',
  '072/071', '073/074', '076/077', '078/070',
  '082/081', '084', '086',
  '092/091', '094/093', '096/095',
];

async function loadBgrGeo() {
  try {
    return JSON.parse(await fs.readFile(BGR1_CACHE, 'utf8'));
  } catch {
    console.log(`Fetching ${BGR1_URL}...`);
    const res = await fetch(BGR1_URL, {
      headers: {
        'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} fetching ${BGR1_URL}`);
    const text = await res.text();
    await fs.writeFile(BGR1_CACHE, text);
    return JSON.parse(text);
  }
}

function simplifyMulti(multiCoords) {
  const out = [];
  for (const poly of multiCoords) {
    const rings = [];
    for (let r = 0; r < poly.length; r++) {
      const ring = poly[r];
      if (!Array.isArray(ring) || ring.length < 4) continue;
      if (ring.length > 250) {
        const s = simplifyClosedRing(ring, 0.002);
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

function buildFeature(code, rawFeatures) {
  const merged = [];
  for (const rf of rawFeatures) {
    if (!rf?.geometry) continue;
    merged.push(...normalizeMultiPolygon(rf.geometry));
  }
  const coords = simplifyMulti(merged);
  const bbox = computeBbox(coords);
  const { label, labelRadius } = findLabelPoint(coords);
  const primaryDigits = code.split('/')[0];
  return {
    key: `bg-${primaryDigits}`,
    code,
    codeDigits: primaryDigits,
    prefix: primaryDigits.slice(0, 2),
    inset: null,
    bbox,
    label,
    labelRadius,
    geometry: {
      type: 'MultiPolygon',
      coordinates: coords,
    },
  };
}

async function main() {
  const bgr = await loadBgrGeo();
  const byCode = new Map();
  const unmapped = [];

  for (const f of bgr.features || []) {
    const name1 = f.properties?.NAME_1;
    const key = normKey(name1);
    const code = OBLAST_TO_CODE.get(key);
    if (!code) {
      unmapped.push(name1);
      continue;
    }
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(f);
  }

  if (unmapped.length > 0) {
    throw new Error(`Unmapped Bulgarian oblasts: ${unmapped.join(', ')}`);
  }

  for (const code of EXPECTED_CODES) {
    if (!byCode.has(code) || !byCode.get(code).length) {
      throw new Error(`Missing source polygons for Bulgaria code ${code}`);
    }
  }
  if (byCode.size !== 28) {
    throw new Error(`Expected 28 Bulgarian oblasts, got ${byCode.size}`);
  }

  const features = [...byCode.entries()]
    .map(([code, list]) => buildFeature(code, list))
    .sort((a, b) => a.codeDigits.localeCompare(b.codeDigits, undefined, { numeric: true }));

  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const feat of features) {
    minLon = Math.min(minLon, feat.bbox[0]);
    minLat = Math.min(minLat, feat.bbox[1]);
    maxLon = Math.max(maxLon, feat.bbox[2]);
    maxLat = Math.max(maxLat, feat.bbox[3]);
  }
  const mainBbox = [round4(minLon), round4(minLat), round4(maxLon), round4(maxLat)];

  const slug = 'bg';
  const sourceUrl = 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Bulgaria';
  const out = {
    slug,
    sourceUrl,
    title: 'Bulgaria phone codes',
    prefixLen: 2,
    availablePrefixLens: [2],
    antimeridianShifted: false,
    bbox: mainBbox,
    mainBbox,
    features,
  };

  const outPath = path.resolve(process.cwd(), 'data', 'bg.json');
  await fs.writeFile(outPath, JSON.stringify(out));
  const bytes = (await fs.stat(outPath)).size;

  const catalogPath = path.resolve(process.cwd(), 'data', 'countries.json');
  const existing = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
  const prev = existing.find((c) => c.slug === slug) || {};
  const entry = {
    ...prev,
    slug,
    country: 'Bulgaria',
    name: 'Bulgaria — Phone Codes',
    shortName: 'Bulgaria',
    file: 'data/bg.json',
    featureCount: features.length,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    sourceUrl,
    flag: '🇧🇬',
    callingCode: '+359',
    evTier: 2,
    svRating: 'Medium',
    ignoreNote: '087, 088, 089, 098, 099 (mobile), 0700/0800',
    signNote:
      'Signs show 02 Sofia, 032 Plovdiv, 052 Varna, 056 Burgas — mobiles start 087/088/089.',
    findability: 0.4,
  };

  const filtered = existing.filter((c) => c.slug !== slug);
  filtered.push(entry);
  const spain = filtered.find((c) => c.slug === 'es-3digit');
  const rest = filtered
    .filter((c) => c.slug !== 'es-3digit')
    .sort((a, b) => a.country.localeCompare(b.country));
  const ordered = spain ? [spain, ...rest] : rest;

  await fs.writeFile(catalogPath, JSON.stringify(ordered, null, 2) + '\n');
  console.log(`Wrote ${features.length} features (${(bytes / 1024).toFixed(1)} KB) to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
