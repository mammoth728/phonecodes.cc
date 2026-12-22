#!/usr/bin/env node
/**
 * Offline builder for World Geography & Placenames Millionaire.
 *
 * Inputs:
 *   - data/calling-codes-world.json       (107 Official SV + China countries)
 *   - data/comp-map-weights.json          (worldCountries blended ACW+AMW+AIW weights)
 *   - data/geo-feature-overrides.json     (curated rivers, mountains, lakes, straits, homonyms, islands)
 *   - /tmp/lpc-place-cache/cities15000.txt & cities5000.txt & admin1CodesASCII.txt (GeoNames CC BY 4.0)
 *   - /tmp/ne_50m_*.geojson               (Natural Earth 50m Public Domain CC0)
 *
 * Output:
 *   - data/geo-millionaire-data.json
 *
 * Run: node scripts/build-geo-millionaire-data.mjs
 */

import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const CACHE_DIR = '/tmp/lpc-place-cache';
const CITIES15_PATH = path.join(CACHE_DIR, 'cities15000.txt');
const CITIES5_PATH = path.join(CACHE_DIR, 'cities5000.txt');
const ADMIN1_PATH = path.join(CACHE_DIR, 'admin1CodesASCII.txt');

async function ensureGeoNamesCache() {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  try {
    await fs.stat(ADMIN1_PATH);
  } catch {
    console.log('Fetching GeoNames admin1CodesASCII.txt...');
    const res = await fetch('https://download.geonames.org/export/dump/admin1CodesASCII.txt');
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching admin1CodesASCII.txt`);
    await fs.writeFile(ADMIN1_PATH, Buffer.from(await res.arrayBuffer()));
  }
  for (const [txtPath, zipName] of [[CITIES15_PATH, 'cities15000.zip'], [CITIES5_PATH, 'cities5000.zip']]) {
    try {
      await fs.stat(txtPath);
    } catch {
      console.log(`Fetching GeoNames ${zipName}...`);
      const zipPath = path.join(CACHE_DIR, zipName);
      const res = await fetch(`https://download.geonames.org/export/dump/${zipName}`);
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${zipName}`);
      await fs.writeFile(zipPath, Buffer.from(await res.arrayBuffer()));
      execFileSync('unzip', ['-o', '-q', zipPath, '-d', CACHE_DIR]);
    }
  }
}

const NE_BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson';
const NE_FILES = {
  rivers: { cache: '/tmp/ne_50m_rivers_lake_centerlines.geojson', url: `${NE_BASE}/ne_50m_rivers_lake_centerlines.geojson` },
  lakes: { cache: '/tmp/ne_50m_lakes.geojson', url: `${NE_BASE}/ne_50m_lakes.geojson` },
  regions: { cache: '/tmp/ne_50m_geography_regions_polys.geojson', url: `${NE_BASE}/ne_50m_geography_regions_polys.geojson` },
  coastline: { cache: '/tmp/ne_50m_coastline.geojson', url: `${NE_BASE}/ne_50m_coastline.geojson` },
  countries: { cache: '/tmp/ne_50m_admin_0_countries.geojson', url: `${NE_BASE}/ne_50m_admin_0_countries.geojson` },
};

const OUT_PATH = path.join(root, 'data', 'geo-millionaire-data.json');

const DEG = Math.PI / 180;
const EARTH_R = 6371;

// Giant-population countries require higher population for non-PPLA cities to appear on maps at z5-z7
const GIANT_POP_ISOS = new Set(['CN', 'IN', 'ID', 'BR', 'US', 'MX', 'JP', 'PH', 'NG', 'BD']);

// Household-recognition national capitals (boosts Q1-Q4 general knowledge tier)
const ICONIC_CAPITALS = new Set([
  'Tokyo', 'Paris', 'London', 'Rome', 'Madrid', 'Berlin', 'Beijing', 'Moscow', 'Washington',
  'Ottawa', 'Brasília', 'Buenos Aires', 'Mexico City', 'Cairo', 'Athens', 'Vienna', 'Amsterdam',
  'Brussels', 'Lisbon', 'Dublin', 'Stockholm', 'Oslo', 'Copenhagen', 'Helsinki', 'Reykjavik',
  'Prague', 'Warsaw', 'Budapest', 'Bangkok', 'Seoul', 'Jakarta', 'Manila', 'New Delhi', 'Hanoi',
  'Singapore', 'Canberra', 'Wellington', 'Nairobi', 'Bogotá', 'Lima', 'Santiago', 'Ankara',
  'Kyiv', 'Bucharest', 'Bern', 'Kathmandu', 'Kuala Lumpur', 'Taipei', 'Jerusalem',
  'Pretoria', 'Cape Town', 'Riyadh', 'Abu Dhabi', 'Doha', 'Ulaanbaatar', 'Tbilisi',
  'Monaco', 'Luxembourg', 'Valletta', 'Andorra la Vella', 'San Marino', 'Gibraltar', 'Nuuk', 'Tórshavn',
]);

// Extra household non-capital world cities (boosts Q1-Q5 general knowledge tier)
const ICONIC_CITIES = new Set([
  'New York City', 'Los Angeles', 'Chicago', 'Miami', 'San Francisco', 'Las Vegas', 'Seattle', 'Boston', 'Houston', 'Dallas', 'Honolulu', 'Anchorage',
  'San Diego', 'San Antonio', 'Austin', 'Detroit', 'St. Louis', 'Pittsburgh', 'Cleveland', 'Cincinnati', 'Minneapolis', 'New Orleans',
  'Tampa', 'Orlando', 'Portland', 'Salt Lake City', 'Kansas City', 'Milwaukee', 'Baltimore', 'Nashville', 'Memphis',
  'Toronto', 'Vancouver', 'Montréal', 'Calgary', 'Edmonton', 'Winnipeg', 'Québec', 'Halifax',
  'Sydney', 'Melbourne', 'Brisbane', 'Perth', 'Adelaide', 'Auckland', 'Christchurch',
  'São Paulo', 'Rio de Janeiro', 'Manaus', 'Salvador', 'Shanghai', 'Hong Kong', 'Shenzhen', 'Guangzhou', 'Chengdu', 'Xi’an',
  'Osaka', 'Kyoto', 'Sapporo', 'Fukuoka', 'Yokohama', 'Mumbai', 'Kolkata', 'Bengaluru', 'Chennai', 'Hyderabad', 'Jaipur',
  'Istanbul', 'Izmir', 'Antalya', 'Dubai', 'Barcelona', 'Seville', 'Valencia', 'Bilbao', 'Málaga', 'Zaragoza',
  'Milan', 'Venice', 'Florence', 'Naples', 'Palermo', 'Genoa', 'Turin', 'Bologna',
  'Munich', 'Hamburg', 'Frankfurt', 'Cologne', 'Leipzig', 'Dresden', 'Nuremberg', 'Stuttgart', 'Düsseldorf', 'Bremen', 'Hanover',
  'Marseille', 'Lyon', 'Nice', 'Bordeaux', 'Toulouse', 'Strasbourg', 'Nantes', 'Lille',
  'Manchester', 'Edinburgh', 'Liverpool', 'Glasgow', 'Belfast', 'Cardiff', 'Bristol', 'Leeds', 'Sheffield', 'Newcastle upon Tyne',
  'St. Petersburg', 'Novosibirsk', 'Vladivostok', 'Yekaterinburg', 'Kazan', 'Sochi', 'Irkutsk',
  'Johannesburg', 'Durban', 'Lagos', 'Casablanca', 'Cancún', 'Guadalajara', 'Monterrey', 'Tijuana',
  'Medellín', 'Cartagena', 'Cusco', 'Guayaquil', 'Ho Chi Minh City', 'Chiang Mai', 'Phuket', 'Surabaya', 'Bandung', 'Denpasar', 'Medan',
  'Busan', 'Kraków', 'Gdańsk', 'Zurich', 'Geneva', 'Basel', 'Salzburg', 'Gothenburg', 'Bergen', 'Malmö',
  'Porto', 'Thessaloniki', 'Dubrovnik', 'Split', 'Antwerp', 'Rotterdam', 'The Hague',
  'Almaty', 'Cebu City', 'Davao', 'Penang', 'George Town',
]);

// Globally recognizable cultural, tourist, historical, or frontier cities whose municipal population (<200k)
// otherwise underscores them into 500k-1M "Boss" rungs (lifts them into Q6-Q10 / 2k-32k where they belong!)
const NOTABLE_TOURIST_CITIES = new Set([
  'Dunkirk', 'Cannes', 'Avignon', 'Chamonix', 'Versailles', 'Biarritz', 'Saint-Malo', 'La Rochelle', 'Ajaccio', 'Montpellier',
  'Pisa', 'Siena', 'Verona', 'Sorrento', 'Ravenna', 'Padua', 'Bolzano', 'Syracuse', 'Bari', 'Catania',
  'Marbella', 'Ibiza', 'Eivissa', 'Granada', 'Toledo', 'Santiago de Compostela', 'San Sebastián', 'Donostia / San Sebastián', 'Pamplona', 'Salamanca', 'Cádiz', 'Alicante', 'Córdoba',
  'Coimbra', 'Funchal', 'Ponta Delgada', 'Faro',
  'Oxford', 'Cambridge', 'Bath', 'Brighton', 'Inverness', 'Aberdeen', 'York', 'Canterbury', 'Dover', 'Southampton', 'Nottingham',
  'Bruges', 'Ghent', 'Maastricht', 'Delft', 'Leiden', 'Eindhoven', 'Utrecht',
  'Heidelberg', 'Potsdam', 'Lübeck', 'Weimar', 'Freiburg', 'Freiburg im Breisgau', 'Baden-Baden', 'Bonn', 'Dortmund', 'Essen',
  'Innsbruck', 'Lausanne', 'Lucerne', 'Luzern', 'Interlaken', 'Zermatt',
  'Tromsø', 'Stavanger', 'Trondheim', 'Rovaniemi', 'Turku', 'Tampere', 'Uppsala', 'Visby', 'Odense', 'Aarhus',
  'Heraklion', 'Irákleion', 'Chania', 'Rhodes', 'Corfu', 'Mostar', 'Ohrid', 'Kotor', 'Zakopane', 'Karlovy Vary', 'Český Krumlov', 'Bled',
  'Brno', 'Wrocław', 'Poznań', 'Cluj-Napoca', 'Varna', 'Plovdiv',
  'Key West', 'Santa Fe', 'Savannah', 'Charleston', 'Juneau', 'Fairbanks', 'Salem', 'Atlantic City', 'Niagara Falls', 'Boulder', 'Flagstaff',
  'Victoria', 'Charlottetown', 'St. John\'s', 'St. John’s', 'Whitehorse', 'Yellowknife', 'Iqaluit', 'Québec City', 'Halifax', 'Kingston',
  'Acapulco', 'Acapulco de Juárez', 'Playa del Carmen', 'Oaxaca', 'Cabo San Lucas', 'Puerto Vallarta',
  'Ushuaia', 'San Carlos de Bariloche', 'Punta Arenas', 'Viña del Mar', 'Valparaíso', 'Iquitos', 'Cartagena', 'Cuenca',
  'Cairns', 'Darwin', 'Alice Springs', 'Hobart', 'Gold Coast', 'Queenstown', 'Rotorua', 'Dunedin', 'Nelson',
  'Nara', 'Hakodate', 'Naha', 'Kamakura',
  'Agra', 'Varanasi', 'Amritsar', 'Udaipur', 'Jodhpur', 'Darjeeling', 'Shimla', 'Panaji', 'Puducherry',
  'Galle', 'Kandy', 'Siem Reap', 'Luang Prabang', 'Pattaya', 'Hua Hin', 'Krabi', 'Melaka', 'Malacca',
  'Guilin', 'Lhasa', 'Sanya',
  'Stellenbosch', 'Knysna', 'Livingstone', 'Swakopmund', 'Walvis Bay', 'Eilat', 'Bethlehem', 'Nazareth', 'Aqaba',
]);

// Reject names that look like admin units, wards, or dirty GeoNames labels
const BAD_NAME_RE = /\b(kabupaten|regency|kecamatan|arrondissement|borough|ward\b|district\b|parish\b|municipality|prefecture|oblast|county\b|township|subdistrict|sector\s+\d|zone\s+\d|commune\b|ban\s+|amphoe|tambon)\b/i;

// Territory ISO -> parent SV country slug (exclude distant Caribbean/Pacific territories from US domestic pin hunts)
const EXTRA_ISO_TO_SLUG = {
  PS: 'il',
};

function haversineKm(lon1, lat1, lon2, lat2) {
  const dLat = (lat2 - lat1) * DEG;
  const dLon = (((lon2 - lon1 + 540) % 360) - 180) * DEG;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function normStr(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function loadNeJson(key) {
  const { cache, url } = NE_FILES[key];
  try {
    return JSON.parse(await fs.readFile(cache, 'utf8'));
  } catch {
    console.log(`Fetching ${url}...`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
    const text = await res.text();
    await fs.writeFile(cache, text);
    return JSON.parse(text);
  }
}

function pointSegDistSq(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (dx === 0 && dy === 0) return (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  const px = a[0] + t * dx;
  const py = a[1] + t * dy;
  return (p[0] - px) ** 2 + (p[1] - py) ** 2;
}

function simplifyLine(pts, tol) {
  if (!Array.isArray(pts) || pts.length <= 2) return pts || [];
  const tolSq = tol * tol;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [start, end] = stack.pop();
    if (end - start <= 1) continue;
    let maxD = -1;
    let maxIdx = -1;
    for (let i = start + 1; i < end; i++) {
      const d = pointSegDistSq(pts[i], pts[start], pts[end]);
      if (d > maxD) {
        maxD = d;
        maxIdx = i;
      }
    }
    if (maxD > tolSq && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    if (!keep[i]) continue;
    const x = round2(pts[i][0]);
    const y = round2(pts[i][1]);
    const prev = out[out.length - 1];
    if (!prev || prev[0] !== x || prev[1] !== y) out.push([x, y]);
  }
  return out;
}

function simplifyRing(ring, tol) {
  if (!Array.isArray(ring) || ring.length < 4) return null;
  const open = ring.slice(0, -1);
  const half = Math.floor(open.length / 2);
  const p1 = simplifyLine(open.slice(0, half + 1), tol);
  const p2 = simplifyLine([...open.slice(half), open[0]], tol);
  const combined = [...p1.slice(0, -1), ...p2];
  if (combined.length < 3) return null;
  const first = combined[0];
  const last = combined[combined.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) combined.push([first[0], first[1]]);
  return combined.length >= 4 ? combined : null;
}

function simplifyGeometry(geom, tol) {
  if (!geom) return null;
  if (geom.type === 'LineString') {
    const s = simplifyLine(geom.coordinates, tol);
    return s.length >= 2 ? { type: 'LineString', coordinates: s } : null;
  }
  if (geom.type === 'MultiLineString') {
    const lines = geom.coordinates.map((l) => simplifyLine(l, tol)).filter((l) => l.length >= 2);
    return lines.length ? { type: 'MultiLineString', coordinates: lines } : null;
  }
  if (geom.type === 'Polygon') {
    const outer = simplifyRing(geom.coordinates[0], tol);
    return outer ? { type: 'Polygon', coordinates: [outer] } : null;
  }
  if (geom.type === 'MultiPolygon') {
    const polys = [];
    for (const poly of geom.coordinates) {
      const outer = simplifyRing(poly[0], tol);
      if (outer) polys.push([outer]);
    }
    return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
  }
  return null;
}

function geomBoundsAndCenter(geom) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  const walk = (arr) => {
    if (!Array.isArray(arr) || !arr.length) return;
    if (typeof arr[0] === 'number') {
      const [x, y] = arr;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      sumX += x;
      sumY += y;
      count++;
      return;
    }
    for (const item of arr) walk(item);
  };
  walk(geom?.coordinates);
  if (!count) return { bbox: [0, 0, 0, 0], ll: [0, 0] };
  return {
    bbox: [round2(minX), round2(minY), round2(maxX), round2(maxY)],
    ll: [round2(sumX / count), round2(sumY / count)],
  };
}

/** Build 1-degree spatial grid of vertices for fast coastline / river / lake proximity checks. */
function buildPointGrid(geojson, sampleFilter = null) {
  const grid = new Map();
  const addPt = (lon, lat, tag) => {
    const gx = Math.floor(lon);
    const gy = Math.floor(lat);
    const k = `${gx},${gy}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push({ lon, lat, tag });
  };
  const walkLine = (coords, tag) => {
    for (let i = 0; i < coords.length; i++) {
      const [lon, lat] = coords[i];
      addPt(lon, lat, tag);
      if (i + 1 < coords.length) {
        const [lon2, lat2] = coords[i + 1];
        const distDeg = Math.hypot(lon2 - lon, lat2 - lat);
        if (distDeg > 0.25) {
          const steps = Math.min(20, Math.ceil(distDeg / 0.2));
          for (let s = 1; s < steps; s++) {
            const t = s / steps;
            addPt(lon + (lon2 - lon) * t, lat + (lat2 - lat) * t, tag);
          }
        }
      }
    }
  };
  for (const feat of geojson?.features || []) {
    const tag = sampleFilter ? sampleFilter(feat) : true;
    if (!tag) continue;
    const g = feat.geometry;
    if (!g) continue;
    if (g.type === 'LineString') walkLine(g.coordinates, tag);
    else if (g.type === 'MultiLineString') g.coordinates.forEach((l) => walkLine(l, tag));
    else if (g.type === 'Polygon') g.coordinates.forEach((r) => walkLine(r, tag));
    else if (g.type === 'MultiPolygon') g.coordinates.forEach((p) => p.forEach((r) => walkLine(r, tag)));
  }
  return grid;
}

