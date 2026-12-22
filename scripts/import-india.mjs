#!/usr/bin/env node
/**
 * Synthesizes India (in, +91) 1-digit (01x-08x) and 2-digit (011-089) STD area-code
 * regions from vertex-aligned GADM 4.1 Level-2 district polygons (/tmp/gadm41_IND_2.json)
 * joined against Google libphonenumber (/tmp/lpc-place-cache/libphone/en/91.txt)
 * and GeoNames cities5000 (/tmp/lpc-place-cache/cities5000.txt).
 *
 * Dissolves shared internal district edges within each 2-digit STD code so polygons
 * have clean seamless outer boundaries without internal district seams.
 *
 * Run: node scripts/import-india.mjs
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { pointInMultiPolygon } from '../lib/map-core.js';
import {
  computeBbox,
  findLabelPoint,
  normalizeMultiPolygon,
  round4,
  roundCoords,
} from './import-emily.mjs';
import { simplifyClosedRing } from './build-world-index.mjs';

const GADM_PATH = '/tmp/gadm41_IND_2.json';
const LP_PATH = '/tmp/lpc-place-cache/libphone/en/91.txt';
const CITIES_PATH = '/tmp/lpc-place-cache/cities5000.txt';

function norm(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const STATE_ALIASES = {
  telangana: 'andhrapradesh',
  uttaranchal: 'uttarakhand',
  orissa: 'odisha',
  chhattisgarh: 'madhyapradesh',
  jharkhand: 'bihar',
  nctofdelhi: 'delhi',
  newdelhi: 'delhi',
  andamanandnicobar: 'andamannicobar',
  pondicherry: 'puducherry',
  dadraandnagarhaveli: 'gujarat',
  damananddiu: 'gujarat',
};
const normState = (s) => {
  const k = norm(s);
  return STATE_ALIASES[k] || k;
};

// Explicit district overrides for major 2-digit metros, UTs, and districts renamed/missing in 91.txt
const DISTRICT_OVERRIDES = new Map([
  // 8 iconic 2-digit metros
  ['nctofdelhi|west', '011'],
  ['maharashtra|mumbaicity', '022'],
  ['maharashtra|mumbaisuburban', '022'],
  ['maharashtra|pune', '020'],
  ['westbengal|kolkata', '033'],
  ['telangana|hyderabad', '040'],
  ['tamilnadu|chennai', '044'],
  ['gujarat|ahmadabad', '079'],
  ['karnataka|bangalore', '080'],

  // Islands & UTs
  ['andamanandnicobar|nicobarislands', '031'],
  ['andamanandnicobar|northandmiddleandaman', '031'],
  ['andamanandnicobar|southandaman', '031'],
  ['lakshadweep|lakshadweep', '048'],
  ['goa|northgoa', '083'],
  ['goa|southgoa', '083'],
  ['dadraandnagarhaveli|dadraandnagarhaveli', '026'],
  ['damananddiu|daman', '026'],
  ['damananddiu|diu', '028'],
  ['puducherry|mahe', '049'],
  ['puducherry|yanam', '088'],
  ['puducherry|karaikal', '043'],
  ['puducherry|puducherry', '041'],

  // Sikkim (0359x)
  ['sikkim|eastsikkim', '035'],
  ['sikkim|northsikkim', '035'],
  ['sikkim|southsikkim', '035'],
  ['sikkim|westsikkim', '035'],

  // Northeast states (verified against DoT STD plan)
  ['arunachalpradesh|anjaw', '038'],
  ['arunachalpradesh|dibangvalley', '038'],
  ['arunachalpradesh|lowerdibangvalley', '038'],
  ['arunachalpradesh|lohit', '038'],
  ['arunachalpradesh|namsai', '038'],
  ['arunachalpradesh|eastsiang', '036'],
  ['arunachalpradesh|uppersiang', '037'],
  ['arunachalpradesh|uppersubansiri', '037'],
  ['arunachalpradesh|kurungkumey', '037'],
  ['arunachalpradesh|longding', '037'],
  ['assam|baksa', '036'],
  ['assam|darrang', '037'],
  ['manipur|imphalwest', '038'],
  ['manipur|senapati', '038'],
  ['manipur|thoubal', '038'],
  ['manipur|ukhrul', '038'],
  ['meghalaya|southgarohills', '036'],
  ['meghalaya|southwestgarohills', '036'],
  ['meghalaya|southwestkhasihills', '036'],
  ['mizoram|champhai', '038'],
  ['mizoram|lawangtlai', '038'],
  ['mizoram|mamit', '038'],
  ['mizoram|serchhip', '038'],
  ['nagaland|longleng', '038'],
  ['nagaland|tuensang', '038'],
  ['nagaland|zunheboto', '038'],
  ['tripura|gomati', '038'],
  ['tripura|northtripura', '038'],
  ['tripura|sipahijala', '038'],
  ['tripura|unokoti', '038'],

  // Other newly formed / renamed districts
  ['bihar|sheikhpura', '063'],
  ['haryana|panchkula', '017'],
  ['haryana|yamunanagar', '017'],
  ['himachalpradesh|lahulspiti', '019'],
  ['jammuandkashmir|ganderbal', '019'],
  ['jammuandkashmir|shupiyan', '019'],
  ['jharkhand|kodarma', '065'],
  ['madhyapradesh|umaria', '076'],
  ['odisha|bauda', '068'],
  ['odisha|debagarh', '066'],
  ['odisha|jajapur', '067'],
  ['odisha|nuapada', '066'],
  ['punjab|fatehgarhsahib', '017'],
  ['punjab|muktsar', '016'],
  ['rajasthan|jaisalmer', '029'], // Jaisalmer city is 02992 (avoid tiny 030 desert exclave)
  ['uttarakhand|rudraprayag', '013'],
  ['uttarakhand|udhamsinghnagar', '059'],
  ['uttarpradesh|varanasi', '054'],
  ['westbengal|haora', '033'],
  ['westbengal|hugli', '032'],
]);

const GROUP_NAMES = {
  '01': 'North India (Delhi, Punjab, Haryana, Rajasthan, HP, J&K)',
  '02': 'West India (Maharashtra, Gujarat & S. Rajasthan)',
  '03': 'East & Northeast (West Bengal, Assam, Sikkim, NE)',
  '04': 'Deep South (Tamil Nadu, Kerala & Hyderabad)',
  '05': 'Uttar Pradesh & Uttarakhand',
  '06': 'Bihar, Jharkhand & Odisha',
  '07': 'Central India (MP, Chhattisgarh, Vidarbha & Ahmedabad)',
  '08': 'South-Central (Karnataka, Goa, Andhra & Telangana)',
};

// Clean human-curated regional labels for each 2-digit Indian STD code
const CODE_LABELS = {
  '011': 'New Delhi',
  '012': 'Gurugram / Faridabad / Noida / Meerut (NCR)',
  '013': 'Dehradun / Saharanpur / Roorkee',
  '014': 'Jaipur / Ajmer / Alwar (E. Rajasthan)',
  '015': 'Bikaner / Ganganagar / Nagaur (NW Rajasthan)',
  '016': 'Ludhiana / Bathinda / Hisar',
  '017': 'Chandigarh / Ambala / Shimla',
  '018': 'Amritsar / Jalandhar / Karnal',
  '019': 'Srinagar / Jammu / Kullu-Manali',
  '020': 'Pune',
  '021': 'Solapur / Panvel / Satara',
  '022': 'Mumbai',
  '023': 'Kolhapur / Sangli / Ratnagiri',
  '024': 'Aurangabad / Nanded / Ahmednagar',
  '025': 'Nashik / Thane / Jalgaon',
  '026': 'Surat / Vadodara / Vapi (S. Gujarat)',
  '027': 'Gandhinagar / Bhavnagar / Mehsana',
  '028': 'Rajkot / Jamnagar / Kutch (Saurashtra)',
  '029': 'Jodhpur / Udaipur / Jaisalmer (W/S Rajasthan)',
  '031': 'Port Blair (Andaman & Nicobar)',
  '032': 'Dhanbad / Hooghly / Midnapore (S. Bengal)',
  '033': 'Kolkata / Howrah',
  '034': 'Asansol / Durgapur / Bardhaman',
  '035': 'Siliguri / Darjeeling / Gangtok (N. Bengal & Sikkim)',
  '036': 'Guwahati / Shillong / Itanagar',
  '037': 'Dibrugarh / Jorhat / Tezpur / Kohima',
  '038': 'Imphal / Agartala / Aizawl / Silchar',
  '040': 'Hyderabad',
  '041': 'Vellore / Puducherry / Kanchipuram',
  '042': 'Coimbatore / Salem / Erode',
  '043': 'Tiruchirappalli / Thanjavur',
  '044': 'Chennai',
  '045': 'Madurai / Dindigul / Sivaganga',
  '046': 'Tirunelveli / Thoothukudi / Kanyakumari',
  '047': 'Thiruvananthapuram / Kollam / Alappuzha',
  '048': 'Kochi / Thrissur / Kottayam (Central Kerala)',
  '049': 'Kozhikode / Kannur / Palakkad (N. Kerala)',
  '051': 'Kanpur / Jhansi / Banda (Bundelkhand)',
  '052': 'Lucknow / Ayodhya / Bahraich',
  '053': 'Prayagraj / Raebareli / Sultanpur',
  '054': 'Varanasi / Azamgarh / Jaunpur',
  '055': 'Gorakhpur / Basti / Deoria',
  '056': 'Agra / Mathura / Firozabad',
  '057': 'Aligarh / Bulandshahr / Etah',
  '058': 'Bareilly / Shahjahanpur / Lakhimpur',
  '059': 'Moradabad / Nainital / Haldwani',
  '061': 'Patna / Arrah / Chapra (W. Bihar)',
  '062': 'Muzaffarpur / Darbhanga / Begusarai',
  '063': 'Gaya / Nawada / Munger (S. Bihar)',
  '064': 'Bhagalpur / Purnia / Katihar (E. Bihar)',
  '065': 'Ranchi / Jamshedpur / Bokaro (Jharkhand)',
  '066': 'Rourkela / Sambalpur / Balangir (W. Odisha)',
  '067': 'Bhubaneswar / Cuttack / Puri (Coastal Odisha)',
  '068': 'Brahmapur (Berhampur) / Koraput / Rayagada',
  '071': 'Nagpur / Wardha / Chandrapur (Vidarbha)',
  '072': 'Amravati / Akola / Dewas / Yavatmal',
  '073': 'Indore / Ujjain / Khandwa (Malwa)',
  '074': 'Kota / Ratlam / Mandsaur',
  '075': 'Bhopal / Gwalior / Sagar',
  '076': 'Jabalpur / Rewa / Satna (E. MP)',
  '077': 'Raipur / Bilaspur / Korba / Jagdalpur',
  '078': 'Durg–Bhilai / Singrauli / Rajnandgaon',
  '079': 'Ahmedabad',
  '080': 'Bengaluru',
  '081': 'Tumakuru / Shivamogga / Davanagere',
  '082': 'Mysuru / Mangaluru / Udupi (S. Karnataka)',
  '083': 'Hubballi / Belagavi / Goa',
  '084': 'Kalaburagi / Bidar / Nizamabad',
  '085': 'Kurnool / Anantapur / Tirupati (Rayalaseema)',
  '086': 'Vijayawada / Guntur / Nellore (Coastal AP)',
  '087': 'Warangal / Karimnagar / Khammam (N. Telangana)',
  '088': 'Kakinada / Rajahmundry / Eluru (Godavari)',
  '089': 'Visakhapatnam / Srikakulam (NE Andhra)',
};

function ringSignedArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return a / 2;
}

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Dissolves vertex-aligned polygons belonging to the same STD code by cancelling
 * shared opposite-direction boundary edges and chaining remaining edges into rings.
 */
