#!/usr/bin/env node
/**
 * Imports Canada (ca) and USA (us) NANP (+1) phone-code maps from geo.emily.bz,
 * fixes Aleutian antimeridian wrapping in Alaska, assigns geographic Province/Region
 * (Canada: 5 groups) and US Census Division (USA: 9 groups) with noNumericPattern: true,
 * and populates clean city/state placeNames from Google libphonenumber (+1) + GeoNames.
 */

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { pointInMultiPolygon } from '../lib/map-core.js';
import {
  computeBbox,
  findLabelPoint,
  normalizeMultiPolygon,
  round4,
  roundCoords,
} from './import-emily.mjs';

const CACHE_DIR = '/tmp/lpc-na-cache';
const LIBPHONE_1_URL =
  'https://raw.githubusercontent.com/google/libphonenumber/master/resources/geocoding/en/1.txt';
const GEONAMES_DIR = '/tmp/lpc-place-cache';

const US_STATE_NAME_TO_ABBR = {
  alabama: 'AL',
  alaska: 'AK',
  arizona: 'AZ',
  arkansas: 'AR',
  california: 'CA',
  colorado: 'CO',
  connecticut: 'CT',
  delaware: 'DE',
  'district of columbia': 'DC',
  'washington, d.c.': 'DC',
  florida: 'FL',
  georgia: 'GA',
  hawaii: 'HI',
  idaho: 'ID',
  illinois: 'IL',
  indiana: 'IN',
  iowa: 'IA',
  kansas: 'KS',
  kentucky: 'KY',
  louisiana: 'LA',
  maine: 'ME',
  maryland: 'MD',
  massachusetts: 'MA',
  michigan: 'MI',
  minnesota: 'MN',
  mississippi: 'MS',
  missouri: 'MO',
  montana: 'MT',
  nebraska: 'NE',
  nevada: 'NV',
  'new hampshire': 'NH',
  'new jersey': 'NJ',
  'new mexico': 'NM',
  'new york': 'NY',
  'north carolina': 'NC',
  'north dakota': 'ND',
  ohio: 'OH',
  oklahoma: 'OK',
  oregon: 'OR',
  pennsylvania: 'PA',
  'rhode island': 'RI',
  'south carolina': 'SC',
  'south dakota': 'SD',
  tennessee: 'TN',
  texas: 'TX',
  utah: 'UT',
  vermont: 'VT',
  virginia: 'VA',
  washington: 'WA',
  'west virginia': 'WV',
  wisconsin: 'WI',
  wyoming: 'WY',
};

const CA_PROV_NAME_TO_ABBR = {
  alberta: 'AB',
  'british columbia': 'BC',
  manitoba: 'MB',
  'new brunswick': 'NB',
  'newfoundland and labrador': 'NL',
  newfoundland: 'NL',
  'northwest territories': 'NT',
  'nova scotia': 'NS',
  nunavut: 'NU',
  ontario: 'ON',
  'prince edward island': 'PE',
  quebec: 'QC',
  québec: 'QC',
  saskatchewan: 'SK',
  yukon: 'YT',
};

const US_DIVISIONS = [
  { group: 'New England', order: 1, states: ['CT', 'ME', 'MA', 'NH', 'RI', 'VT'] },
  { group: 'Mid-Atlantic', order: 2, states: ['NJ', 'NY', 'PA'] },
  { group: 'South Atlantic', order: 3, states: ['DE', 'DC', 'FL', 'GA', 'MD', 'NC', 'SC', 'VA', 'WV'] },
  { group: 'East North Central', order: 4, states: ['IL', 'IN', 'MI', 'OH', 'WI'] },
  { group: 'West North Central', order: 5, states: ['IA', 'KS', 'MN', 'MO', 'NE', 'ND', 'SD'] },
  { group: 'East South Central', order: 6, states: ['AL', 'KY', 'MS', 'TN'] },
  { group: 'West South Central', order: 7, states: ['AR', 'LA', 'OK', 'TX'] },
  { group: 'Mountain', order: 8, states: ['AZ', 'CO', 'ID', 'MT', 'NV', 'NM', 'UT', 'WY'] },
  { group: 'Pacific', order: 9, states: ['AK', 'CA', 'HI', 'OR', 'WA'] },
  { group: 'Territories', order: 10, states: ['PR', 'VI', 'GU', 'MP', 'AS'] },
];