function queryNearestInGrid(grid, lon, lat, maxKm) {
  const gx = Math.floor(lon);
  const gy = Math.floor(lat);
  let bestDist = Infinity;
  const matchedTags = new Map();
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const bucket = grid.get(`${gx + dx},${gy + dy}`);
      if (!bucket) continue;
      for (const pt of bucket) {
        const d = haversineKm(lon, lat, pt.lon, pt.lat);
        if (d < bestDist) bestDist = d;
        if (d <= maxKm && typeof pt.tag === 'string') {
          const prev = matchedTags.get(pt.tag);
          if (prev === undefined || d < prev) matchedTags.set(pt.tag, d);
        }
      }
    }
  }
  return { bestDist, matchedTags };
}

function parseAdmin1(txt) {
  const map = new Map();
  for (const line of txt.split('\n')) {
    if (!line) continue;
    const cols = line.split('\t');
    if (cols.length >= 2) {
      map.set(cols[0].trim(), cols[1].trim());
    }
  }
  return map;
}

function parseGeoNames(txt, isoToSlug, cityNameFixes) {
  const rows = [];
  const seenIds = new Set();
  for (const line of txt.split('\n')) {
    if (!line) continue;
    const cols = line.split('\t');
    if (cols.length < 17) continue;
    const gid = cols[0];
    if (seenIds.has(gid)) continue;
    seenIds.add(gid);

    const fclass = (cols[6] || '').trim();
    const fcode = (cols[7] || '').trim();
    if (fclass !== 'P') continue;
    if (fcode === 'PPLX' || fcode.startsWith('PPLH') || fcode === 'PPLQ' || fcode === 'PPLW') continue;

    const iso = (cols[8] || '').trim().toUpperCase();
    const slug = isoToSlug.get(iso) || EXTRA_ISO_TO_SLUG[iso];
    if (!slug) continue;

    const rawName = (cols[1] || '').trim();
    const asciiName = (cols[2] || '').trim();
    const lat = Number(cols[4]);
    const lon = Number(cols[5]);
    const admin1 = (cols[10] || '').trim();
    const pop = Number(cols[14]) || 0;
    const elev = Number(cols[15]);
    const dem = Number(cols[16]);
    const elevM = Number.isFinite(elev) && cols[15] !== '' ? elev : (Number.isFinite(dem) ? dem : 0);

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (pop <= 0 && fcode !== 'PPLC') continue;

    let name = cityNameFixes[`${iso}:${rawName}`] || cityNameFixes[`${iso}:${asciiName}`] || rawName || asciiName;
    // Use ascii fallback if non-Latin characters slipped into primary name
    if (/[^\u0000-\u024F\u1E00-\u1EFF\s'’\-.,()]/u.test(name) && asciiName) {
      name = cityNameFixes[`${iso}:${asciiName}`] || asciiName;
    }
    if (iso === 'ID') {
      name = name.replace(/^Kota\s+/i, '').trim();
    }
    if (iso === 'JP') {
      name = name.replace(/-shi$/i, '').trim();
    }
    if (!name || name.length < 2 || name.length > 36) continue;
    if (BAD_NAME_RE.test(name)) continue;

    rows.push({
      gid,
      slug,
      iso,
      name,
      normName: normStr(name),
      lat,
      lon,
      admin1Key: admin1 ? `${iso}.${admin1}` : '',
      fcode,
      pop,
      elevM,
    });
  }
  return rows;
}

function cleanAdmin1Name(raw, iso) {
  if (!raw) return '';
  let s = String(raw).trim();
  s = s
    .replace(/\s+(Province|Oblast|Krai|Prefecture|Governorate|Department|Departamento|Region|Región|Autonomous Region|State|Voivodeship|County|Canton|Municipality|District|Emirate|Parish|Division|Territory)$/i, '')
    .replace(/^(State of|Republic of|Province of|Region of|Department of|City of|Autonomous City of|Metropolitan Region of)\s+/i, '')
    .replace(/\s+Special Administrative Region$/i, '')
    .trim();
  if (iso === 'ID') {
    s = s.replace(/^Daerah Khusus Ibukota\s+/i, '').replace(/^Daerah Istimewa\s+/i, '').trim();
  }
  return s;
}

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function findIslandRingInNeCountries(neCountries, lon, lat) {
  let bestRing = null;
  let bestSpan = Infinity;
  for (const f of neCountries?.features || []) {
    const g = f.geometry;
    if (!g) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const poly of polys) {
      const outer = poly[0];
      if (!outer || outer.length < 4) continue;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const [px, py] of outer) {
        if (px < minX) minX = px;
        if (py < minY) minY = py;
        if (px > maxX) maxX = px;
        if (py > maxY) maxY = py;
      }
      if (lon < minX || lon > maxX || lat < minY || lat > maxY) continue;
      if (!pointInRing(lon, lat, outer)) continue;
      const span = (maxX - minX) * (maxY - minY);
      // Avoid returning an entire continent or giant mainland polygon unless it's island-sized (up to Greenland)
      if (span < bestSpan && span < 1800) {
        bestSpan = span;
        bestRing = outer;
      }
    }
  }
  return bestRing;
}