function dissolveMultiPolygons(multiPolys) {
  const ptKey = (p) => `${Math.round(p[0] * 10000)},${Math.round(p[1] * 10000)}`;
  const edgeKey = (a, b) => `${a}|${b}`;
  const edges = new Map(); // "a|b" -> { a, b, pa, pb, count }

  for (const mp of multiPolys) {
    for (const poly of mp) {
      for (let rIdx = 0; rIdx < poly.length; rIdx++) {
        let ring = poly[rIdx];
        if (!ring || ring.length < 4) continue;
        const area = ringSignedArea(ring);
        // Normalize orientation: outer rings CCW (>0), holes CW (<0)
        const wantCCW = rIdx === 0;
        if ((wantCCW && area < 0) || (!wantCCW && area > 0)) {
          ring = [...ring].reverse();
        }
        for (let i = 0; i < ring.length - 1; i++) {
          const pa = ring[i];
          const pb = ring[i + 1];
          const a = ptKey(pa);
          const b = ptKey(pb);
          if (a === b) continue;
          const rev = edgeKey(b, a);
          const revEntry = edges.get(rev);
          if (revEntry && revEntry.count > 0) {
            revEntry.count -= 1;
            if (revEntry.count === 0) edges.delete(rev);
          } else {
            const fwd = edgeKey(a, b);
            const cur = edges.get(fwd);
            if (cur) cur.count += 1;
            else edges.set(fwd, { a, b, pa: [round4(pa[0]), round4(pa[1])], pb: [round4(pb[0]), round4(pb[1])], count: 1 });
          }
        }
      }
    }
  }

  // Build adjacency list from remaining directed boundary edges
  const adj = new Map();
  for (const e of edges.values()) {
    for (let k = 0; k < e.count; k++) {
      if (!adj.has(e.a)) adj.set(e.a, []);
      adj.get(e.a).push(e);
    }
  }

  // Chain into closed rings
  const rings = [];
  for (const [startKey, list] of adj.entries()) {
    while (list.length > 0) {
      const first = list.pop();
      const ring = [first.pa, first.pb];
      let cur = first.b;
      let guard = 0;
      while (cur !== startKey && guard < 200000) {
        guard++;
        const nextList = adj.get(cur);
        if (!nextList || !nextList.length) break;
        const next = nextList.pop();
        ring.push(next.pb);
        cur = next.b;
      }
      if (ring.length >= 4 && ptKey(ring[0]) === ptKey(ring[ring.length - 1])) {
        rings.push(ring);
      }
    }
  }

  // Separate outer rings (CCW, area > 0) and holes (CW, area < 0)
  const outers = [];
  const holes = [];
  for (const r of rings) {
    const a = ringSignedArea(r);
    if (Math.abs(a) < 1e-6) continue;
    const simp = simplifyClosedRing(r, 0.008);
    if (!simp || simp.length < 4) continue;
    if (a > 0) outers.push({ ring: simp, area: a, holes: [] });
    else holes.push({ ring: simp, area: Math.abs(a) });
  }

  // Sort outers smallest-first so holes attach to their innermost enclosing outer ring
  outers.sort((a, b) => a.area - b.area);
  for (const h of holes) {
    const testPt = h.ring[0];
    const host = outers.find((o) => pointInRing(testPt[0], testPt[1], o.ring));
    if (host) host.holes.push(h.ring);
  }

  // Return largest outers first
  outers.sort((a, b) => b.area - a.area);
  return outers.map((o) => [o.ring, ...o.holes]);
}

