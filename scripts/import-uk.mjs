#!/usr/bin/env node
/**
 * Builds the United Kingdom (`gb`, +44) Major Phone Codes dataset (17 short 02x / 011x / 01x1 codes)
 * plus a stitched full-UK silhouette (`worldOutline`) for the interactive world map.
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
import {
  ringBBox,
  ringSignedArea2,
  simplifyClosedRing,
  stitchOuterRings,
} from './build-world-index.mjs';

const GIST_GEOJSON_URL =
  'https://gist.github.com/Nieklas/e95af08704e15ea0bf5fcab03fca43f8/raw/6cf16b2ec873304c281910ae654c722904a50b45/uk_area_codes_updated.geojson';

const MAJOR_CODES = [
  // 02x — major 3-digit metro / region prefixes
  { code: '020', placeName: 'London', customGroup: '02x', customGroupOrder: 0 },
  { code: '023', placeName: 'Southampton & Portsmouth', customGroup: '02x', customGroupOrder: 0 },
  { code: '024', placeName: 'Coventry', customGroup: '02x', customGroupOrder: 0 },
  { code: '028', placeName: 'Northern Ireland', customGroup: '02x', customGroupOrder: 0 },
  { code: '029', placeName: 'Cardiff', customGroup: '02x', customGroupOrder: 0 },

  // 011x — 4-digit 011x cities
  { code: '0113', placeName: 'Leeds', customGroup: '011x', customGroupOrder: 1 },
  { code: '0114', placeName: 'Sheffield', customGroup: '011x', customGroupOrder: 1 },
  { code: '0115', placeName: 'Nottingham', customGroup: '011x', customGroupOrder: 1 },
  { code: '0116', placeName: 'Leicester', customGroup: '011x', customGroupOrder: 1 },
  { code: '0117', placeName: 'Bristol', customGroup: '011x', customGroupOrder: 1 },
  { code: '0118', placeName: 'Reading', customGroup: '011x', customGroupOrder: 1 },

  // 01x1 — 4-digit 01x1 cities
  { code: '0121', placeName: 'Birmingham', customGroup: '01x1', customGroupOrder: 2 },
  { code: '0131', placeName: 'Edinburgh', customGroup: '01x1', customGroupOrder: 2 },
  { code: '0141', placeName: 'Glasgow', customGroup: '01x1', customGroupOrder: 2 },
  { code: '0151', placeName: 'Liverpool', customGroup: '01x1', customGroupOrder: 2 },
  { code: '0161', placeName: 'Manchester', customGroup: '01x1', customGroupOrder: 2 },
  { code: '0191', placeName: 'Newcastle / Tyneside', customGroup: '01x1', customGroupOrder: 2 },
];

function stitchMultiPolygonExterior(multiPoly) {
  const exteriorRings = [];
  for (const poly of multiPoly) {
    if (poly && poly[0] && poly[0].length >= 4) {
      exteriorRings.push(poly[0]);
    }
  }
  if (exteriorRings.length <= 1) return multiPoly;

  const inputArea = exteriorRings.reduce((acc, r) => acc + Math.abs(ringSignedArea2(r)), 0);
  const stitched = stitchOuterRings(exteriorRings);
  if (stitched && stitched.length > 0) {
    const stitchedArea = stitched.reduce((acc, r) => acc + Math.abs(ringSignedArea2(r)), 0);
    if (inputArea > 0 && stitchedArea >= inputArea * 0.75) {
      return stitched.map((ring) => [ring]);
    }
  }
  return multiPoly;
}

function buildWorldOutlineRings(rawFeatures) {
  const allExterior = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const rf of rawFeatures) {
    if (!rf?.geometry) continue;
    for (const poly of normalizeMultiPolygon(rf.geometry)) {
      const ring = poly?.[0];
      if (!ring || ring.length < 4) continue;
      allExterior.push(ring);
      const [bx0, by0, bx1, by1] = ringBBox(ring);
      if (bx0 < minX) minX = bx0;
      if (by0 < minY) minY = by0;
      if (bx1 > maxX) maxX = bx1;
      if (by1 > maxY) maxY = by1;
    }
  }

  const span = Math.max(maxX - minX, maxY - minY);
  const minDiag = Math.max(0.08, span * 0.008);
  const filtered = allExterior.filter((ring) => {
    const [bx0, by0, bx1, by1] = ringBBox(ring);
    return Math.hypot(bx1 - bx0, by1 - by0) >= minDiag;
  });

  const inputArea = filtered.reduce((acc, r) => acc + Math.abs(ringSignedArea2(r)), 0);
  const stitched = stitchOuterRings(filtered);
  let outerRings = filtered;
  if (stitched && stitched.length > 0) {
    const stitchedArea = stitched.reduce((acc, r) => acc + Math.abs(ringSignedArea2(r)), 0);
    if (inputArea > 0 && stitchedArea >= inputArea * 0.75) {
      outerRings = stitched;
    }
  }

  const simplified = [];
  for (const ring of outerRings) {
    const s = simplifyClosedRing(ring, 0.04);
    if (s) simplified.push(s);
  }
  return simplified;
}

async function main() {
  const res = await fetch(GIST_GEOJSON_URL, {
    headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${GIST_GEOJSON_URL}`);
  }
  const gj = await res.json();
  const rawFeatures = gj?.features;
  if (!Array.isArray(rawFeatures) || rawFeatures.length === 0) {
    throw new Error('No features returned in UK GeoJSON');
  }

  const features = [];
  for (const spec of MAJOR_CODES) {
    const matching = rawFeatures.filter((rf) => {
      const areaCode = String(rf.properties?.area_code || '').trim();
      if (spec.code === '028') return areaCode.startsWith('028');
      return areaCode === spec.code;
    });
    if (matching.length === 0) {
      throw new Error(`No GeoJSON polygons found for ${spec.code} (${spec.placeName})`);
    }

    const rawMulti = [];
    for (const rf of matching) {
      if (rf.geometry) rawMulti.push(...normalizeMultiPolygon(rf.geometry));
    }
    const mergedMulti = stitchMultiPolygonExterior(rawMulti);
    const coords = roundCoords(mergedMulti, false);
    const bbox = computeBbox(coords);
    const { label, labelRadius } = findLabelPoint(coords);

    features.push({
      key: `gb-${spec.code}`,
      code: spec.code,
      codeDigits: spec.code,
      placeName: spec.placeName,
      customGroup: spec.customGroup,
      customGroupOrder: spec.customGroupOrder,
      prefix: spec.customGroup,
      inset: null,
      bbox,
      label,
      labelRadius,
      geometry: { type: 'MultiPolygon', coordinates: coords },
    });
  }

  features.sort((a, b) => {
    if (a.customGroupOrder !== b.customGroupOrder) {
      return a.customGroupOrder - b.customGroupOrder;
    }
    return a.codeDigits.localeCompare(b.codeDigits);
  });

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
  const worldOutline = buildWorldOutlineRings(rawFeatures);

  const out = {
    slug: 'gb',
    sourceUrl: 'https://helloquiz.app/quiz/KKDmeG5VfMrA',
    title: 'United Kingdom — Major Phone Codes',
    prefixLen: 'custom',
    availablePrefixLens: ['custom'],
    noZoneView: true,
    antimeridianShifted: false,
    worldCenter: [-2.4, 54.0],
    worldOutline,
    bbox: mainBbox,
    mainBbox,
    features,
  };

  const outPath = path.resolve(process.cwd(), 'data', 'gb.json');
  await fs.writeFile(outPath, JSON.stringify(out));

  const countriesPath = path.resolve(process.cwd(), 'data', 'countries.json');
  const countries = JSON.parse(await fs.readFile(countriesPath, 'utf8'));
  const entry = {
    slug: 'gb',
    country: 'United Kingdom',
    name: 'United Kingdom — Major Phone Codes',
    shortName: 'UK (Major)',
    file: 'data/gb.json',
    featureCount: features.length,
    defaultPrefixLen: 'custom',
    availablePrefixLens: ['custom'],
    noZoneView: true,
    sourceUrl: 'https://helloquiz.app/quiz/KKDmeG5VfMrA',
    flag: '🇬🇧',
    callingCode: '+44',
    evTier: 2,
    svRating: 'Very High',
    ignoreNote:
      '07xxx (mobile), 0800/03xx (non-geo) — 5-digit 01xxx town codes follow rotary-dial letters (2=ABC..9=WXY, e.g. 01223 CA3 Cambridge, 01865 OX5 Oxford); learn these 17 short 02x / 011x / 01x1 codes first!',
    starterRank: 99,
  };

  const existingIdx = countries.findIndex((c) => c.slug === 'gb');
  if (existingIdx >= 0) {
    countries[existingIdx] = entry;
  } else {
    countries.push(entry);
  }
  await fs.writeFile(countriesPath, JSON.stringify(countries, null, 2));

  console.log(
    `Imported gb: ${features.length} major codes, 028 polys=${features.find((f) => f.code === '028').geometry.coordinates.length}, worldOutline rings=${worldOutline.length}`
  );
  console.log(`Catalog total: ${countries.length} countries`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
