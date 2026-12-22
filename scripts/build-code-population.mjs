/**
 * Offline: how many people live in each area code?
 *
 * Reads the cached GeoNames cities15000 dump (the same one build-place-names.mjs uses)
 * and assigns every city to the SMALLEST polygon that contains it (so Posadas lands in
 * 376, not in the wider 375 region polygon that overlaps it). Cities that fall just outside
 * the simplified coastlines snap to the nearest code label within SNAP_KM.
 *
 * Output: data/code-population.json  { countries: { <slug>: { total, assigned, byKey } } }
 * compute-code-ev.mjs reads that file, so EV stays reproducible without the /tmp cache.
 *
 * Run: node scripts/build-code-population.mjs
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pointInMultiPolygon } from '../lib/map-core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const CITIES_PATH = '/tmp/lpc-place-cache/cities15000.txt';
const OUT_PATH = path.join(root, 'data', 'code-population.json');
const SNAP_KM = 45;
const SNAP_KM_BY_SLUG = { gb: 110 }; // gb.json only tiles 17 big-city areas, so far-flung towns snap to the nearest city code
const PPLX_DEDUPE_KM = 15;
const DEG = Math.PI / 180;

// A few datasets also cover territories that GeoNames files under their own ISO code.
const EXTRA_ISO = {
  us: ['PR', 'GU', 'VI', 'AS', 'MP'],
};

function haversineKm(lon1, lat1, lon2, lat2) {
  const dLat = (lat2 - lat1) * DEG;
  const dLon = (((lon2 - lon1 + 540) % 360) - 180) * DEG;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function parseCities(txt) {
  const byIso = new Map();
  for (const line of txt.split('\n')) {
    if (!line) continue;
    const cols = line.split('\t');
    if (cols.length < 15) continue;
    const lat = Number(cols[4]);
    const lon = Number(cols[5]);
    const iso = (cols[8] || '').trim().toUpperCase();
    const pop = Number(cols[14]) || 0;
    const fcode = (cols[7] || '').trim();
    if (!iso || !Number.isFinite(lat) || !Number.isFinite(lon) || pop <= 0) continue;
    if (!byIso.has(iso)) byIso.set(iso, []);
    byIso.get(iso).push({ lat, lon, pop, name: cols[2], fcode });
  }
  return byIso;
}

/**
 * GeoNames lists some cities twice: as one aggregate and again as wards/boroughs (PPLX sections).
 * Drop a ward when a bigger non-ward city sits within PPLX_DEDUPE_KM, and drop the aggregate
 * "New York City" because its five boroughs are listed separately (and live in different area codes).
 */
function dedupeCities(cities, slug) {
  const solid = cities.filter((c) => c.fcode !== 'PPLX');
  const out = [];
  for (const c of cities) {
    if (slug === 'us' && c.name === 'New York City') continue;
    if (c.fcode === 'PPLX') {
      const nearBigger = solid.some(
        (s) => s.pop >= c.pop && haversineKm(c.lon, c.lat, s.lon, s.lat) <= PPLX_DEDUPE_KM
      );
      if (nearBigger) continue;
    }
    out.push(c);
  }
  return out;
}

function asMultiCoords(geometry) {
  if (!geometry?.coordinates) return null;
  return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
}

function bboxContains(bbox, lon, lat) {
  if (!bbox) return true;
  const [minLon, minLat, maxLon, maxLat] = bbox;
  if (lat < minLat || lat > maxLat) return false;
  if (lon >= minLon && lon <= maxLon) return true;
  // Some datasets extend past +-180 (e.g. Alaska, Chukotka, Fiji-style wrap)
  if (maxLon > 180 && lon + 360 >= minLon && lon + 360 <= maxLon) return true;
  if (minLon < -180 && lon - 360 >= minLon && lon - 360 <= maxLon) return true;
  return false;
}

function shiftedLon(lon, bbox) {
  if (!bbox) return lon;
  const [minLon, , maxLon] = bbox;
  if (lon >= minLon && lon <= maxLon) return lon;
  if (maxLon > 180 && lon + 360 >= minLon && lon + 360 <= maxLon) return lon + 360;
  if (minLon < -180 && lon - 360 >= minLon && lon - 360 <= maxLon) return lon - 360;
  return lon;
}

async function main() {
  const txt = await fs.readFile(CITIES_PATH, 'utf8');
  const citiesByIso = parseCities(txt);
  const countries = JSON.parse(await fs.readFile(path.join(root, 'data/countries.json'), 'utf8'));

  const out = {
    source: 'GeoNames cities15000 (CC BY 4.0), assigned to the smallest containing code polygon',
    snapKm: SNAP_KM,
    countries: {},
  };

  const rows = [];
  for (const entry of countries) {
    const quiz = JSON.parse(await fs.readFile(path.join(root, entry.file), 'utf8'));
    const iso = entry.slug.split('-')[0].toUpperCase();
    const rawCities = [
      ...(citiesByIso.get(iso) || []),
      ...(EXTRA_ISO[entry.slug.split('-')[0]] || []).flatMap((x) => citiesByIso.get(x) || []),
    ];
    const cities = dedupeCities(rawCities, entry.slug);
    const snapKm = SNAP_KM_BY_SLUG[entry.slug] ?? SNAP_KM;

    const feats = quiz.features
      .filter((f) => !f.inset && Array.isArray(f.label))
      .map((f) => ({
        key: f.key,
        code: f.code,
        bbox: f.bbox,
        label: f.label,
        area: f.areaKm2 ?? Infinity,
        coords: asMultiCoords(f.geometry),
      }));

    const byKey = {};
    for (const f of quiz.features) byKey[f.key] = 0;
    let assigned = 0;
    let totalPop = 0;
    let assignedPop = 0;

    for (const city of cities) {
      totalPop += city.pop;
      let best = null;
      for (const f of feats) {
        if (!f.coords || !bboxContains(f.bbox, city.lon, city.lat)) continue;
        if (!pointInMultiPolygon(shiftedLon(city.lon, f.bbox), city.lat, f.coords)) continue;
        if (!best || f.area < best.area) best = f;
      }
      if (!best) {
        let nearest = null;
        let nearestKm = Infinity;
        for (const f of feats) {
          const d = haversineKm(city.lon, city.lat, f.label[0], f.label[1]);
          if (d < nearestKm) {
            nearestKm = d;
            nearest = f;
          }
        }
        if (nearest && nearestKm <= snapKm) best = nearest;
      }
      if (best) {
        byKey[best.key] += city.pop;
        assigned += 1;
        assignedPop += city.pop;
      }
    }

    out.countries[entry.slug] = {
      cities: cities.length,
      assignedCities: assigned,
      totalPop,
      assignedPop,
      byKey,
    };
    rows.push(
      `${entry.slug}: ${assigned}/${cities.length} cities, ${(assignedPop / 1e6).toFixed(1)}M of ${(totalPop / 1e6).toFixed(1)}M pop`
    );
  }

  await fs.writeFile(OUT_PATH, JSON.stringify(out));
  console.log(rows.join('\n'));
  console.log(`\nWrote ${OUT_PATH} (${((await fs.stat(OUT_PATH)).size / 1024).toFixed(0)} KB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
