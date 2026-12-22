/**
 * Offline: bin real Street View / moving-map coordinates into each area code's
 * smallest containing polygon (exact Pass 1 match, zero cross-border leakage),
 * and attach Vali R2 raw Street View pool metadata (file count & compressed bytes).
 *
 * Sources cached in /tmp/lpc-sv-cache/ (fetched only if missing):
 *   - likeacw.json: Vali-generated ACW-distribution SV pool (99,907 locs)
 *   - aaw-5000.geojson: GeoGuess/GeoGuess-Maps AAW-5000 (4,955 locs)
 *   - vali-r2-meta.json: Vali R2 list-countries/<ISO> file counts & byte sizes
 *
 * Output: data/code-sv-exposure.json  { countries: { <slug>: { iso, assignedLocs, svPoolFiles, svPoolBytes, byKey } } }
 * Run: node scripts/build-sv-exposure.mjs
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pointInMultiPolygon } from '../lib/map-core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const CACHE_DIR = '/tmp/lpc-sv-cache';
const LIKEACW_URL =
  'https://gist.githubusercontent.com/Lonanche/ee248228aaeb95e005271346fa3c3d22/raw/likeacw.json';
const AAW5000_URL =
  'https://raw.githubusercontent.com/GeoGuess/GeoGuess-Maps/main/public/geojson/maps/aaw-5000.geojson';
const OUT_PATH = path.join(root, 'data', 'code-sv-exposure.json');

function asMultiCoords(geometry) {
  if (!geometry?.coordinates) return null;
  return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
}

function bboxContains(bbox, lon, lat) {
  if (!bbox) return true;
  const [minLon, minLat, maxLon, maxLat] = bbox;
  if (lat < minLat || lat > maxLat) return false;
  if (lon >= minLon && lon <= maxLon) return true;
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

async function readOrFetchJson(filename, url) {
  const filePath = path.join(CACHE_DIR, filename);
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    if (!url) throw new Error(`Missing cached file ${filePath}`);
    await fs.mkdir(CACHE_DIR, { recursive: true });
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
    const text = await res.text();
    await fs.writeFile(filePath, text);
    return JSON.parse(text);
  }
}

async function loadValiMeta(isos) {
  const filePath = path.join(CACHE_DIR, 'vali-r2-meta.json');
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    const meta = {};
    for (let i = 0; i < isos.length; i += 8) {
      const batch = isos.slice(i, i + 8);
      await Promise.all(
        batch.map(async (iso) => {
          try {
            const res = await fetch(`https://vali-download.slashp.workers.dev/list-countries/${iso}`);
            if (!res.ok) {
              meta[iso] = { files: 0, bytes: 0, status: res.status };
              return;
            }
            const data = await res.json();
            meta[iso] = {
              files: data.length,
              bytes: data.reduce((s, x) => s + (x.size || 0), 0),
            };
          } catch (err) {
            meta[iso] = { files: 0, bytes: 0, error: String(err) };
          }
        })
      );
    }
    await fs.mkdir(CACHE_DIR, { recursive: true });
    await fs.writeFile(filePath, JSON.stringify(meta, null, 2));
    return meta;
  }
}

async function main() {
  const countries = JSON.parse(await fs.readFile(path.join(root, 'data/countries.json'), 'utf8'));
  const isos = [...new Set(countries.map((c) => c.slug.split('-')[0].toUpperCase()))].sort();

  const [likeacw, aaw5000, valiMeta] = await Promise.all([
    readOrFetchJson('likeacw.json', LIKEACW_URL),
    readOrFetchJson('aaw-5000.geojson', AAW5000_URL),
    loadValiMeta(isos),
  ]);

  const points = [];
  for (const p of likeacw) {
    if (Number.isFinite(p?.lng) && Number.isFinite(p?.lat)) {
      points.push({ lon: p.lng, lat: p.lat, src: 'likeacw' });
    }
  }
  for (const f of aaw5000.features || []) {
    const coords = f?.geometry?.coordinates;
    if (Array.isArray(coords) && Number.isFinite(coords[0]) && Number.isFinite(coords[1])) {
      points.push({ lon: coords[0], lat: coords[1], src: 'aaw5000' });
    }
  }

  const countryData = [];
  for (const entry of countries) {
    const quiz = JSON.parse(await fs.readFile(path.join(root, entry.file), 'utf8'));
    const iso = entry.slug.split('-')[0].toUpperCase();
    const feats = quiz.features
      .filter((f) => !f.inset && Array.isArray(f.label))
      .map((f) => ({
        key: f.key,
        code: f.code,
        bbox: f.bbox,
        area: f.areaKm2 ?? Infinity,
        coords: asMultiCoords(f.geometry),
      }));

    let minLon = Infinity;
    let minLat = Infinity;
    let maxLon = -Infinity;
    let maxLat = -Infinity;
    for (const f of feats) {
      if (!f.bbox) continue;
      if (f.bbox[0] < minLon) minLon = f.bbox[0];
      if (f.bbox[1] < minLat) minLat = f.bbox[1];
      if (f.bbox[2] > maxLon) maxLon = f.bbox[2];
      if (f.bbox[3] > maxLat) maxLat = f.bbox[3];
    }

    const byKey = {};
    for (const f of quiz.features) byKey[f.key] = 0;

    countryData.push({
      slug: entry.slug,
      iso,
      bbox: Number.isFinite(minLon) ? [minLon, minLat, maxLon, maxLat] : null,
      feats,
      byKey,
      assignedLocs: 0,
    });
  }

  let assignedLocs = 0;
  const assignedBySource = { likeacw: 0, aaw5000: 0 };

  for (const pt of points) {
    let bestFeat = null;
    let bestCountry = null;

    for (const c of countryData) {
      if (!bboxContains(c.bbox, pt.lon, pt.lat)) continue;
      for (const f of c.feats) {
        if (!f.coords || !bboxContains(f.bbox, pt.lon, pt.lat)) continue;
        if (!pointInMultiPolygon(shiftedLon(pt.lon, f.bbox), pt.lat, f.coords)) continue;
        if (!bestFeat || f.area < bestFeat.area) {
          bestFeat = f;
          bestCountry = c;
        }
      }
    }

    if (bestCountry && bestFeat) {
      bestCountry.byKey[bestFeat.key] += 1;
      bestCountry.assignedLocs += 1;
      assignedLocs += 1;
      assignedBySource[pt.src] += 1;
    }
  }

  const outCountries = {};
  for (const c of countryData) {
    const meta = valiMeta[c.iso] || { files: 0, bytes: 0 };
    outCountries[c.slug] = {
      iso: c.iso,
      assignedLocs: c.assignedLocs,
      svPoolFiles: meta.files || 0,
      svPoolBytes: meta.bytes || 0,
      byKey: c.byKey,
    };
  }

  const out = {
    source:
      'Vali-generated ACW-distribution SV pool (likeacw.json, 99,907 locs) + AAW-5000 (4,955 locs), exact smallest containing code polygon; plus Vali R2 pool metadata',
    snapKm: 0,
    generatedAt: new Date().toISOString(),
    totals: {
      inputLocs: points.length,
      assignedLocs,
      bySource: assignedBySource,
    },
    countries: outCountries,
  };

  await fs.writeFile(OUT_PATH, JSON.stringify(out));
  console.log(`Wrote ${OUT_PATH} (${((await fs.stat(OUT_PATH)).size / 1024).toFixed(0)} KB)`);
  console.log('Totals:', out.totals);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
