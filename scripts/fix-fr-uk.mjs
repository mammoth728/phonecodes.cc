#!/usr/bin/env node
/**
 * 1) Updates France (data/fr.json) area code display labels to include the real
 *    01–05 French geographic trunk prefix (e.g. "02 31", "03 20", "04 91", "05 56/57")
 *    while preserving codeDigits ("01", "20".."99") and existing grouping/colors.
 * 2) Replaces United Kingdom (data/gb.json) shattered 225-shard worldOutline with
 *    a clean unified ADM0 UK coastline silhouette (Great Britain + Northern Ireland + islands).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { ringBBox, ringSignedArea2 } from './build-world-index.mjs';

const UK_ADM0_URL =
  'https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/GBR/ADM0/geoBoundaries-GBR-ADM0_simplified.geojson';
const UK_CACHE_PATH = '/tmp/lpc-uk-cache/gbr_adm0.geojson';

const FR_ZONE_BY_OLD_CODE = {
  '01XX': '01',
  // 03 Northeast
  '20': '03',
  '21': '03',
  '22': '03',
  '23': '03',
  '24': '03',
  '25': '03',
  '26': '03',
  '27': '03',
  '28': '03',
  '29': '03',
  '44': '03',
  '80': '03',
  '81': '03',
  '82': '03',
  '83': '03',
  '84': '03',
  '85': '03',
  '86': '03',
  '87': '03',
  '88': '03',
  '89': '03',
  // 02 Northwest
  '31': '02',
  '32': '02',
  '33': '02',
  '35': '02',
  '37': '02',
  '38': '02',
  '40': '02',
  '41': '02',
  '43': '02',
  '47': '02',
  '48': '02',
  '51': '02',
  '54': '02',
  '96': '02',
  '97': '02',
  '98': '02',
  '99': '02',
  // 04 Southeast
  '42': '04',
  '50': '04',
  '66': '04',
  '67': '04',
  '68': '04',
  '70': '04',
  '71': '04',
  '73': '04',
  '74': '04',
  '75': '04',
  '76': '04',
  '77': '04',
  '78': '04',
  '79': '04',
  '90': '04',
  '91': '04',
  '92': '04',
  '93': '04',
  '94': '04',
  '95': '04',
  // 05 Southwest
  '45': '05',
  '46': '05',
  '49': '05',
  '53': '05',
  '55': '05',
  '56/57': '05',
  '58': '05',
  '59': '05',
  '61': '05',
  '62': '05',
  '63': '05',
  '65': '05',
};

async function updateFrance() {
  const frPath = path.resolve(process.cwd(), 'data', 'fr.json');
  const fr = JSON.parse(await fs.readFile(frPath, 'utf8'));
  const unmapped = [];

  for (const feat of fr.features) {
    // Handle idempotency if already formatted as "02 31" or "01 XX"
    if (/^0[1-5]\s+/.test(feat.code)) continue;
    const prefix = FR_ZONE_BY_OLD_CODE[feat.code];
    if (!prefix) {
      unmapped.push(feat.code);
      continue;
    }
    feat.code = feat.code === '01XX' ? '01 XX' : `${prefix} ${feat.code}`;
  }

  if (unmapped.length > 0) {
    throw new Error(`Unmapped France codes: ${unmapped.join(', ')}`);
  }

  await fs.writeFile(frPath, JSON.stringify(fr));
  console.log(`Updated France (${fr.features.length} features) with 01–05 prefixes.`);
}

async function fetchUkGeoJson() {
  await fs.mkdir(path.dirname(UK_CACHE_PATH), { recursive: true });
  try {
    await fs.stat(UK_CACHE_PATH);
    return JSON.parse(await fs.readFile(UK_CACHE_PATH, 'utf8'));
  } catch {
    // fetch needed
  }
  const res = await fetch(UK_ADM0_URL, { headers: { 'user-agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${UK_ADM0_URL}`);
  const txt = await res.text();
  await fs.writeFile(UK_CACHE_PATH, txt, 'utf8');
  return JSON.parse(txt);
}

async function updateUkWorldOutline() {
  const ukGeo = await fetchUkGeoJson();
  const outerRings = [];

  for (const feat of ukGeo.features || []) {
    const g = feat.geometry;
    if (!g) continue;
    const multi = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    for (const poly of multi) {
      if (!poly || !poly[0] || poly[0].length < 4) continue;
      const ring = poly[0].map(([x, y]) => [
        Math.round(x * 1000) / 1000,
        Math.round(y * 1000) / 1000,
      ]);
      // Ensure closed
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) {
        ring.push([first[0], first[1]]);
      }
      const area = Math.abs(ringSignedArea2(ring)) / 2;
      const [x0, y0, x1, y1] = ringBBox(ring);
      const diag = Math.hypot(x1 - x0, y1 - y0);
      // Keep UK mainland, Northern Ireland, and major island groups; drop tiny offshore specks
      if (area >= 0.004 || diag >= 0.14) {
        outerRings.push(ring);
      }
    }
  }

  const gbPath = path.resolve(process.cwd(), 'data', 'gb.json');
  const gb = JSON.parse(await fs.readFile(gbPath, 'utf8'));
  const prevCount = gb.worldOutline?.length || 0;
  gb.worldOutline = outerRings;
  await fs.writeFile(gbPath, JSON.stringify(gb));
  console.log(`Updated UK worldOutline: ${prevCount} shards -> ${outerRings.length} clean island/mainland rings.`);
}

async function main() {
  await updateFrance();
  await updateUkWorldOutline();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
