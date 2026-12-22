/**
 * Offline: fetch and blend country weights across Competitive Moving maps:
 *   - ACW (A Community World — Bronze/Silver Moving, official Google Sheet CSV)
 *   - AMW (A Moving World — Gold Moving, Vali Weights.MovingWorld)
 *   - AIW (An Informed World — Master/Champion Moving, slashP maps.json)
 *
 * Output: data/comp-map-weights.json
 * Run: node scripts/build-comp-map-weights.mjs
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const ACW_CSV_URL =
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vRvb0sYBusg6FmOIjg8Hxy_6oMTsr5Z1A1dMDSnrZBv8pcPQiFoyg7oegnm6VZRoR76PzFldvKAvqQ2/pub?output=csv';
const AIW_MAPS_URL =
  'https://raw.githubusercontent.com/slashpeekbot/slashpeekbot.github.io/main/maps/maps.json';
const VALI_WEIGHTS_URL =
  'https://raw.githubusercontent.com/slashP/Vali/main/src/Vali.Core/Weights.cs';

const AIW_MAP_ID = '676340ae2f718dbabdf30331';
const OUT_PATH = path.join(root, 'data', 'comp-map-weights.json');

const NAME_TO_ISO = {
  albania: 'AL',
  andorra: 'AD',
  argentina: 'AR',
  australia: 'AU',
  austria: 'AT',
  bangladesh: 'BD',
  belgium: 'BE',
  bhutan: 'BT',
  bolivia: 'BO',
  bosnia: 'BA',
  'bosnia and herzegovina': 'BA',
  'bosnia & herzegovina': 'BA',
  botswana: 'BW',
  brazil: 'BR',
  bulgaria: 'BG',
  cambodia: 'KH',
  canada: 'CA',
  chile: 'CL',
  china: 'CN',
  colombia: 'CO',
  'costa rica': 'CR',
  croatia: 'HR',
  curacao: 'CW',
  'curaçao': 'CW',
  cyprus: 'CY',
  czechia: 'CZ',
  'czech republic': 'CZ',
  denmark: 'DK',
  ecuador: 'EC',
  estonia: 'EE',
  eswatini: 'SZ',
  swaziland: 'SZ',
  'faroe islands': 'FO',
  'faroe is.': 'FO',
  finland: 'FI',
  france: 'FR',
  georgia: 'GE',
  germany: 'DE',
  ghana: 'GH',
  gibraltar: 'GI',
  greece: 'GR',
  greenland: 'GL',
  guatemala: 'GT',
  'hong kong': 'HK',
  hungary: 'HU',
  iceland: 'IS',
  india: 'IN',
  indonesia: 'ID',
  ireland: 'IE',
  israel: 'IL',
  'israel and palestine': 'IL',
  italy: 'IT',
  japan: 'JP',
  jordan: 'JO',
  kazakhstan: 'KZ',
  kenya: 'KE',
  kosovo: 'XK',
  kyrgyzstan: 'KG',
  laos: 'LA',
  latvia: 'LV',
  lebanon: 'LB',
  lesotho: 'LS',
  lithuania: 'LT',
  luxembourg: 'LU',
  macau: 'MO',
  macao: 'MO',
  macedonia: 'MK',
  madagascar: 'MG',
  malaysia: 'MY',
  malta: 'MT',
  mexico: 'MX',
  monaco: 'MC',
  mongolia: 'MN',
  montenegro: 'ME',
  namibia: 'NA',
  nepal: 'NP',
  netherlands: 'NL',
  'new zealand': 'NZ',
  nigeria: 'NG',
  'north macedonia': 'MK',
  norway: 'NO',
  oman: 'OM',
  panama: 'PA',
  paraguay: 'PY',
  peru: 'PE',
  philippines: 'PH',
  poland: 'PL',
  portugal: 'PT',
  qatar: 'QA',
  romania: 'RO',
  russia: 'RU',
  'russian federation': 'RU',
  rwanda: 'RW',
  'san marino': 'SM',
  'sao tome and principe': 'ST',
  'são tomé and príncipe': 'ST',
  'são tomé & príncipe': 'ST',
  senegal: 'SN',
  serbia: 'RS',
  singapore: 'SG',
  slovakia: 'SK',
  slovenia: 'SI',
  'south africa': 'ZA',
  'south korea': 'KR',
  'korea, south': 'KR',
  spain: 'ES',
  'sri lanka': 'LK',
  sweden: 'SE',
  switzerland: 'CH',
  taiwan: 'TW',
  thailand: 'TH',
  tunisia: 'TN',
  turkey: 'TR',
  'türkiye': 'TR',
  uae: 'AE',
  uganda: 'UG',
  ukraine: 'UA',
  'united arab emirates': 'AE',
  'united kingdom': 'GB',
  'united states': 'US',
  'united states of america': 'US',
  uruguay: 'UY',
  vietnam: 'VN',
};

function parseCsvLine(line) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

function parseAcwCsv(csvText) {
  const lines = csvText.split(/\r?\n/);
  const byName = new Map();
  let headerSeen = false;
  let sheetTotal = null;

  for (const line of lines) {
    if (!line.trim()) continue;
    const cols = parseCsvLine(line);
    // Row format: ['', Country, '', Count, '', Pct, ...]
    const country = (cols[1] || '').trim();
    const countRaw = (cols[3] || '').trim();

    if (cols.some((c) => c === 'Total number of locations')) {
      const idx = cols.indexOf('Total number of locations');
      for (let j = idx + 1; j < cols.length; j++) {
        const n = Number(String(cols[j]).replace(/[^\d]/g, ''));
        if (Number.isFinite(n) && n > 0) {
          sheetTotal = n;
          break;
        }
      }
    }

    if (country === 'Country / Territory') {
      headerSeen = true;
      continue;
    }
    if (!headerSeen || !country) continue;

    // Parse leading integer (handles "0 [in progress]" -> 0, "1,234" -> 1234)
    const m = countRaw.match(/^([\d,]+)/);
    if (!m) continue;
    const count = Number(m[1].replace(/,/g, ''));
    if (!Number.isFinite(count)) continue;

    byName.set(country.toLowerCase(), { name: country, count });
  }

  let sum = 0;
  for (const v of byName.values()) sum += v.count;
  const total = sum || sheetTotal || 0;
  return { byName, total, sheetTotal };
}

function parseMovingWorldWeights(csText) {
  const m = csText.match(/public\s+static\s+readonly\s+\(string,\s*int\)\[\]\s+MovingWorld\s*=\s*\[([\s\S]*?)\];/);
  if (!m) {
    throw new Error('Could not find Weights.MovingWorld in Vali Weights.cs');
  }
  const block = m[1];
  const byIso = new Map();
  const tupleRe = /\(\s*"([A-Z]{2})"\s*,\s*(\d+)\s*\)/g;
  let match;
  while ((match = tupleRe.exec(block)) !== null) {
    const iso = match[1];
    const weight = Number(match[2]);
    byIso.set(iso, (byIso.get(iso) || 0) + weight);
  }
  let total = 0;
  for (const w of byIso.values()) total += w;
  return { byIso, total };
}

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.text();
}

async function main() {
  const countries = JSON.parse(await fs.readFile(path.join(root, 'data/countries.json'), 'utf8'));
  const callingWorld = JSON.parse(await fs.readFile(path.join(root, 'data/calling-codes-world.json'), 'utf8'));
  const editorial = JSON.parse(await fs.readFile(path.join(root, 'data/country-editorial.json'), 'utf8'));
  const editorialCountries = editorial.countries || {};
  const defaultMapWeight = editorial.defaults?.mapWeight ?? 1.0;

  const [acwCsv, aiwJsonText, weightsCs] = await Promise.all([
    fetchText(ACW_CSV_URL),
    fetchText(AIW_MAPS_URL),
    fetchText(VALI_WEIGHTS_URL),
  ]);

  const acw = parseAcwCsv(acwCsv);
  if (!acw.total || acw.byName.size < 50) {
    throw new Error(`Unexpected ACW CSV parse result: countries=${acw.byName.size}, total=${acw.total}`);
  }

  const mapsList = JSON.parse(aiwJsonText);
  const aiwMap = mapsList.find((m) => m.mapId === AIW_MAP_ID);
  if (!aiwMap || !Array.isArray(aiwMap.countryDistribution)) {
    throw new Error(`Could not find An Informed World (${AIW_MAP_ID}) in slashP maps.json`);
  }
  const aiwByIso = new Map();
  let aiwTotal = 0;
  for (const row of aiwMap.countryDistribution) {
    const iso = String(row.code || '').toUpperCase();
    const count = Number(row.count) || 0;
    if (!iso) continue;
    aiwByIso.set(iso, (aiwByIso.get(iso) || 0) + count);
    aiwTotal += count;
  }

  const amw = parseMovingWorldWeights(weightsCs);
  if (!amw.total || amw.byIso.size < 50) {
    throw new Error(`Unexpected AMW parse result: countries=${amw.byIso.size}, total=${amw.total}`);
  }

  // Build reverse lookup ISO -> ACW entry
  const acwByIso = new Map();
  for (const [lowerName, val] of acw.byName.entries()) {
    const iso = NAME_TO_ISO[lowerName];
    if (iso) acwByIso.set(iso, val);
  }

  const outCountries = {};
  const missingAcw = [];
  const missingAmw = [];
  const missingAiw = [];

  for (const entry of countries) {
    const slug = entry.slug;
    const iso = slug.split('-')[0].toUpperCase();
    const edWeight = editorialCountries[slug]?.mapWeight ?? defaultMapWeight;

    const acwEntry = acwByIso.get(iso);
    const acwCount = acwEntry ? acwEntry.count : 0;
    if (!acwEntry) missingAcw.push(`${slug} (${entry.country})`);
    const acwPct = Number(((acwCount / acw.total) * 100).toFixed(3));

    const amwHas = amw.byIso.has(iso);
    const amwWeight = amwHas ? amw.byIso.get(iso) : 0;
    if (!amwHas) missingAmw.push(`${slug} (${iso})`);
    const amwPct = Number(((amwWeight / amw.total) * 100).toFixed(3));

    const aiwHas = aiwByIso.has(iso);
    const aiwCount = aiwHas ? aiwByIso.get(iso) : 0;
    if (!aiwHas) missingAiw.push(`${slug} (${iso})`);
    const aiwPct = Number(((aiwCount / aiwTotal) * 100).toFixed(3));

    const blendedWeight = Number(((acwPct + amwPct + aiwPct) / 3).toFixed(3));

    outCountries[slug] = {
      iso,
      country: entry.country,
      editorialMapWeight: edWeight,
      acw: { count: acwCount, pct: acwPct },
      amw: { weight: amwWeight, pct: amwPct },
      aiw: { count: aiwCount, pct: aiwPct },
      blendedWeight,
    };
  }

  // Full 107 Official Street View (+ China) competitive weights for Geography Millionaire (findability = 1.0 neutral)
  const outWorldCountries = {};
  for (const entry of callingWorld) {
    const slug = entry.slug;
    const iso = slug.split('-')[0].toUpperCase();
    const acwEntry = acwByIso.get(iso);
    const acwCount = acwEntry ? acwEntry.count : 0;
    const acwPct = Number(((acwCount / acw.total) * 100).toFixed(3));

    const amwWeight = amw.byIso.has(iso) ? amw.byIso.get(iso) : 0;
    const amwPct = Number(((amwWeight / amw.total) * 100).toFixed(3));

    const aiwCount = aiwByIso.has(iso) ? aiwByIso.get(iso) : 0;
    const aiwPct = Number(((aiwCount / aiwTotal) * 100).toFixed(3));

    const blendedWeight = Number(((acwPct + amwPct + aiwPct) / 3).toFixed(3));
    const floor = slug === 'cn' ? 1.5 : 0.08;
    const effectiveGeoWeight = Number(Math.max(floor, blendedWeight).toFixed(3));

    outWorldCountries[slug] = {
      iso,
      country: entry.country,
      acw: { count: acwCount, pct: acwPct },
      amw: { weight: amwWeight, pct: amwPct },
      aiw: { count: aiwCount, pct: aiwPct },
      blendedWeight,
      effectiveGeoWeight,
    };
  }

  const output = {
    source: 'Blended Competitive Moving map country weights: ACW (official sheet) + AMW (Vali Weights.MovingWorld) + AIW (slashpeekbot maps.json)',
    generatedAt: new Date().toISOString(),
    totals: {
      acwLocations: acw.total,
      acwCountries: acw.byName.size,
      amwTotalWeight: amw.total,
      amwCountries: amw.byIso.size,
      aiwLocations: aiwTotal,
      aiwMapLocationCount: aiwMap.locationCount,
      aiwCountries: aiwByIso.size,
    },
    missingFromSources: {
      acw: missingAcw,
      amw: missingAmw,
      aiw: missingAiw,
    },
    countries: outCountries,
    worldCountries: outWorldCountries,
  };

  await fs.writeFile(OUT_PATH, JSON.stringify(output, null, 2) + '\n');
  console.log(`Wrote ${OUT_PATH}`);
  console.log('Totals:', output.totals);
  console.log('Missing:', output.missingFromSources);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