const US_TERRITORY_NPAS = {
  340: { state: 'VI', place: 'U.S. Virgin Islands' },
  670: { state: 'MP', place: 'Northern Mariana Islands' },
  671: { state: 'GU', place: 'Guam' },
  684: { state: 'AS', place: 'American Samoa' },
  787: { state: 'PR', place: 'Puerto Rico' },
  939: { state: 'PR', place: 'Puerto Rico' },
};

const CA_REGIONS = [
  { group: 'West (BC & AB)', order: 1, provs: ['BC', 'AB'] },
  { group: 'Prairies (SK & MB)', order: 2, provs: ['SK', 'MB'] },
  { group: 'Ontario', order: 3, provs: ['ON'] },
  { group: 'Quebec', order: 4, provs: ['QC'] },
  { group: 'Atlantic & North', order: 5, provs: ['NB', 'NS', 'PE', 'NL', 'YT', 'NT', 'NU'] },
];

// Explicit fallback NPAs if not a 3-digit key directly in libphonenumber or missing
const CA_NPA_FALLBACK = {
  867: { prov: 'YT', place: 'Northern Canada (YT/NT/NU)' },
  902: { prov: 'NS', place: 'Halifax, NS & PEI' },
  506: { prov: 'NB', place: 'New Brunswick' },
  709: { prov: 'NL', place: "St. John's, NL" },
};

const US_SINGLE_STATE_LABELS = {
  AK: 'Alaska',
  HI: 'Hawaii',
  DE: 'Delaware',
  DC: 'Washington, D.C.',
  ID: 'Idaho',
  ME: 'Maine',
  MT: 'Montana',
  NH: 'New Hampshire',
  NM: 'New Mexico',
  ND: 'North Dakota',
  RI: 'Rhode Island',
  SD: 'South Dakota',
  VT: 'Vermont',
  WV: 'West Virginia',
  WY: 'Wyoming',
};

async function ensureCached(relPath, url) {
  const fullPath = path.join(CACHE_DIR, relPath);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  try {
    await fs.stat(fullPath);
    return fs.readFile(fullPath, 'utf8');
  } catch {
    // fetch needed
  }
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const txt = await res.text();
  await fs.writeFile(fullPath, txt, 'utf8');
  return txt;
}

function parseLibphoneNanp(txt) {
  const npaMap = new Map();
  for (const line of txt.split('\n')) {
    const m = line.match(/^1(\d{3})\|(.+)$/);
    if (m && !npaMap.has(m[1])) {
      npaMap.set(m[1], m[2].trim());
    }
  }
  return npaMap;
}

function loadGeoNames(isoWanted) {
  const citiesPath = path.join(GEONAMES_DIR, 'cities15000.txt');
  const admin1Path = path.join(GEONAMES_DIR, 'admin1CodesASCII.txt');
  const admin1Map = new Map();
  if (fsSync.existsSync(admin1Path)) {
    for (const line of fsSync.readFileSync(admin1Path, 'utf8').split('\n')) {
      const cols = line.split('\t');
      if (cols.length >= 2) admin1Map.set(cols[0].trim(), cols[1].trim());
    }
  }
  const byIso = new Map(isoWanted.map((iso) => [iso, []]));
  if (fsSync.existsSync(citiesPath)) {
    for (const line of fsSync.readFileSync(citiesPath, 'utf8').split('\n')) {
      const cols = line.split('\t');
      if (cols.length < 15) continue;
      const iso2 = (cols[8] || '').trim().toUpperCase();
      if (!byIso.has(iso2)) continue;
      byIso.get(iso2).push({
        name: (cols[1] || cols[2] || '').trim(),
        lat: Number(cols[4]),
        lon: Number(cols[5]),
        admin1: (cols[10] || '').trim(),
        admin1Name: admin1Map.get(`${iso2}.${(cols[10] || '').trim()}`) || '',
        pop: Number(cols[14]) || 0,
      });
    }
    for (const list of byIso.values()) list.sort((a, b) => b.pop - a.pop);
  }
  return byIso;
}

function shiftNorthAmericaWest(coords) {
  return coords.map((poly) =>
    poly.map((ring) =>
      ring.map(([lon, lat]) => [round4(lon > 0 ? lon - 360 : lon), round4(lat)])
    )
  );
}