function bestFromVotes(map) {
  let best = null;
  let bestV = -1;
  for (const [k, v] of map.entries()) {
    if (v > bestV) {
      best = k;
      bestV = v;
    }
  }
  return best;
}

async function main() {
  const lpLines = (await fs.readFile(LP_PATH, 'utf8')).split('\n').filter((l) => /^\d+\|/.test(l));
  const lpByCityState = new Map();
  const lpByCity = new Map();

  for (const l of lpLines) {
    const [num, desc] = l.split('|');
    const p2 = '0' + num.slice(2, 4);
    const parts = desc.split(',').map((s) => s.trim());
    const cityPart = parts[0];
    const statePart = parts[1] ? normState(parts[1]) : '';
    for (const c of cityPart.split('/').map((s) => s.trim()).filter(Boolean)) {
      const nc = norm(c.replace(/\s+local$/i, ''));
      if (!nc) continue;
      if (statePart) {
        const k = `${nc}|${statePart}`;
        if (!lpByCityState.has(k)) lpByCityState.set(k, new Map());
        lpByCityState.get(k).set(p2, (lpByCityState.get(k).get(p2) || 0) + 1);
      }
      if (!lpByCity.has(nc)) lpByCity.set(nc, new Map());
      lpByCity.get(nc).set(p2, (lpByCity.get(nc).get(p2) || 0) + 1);
    }
  }

  const inCities = [];
  for (const l of (await fs.readFile(CITIES_PATH, 'utf8')).split('\n')) {
    if (!l) continue;
    const cols = l.split('\t');
    if (cols[8] !== 'IN') continue;
    const lat = Number(cols[4]);
    const lon = Number(cols[5]);
    const pop = Number(cols[14]) || 1;
    const names = new Set(
      [norm(cols[1]), norm(cols[2]), ...String(cols[3] || '').split(',').map(norm)].filter(Boolean)
    );
    inCities.push({ name: cols[1], names, lat, lon, pop });
  }

  const gadm = JSON.parse(await fs.readFile(GADM_PATH, 'utf8'));
  const codeMultiPolys = new Map();
  const unmatched = [];

  for (const f of gadm.features) {
    const st = f.properties.NAME_1;
    const dist = f.properties.NAME_2;
    const varnames = f.properties.VARNAME_2 && f.properties.VARNAME_2 !== 'NA' ? f.properties.VARNAME_2.split('|') : [];
    const overrideKey = `${norm(st)}|${norm(dist)}`;
    const nst = normState(st);
    const mp = normalizeMultiPolygon(f.geometry);
    if (!mp.length) continue;

    let code = DISTRICT_OVERRIDES.get(overrideKey) || null;

    if (!code) {
      const candidates = [dist, ...varnames].map(norm).filter(Boolean);
      for (const c of candidates) {
        const m = lpByCityState.get(`${c}|${nst}`);
        if (m) {
          code = bestFromVotes(m);
          break;
        }
      }
    }

    if (!code) {
      const [minX, minY, maxX, maxY] = computeBbox(mp);
      const votes = new Map();
      for (const city of inCities) {
        if (city.lon < minX || city.lon > maxX || city.lat < minY || city.lat > maxY) continue;
        if (!pointInMultiPolygon(city.lon, city.lat, mp)) continue;
        for (const nm of city.names) {
          const m = lpByCityState.get(`${nm}|${nst}`);
          if (m) {
            const c = bestFromVotes(m);
            votes.set(c, (votes.get(c) || 0) + Math.log10(city.pop + 10));
            break;
          }
        }
      }
      if (votes.size) code = bestFromVotes(votes);
    }

    if (!code) {
      const candidates = [dist, ...varnames].map(norm).filter(Boolean);
      for (const c of candidates) {
        const m = lpByCity.get(c);
        if (m && m.size === 1) {
          code = bestFromVotes(m);
          break;
        }
      }
    }

    if (!code) {
      unmatched.push(`${st} / ${dist}`);
      continue;
    }

    if (!codeMultiPolys.has(code)) codeMultiPolys.set(code, []);
    codeMultiPolys.get(code).push(mp);
  }

  if (unmatched.length) {
    throw new Error(`Unmatched Indian districts (${unmatched.length}): ${unmatched.join(', ')}`);
  }

  const features = [];
  const allPolys = [];
  for (const code of [...codeMultiPolys.keys()].sort()) {
    const rawMps = codeMultiPolys.get(code);
    let dissolved = dissolveMultiPolygons(rawMps);
    if (!dissolved.length) {
      // Fallback: simplify raw polygons without dissolving
      dissolved = rawMps
        .flat()
        .map((poly) => poly.map((r) => simplifyClosedRing(r, 0.015)).filter((r) => r.length >= 4))
        .filter((poly) => poly.length > 0);
    }
    const rounded = roundCoords(dissolved, false);
    const bbox = computeBbox(rounded);
    const { label, labelRadius } = findLabelPoint(rounded);
    allPolys.push(...rounded);
    features.push({
      key: `in-${code}`,
      code,
      codeDigits: code,
      prefix: code.slice(0, 2),
      placeName: CODE_LABELS[code] || code,
      inset: null,
      bbox,
      label,
      labelRadius,
      geometry: { type: 'MultiPolygon', coordinates: rounded },
    });
  }

  const mainBbox = computeBbox(allPolys);
  const payload = {
    slug: 'in',
    country: 'India',
    name: 'India — Phone Codes (STD)',
    shortName: 'India',
    title: 'India phone codes (STD)',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_India',
    prefixLen: 2,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    antimeridianShifted: false,
    groupNames: GROUP_NAMES,
    bbox: mainBbox,
    mainBbox,
    featureCount: features.length,
    features,
  };

  const outPath = path.join('data', 'in.json');
  await fs.writeFile(outPath, JSON.stringify(payload));
  const stat = await fs.stat(outPath);
  console.log(`Wrote ${outPath}: ${features.length} STD zones across ${gadm.features.length} districts (${(stat.size / 1024).toFixed(1)} KB)`);

  // Update data/countries.json
  const countriesPath = path.join('data', 'countries.json');
  const countries = JSON.parse(await fs.readFile(countriesPath, 'utf8'));
  const entry = {
    slug: 'in',
    country: 'India',
    name: 'India — Phone Codes (STD)',
    shortName: 'India',
    file: 'data/in.json',
    featureCount: features.length,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_India',
    flag: '🇮🇳',
    callingCode: '+91',
    evTier: 3,
    svRating: 'Low',
    signNote:
      'Landline STD codes start with 0 + 2–4 digits: 011 Delhi, 022 Mumbai, 033 Kolkata, 044 Chennai, 080 Bengaluru, 040 Hyderabad, 079 Ahmedabad, 020 Pune. Watch 06xx — Bihar/Jharkhand/Odisha landline, NOT mobile!',
    ignoreNote:
      '6xxx, 7xxx, 8xxx, 9xxx (10-digit mobile with no leading 0 — ~95%+ of shop signs), 1800 (toll-free)',
    starterRank: 99,
    findability: 0.22,
  };
  const idx = countries.findIndex((c) => c.slug === 'in');
  if (idx >= 0) {
    countries[idx] = { ...countries[idx], ...entry };
  } else {
    countries.push(entry);
    countries.sort((a, b) => (a.evTier - b.evTier) || a.country.localeCompare(b.country));
  }
  await fs.writeFile(countriesPath, JSON.stringify(countries, null, 2) + '\n');

  // Persist curated overrides in data/place-name-overrides.json so build-place-names.mjs preserves them
  const overridesPath = path.join('data', 'place-name-overrides.json');
  const overrides = JSON.parse(await fs.readFile(overridesPath, 'utf8'));
  delete overrides.in;
  delete overrides.in_groups;
  overrides.codes = overrides.codes || {};
  overrides.groups = overrides.groups || {};
  overrides.codes.in = { ...CODE_LABELS };
  overrides.groups.in = { ...GROUP_NAMES };
  await fs.writeFile(overridesPath, JSON.stringify(overrides, null, 2) + '\n');
  console.log('Updated data/countries.json and data/place-name-overrides.json');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
