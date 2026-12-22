#!/usr/bin/env node
/**
 * Synthesizes Lithuania (lt) 47 official geographic area codes using
 * vertex-aligned GADM 4.1 Level-2 polygons (48 municipalities -> 47 codes).
 *
 * Reads /tmp/gadm41_LTU_2.json if present, or downloads it from UC Davis GADM.
 * Run: node scripts/import-lithuania.mjs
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

const LTU2_CACHE = '/tmp/gadm41_LTU_2.json';
const LTU2_URL = 'https://geodata.ucdavis.edu/gadm/gadm4.1/json/gadm41_LTU_2.json';

function normKey(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\s\-_.'’]/g, '');
}

const MUNICIPALITY_TO_CODE = new Map([
  ['akmenes', '425'],
  ['alytaus', '315'],
  ['anyksciu', '381'],
  ['birstono', '319'],
  ['birzu', '450'],
  ['druskininku', '313'],
  ['ignalinos', '386'],
  ['jonavos', '349'],
  ['joniskio', '426'],
  ['jurbarko', '447'],
  ['kaisiadoriu', '346'],
  ['kauno', '37'],
  ['kelmes', '427'],
  ['klaipedos', '46'],
  ['kretingos', '445'],
  ['kupiskio', '459'],
  ['kedainiu', '347'],
  ['lazdiju', '318'],
  ['marijampoles', '343'],
  ['mazeikiu', '443'],
  ['moletu', '383'],
  ['neringos', '469'],
  ['pakruojo', '421'],
  ['palangos', '460'],
  ['panevezio', '45'],
  ['pasvalio', '451'],
  ['plunges', '448'],
  ['prienu', '319'],
  ['radviliskio', '422'],
  ['raseiniu', '428'],
  ['rokiskio', '458'],
  ['skuodo', '440'],
  ['taurages', '446'],
  ['telsiu', '444'],
  ['traku', '528'],
  ['ukmerges', '340'],
  ['utenos', '389'],
  ['varenos', '310'],
  ['vilkaviskio', '342'],
  ['vilniaus', '5'],
  ['zarasu', '385'],
  ['sakiu', '345'],
  ['salcininku', '380'],
  ['siauliu', '41'],
  ['silales', '449'],
  ['silutes', '441'],
  ['sirvintu', '382'],
  ['svencioniu', '387'],
]);

async function loadLtuGeo() {
  try {
    return JSON.parse(await fs.readFile(LTU2_CACHE, 'utf8'));
  } catch {
    console.log(`Fetching ${LTU2_URL}...`);
    const res = await fetch(LTU2_URL, {
      headers: {
        'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} fetching ${LTU2_URL}`);
    const text = await res.text();
    await fs.writeFile(LTU2_CACHE, text);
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
  return {
    key: `lt-${code}`,
    code,
    codeDigits: code,
    prefix: code[0],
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
  const ltu = await loadLtuGeo();
  const byCode = new Map();
  const unmapped = [];

  for (const f of ltu.features || []) {
    const name2 = f.properties?.NAME_2;
    const key = normKey(name2);
    const code = MUNICIPALITY_TO_CODE.get(key);
    if (!code) {
      unmapped.push(name2);
      continue;
    }
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(f);
  }

  if (unmapped.length > 0) {
    throw new Error(`Unmapped Lithuanian municipalities: ${unmapped.join(', ')}`);
  }

  const expectedCodes = new Set(MUNICIPALITY_TO_CODE.values());
  for (const code of expectedCodes) {
    if (!byCode.has(code) || !byCode.get(code).length) {
      throw new Error(`Missing source polygons for Lithuania code ${code}`);
    }
  }

  const features = [...byCode.entries()]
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

  const slug = 'lt';
  const sourceUrl = 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Lithuania';
  const out = {
    slug,
    sourceUrl,
    title: 'Lithuania phone codes',
    prefixLen: 1,
    availablePrefixLens: [1, 2],
    antimeridianShifted: false,
    bbox: mainBbox,
    mainBbox,
    features,
  };

  const outPath = path.resolve(process.cwd(), 'data', 'lt.json');
  await fs.writeFile(outPath, JSON.stringify(out));
  const bytes = (await fs.stat(outPath)).size;

  const catalogPath = path.resolve(process.cwd(), 'data', 'countries.json');
  const existing = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
  const entry = {
    slug,
    country: 'Lithuania',
    name: 'Lithuania — Phone Codes',
    shortName: 'Lithuania',
    file: 'data/lt.json',
    featureCount: features.length,
    defaultPrefixLen: 1,
    availablePrefixLens: [1, 2],
    sourceUrl,
    flag: '🇱🇹',
    callingCode: '+370',
    evTier: 2,
    svRating: 'High',
    ignoreNote:
      '6xx (mobile), 800 (toll-free) — landlines are 5 (Vilnius), 37 (Kaunas), 46 (Klaipėda), 3xx (S/E), 4xx (N/W)',
    signNote:
      'Signs show +370 or domestic leading 0 (or older 8): 0 5 123 4567 = Vilnius, 0 37 = Kaunas, 0 46 = Klaipėda.',
    starterRank: 99,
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