function cleanCodeText(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/\s*\n+\s*/g, '/')
    .replace(/â€‘|\u2011|\u2013|\u2014/g, '-');
}

function findTopCityInside(bbox, coords, cities) {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  for (const c of cities) {
    const cands = [c.lon];
    if (c.lon > 0 && minLon < -180) cands.push(c.lon - 360);
    for (const lon of cands) {
      if (lon >= minLon && lon <= maxLon && c.lat >= minLat && c.lat <= maxLat) {
        if (pointInMultiPolygon(lon, c.lat, coords)) return c;
      }
    }
  }
  return null;
}

function resolveUsInfo(npaList, topCity, npaMap) {
  for (const npa of npaList) {
    if (US_TERRITORY_NPAS[npa]) {
      return {
        customGroup: 'Territories',
        customGroupOrder: 10,
        placeName: US_TERRITORY_NPAS[npa].place,
        isInset: true,
      };
    }
  }
  let stateAbbr = topCity?.admin1 || '';
  let libPlace = '';
  for (const npa of npaList) {
    const val = npaMap.get(npa);
    if (!val) continue;
    libPlace = val;
    const m = val.match(/,\s*([A-Z]{2})\b/);
    if (m) {
      stateAbbr = m[1];
      break;
    }
    const lower = val.toLowerCase();
    if (US_STATE_NAME_TO_ABBR[lower]) {
      stateAbbr = US_STATE_NAME_TO_ABBR[lower];
      break;
    }
  }

  let div = US_DIVISIONS.find((d) => d.states.includes(stateAbbr));
  if (!div) {
    div = US_DIVISIONS[8]; // safe fallback
  }

  let placeName = '';
  if (libPlace && /,\s*[A-Z]{2}\b/.test(libPlace)) {
    placeName = libPlace;
  } else if (US_SINGLE_STATE_LABELS[stateAbbr] && (!topCity || topCity.pop < 250000)) {
    placeName = US_SINGLE_STATE_LABELS[stateAbbr];
  } else if (topCity && stateAbbr) {
    placeName = `${topCity.name}, ${stateAbbr}`;
  } else if (libPlace) {
    placeName = libPlace;
  } else if (topCity) {
    placeName = topCity.name;
  } else {
    placeName = div.group;
  }

  // Keep concise
  if (placeName.length > 36 && placeName.includes('/')) {
    placeName = placeName.split('/')[0].trim();
  }
  return { customGroup: div.group, customGroupOrder: div.order, placeName, isInset: false };
}

function resolveCaInfo(npaList, topCity, npaMap) {
  let provAbbr = topCity ? CA_PROV_NAME_TO_ABBR[topCity.admin1Name?.toLowerCase()] || '' : '';
  let libPlace = '';
  for (const npa of npaList) {
    if (CA_NPA_FALLBACK[npa]) {
      provAbbr = CA_NPA_FALLBACK[npa].prov;
      libPlace = CA_NPA_FALLBACK[npa].place;
      break;
    }
    const val = npaMap.get(npa);
    if (!val) continue;
    libPlace = val;
    const m = val.match(/,\s*([A-Z]{2})\b/);
    if (m) {
      provAbbr = m[1];
      break;
    }
    const lower = val.toLowerCase();
    if (CA_PROV_NAME_TO_ABBR[lower]) {
      provAbbr = CA_PROV_NAME_TO_ABBR[lower];
      break;
    }
  }

  let reg = CA_REGIONS.find((r) => r.provs.includes(provAbbr)) || CA_REGIONS[2];
  let placeName = '';
  if (libPlace && /,\s*[A-Z]{2}\b/.test(libPlace)) {
    placeName = libPlace;
  } else if (topCity && provAbbr) {
    placeName = `${topCity.name}, ${provAbbr}`;
  } else if (libPlace) {
    placeName = libPlace;
  } else if (topCity) {
    placeName = topCity.name;
  } else {
    placeName = reg.group;
  }

  return { customGroup: reg.group, customGroupOrder: reg.order, placeName };
}