async function main() {
  const callingWorld = JSON.parse(await fs.readFile(path.join(root, 'data/calling-codes-world.json'), 'utf8'));
  const compWeights = JSON.parse(await fs.readFile(path.join(root, 'data/comp-map-weights.json'), 'utf8'));
  const overrides = JSON.parse(await fs.readFile(path.join(root, 'data/geo-feature-overrides.json'), 'utf8'));

  await ensureGeoNamesCache();
  const [neRivers, neLakes, neRegions, neCoast, neCountries] = await Promise.all([
    loadNeJson('rivers'),
    loadNeJson('lakes'),
    loadNeJson('regions'),
    loadNeJson('coastline'),
    loadNeJson('countries'),
  ]);

  const admin1Txt = await fs.readFile(ADMIN1_PATH, 'utf8');
  const admin1Map = parseAdmin1(admin1Txt);

  const isoToSlug = new Map();
  const countryBySlug = new Map();
  for (const c of callingWorld) {
    const iso = c.slug.split('-')[0].toUpperCase();
    isoToSlug.set(iso, c.slug);
    const wc = compWeights.worldCountries?.[c.slug];
    const w = wc?.effectiveGeoWeight ?? (c.slug === 'cn' ? 1.5 : 0.2);
    countryBySlug.set(c.slug, {
      s: c.slug,
      iso,
      n: c.shortName || c.country,
      fullName: c.country,
      flag: c.flag || '',
      cont: c.continent || 'World',
      w: round3(w),
      center: Array.isArray(c.center) ? [round2(c.center[0]), round2(c.center[1])] : [0, 0],
      bbox: Array.isArray(c.bbox) ? c.bbox.map(round2) : [-180, -60, 180, 80],
    });
  }

  function countryBboxDiagKm(cEntry) {
    const b = cEntry?.bbox;
    if (!Array.isArray(b) || b.length < 4) return 800;
    if (Math.abs(b[2] - b[0]) > 160) return 4000;
    return Math.max(15, haversineKm(b[0], b[1], b[2], b[3]));
  }

  // Parse GeoNames cities15000, and supplement compact/sparse countries from cities5000
  const cities15Txt = await fs.readFile(CITIES15_PATH, 'utf8');
  let rawCities = parseGeoNames(cities15Txt, isoToSlug, overrides.cityNameFixes || {});

  const countBySlug = new Map();
  for (const c of rawCities) countBySlug.set(c.slug, (countBySlug.get(c.slug) || 0) + 1);
  const sparseSlugs = new Set(callingWorld.map((c) => c.slug).filter((s) => (countBySlug.get(s) || 0) < 16));
  // Also always include frontier sub-15k anchors (e.g., Ushuaia/Nuuk/Whitehorse/Yellowknife/Maun/Queenstown/Rovaniemi)
  try {
    const cities5Txt = await fs.readFile(CITIES5_PATH, 'utf8');
    const extra5 = parseGeoNames(cities5Txt, isoToSlug, overrides.cityNameFixes || {});
    const existingGids = new Set(rawCities.map((c) => c.gid));
    for (const c of extra5) {
      if (existingGids.has(c.gid)) continue;
      if (c.fcode === 'PPLC' || (sparseSlugs.has(c.slug) && c.pop >= 2000) || (c.fcode === 'PPLA' && c.pop >= 8000)) {
        rawCities.push(c);
        existingGids.add(c.gid);
      }
    }
  } catch {
    // cities5000 optional
  }

  // Sort globally by population descending to compute isolation radius quickly
  rawCities.sort((a, b) => b.pop - a.pop);

  // Filter out huge metropolitan noise first by computing per-country metro shadow
  const bySlugRaw = new Map();
  for (const c of rawCities) {
    if (!bySlugRaw.has(c.slug)) bySlugRaw.set(c.slug, []);
    bySlugRaw.get(c.slug).push(c);
  }

  const dedupedCities = [];
  for (const [slug, list] of bySlugRaw.entries()) {
    // Prefer PPLC, then PPLA, then pop
    list.sort((a, b) => {
      const ap = a.fcode === 'PPLC' ? 2 : a.fcode === 'PPLA' ? 1 : 0;
      const bp = b.fcode === 'PPLC' ? 2 : b.fcode === 'PPLA' ? 1 : 0;
      if (ap !== bp && Math.max(a.pop, b.pop) < Math.min(a.pop, b.pop) * 4) return bp - ap;
      return b.pop - a.pop;
    });
    const kept = [];
    for (const c of list) {
      // Drop aggregate NY boroughs vs NYC cleanly: keep New York City, drop Brooklyn/Queens/Bronx/Manhattan/Staten Island
      if (slug === 'us' && ['Brooklyn', 'Queens', 'Manhattan', 'The Bronx', 'Bronx', 'Staten Island'].includes(c.name)) {
        continue;
      }
      if (slug === 'ae' && ['Bani Yas City', 'Musaffah', 'Khalifa City'].includes(c.name)) continue;
      if (slug === 'ae' && /\s+City$/i.test(c.name)) {
        c.name = c.name.replace(/\s+City$/i, '').trim();
        c.normName = normStr(c.name);
      }
      if (slug === 'id' && c.name === 'Jambi City') {
        c.name = 'Jambi';
        c.normName = 'jambi';
      }
      if (slug === 'id' && ['Bekasi', 'Depok', 'Tangerang', 'South Tangerang', 'Tangerang Selatan', 'Sidoarjo', 'Cimahi'].includes(c.name)) {
        continue;
      }
      if (slug === 'mx-3digit' && ['Ecatepec', 'Ecatepec de Morelos', 'Nezahualcóyotl', 'Naucalpan', 'Tlalnepantla', 'Zapopan', 'Guadalupe', 'Apodaca', 'San Nicolás de los Garza'].includes(c.name)) {
        continue;
      }
      if (slug === 'co' && ['Soacha', 'Bello', 'Soledad'].includes(c.name)) continue;
      if (slug === 'br' && ['Guarulhos', 'São Gonçalo', 'Duque de Caxias', 'Nova Iguaçu', 'São Bernardo do Campo', 'Santo André', 'Osasco', 'Jaboatão dos Guararapes', 'Contagem', 'Ananindeua', 'Aparecida de Goiânia', 'Serra', 'Vila Velha', 'Cariacica', 'Olinda', 'Paulista', 'Caucaia', 'Diadema', 'Mauá', 'Carapicuíba', 'Betim', 'Canoas'].includes(c.name)) continue;
      if (slug === 'ar-3digit' && ['Laferrere', 'Merlo', 'Quilmes', 'Lanús', 'Banfield', 'Lomas de Zamora', 'San Justo', 'Morón', 'Isidro Casanova', 'José C. Paz'].includes(c.name)) continue;
      if (slug === 'jp' && ['Kawasaki', 'Saitama', 'Chiba', 'Sakai', 'Funabashi', 'Hachioji', 'Kawaguchi'].includes(c.name)) continue;
      if (slug === 'kr' && ['Incheon', 'Suwon', 'Yongin', 'Goyang', 'Seongnam', 'Bucheon', 'Ansan'].includes(c.name) && c.name !== 'Incheon') continue;
      if (slug === 'ph' && ['Quezon City', 'Caloocan', 'Taguig', 'Pasig', 'Makati', 'Parañaque', 'Las Piñas', 'Muntinlupa', 'Marikina', 'Valenzuela', 'Antipolo', 'Bacoor', 'Dasmariñas'].includes(c.name)) continue;
      if (slug === 'fr' && ['Boulogne-Billancourt', 'Saint-Denis', 'Argenteuil', 'Montreuil', 'Nanterre', 'Villeurbanne'].includes(c.name)) continue;
      if (slug === 'es-3digit' && ['L\'Hospitalet de Llobregat', 'Móstoles', 'Alcalá de Henares', 'Fuenlabrada', 'Leganés', 'Getafe', 'Alcorcón', 'Badalona', 'Terrassa', 'Sabadell'].includes(c.name)) continue;
      if (slug === 'pt' && ['Vila Nova de Gaia', 'Amadora', 'Almada', 'Matosinhos', 'Gondomar', 'Odivelas'].includes(c.name)) continue;
      if (slug === 'in' && ['Delhi', 'Thane', 'Pimpri-Chinchwad', 'Kalyan', 'Vasai-Virar', 'Navi Mumbai', 'Howrah', 'Ghaziabad', 'Faridabad', 'Noida', 'Gurugram'].includes(c.name)) continue;
      if (slug === 'in' && c.name === 'New Delhi' && c.pop < 10000000) c.pop = 16000000;
      if (slug === 'us' && c.name === 'Washington' && c.pop < 3000000) c.pop = 5000000;
      if (slug === 'fr' && c.name === 'Paris' && c.pop < 8000000) c.pop = 10500000;
      if (slug === 'de' && c.name === 'Berlin' && c.pop < 4500000) c.pop = 4500000;
      if (slug === 'es-3digit' && c.name === 'Madrid' && c.pop < 5500000) c.pop = 6000000;
      if (slug === 'ar-3digit' && c.name === 'Buenos Aires' && c.pop < 9000000) c.pop = 12000000;
      if (slug === 'br' && c.name === 'Rio de Janeiro' && c.pop < 9000000) c.pop = 12000000;
      if (slug === 'br' && c.name === 'São Paulo' && c.pop < 12000000) c.pop = 20000000;
      if (slug === 'us' && c.name === 'New York City') { c.name = 'New York'; c.normName = 'new york'; }
      if (slug === 'au' && ['Parramatta', 'Logan City', 'Blacktown', 'Liverpool'].includes(c.name)) continue;
      if (slug === 'nz' && ['Manukau City', 'Waitakere', 'North Shore', 'Lower Hutt'].includes(c.name)) continue;
      if (slug === 'ca' && ['Mississauga', 'Brampton', 'Surrey', 'Laval', 'Markham', 'Vaughan', 'Burnaby', 'Longueuil', 'Gatineau', 'Langley', 'Oshawa', 'Sydney', 'London'].includes(c.name)) continue;
      if (slug === 'gb' && ['Basildon', 'Perth'].includes(c.name)) continue;
      if (slug === 'za' && ['Soshanguve', 'Soweto', 'Tembisa', 'Thembisa', 'Khayelitsha', 'Benoni', 'Boksburg', 'Centurion', 'Evaton', 'Botshabelo', 'Brakpan', 'Krugersdorp', 'Vanderbijlpark', 'Vereeniging', 'Sasolburg', 'Kariega'].includes(c.name)) continue;
      if (slug === 'us' && ['Meads', 'Moscow', 'Ottawa', 'Lima', 'Mesa', 'Arlington', 'Aurora', 'Anaheim', 'Santa Ana', 'Riverside', 'Henderson', 'Plano', 'Chula Vista', 'Irvine', 'Garland', 'Irving', 'Fremont', 'Scottsdale', 'Gilbert', 'Chandler', 'Glendale', 'Hialeah', 'Fort Worth', 'St. Paul', 'Saint Paul', 'Oakland', 'Long Beach', 'Newark', 'Jersey City', 'Valencia', 'Santa Clarita', 'Naples', 'San Bernardino', 'Fontana', 'Moreno Valley', 'Oxnard', 'Huntington Beach', 'Ontario', 'Rancho Cucamonga', 'Oceanside', 'Garden Grove', 'Corona', 'Lancaster', 'Palmdale', 'Escondido', 'Sunnyvale', 'Pomona', 'Torrance', 'Pasadena', 'Fullerton', 'Orange', 'Miramar', 'Pembroke Pines', 'Coral Springs', 'Clearwater', 'Manchester', 'Wellington', 'Melbourne', 'Athens', 'Paris', 'Rome', 'London', 'Florence', 'Venice', 'Dublin'].includes(c.name)) continue;

      const cDiagKm = countryBboxDiagKm(countryBySlug.get(slug));
      const shadowStrongKm = cDiagKm < 340 ? 18 : 26;
      const shadowMildKm = cDiagKm < 340 ? 13 : 18;
      let shadowed = false;
      for (const k of kept) {
        const d = haversineKm(c.lon, c.lat, k.lon, k.lat);
        if (
          d < 40 &&
          (c.normName === k.normName ||
            (c.normName.length >= 4 && k.normName.length >= 4 && (c.normName.includes(k.normName) || k.normName.includes(c.normName))))
        ) {
          shadowed = true;
          break;
        }
        if (c.fcode !== 'PPLC') {
          if (d < 10) {
            shadowed = true;
            break;
          }
          if (d < shadowStrongKm && k.pop >= c.pop * 3.5) {
            shadowed = true;
            break;
          }
          if (d < shadowMildKm && c.fcode !== 'PPLA' && k.pop >= c.pop * 2.0) {
            shadowed = true;
            break;
          }
        }
      }
      if (!shadowed) kept.push(c);
    }
    dedupedCities.push(...kept);
  }

  // Compute within-country population rank (1 = largest city in country) so PPL/PPLA2/PPLA3 metros aren't buried
  const popRankGroups = new Map();
  for (const c of dedupedCities) {
    if (!popRankGroups.has(c.slug)) popRankGroups.set(c.slug, []);
    popRankGroups.get(c.slug).push(c);
  }
  for (const list of popRankGroups.values()) {
    list.sort((a, b) => b.pop - a.pop);
    list.forEach((c, idx) => {
      c.countryPopRank = idx + 1;
    });
  }

  // Compute global isolation radius against larger cities
  const biggerPool = [...dedupedCities].sort((a, b) => b.pop - a.pop);
  for (const c of dedupedCities) {
    let minBigger = 5000;
    const thresh = c.pop * 1.15;
    for (const o of biggerPool) {
      if (o.pop <= thresh) break; // sorted descending!
      if (o.gid === c.gid) continue;
      const d = haversineKm(c.lon, c.lat, o.lon, o.lat);
      if (d < minBigger) minBigger = d;
    }
    c.isolationKm = Math.round(minBigger);
  }

  // Build spatial grids for coastline, Natural Earth rivers, and Natural Earth lakes
  const coastGrid = buildPointGrid(neCoast);
  const riverGrid = buildPointGrid(neRivers, (f) => {
    const sr = Number(f.properties?.scalerank ?? 99);
    const nm = (f.properties?.name_en || f.properties?.name || '').trim();
    return sr <= 6 && nm ? nm : null;
  });
  const lakeGrid = buildPointGrid(neLakes, (f) => {
    const sr = Number(f.properties?.scalerank ?? 99);
    const nm = (f.properties?.name_en || f.properties?.name || '').trim();
    return sr <= 5 && nm ? nm : null;
  });

  // Index curated river -> cities & mountain -> cities
  const curatedRiversByCity = new Map();
  for (const r of overrides.riverCities || []) {
    for (const cn of r.cities || []) {
      const k = normStr(cn);
      if (!curatedRiversByCity.has(k)) curatedRiversByCity.set(k, []);
      curatedRiversByCity.get(k).push(r.name);
    }
  }
  const curatedMtnByCity = new Map();
  for (const m of overrides.mountainAnchors || []) {
    for (const cn of m.cities || []) {
      const k = normStr(cn);
      if (!curatedMtnByCity.has(k)) curatedMtnByCity.set(k, m.name);
    }
  }
  const eponymousRe = new RegExp(`\\b(${(overrides.eponymousKeywords || []).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'i');

  function classifyCityRecognition(c) {
    const isIconicCap = c.fcode === 'PPLC' && ICONIC_CAPITALS.has(c.name);
    const isIconicCity =
      (c.name === 'New York' && c.slug === 'us') ||
      (ICONIC_CITIES.has(c.name) && (c.pop >= 110000 || c.fcode === 'PPLA'));
    const isNotableTourist =
      NOTABLE_TOURIST_CITIES.has(c.name) &&
      (c.pop >= 22000 ||
        c.fcode === 'PPLA' ||
        ['Key West', 'Chamonix', 'Zermatt', 'Interlaken', 'Ushuaia', 'Queenstown', 'Iqaluit', 'Yellowknife', 'Whitehorse', 'Charlottetown', 'Rovaniemi', 'Visby', 'Ohrid', 'Kotor', 'Bled', 'Alice Springs', 'Livingstone', 'Swakopmund'].includes(c.name));
    return { isIconicCap, isIconicCity, isHousehold: isIconicCap || isIconicCity, isNotableTourist };
  }

  function buildPlaceRecord(c) {
    const a1Raw = c.admin1Key ? admin1Map.get(c.admin1Key) || '' : '';
    const a1 = cleanAdmin1Name(a1Raw, c.iso);

    // Coast check (query up to 80 km so coast-vs-inland can enforce strictly coastal <= 7km vs strictly inland >= 55km)
    const coastRes = queryNearestInGrid(coastGrid, c.lon, c.lat, 80);
    const coastKm = Number.isFinite(coastRes.bestDist) ? Math.min(999, Math.round(coastRes.bestDist)) : 999;
    const isCoastal = (coastRes.bestDist <= 14 && c.elevM <= 200) || (coastRes.bestDist <= 7 && c.elevM <= 320);

    // Rivers & Lakes
    const rivSet = new Set(curatedRiversByCity.get(c.normName) || []);
    const neRivRes = queryNearestInGrid(riverGrid, c.lon, c.lat, 14);
    for (const [rName] of neRivRes.matchedTags.entries()) {
      if (rivSet.size < 2) rivSet.add(rName);
    }
    const lakeSet = new Set();
    const neLakeRes = queryNearestInGrid(lakeGrid, c.lon, c.lat, 16);
    for (const [lName] of neLakeRes.matchedTags.entries()) {
      if (lakeSet.size < 2) lakeSet.add(lName);
    }
    const mtn = curatedMtnByCity.get(c.normName) || null;

    const isEponymous = eponymousRe.test(c.name) || eponymousRe.test(a1);
    const hasPhysical = rivSet.size > 0 || lakeSet.size > 0 || Boolean(mtn) || isEponymous;

    // Fame score [0.08 .. 0.99]
    const { isIconicCap, isHousehold, isNotableTourist } = classifyCityRecognition(c);
    // Deflate prefecture-wide municipal populations for non-household cities in giant-pop countries (CN/IN/ID/NG/BD)
    let effPop = c.pop;
    if (!isHousehold && c.fcode !== 'PPLC') {
      if (c.iso === 'CN') effPop *= 0.35;
      else if (c.iso === 'IN') effPop *= 0.55;
      else if (c.iso === 'ID' || c.iso === 'NG' || c.iso === 'BD') effPop *= 0.75;
    }
    const popNorm = Math.max(0, Math.min(1, (Math.log10(Math.max(10000, effPop)) - 4.0) / 3.0));
    const capTier =
      c.fcode === 'PPLC'
        ? (isIconicCap ? 1.0 : 0.66)
        : isHousehold
          ? 0.80
          : c.fcode === 'PPLG'
            ? 0.58
            : c.fcode === 'PPLA'
              ? 0.36
              : c.fcode === 'PPLA2'
                ? 0.12
                : 0.0;
    const rankProm =
      c.pop >= 120000
        ? c.countryPopRank <= 2
          ? 0.52
          : c.countryPopRank <= 5
            ? 0.38
            : c.countryPopRank <= 10 && c.pop >= 250000
              ? 0.26
              : 0
        : 0;
    const effectiveAdminTier = Math.max(capTier, rankProm);
    // Prevent small isolated/river towns (e.g. Upington 71k) from getting flat additive boosts above major 400k+ cities
    const sizeScale = isHousehold || c.fcode === 'PPLC' ? 1.0 : 0.25 + 0.75 * Math.min(1, c.pop / 250000);
    const isoProm = Math.max(0, Math.min(1, c.isolationKm / 700)) * sizeScale;
    const physBonus = ((rivSet.size > 0 || mtn) ? 0.85 : (lakeSet.size > 0 || isEponymous) ? 0.55 : 0.0) * sizeScale;
    const cw = countryBySlug.get(c.slug)?.w || 0.2;
    const countryFam = Math.max(0, Math.min(1, Math.log10(1 + cw * 4) / Math.log10(30)));

    let fame =
      0.38 * popNorm +
      0.32 * effectiveAdminTier +
      0.12 * isoProm +
      0.10 * physBonus +
      0.08 * countryFam;

    if (isHousehold && fame < 0.86 && (c.pop >= 2500000 || isIconicCap)) {
      fame = Math.min(0.98, fame + 0.08);
    }
    if (!isHousehold && c.fcode !== 'PPLC') {
      fame *= 0.80;
    }
    if (isNotableTourist) {
      fame = Math.max(fame, Math.min(0.62, 0.36 + fame * 0.65));
    }
    if (c.fcode === 'PPLC') {
      fame = Math.max(fame, isIconicCap ? 0.62 : 0.52);
    }
    fame = round3(Math.max(0.08, Math.min(0.99, fame)));

    // Accurate geographic continent for transcontinental countries (so Siberian Russia & Anatolian Turkey aren't "cities in Europe"!)
    const countryCont = countryBySlug.get(c.slug)?.cont || 'World';
    let placeCont = countryCont;
    if (c.slug === 'ru-3digit' && c.lon >= 59.5) placeCont = 'Asia';
    else if (c.slug === 'tr-3digit' && !(c.lon < 29.08 && c.lat > 40.0)) placeCont = 'Asia';
    else if (c.slug === 'kz' && c.lon < 52.0) placeCont = 'Europe';
    else if (c.slug === 'us' && c.lon < -140 && c.lat < 30) placeCont = 'Oceania';

    const rec = {
      id: `${c.slug}:${c.normName.replace(/\s+/g, '-')}`,
      s: c.slug,
      n: c.name,
      a1: a1 || null,
      ll: [round3(c.lon), round3(c.lat)],
      pop: c.pop,
      fc: c.fcode,
      isoKm: c.isolationKm,
      coast: isCoastal,
      coastKm,
      fame,
      featBoost: hasPhysical,
      rivers: [...rivSet],
      lakes: [...lakeSet],
      mtn,
    };
    if (placeCont !== countryCont) rec.cont = placeCont;
    return rec;
  }

  // Map-scannability filter + fame scoring
  const keptBySlug = new Map();
  const keptGids = new Set();
  for (const c of dedupedCities) {
    const giantPop = GIANT_POP_ISOS.has(c.iso);
    const minPopPlain = giantPop ? 160000 : 75000;
    const { isHousehold, isNotableTourist } = classifyCityRecognition(c);
    const isNotable = isHousehold || isNotableTourist;
    const visible =
      isNotable ||
      c.fcode === 'PPLC' ||
      (c.fcode === 'PPLA' && (c.pop >= 28000 || (c.pop >= (sparseSlugs.has(c.slug) ? 2000 : 8000) && c.isolationKm >= 65))) ||
      c.pop >= minPopPlain ||
      (c.pop >= 22000 && c.isolationKm >= 115) ||
      (c.pop >= 10000 && c.isolationKm >= 220) ||
      (c.pop >= 5000 && c.isolationKm >= 360);

    if (!visible) continue;

    if (!keptBySlug.has(c.slug)) keptBySlug.set(c.slug, []);
    keptBySlug.get(c.slug).push(buildPlaceRecord(c));
    keptGids.add(c.gid);
  }

  // Backfill compact & medium countries (e.g. Slovenia, Ireland, Montenegro, Bosnia, Serbia, Cyprus, Costa Rica, Estonia)
  // so single-country Pin Hunt / Mystery Spot always has >= 6-8 well-spaced map-visible cities inside the country!
  const dedupedBySlug = new Map();
  for (const c of dedupedCities) {
    if (!dedupedBySlug.has(c.slug)) dedupedBySlug.set(c.slug, []);
    dedupedBySlug.get(c.slug).push(c);
  }
  for (const cEntry of countryBySlug.values()) {
    const diagKm = countryBboxDiagKm(cEntry);
    if (diagKm < 110) continue; // true microstates (Monaco, Singapore, Andorra, Malta, Luxembourg) stay compact
    const current = keptBySlug.get(cEntry.s) || [];
    if (current.length >= 8) continue;
    const minBackfillPop = diagKm >= 250 ? 5000 : 8000;
    const minSpacingKm = Math.max(17, Math.min(35, Math.round(diagKm * 0.075)));
    const pool = (dedupedBySlug.get(cEntry.s) || [])
      .filter((c) => !keptGids.has(c.gid) && c.pop >= minBackfillPop)
      .sort((a, b) => b.pop - a.pop);
    for (const cand of pool) {
      if (current.length >= 8) break;
      const tooClose = current.some(
        (k) => normStr(k.n) === cand.normName || haversineKm(cand.lon, cand.lat, k.ll[0], k.ll[1]) < minSpacingKm
      );
      if (tooClose) continue;
      current.push(buildPlaceRecord(cand));
      keptGids.add(cand.gid);
    }
    if (current.length) keptBySlug.set(cEntry.s, current);
  }

  // Ensure even tiny countries with 0 places above threshold get their top city from rawCities
  for (const cEntry of countryBySlug.values()) {
    if ((keptBySlug.get(cEntry.s) || []).length === 0) {
      const fallback = (bySlugRaw.get(cEntry.s) || [])[0];
      if (fallback) {
        keptBySlug.set(cEntry.s, [{
          id: `${cEntry.s}:${fallback.normName.replace(/\s+/g, '-')}`,
          s: cEntry.s,
          n: fallback.name,
          a1: null,
          ll: [round3(fallback.lon), round3(fallback.lat)],
          pop: fallback.pop,
          fc: fallback.fcode,
          isoKm: 150,
          coast: true,
          coastKm: 5,
          fame: fallback.fcode === 'PPLC' ? 0.62 : 0.40,
          featBoost: false,
          rivers: [],
          lakes: [],
          mtn: null,
        }]);
      }
    }
  }

  // Cap per country to keep bundle crisp (~1,800-2,200 high-signal map-visible places) while keeping good fame spread
  const finalPlaces = [];
  const usedIds = new Set();
  for (const [slug, list] of keptBySlug.entries()) {
    // Deduplicate same clean name within a country (keep higher fame)
    list.sort((a, b) => b.fame - a.fame || b.pop - a.pop);
    const uniq = [];
    const seenNames = new Set();
    for (const p of list) {
      const nk = normStr(p.n);
      if (seenNames.has(nk)) continue;
      seenNames.add(nk);
      uniq.push(p);
    }
    const cw = countryBySlug.get(slug)?.w || 0.2;
    const cap = cw >= 3.0 ? 95 : cw >= 1.5 ? 65 : cw >= 0.7 ? 42 : 24;
    for (const p of uniq.slice(0, cap)) {
      let id = p.id;
      let idx = 2;
      while (usedIds.has(id)) {
        id = `${p.id}-${idx++}`;
      }
      p.id = id;
      usedIds.add(id);
      finalPlaces.push(p);
    }
  }

  // Build compact physical features geometry pack (rivers + lakes + islands + ranges/deserts)
  const physical = [];

  // 1. Curated rivers matched to Natural Earth 50m river geometries
  const neRiverByName = new Map();
  for (const f of neRivers.features || []) {
    const rawNames = [f.properties?.name_en, f.properties?.name, f.properties?.name_alt].filter(Boolean);
    for (const rn of rawNames) {
      const k = normStr(rn);
      if (!neRiverByName.has(k)) neRiverByName.set(k, []);
      neRiverByName.get(k).push(f);
    }
  }

  for (const r of overrides.riverCities || []) {
    let matchedFeats = [];
    for (const alias of [r.name, ...(r.neNames || [])]) {
      const hits = neRiverByName.get(normStr(alias));
      if (hits && hits.length) {
        matchedFeats = hits;
        break;
      }
    }
    const allLines = [];
    for (const mf of matchedFeats) {
      const sg = simplifyGeometry(mf.geometry, 0.14);
      if (!sg) continue;
      if (sg.type === 'LineString') allLines.push(sg.coordinates);
      else if (sg.type === 'MultiLineString') allLines.push(...sg.coordinates);
    }
    const geom = allLines.length === 1
      ? { type: 'LineString', coordinates: allLines[0] }
      : allLines.length > 1
        ? { type: 'MultiLineString', coordinates: allLines.slice(0, 6) }
        : null;
    const meta = geom ? geomBoundsAndCenter(geom) : { bbox: null, ll: null };
    physical.push({
      id: `riv:${normStr(r.name).replace(/\s+/g, '-')}`,
      kind: 'river',
      n: r.name,
      cont: r.cont,
      fame: r.fame,
      outflow: r.outflow,
      cities: r.cities,
      fact: r.fact,
      ll: meta.ll,
      bbox: meta.bbox,
      geom,
    });
  }

  // 2. Major Lakes from Natural Earth 50m (matched to curated lakeAndStraitFacts)
  const neLakeByName = new Map();
  for (const f of neLakes.features || []) {
    const nm = (f.properties?.name_en || f.properties?.NAME_EN || f.properties?.name || f.properties?.NAME || '').trim();
    if (!nm) continue;
    const k = normStr(nm);
    if (!neLakeByName.has(k)) neLakeByName.set(k, f);
  }
  for (const item of overrides.lakeAndStraitFacts || []) {
    if (item.kind !== 'lake') continue;
    const shortNm = item.name.replace(/^(Lake|Lago|Lough|Loch)\s+/i, '').replace(/\s+Lake$/i, '');
    let match = null;
    for (const alias of [item.name, shortNm, ...(item.neNames || [])]) {
      const hit = neLakeByName.get(normStr(alias));
      if (hit) {
        match = hit;
        break;
      }
    }
    const geom = match ? simplifyGeometry(match.geometry, 0.08) : null;
    const meta = geom ? geomBoundsAndCenter(geom) : { bbox: null, ll: item.ll };
    physical.push({
      id: item.id,
      kind: 'lake',
      n: item.name,
      cont: item.cont,
      slug: item.slug,
      fame: item.fame,
      fact: item.fact,
      ll: meta.ll || item.ll,
      bbox: meta.bbox,
      geom,
    });
  }

  // 3. Curated Islands matched to Natural Earth geography_regions_polys OR exact island ring from ne_50m_admin_0_countries
  const neRegList = (neRegions.features || []).map((f) => {
    const raw = (f.properties?.NAME_EN || f.properties?.NAME || f.properties?.name_en || f.properties?.name || '').trim();
    const fc = String(f.properties?.FEATURECLA || f.properties?.featurecla || '').toLowerCase();
    return { f, raw, norm: normStr(raw), fc };
  });
  const neRegByName = new Map();
  for (const item of neRegList) {
    if (item.norm && !neRegByName.has(item.norm)) neRegByName.set(item.norm, item.f);
  }
  for (const isl of overrides.islandCatalog || []) {
    const clean = isl.name.replace(/\s*\([^)]*\)/g, '');
    const match = neRegByName.get(normStr(clean));
    let geom = match ? simplifyGeometry(match.geometry, 0.14) : null;
    if (!geom && Array.isArray(isl.ll)) {
      const ring = findIslandRingInNeCountries(neCountries, isl.ll[0], isl.ll[1]);
      if (ring) {
        const sRing = simplifyRing(ring, 0.09);
        if (sRing) geom = { type: 'Polygon', coordinates: [sRing] };
      }
    }
    const meta = geom ? geomBoundsAndCenter(geom) : { bbox: null, ll: isl.ll };
    physical.push({
      id: isl.id,
      kind: 'island',
      n: isl.name,
      slug: isl.slug,
      cont: isl.cont,
      fame: isl.fame,
      hub: isl.hub,
      promptCountry: isl.promptCountry || null,
      fact: isl.fact,
      ll: isl.ll || meta.ll,
      bbox: meta.bbox,
      geom,
    });
  }

  // 4. Mountain Ranges matched to Natural Earth geography_regions_polys
  for (const mtn of overrides.mountainAnchors || []) {
    const noThe = mtn.name.replace(/^The\s+/i, '');
    const base = noThe.replace(/\s+(Mountains|Range)$/i, '');
    const candidates = [
      ...(mtn.neNames || []).map((x) => normStr(x)),
      normStr(mtn.name),
      normStr(noThe),
      normStr(base),
      normStr(`${base} mountains`),
      normStr(`${base} mts`),
      normStr(base.replace(/s$/, '') + ' mountains'),
      normStr(base.replace(/s$/, '') + ' mts'),
    ];
    let match = null;
    for (const cKey of candidates) {
      if (neRegByName.has(cKey)) {
        match = neRegByName.get(cKey);
        break;
      }
    }
    if (!match) {
      const baseNorm = normStr(base);
      const hit = neRegList.find((x) => x.fc.includes('range') && (x.norm.includes(baseNorm) || baseNorm.includes(x.norm)) && x.norm.length >= 4);
      if (hit) match = hit.f;
    }
    const geom = match ? simplifyGeometry(match.geometry, 0.22) : null;
    const meta = geom ? geomBoundsAndCenter(geom) : { bbox: null, ll: mtn.ll };
    physical.push({
      id: mtn.id,
      kind: 'mountain',
      n: mtn.name,
      cont: mtn.cont,
      fame: mtn.fame,
      countries: mtn.countries,
      cities: mtn.cities,
      promptClue: mtn.promptClue,
      fact: mtn.fact,
      ll: mtn.ll || meta.ll,
      bbox: meta.bbox,
      geom,
    });
  }

  // 5. Major Deserts matched to Natural Earth geography_regions_polys (for amber highlights on desert questions)
  for (const item of overrides.lakeAndStraitFacts || []) {
    if (item.kind !== 'desert') continue;
    let match = null;
    for (const alias of [...(item.neNames || []), item.name, item.name.replace(/\s+Desert$/i, '')]) {
      const hit = neRegByName.get(normStr(alias));
      if (hit) {
        match = hit;
        break;
      }
    }
    const geom = match ? simplifyGeometry(match.geometry, 0.24) : null;
    const meta = geom ? geomBoundsAndCenter(geom) : { bbox: null, ll: item.ll };
    if (geom) {
      physical.push({
        id: item.id,
        kind: 'desert',
        n: item.name,
        cont: item.cont,
        slug: item.slug,
        fame: item.fame,
        fact: item.fact,
        ll: item.ll || meta.ll,
        bbox: meta.bbox,
        geom,
      });
    }
  }

  const output = {
    version: 1,
    generatedAt: new Date().toISOString(),
    countries: [...countryBySlug.values()],
    places: finalPlaces,
    physical,
    facts: {
      lakeAndStraitFacts: overrides.lakeAndStraitFacts || [],
      homonyms: overrides.homonymGroups || [],
      eponymousTwins: overrides.eponymousTwins || [],
    },
  };

  await fs.writeFile(OUT_PATH, JSON.stringify(output));
  const stat = await fs.stat(OUT_PATH);
  const fameBuckets = {
    '0.80+': finalPlaces.filter((p) => p.fame >= 0.8).length,
    '0.60-0.80': finalPlaces.filter((p) => p.fame >= 0.6 && p.fame < 0.8).length,
    '0.40-0.60': finalPlaces.filter((p) => p.fame >= 0.4 && p.fame < 0.6).length,
    '0.22-0.40': finalPlaces.filter((p) => p.fame >= 0.22 && p.fame < 0.4).length,
    '<0.22': finalPlaces.filter((p) => p.fame < 0.22).length,
  };
  console.log(`Wrote ${OUT_PATH} (${(stat.size / 1024).toFixed(1)} KB)`);
  console.log(`Countries: ${output.countries.length}, Places: ${finalPlaces.length}, Physical: ${physical.length}`);
  console.log('Fame distribution:', fameBuckets);
  console.log('Physical-boosted places:', finalPlaces.filter((p) => p.featBoost).length);
  console.log('Coastal places:', finalPlaces.filter((p) => p.coast).length);
  console.log('Rivers with geom:', physical.filter((p) => p.kind === 'river' && p.geom).length, '/', physical.filter((p) => p.kind === 'river').length);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
