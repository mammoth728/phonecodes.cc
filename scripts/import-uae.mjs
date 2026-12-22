#!/usr/bin/env node
/**
 * Synthesizes UAE (ae) 6 official landline area codes (02, 03, 04, 06, 07, 09)
 * using vertex-aligned GADM 4.1 polygons:
 *   - AE_1.json (Dubai, Sharjah/Ajman/UAQ, Ras Al Khaimah, Fujairah)
 *   - gadm41_ARE_2.json (splits Abu Dhabi Emirate into 02 Abu Dhabi & Al Dhafra vs 03 Al Ain)
 *
 * Run: node scripts/import-uae.mjs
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

const AE1_URL = 'https://emily.bz/geojson/subdivision/AE_1.json';
const AE2_URL = 'https://geodata.ucdavis.edu/gadm/gadm4.1/json/gadm41_ARE_2.json';

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: {
      'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText} fetching ${url}`);
  }
  return res.json();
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
  return {
    key: `ae-${code}`,
    code,
    codeDigits: code,
    prefix: code,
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
  console.log(`Fetching ${AE1_URL}...`);
  const ae1 = await fetchJson(AE1_URL);
  console.log(`Fetching ${AE2_URL}...`);
  const ae2 = await fetchJson(AE2_URL);

  const f1 = ae1.features || [];
  const f2 = ae2.features || [];

  const abuDhabiRest = f2.filter((f) => f.properties?.NAME_1 === 'AbuDhabi' && f.properties?.NAME_2 !== 'AlAin');
  const alAin = f2.filter((f) => f.properties?.NAME_1 === 'AbuDhabi' && f.properties?.NAME_2 === 'AlAin');
  const dubai = f1.filter((f) => f.properties?.NAME_1 === 'Dubai');
  const sharjahGroup = f1.filter((f) =>
    ['Sharjah', 'Ajman', 'Umm al-Qaywayn'].includes(f.properties?.NAME_1)
  );
  const rak = f1.filter((f) => f.properties?.NAME_1 === 'Ras Al-Khaimah');
  const fujairah = f1.filter((f) => f.properties?.NAME_1 === 'Fujairah');

  const groups = [
    ['02', abuDhabiRest],
    ['03', alAin],
    ['04', dubai],
    ['06', sharjahGroup],
    ['07', rak],
    ['09', fujairah],
  ];

  for (const [code, list] of groups) {
    if (!list.length) throw new Error(`Missing source polygons for UAE code ${code}`);
  }

  const features = groups
    .map(([code, list]) => buildFeature(code, list))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));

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

  const slug = 'ae';
  const sourceUrl = 'https://en.wikipedia.org/wiki/Telephone_numbers_in_the_United_Arab_Emirates';
  const out = {
    slug,
    sourceUrl,
    title: 'United Arab Emirates phone codes',
    prefixLen: 2,
    availablePrefixLens: [2],
    antimeridianShifted: false,
    bbox: mainBbox,
    mainBbox,
    features,
  };

  const outPath = path.resolve(process.cwd(), 'data', 'ae.json');
  await fs.writeFile(outPath, JSON.stringify(out));
  const bytes = (await fs.stat(outPath)).size;

  const catalogPath = path.resolve(process.cwd(), 'data', 'countries.json');
  const existing = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
  const entry = {
    slug,
    country: 'United Arab Emirates',
    name: 'United Arab Emirates — Phone Codes',
    shortName: 'UAE',
    file: 'data/ae.json',
    featureCount: features.length,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    sourceUrl,
    flag: '🇦🇪',
    callingCode: '+971',
    evTier: 2,
    svRating: 'High',
    ignoreNote:
      '05x (mobile), 800 (toll-free), 600 (shared-cost) — landlines are 02 (Abu Dhabi), 03 (Al Ain), 04 (Dubai), 06 (Sharjah/Ajman/UAQ), 07 (RAK), 09 (Fujairah)',
    starterRank: 99,
  };

  const filtered = existing.filter((c) => c.slug !== slug);
  filtered.push(entry);
  const spain = filtered.find((c) => c.slug === 'es-3digit');
  const rest = filtered
    .filter((c) => c.slug !== 'es-3digit')
    .sort((a, b) => a.country.localeCompare(b.country));
  const ordered = spain ? [spain, ...rest] : rest;

  await fs.writeFile(catalogPath, JSON.stringify(ordered, null, 2));
  console.log(`Wrote ${features.length} features (${(bytes / 1024).toFixed(1)} KB) to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