async function buildCountry(slug, url, npaMap, cities, isCanada) {
  const html = await ensureCached(`${slug}.html`, url);
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) throw new Error(`Missing __NEXT_DATA__ in ${url}`);
  const rawGeoJSONs = JSON.parse(m[1])?.props?.pageProps?.geoJSONs;
  if (!Array.isArray(rawGeoJSONs) || rawGeoJSONs.length === 0) {
    throw new Error(`No geoJSONs in ${url}`);
  }

  const byCode = new Map();
  for (const item of rawGeoJSONs) {
    const code = cleanCodeText(item.properties?.display?.value);
    if (!code) continue;
    const coords = shiftNorthAmericaWest(roundCoords(normalizeMultiPolygon(item.geometry), false));
    if (!byCode.has(code)) {
      byCode.set(code, []);
    }
    byCode.get(code).push(...coords);
  }

  const features = [];
  for (const [code, coords] of byCode.entries()) {
    const npaList = code
      .split(/[\/,]/)
      .map((s) => s.replace(/\D/g, ''))
      .filter((d) => d.length === 3);
    const codeDigits = npaList[0] || code.replace(/\D/g, '');
    const bbox = computeBbox(coords);
    const { label, labelRadius } = findLabelPoint(coords);
    const topCity = findTopCityInside(bbox, coords, cities);
    const info = isCanada
      ? resolveCaInfo(npaList, topCity, npaMap)
      : resolveUsInfo(npaList, topCity, npaMap);

    features.push({
      key: `${slug}-${code}`,
      code,
      codeDigits,
      placeName: info.placeName,
      customGroup: info.customGroup,
      customGroupOrder: info.customGroupOrder,
      prefix: info.customGroup,
      inset: info.isInset ? 'territories' : null,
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
  for (const f of features) {
    if (f.inset) continue;
    minLon = Math.min(minLon, f.bbox[0]);
    minLat = Math.min(minLat, f.bbox[1]);
    maxLon = Math.max(maxLon, f.bbox[2]);
    maxLat = Math.max(maxLat, f.bbox[3]);
  }
  const mainBbox = [round4(minLon), round4(minLat), round4(maxLon), round4(maxLat)];

  const out = {
    slug,
    sourceUrl: url,
    quizId: isCanada ? 'canada-phone-codes' : 'usa-phone-codes',
    title: isCanada ? 'Canada — Phone Codes' : 'United States — Phone Codes',
    prefixLen: 'custom',
    availablePrefixLens: ['custom'],
    noNumericPattern: true,
    antimeridianShifted: false,
    bbox: mainBbox,
    mainBbox,
    features,
  };

  const outPath = path.resolve(process.cwd(), 'data', `${slug}.json`);
  await fs.writeFile(outPath, JSON.stringify(out));
  const kb = ((await fs.stat(outPath)).size / 1024).toFixed(1);

  const counts = new Map();
  for (const f of features) {
    counts.set(f.customGroup, (counts.get(f.customGroup) || 0) + 1);
  }
  console.log(`\n=== ${out.title} (${slug}) ===`);
  console.log(`Saved ${outPath}: ${features.length} codes (${kb} KB), mainBbox=[${mainBbox.join(', ')}]`);
  for (const [g, n] of counts.entries()) {
    const sample = features
      .filter((f) => f.customGroup === g)
      .slice(0, 3)
      .map((f) => `${f.code}=${f.placeName}`)
      .join(', ');
    console.log(`  ${g.padEnd(22)} (${String(n).padStart(2)}): ${sample}`);
  }
}

async function main() {
  const txt1 = await ensureCached('en_1.txt', LIBPHONE_1_URL);
  // Also ensure place-cache has en/1.txt for downstream build-place-names.mjs offline runs
  const placeLib1 = path.join(GEONAMES_DIR, 'libphone', 'en', '1.txt');
  await fs.mkdir(path.dirname(placeLib1), { recursive: true });
  await fs.writeFile(placeLib1, txt1, 'utf8');

  const npaMap = parseLibphoneNanp(txt1);
  const byIso = loadGeoNames(['US', 'CA']);

  await buildCountry(
    'ca',
    'https://geo.emily.bz/map-quiz/canada/phone-codes',
    npaMap,
    byIso.get('CA') || [],
    true
  );
  await buildCountry(
    'us',
    'https://geo.emily.bz/map-quiz/usa/phone-codes',
    npaMap,
    byIso.get('US') || [],
    false
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
