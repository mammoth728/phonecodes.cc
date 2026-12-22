#!/usr/bin/env node
/**
 * Builds a comprehensive 3-level place-name database across all 50 countries:
 *  - Leaf area codes (placeName) from curated overrides + libphonenumber + GeoNames spatial lookup
 *  - Level-1 & Level-2 prefix groups (groupNames) from curated overrides + top cities synthesis
 *  - Compact global search index at data/place-index.json
 */

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildGroups, pointInMultiPolygon } from '../lib/map-core.js';

const CACHE_DIR = '/tmp/lpc-place-cache';
const LIBPHONE_BASE = 'https://raw.githubusercontent.com/google/libphonenumber/master/resources/geocoding';
const GEONAMES_CITIES_URL = 'https://download.geonames.org/export/dump/cities15000.zip';
const GEONAMES_ADMIN1_URL = 'https://download.geonames.org/export/dump/admin1CodesASCII.txt';

// Countries where GeoNames polygon top-cities produce cleaner area-code names than libphonenumber
const PREFER_GEONAMES_SLUGS = new Set([
  'au',
  'br',
  'de',
  'fr',
  'my',
  'hu',
  'ec',
  'se',
  'at',
  'pt',
  'bg',
  'si',
  'nz',
  'co',
  'hr',
]);

// Countries that benefit from pairing top 2 major cities ("City1 / City2") when comparable in size
const PAIR_TOP_TWO_SLUGS = new Set([
  'de',
  'fr',
  'nl',
  'be',
  'se',
  'at',
  'pt',
  'ec',
  'co',
  'hr',
  'si',
  'bg',
  'nz',
  'au',
]);

function haversineKm(lon1, lat1, lon2, lat2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  let dLon = lon2 - lon1;
  if (dLon > 180) dLon -= 360;
  if (dLon < -180) dLon += 360;
  dLon = toRad(dLon);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

async function ensureCachedFile(relPath, url) {
  const fullPath = path.join(CACHE_DIR, relPath);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  try {
    await fs.stat(fullPath);
    return { path: fullPath, cached: true };
  } catch {
    // download needed
  }
  const res = await fetch(url);
  if (res.status === 404) {
    await fs.writeFile(fullPath, '');
    return { path: fullPath, missing: true };
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(fullPath, buf);
  return { path: fullPath, cached: false };
}

function parseLibphonenumberText(txt) {
  const map = new Map();
  if (!txt) return map;
  for (const line of txt.split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('|');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (key && val) map.set(key, val);
  }
  return map;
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

function parseGeoNamesCities(txt) {
  const byIso = new Map();
  for (const line of txt.split('\n')) {
    if (!line) continue;
    const cols = line.split('\t');
    if (cols.length < 15) continue;
    const name = (cols[1] || '').trim();
    const asciiName = (cols[2] || '').trim();
    const lat = Number(cols[4]);
    const lon = Number(cols[5]);
    const iso2 = (cols[8] || '').trim().toUpperCase();
    const admin1 = (cols[10] || '').trim();
    const fcode = (cols[7] || '').trim();
    const pop = Number(cols[14]) || 0;
    if (!iso2 || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (!byIso.has(iso2)) byIso.set(iso2, []);
    byIso.get(iso2).push({
      name: name || asciiName,
      asciiName,
      lat,
      lon,
      iso2,
      admin1Key: admin1 ? `${iso2}.${admin1}` : '',
      fcode,
      pop,
    });
  }
  for (const list of byIso.values()) {
    list.sort((a, b) => b.pop - a.pop);
  }
  return byIso;
}

function cityInFeature(city, feat) {
  const [minLon, minLat, maxLon, maxLat] = feat.bbox || [-180, -90, 180, 90];
  if (city.lat < minLat || city.lat > maxLat) return false;
  const coords = feat.geometry?.coordinates;
  if (!coords) return false;
  const candidateLons = [city.lon];
  if (city.lon < 0 && maxLon > 180) candidateLons.push(city.lon + 360);
  if (city.lon > 0 && minLon < -180) candidateLons.push(city.lon - 360);
  for (const lon of candidateLons) {
    if (lon >= minLon && lon <= maxLon && pointInMultiPolygon(lon, city.lat, coords)) {
      return true;
    }
  }
  return false;
}

function findSpatialMatchesForFeature(feat, countryCities, admin1Map) {
  const inside = [];
  for (const city of countryCities) {
    if (cityInFeature(city, feat)) {
      inside.push(city);
      if (inside.length >= 6) break;
    }
  }

  let nearest = null;
  let nearestKm = Infinity;
  if (feat.label && feat.label.length >= 2) {
    const [lblLon, lblLat] = feat.label;
    for (const city of countryCities) {
      const km = haversineKm(lblLon, lblLat, city.lon, city.lat);
      if (km < nearestKm) {
        nearestKm = km;
        nearest = city;
      }
    }
  }

  const nearestAdmin1 = nearest?.admin1Key ? admin1Map.get(nearest.admin1Key) || '' : '';
  return { inside, nearest, nearestKm, nearestAdmin1 };
}

function cleanPlaceLabel(raw, slug) {
  if (!raw) return '';
  let s = String(raw).trim();
  // Strip trailing " - XX" state suffixes from Brazilian libphonenumber entries if ever used
  s = s.replace(/\s+-\s+[A-Z]{2}$/, '');
  // Clean " Oblast", " Krai", " Republic of " verbosity while keeping identity
  if (slug === 'ru-3digit') {
    s = s
      .replace(/^Republic of\s+/i, '')
      .replace(/^Udmurtian Republic$/i, 'Udmurtia')
      .replace(/^Chuvashian Republic$/i, 'Chuvashia')
      .replace(/\s+Oblast$/i, '')
      .replace(/\s+Autonomous Okrug$/i, '')
      .replace(/\s+autonomous oblast$/i, '')
      .replace(/\/.*$/, (m) => m);
  }
  // Collapse identical "City, City" -> "City" (common in Japan / Argentina)
  if (s.includes(',')) {
    const commaParts = s.split(',').map((p) => p.trim()).filter(Boolean);
    if (commaParts.length === 2 && commaParts[0].toLowerCase() === commaParts[1].toLowerCase()) {
      s = commaParts[0];
    }
  }
  if (slug === 'jp') {
    // e.g. "Sapporo, Hokkaido" -> keep if <= 30 chars, else just city or clean pref
    if (s.length > 32) s = s.split(',')[0].trim();
  }
  if (slug === 'mx-3digit') {
    const parts = s.split(',').map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2 && s.length > 28) {
      s = parts[0];
    }
  }
  if (slug === 'id') {
    s = s.replace(/\s+Regency$/i, '').replace(/\s+City$/i, '');
  }
  // Truncate excessively long multi-town slash lists
  if (s.length > 42 && s.includes('/')) {
    const parts = s.split('/').map((p) => p.trim()).filter(Boolean);
    let built = parts[0];
    for (let i = 1; i < parts.length; i++) {
      if ((built + ' / ' + parts[i]).length <= 38) {
        built += ' / ' + parts[i];
      } else {
        break;
      }
    }
    s = built;
  }
  if (s.length > 42 && s.includes(',')) {
    const parts = s.split(',').map((p) => p.trim()).filter(Boolean);
    s = parts.slice(0, 2).join(', ');
    if (s.length > 42) s = parts[0];
  }
  return s.trim();
}

function getCandidateCodeTokens(feat, slug) {
  const tokens = [];
  const raw = String(feat.code || '');
  const parts = raw
    .split(/[\/,]/)
    .map((p) => p.trim())
    .filter(Boolean);
  for (const p of parts) {
    const digits = p.replace(/\D/g, '');
    if (digits) tokens.push(digits);
  }
  if (feat.codeDigits && !tokens.includes(feat.codeDigits)) {
    tokens.push(feat.codeDigits);
  }
  // Special prefixes: Hungary uses 06x locally, international is +36 + x
  if (slug === 'hu') {
    return tokens.map((d) => d.replace(/^06/, '')).filter(Boolean);
  }
  return tokens;
}

function lookupLibphonenumber(feat, slug, cc, primaryMap, secondaryMap = null) {
  if (!primaryMap || primaryMap.size === 0) return '';
  const tokens = getCandidateCodeTokens(feat, slug);

  const tryMap = (map) => {
    if (!map || map.size === 0) return '';
    for (const d of tokens) {
      const stripped = d.replace(/^0+/, '');
      const candidates = [];
      if (slug === 'it-3digit') {
        candidates.push(cc + d);
      } else if (slug === 'ro') {
        candidates.push(`${cc}2${stripped}`, `${cc}3${stripped}`, `${cc}${stripped}`);
      } else {
        if (stripped) candidates.push(cc + stripped);
        candidates.push(cc + d);
      }

      // 1. Exact match
      for (const k of candidates) {
        if (map.has(k)) return map.get(k);
      }
      // 2. Most frequent / first descendant prefix (when area code has longer sub-entries)
      for (const k of candidates) {
        const hits = new Map();
        for (const [mk, mv] of map.entries()) {
          if (mk.startsWith(k)) {
            hits.set(mv, (hits.get(mv) || 0) + 1);
          }
        }
        if (hits.size > 0) {
          const sorted = [...hits.entries()].sort((a, b) => b[1] - a[1]);
          return sorted[0][0];
        }
      }
      // 3. Shorter parent prefix (max 1 digit shorter if >= 2 digits)
      for (const k of candidates) {
        if (k.length > cc.length + 1) {
          const parent = k.slice(0, -1);
          if (map.has(parent)) return map.get(parent);
        }
      }
    }
    return '';
  };

  return tryMap(primaryMap) || tryMap(secondaryMap) || '';
}

function formatGeoNamesCities(inside, slug) {
  if (!inside || inside.length === 0) return '';
  const first = inside[0];
  if (PAIR_TOP_TWO_SLUGS.has(slug) && inside.length >= 2) {
    const second = inside[1];
    if (
      second.name !== first.name &&
      second.pop >= first.pop * 0.4 &&
      `${first.name} / ${second.name}`.length <= 36
    ) {
      return `${first.name} / ${second.name}`;
    }
  }
  return first.name;
}

const MX_STATE_TO_ABBR = new Map([
  ['aguascalientes', 'AGS'],
  ['baja california', 'BC'],
  ['baja california sur', 'BCS'],
  ['campeche', 'CAMP'],
  ['chiapas', 'CHIS'],
  ['chihuahua', 'CHIH'],
  ['coahuila', 'COAH'],
  ['colima', 'COL'],
  ['durango', 'DGO'],
  ['estado de mexico', 'MEX'],
  ['guanajuato', 'GTO'],
  ['guerrero', 'GRO'],
  ['hidalgo', 'HGO'],
  ['jalisco', 'JAL'],
  ['jalisco/zacatecas', 'JAL/ZAC'],
  ['michoacan', 'MICH'],
  ['morelos', 'MOR'],
  ['nayarit', 'NAY'],
  ['nuevo leon', 'NL'],
  ['oaxaca', 'OAX'],
  ['puebla', 'PUE'],
  ['puebla/veracruz', 'PUE/VER'],
  ['queretaro', 'QRO'],
  ['quintana roo', 'QROO'],
  ['san luis potosi', 'SLP'],
  ['sinaloa', 'SIN'],
  ['sonora', 'SON'],
  ['tabasco', 'TAB'],
  ['tamaulipas', 'TAMPS'],
  ['tlaxcala', 'TLAX'],
  ['veracruz', 'VER'],
  ['yucatan', 'YUC'],
  ['zacatecas', 'ZAC'],
]);

function normAscii(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function cleanMxCityName(raw) {
  let s = String(raw || '').trim();
  s = s
    .replace(/^Santiago de Querétaro$/i, 'Querétaro')
    .replace(/^Heroica\s+/i, '')
    .replace(/^Victoria de Durango$/i, 'Durango')
    .replace(/\s+de Córdova y Ordóñez$/i, '')
    .replace(/\s+de Porfirio Díaz$/i, '')
    .replace(/\s+de Matamoros$/i, '')
    .replace(/\s+\(La Doce\)$/i, '')
    .trim();
  return s;
}

function resolveLeafPlaceName(feat, entry, spatial, primaryLib, secondaryLib, overrides) {
  const slug = entry.slug;
  const codeOverride = overrides.codes?.[slug]?.[feat.code];
  if (codeOverride) return codeOverride;
  if ((slug === 'gb' || slug === 'cn' || slug === 'ca' || slug === 'us') && feat.placeName) {
    return feat.placeName;
  }

  const cc = (entry.callingCode || '').replace(/\D/g, '');
  const libRaw = lookupLibphonenumber(feat, slug, cc, primaryLib, secondaryLib);
  const libClean = cleanPlaceLabel(libRaw, slug);
  const geoCity = formatGeoNamesCities(spatial.inside, slug);

  if (PREFER_GEONAMES_SLUGS.has(slug)) {
    if (geoCity) return geoCity;
    if (libClean) return libClean;
    if (spatial.nearest && spatial.nearestKm <= 140) return spatial.nearest.name;
    if (spatial.nearestAdmin1) return spatial.nearestAdmin1;
    if (spatial.nearest) return `near ${spatial.nearest.name}`;
    return '';
  }

  // Countries where libphonenumber is exact & authoritative
  if (slug === 'mx-3digit' && libClean) {
    const stateAbbr = MX_STATE_TO_ABBR.get(normAscii(libClean));
    if (stateAbbr) {
      const solidInside = spatial.inside.find((c) => c.fcode !== 'PPLX') || spatial.inside[0];
      const chosen =
        solidInside || (spatial.nearest && spatial.nearestKm <= 55 ? spatial.nearest : null);
      if (chosen?.name) {
        const city = cleanMxCityName(chosen.name);
        return `${city}, ${stateAbbr}`;
      }
    }
  }

  if (libClean) {
    // If libphonenumber is just a republic/region name (e.g. Buryatia, Khakassia) and we have the capital city inside
    if (
      spatial.inside.length > 0 &&
      /(Republic|Buryatia|Khakassia|Tuva|Karelia|Kalmykia|Mordovia|Udmurtia|Chuvashia|Mari El|Adygea|Dagestan|Ingushetia|Chechnya|North Ossetia|Kabardino|Karachay|Bashkortostan|Tatarstan|Sakha|Yamalo|Khanty|Chukotka|Kamchatka|Primorsky|Khabarovsk|Zabaykalsky|Krasnoyarsk|Altai|Komi)/i.test(
        libClean
      )
    ) {
      const topCity = spatial.inside[0].name;
      if (
        topCity &&
        !libClean.toLowerCase().includes(topCity.toLowerCase()) &&
        `${topCity} (${libClean})`.length <= 38
      ) {
        return `${topCity} (${libClean})`;
      }
    }
    // For Italy it/39 fallback where state/province vs English city is good, clean up
    return libClean;
  }

  if (geoCity) return geoCity;
  if (spatial.nearest && spatial.nearestKm <= 140) return spatial.nearest.name;
  if (spatial.nearestAdmin1) return spatial.nearestAdmin1;
  if (spatial.nearest) return `near ${spatial.nearest.name}`;
  return '';
}

function synthesizeGroupName(group, slug, spatialByKey, overrides) {
  const manual = overrides.groups?.[slug]?.[group.prefix];
  if (manual) return manual;

  // For single-feature groups whose leaf code has a curated override, reuse it instead of
  // synthesizing raw GeoNames suburbs/diacritics.
  if (
    group.features.length === 1 &&
    group.features[0].placeName &&
    overrides.codes?.[slug]?.[group.features[0].code]
  ) {
    return group.features[0].placeName;
  }

  // Pick top 2–3 most populous GeoNames cities inside features of this group
  const cityByName = new Map();
  for (const feat of group.features) {
    const sp = spatialByKey.get(feat.key);
    if (!sp) continue;
    for (const c of sp.inside) {
      if (c.fcode === 'PPLX') continue;
      // Skip sub-city districts (Budapest III. kerület, Circoiscrizione II, ...)
      if (/kerület|circ[o]?i?scrizione|municipio|arrondissement|district\b|borough/i.test(c.name)) continue;
      const prev = cityByName.get(c.name);
      if (!prev || c.pop > prev.pop) cityByName.set(c.name, c);
    }
  }
  const candidates = [...cityByName.values()].sort((a, b) => b.pop - a.pop);
  if (candidates.length > 0) {
    // Spread the picks: biggest city first, then cities that are both sizeable and far from
    // those already chosen. Seats of government (capitals, admin seats) get a bonus so a
    // regional capital like Tripoli isn't dropped just because Patras/Kalamata are bigger.
    const seatBonus = (c) =>
      c.fcode === 'PPLC' || c.fcode === 'PPLA' ? 1.8 : c.fcode === 'PPLA2' ? 1.4 : 1;
    const chosen = [candidates[0]];
    while (chosen.length < 3 && chosen.length < candidates.length) {
      let best = null;
      let bestScore = 0;
      for (const c of candidates) {
        if (chosen.includes(c)) continue;
        if (c.pop < chosen[0].pop * 0.06) continue;
        const minKm = Math.min(...chosen.map((x) => haversineKm(c.lon, c.lat, x.lon, x.lat)));
        const score = Math.sqrt(c.pop) * Math.min(1, minKm / 80) * seatBonus(c);
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
      if (!best) break;
      chosen.push(best);
    }
    chosen.sort((a, b) => b.pop - a.pop);
    const rankedCities = chosen.map((c) => c.name);
    let out = rankedCities[0];
    for (let i = 1; i < rankedCities.length; i++) {
      if ((out + ', ' + rankedCities[i]).length <= 44) {
        out += ', ' + rankedCities[i];
      }
    }
    return out;
  }

  // Fallback to top distinct leaf placeNames
  const seen = [];
  for (const feat of group.features) {
    const pn = feat.placeName;
    if (!pn) continue;
    const base = pn.split(' / ')[0].replace(/\s*\([^)]*\)\s*/g, '').trim();
    if (base && !seen.includes(base)) seen.push(base);
    if (seen.length >= 3) break;
  }
  if (seen.length > 0) {
    let out = seen[0];
    for (let i = 1; i < seen.length; i++) {
      if ((out + ', ' + seen[i]).length <= 44) out += ', ' + seen[i];
    }
    return out;
  }
  return '';
}

async function main() {
  const root = process.cwd();
  const countries = JSON.parse(await fs.readFile(path.join(root, 'data', 'countries.json'), 'utf8'));
  const overrides = JSON.parse(
    await fs.readFile(path.join(root, 'data', 'place-name-overrides.json'), 'utf8')
  );

  await fs.mkdir(CACHE_DIR, { recursive: true });

  // 1. Download/load libphonenumber files
  const uniqueCcs = [...new Set(countries.map((c) => (c.callingCode || '').replace(/\D/g, '')).filter(Boolean))];
  const libMaps = new Map();
  let dlCount = 0;
  for (const cc of uniqueCcs) {
    const info = await ensureCachedFile(`libphone/en/${cc}.txt`, `${LIBPHONE_BASE}/en/${cc}.txt`);
    if (!info.cached && !info.missing) dlCount++;
    const txt = fsSync.readFileSync(info.path, 'utf8');
    libMaps.set(`en/${cc}`, parseLibphonenumberText(txt));
  }
  const itInfo = await ensureCachedFile('libphone/it/39.txt', `${LIBPHONE_BASE}/it/39.txt`);
  if (!itInfo.cached && !itInfo.missing) dlCount++;
  libMaps.set('it/39', parseLibphonenumberText(fsSync.readFileSync(itInfo.path, 'utf8')));

  // 2. Download/load GeoNames cities15000 + admin1CodesASCII
  const citiesTxtPath = path.join(CACHE_DIR, 'cities15000.txt');
  let citiesTxtExists = false;
  try {
    citiesTxtExists = (await fs.stat(citiesTxtPath)).size > 0;
  } catch {}
  if (!citiesTxtExists) {
    const zipInfo = await ensureCachedFile('cities15000.zip', GEONAMES_CITIES_URL);
    if (!zipInfo.cached) dlCount++;
    execFileSync('unzip', ['-o', zipInfo.path, '-d', CACHE_DIR], { stdio: 'ignore' });
  }
  const admin1Info = await ensureCachedFile('admin1CodesASCII.txt', GEONAMES_ADMIN1_URL);
  if (!admin1Info.cached) dlCount++;

  const admin1Map = parseAdmin1(await fs.readFile(admin1Info.path, 'utf8'));
  const citiesByIso = parseGeoNamesCities(await fs.readFile(citiesTxtPath, 'utf8'));
  let mxFineCities = null;
  try {
    const c5000Path = path.join(CACHE_DIR, 'cities5000.txt');
    const c5000Txt = await fs.readFile(c5000Path, 'utf8');
    mxFineCities = parseGeoNamesCities(c5000Txt).get('MX') || null;
  } catch {}

  console.log(
    `Loaded cache (new downloads: ${dlCount}): ${uniqueCcs.length} libphonenumber maps, ${citiesByIso.size} GeoNames countries`
  );

  // 3. Process all 50 countries
  let totalCodes = 0;
  let namedCodes = 0;
  let totalGroups = 0;
  let namedGroups = 0;
  const unnamedList = [];

  const indexGroups = [];
  const indexCodes = [];

  for (const entry of countries) {
    const filePath = path.join(root, entry.file);
    const quiz = JSON.parse(await fs.readFile(filePath, 'utf8'));
    const cc = (entry.callingCode || '').replace(/\D/g, '');
    const primaryLib = libMaps.get(`en/${cc}`);
    const secondaryLib = entry.slug === 'it-3digit' ? libMaps.get('it/39') : null;
    const iso2 = entry.slug.split('-')[0].toUpperCase();
    const countryCities =
      entry.slug === 'mx-3digit' && mxFineCities ? mxFineCities : citiesByIso.get(iso2) || [];

    const spatialByKey = new Map();
    for (const feat of quiz.features) {
      totalCodes++;
      const spatial = findSpatialMatchesForFeature(feat, countryCities, admin1Map);
      spatialByKey.set(feat.key, spatial);
      const pn = resolveLeafPlaceName(feat, entry, spatial, primaryLib, secondaryLib, overrides);
      if (pn) {
        feat.placeName = pn;
        namedCodes++;
      } else {
        delete feat.placeName;
        unnamedList.push(`${entry.slug}:${feat.code}`);
      }
    }

    // Build L1 & L2 group names
    const lens = entry.availablePrefixLens || [entry.defaultPrefixLen || 1];
    const numLens = lens.filter((x) => typeof x === 'number');
    const groupNames = {};

    const l0Groups = buildGroups(quiz.features, lens[0]);
    for (const g of l0Groups) {
      totalGroups++;
      const gn = synthesizeGroupName(g, entry.slug, spatialByKey, overrides);
      if (gn) {
        groupNames[g.prefix] = gn;
        namedGroups++;
        indexGroups.push({
          s: entry.slug,
          p: g.prefix,
          lbl: g.label,
          l: lens[0],
          n: gn,
        });
      }
    }

    if (numLens.length >= 2) {
      const l1Groups = buildGroups(quiz.features, numLens[1]);
      for (const g of l1Groups) {
        totalGroups++;
        const gn = synthesizeGroupName(g, entry.slug, spatialByKey, overrides);
        if (gn) {
          groupNames[g.prefix] = gn;
          namedGroups++;
          if (!indexGroups.some((ig) => ig.s === entry.slug && ig.p === g.prefix)) {
            indexGroups.push({
              s: entry.slug,
              p: g.prefix,
              lbl: g.label,
              l: numLens[1],
              n: gn,
            });
          }
        }
      }
    }

    quiz.groupNames = groupNames;
    await fs.writeFile(filePath, JSON.stringify(quiz));

    // Populate compact search index for codes
    for (const feat of quiz.features) {
      const digits = feat.codeDigits || feat.code || '';
      const p1 = typeof lens[0] === 'number' ? digits.slice(0, lens[0]) : feat.customGroup || feat.prefix || '';
      const p2 = numLens.length >= 2 ? digits.slice(0, numLens[1]) : '';
      const ll =
        feat.label && feat.label.length >= 2
          ? [Number(feat.label[0].toFixed(3)), Number(feat.label[1].toFixed(3))]
          : null;
      const item = {
        s: entry.slug,
        c: feat.code,
        k: feat.key,
        p1,
      };
      if (p2 && p2 !== p1) item.p2 = p2;
      if (feat.placeName) item.n = feat.placeName;
      if (ll) item.ll = ll;
      indexCodes.push(item);
    }
  }

  const indexOut = {
    version: 1,
    generatedAt: new Date().toISOString(),
    groups: indexGroups,
    codes: indexCodes,
  };
  const indexPath = path.join(root, 'data', 'place-index.json');
  await fs.writeFile(indexPath, JSON.stringify(indexOut));
  const indexKb = ((await fs.stat(indexPath)).size / 1024).toFixed(1);

  console.log(`\n=== Place-Name DB Audit ===`);
  console.log(`Leaf codes named : ${namedCodes}/${totalCodes} (${((namedCodes / totalCodes) * 100).toFixed(1)}%)`);
  console.log(`Groups named     : ${namedGroups}/${totalGroups} (${((namedGroups / totalGroups) * 100).toFixed(1)}%)`);
  console.log(`Search index     : ${indexPath} (${indexKb} KB, ${indexGroups.length} groups, ${indexCodes.length} codes)`);
  if (unnamedList.length) {
    console.log(`Unnamed features (${unnamedList.length}):`, unnamedList.join(', '));
  }

  // Spot checks
  for (const slug of ['ru-3digit', 'br', 'it-3digit', 'fr', 'de', 'au', 'my', 'mx-3digit', 'jp']) {
    const q = JSON.parse(await fs.readFile(path.join(root, 'data', `${slug}.json`), 'utf8'));
    const sample = q.features
      .slice(0, 5)
      .map((f) => `${f.code}=${f.placeName || '?'}`)
      .join(' | ');
    const gSample = Object.entries(q.groupNames || {})
      .slice(0, 4)
      .map(([k, v]) => `${k}:${v}`)
      .join(' | ');
    console.log(`\n[${slug}]`);
    console.log(`  groups: ${gSample}`);
    console.log(`  codes : ${sample}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
