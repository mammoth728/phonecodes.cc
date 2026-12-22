#!/usr/bin/env node
/**
 * Imports Batch 3 (5 GeoGuessr Street View countries):
 *   1. Kenya (ke, +254) — 26 codes across 47 counties (020, 040-046, 050-059, 060-069)
 *   2. Bangladesh (bd, +880) — 8 macro-zones (02-09) across 64 districts
 *   3. Nepal (np, +977) — 9 East->West zones (01-09) across 14 historic zones
 *   4. Georgia (ge, +995) — 12 regional zones (3x East, 4x West) across 12 regions
 *   5. Nigeria (ng, +234) — 35 codes across 37 states + FCT (01, 02, 030-089, 09)
 *
 * Run: node scripts/import-batch-3.mjs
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

function norm(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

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

/** Vertex-aligned polygon dissolve via directed edge cancellation. */
function dissolveMultiPolygons(multiPolys, tol = 0.008) {
  const ptKey = (p) => `${Math.round(p[0] * 10000)},${Math.round(p[1] * 10000)}`;
  const edgeKey = (a, b) => `${a}|${b}`;
  const edges = new Map();

  for (const mp of multiPolys) {
    for (const poly of mp) {
      for (let rIdx = 0; rIdx < poly.length; rIdx++) {
        let ring = poly[rIdx];
        if (!ring || ring.length < 4) continue;
        const area = ringSignedArea(ring);
        const wantCCW = rIdx === 0;
        if ((wantCCW && area < 0) || (!wantCCW && area > 0)) ring = [...ring].reverse();
        for (let i = 0; i < ring.length - 1; i++) {
          const pa = ring[i], pb = ring[i + 1];
          const a = ptKey(pa), b = ptKey(pb);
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

  const adj = new Map();
  for (const e of edges.values()) {
    for (let k = 0; k < e.count; k++) {
      if (!adj.has(e.a)) adj.set(e.a, []);
      adj.get(e.a).push(e);
    }
  }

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

  const stripSpurs = (ring) => {
    const pts = ring.slice(0, -1).map((p) => [p[0], p[1]]);
    let changed = true;
    while (changed && pts.length >= 4) {
      changed = false;
      for (let i = 0; i < pts.length; i++) {
        const prev = pts[(i - 1 + pts.length) % pts.length];
        const cur = pts[i];
        const next = pts[(i + 1) % pts.length];
        const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4;
        if (same(prev, cur)) {
          pts.splice(i, 1);
          changed = true;
          break;
        }
        if (same(prev, next)) {
          // Collapse back-and-forth spike prev -> cur -> next
          const hi = Math.max(i, (i + 1) % pts.length);
          const lo = Math.min(i, (i + 1) % pts.length);
          pts.splice(hi, 1);
          pts.splice(lo, 1);
          changed = true;
          break;
        }
      }
    }
    if (pts.length < 3) return null;
    pts.push([pts[0][0], pts[0][1]]);
    return pts;
  };

  const outers = [];
  const holes = [];
  for (const r of rings) {
    const cleaned = stripSpurs(r);
    if (!cleaned) continue;
    const a = ringSignedArea(cleaned);
    if (Math.abs(a) < 0.0008) continue;
    const simp = simplifyClosedRing(cleaned, tol);
    if (!simp || simp.length < 4) continue;
    const finalRing = stripSpurs(simp);
    if (!finalRing || finalRing.length < 4) continue;
    if (a > 0) outers.push({ ring: finalRing, area: a, holes: [] });
    else holes.push({ ring: finalRing, area: Math.abs(a) });
  }

  outers.sort((a, b) => a.area - b.area);
  for (const h of holes) {
    const testPt = h.ring[0];
    const host = outers.find((o) => pointInRing(testPt[0], testPt[1], o.ring));
    if (host) host.holes.push(h.ring);
  }
  outers.sort((a, b) => b.area - a.area);
  return outers.map((o) => [o.ring, ...o.holes]);
}

function buildCodeMap(codeToNames) {
  const m = new Map();
  for (const [code, names] of Object.entries(codeToNames)) {
    for (const n of names) {
      const k = norm(n);
      if (m.has(k)) throw new Error(`Duplicate mapping for ${n} (${k})`);
      m.set(k, code);
    }
  }
  return m;
}

function groupFeaturesByMap(gadm, map, label, prop = 'NAME_1') {
  const byCode = new Map();
  const unmapped = [];
  for (const f of gadm.features) {
    const rawName = f.properties[prop];
    const k = norm(rawName);
    const code = map.get(k);
    if (!code) {
      unmapped.push(rawName);
      continue;
    }
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(normalizeMultiPolygon(f.geometry));
  }
  if (unmapped.length) throw new Error(`Unmapped ${label} regions: ${unmapped.join(', ')}`);
  return byCode;
}

async function writeCountryFile({ slug, country, name, title, sourceUrl, prefixLen, groupNames, byCode, labels, tol }) {
  const features = [];
  const allPolys = [];
  let totalRings = 0;
  let totalHoles = 0;

  for (const code of [...byCode.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    let geom = dissolveMultiPolygons(byCode.get(code), tol);
    if (!geom.length) {
      geom = byCode.get(code).flat().map((poly) => poly.map((r) => simplifyClosedRing(r, tol) || r).filter((r) => r.length >= 4)).filter((p) => p.length > 0);
    }
    for (const poly of geom) {
      totalRings += poly.length;
      if (poly.length > 1) totalHoles += poly.length - 1;
    }
    const coords = roundCoords(geom, false);
    const bbox = computeBbox(coords);
    const { label, labelRadius } = findLabelPoint(coords);
    allPolys.push(...coords);
    const codeDigits = code.split('/')[0];
    features.push({
      key: `${slug}-${code.replace(/\//g, '-')}`,
      code,
      codeDigits,
      prefix: prefixLen === 1 ? codeDigits[0] : codeDigits.slice(0, prefixLen),
      placeName: labels[code],
      inset: null,
      bbox,
      label,
      labelRadius,
      geometry: { type: 'MultiPolygon', coordinates: coords },
    });
  }

  const mainBbox = computeBbox(allPolys);
  const payload = {
    slug,
    country,
    name,
    shortName: country,
    title,
    sourceUrl,
    prefixLen,
    defaultPrefixLen: prefixLen,
    availablePrefixLens: [prefixLen],
    antimeridianShifted: false,
    ...(groupNames ? { groupNames } : {}),
    bbox: mainBbox,
    mainBbox,
    featureCount: features.length,
    features,
  };
  const outPath = path.join('data', `${slug}.json`);
  await fs.writeFile(outPath, JSON.stringify(payload));
  const kb = ((await fs.stat(outPath)).size / 1024).toFixed(1);
  console.log(`Wrote ${outPath}: ${features.length} zones, ${totalRings} rings (${totalHoles} holes), ${kb} KB`);
  return { count: features.length, payload };
}

// 1. Kenya (+254) — 26 codes across 47 KEN_1 counties
const KE_CODES = {
  '020': ['Nairobi'],
  '040': ['Kwale'],
  '041': ['Mombasa', 'Kilifi'],
  '042': ['Lamu', 'TanaRiver'],
  '043': ['TaitaTaveta'],
  '044': ['Machakos', 'Makueni', 'Kitui'],
  '045': ['Kajiado'],
  '046': ['Garissa', 'Wajir', 'Mandera'],
  '050': ['Narok'],
  '051': ['Nakuru'],
  '052': ['Kericho', 'Bomet'],
  '053': ['UasinGishu', 'Nandi', 'Elgeyo-Marakwet', 'Baringo'],
  '054': ['TransNzoia', 'WestPokot', 'Turkana'],
  '055': ['Bungoma', 'Busia'],
  '056': ['Kakamega', 'Vihiga'],
  '057': ['Kisumu', 'Siaya'],
  '058': ['Kisii', 'Nyamira'],
  '059': ['HomaBay', 'Migori'],
  '060': ["Murang'a", 'Kirinyaga'],
  '061': ['Nyeri'],
  '062': ['Laikipia'],
  '064': ['Meru', 'Tharaka-Nithi', 'Isiolo'],
  '065': ['Nyandarua', 'Samburu'],
  '067/066': ['Kiambu'],
  '068': ['Embu'],
  '069': ['Marsabit'],
};
const KE_LABELS = {
  '020': 'Nairobi',
  '040': 'Kwale / Diani',
  '041': 'Mombasa / Kilifi',
  '042': 'Lamu / Malindi North',
  '043': 'Voi / Taita-Taveta',
  '044': 'Machakos / Kitui',
  '045': 'Kajiado / Namanga',
  '046': 'Garissa / Wajir / Mandera',
  '050': 'Narok',
  '051': 'Nakuru / Naivasha',
  '052': 'Kericho / Bomet',
  '053': 'Eldoret / Kapsabet / Kabarnet',
  '054': 'Kitale / Lodwar',
  '055': 'Bungoma / Busia',
  '056': 'Kakamega / Vihiga',
  '057': 'Kisumu / Siaya',
  '058': 'Kisii / Nyamira',
  '059': 'Homa Bay / Migori',
  '060': "Murang'a / Kerugoya",
  '061': 'Nyeri',
  '062': 'Nanyuki / Laikipia',
  '064': 'Meru / Isiolo',
  '065': 'Nyahururu / Maralal',
  '067/066': 'Thika / Kiambu',
  '068': 'Embu',
  '069': 'Marsabit',
};
const KE_GROUPS = {
  '02': 'Nairobi Metro',
  '04': 'Coast & South-East (Mombasa, Machakos)',
  '05': 'Rift Valley & Lake Victoria (Nakuru, Eldoret, Kisumu)',
  '06': 'Central Highlands & North (Thika, Nyeri, Meru)',
};

// 2. Bangladesh (+880) — 8 macro-zones across 64 BGD_2 districts
const BD_CODES = {
  '02': ['Dhaka'],
  '03': ['Chittagong', "Cox'SBazar", 'Noakhali', 'Feni', 'Lakshmipur', 'Rangamati', 'Bandarban', 'Khagrachhari'],
  '04': ['Khulna', 'Jessore', 'Satkhira', 'Bagerhat', 'Narail', 'Magura', 'Jhenaidah', 'Barisal', 'Bhola', 'Patuakhali', 'Barguna', 'Jhalokati', 'Pirojpur'],
  '05': ['Rangpur', 'Dinajpur', 'Gaibandha', 'Kurigram', 'Lalmonirhat', 'Nilphamari', 'Panchagarh', 'Thakurgaon', 'Bogra', 'Joypurhat'],
  '06': ['Gazipur', 'Narayanganj', 'Narsingdi', 'Manikganj', 'Munshiganj', 'Faridpur', 'Gopalganj', 'Madaripur', 'Rajbari', 'Shariatpur'],
  '07': ['Rajshahi', 'Pabna', 'Naogaon', 'Natore', 'Nawabganj', 'Sirajganj', 'Kushtia', 'Chuadanga', 'Meherpur'],
  '08': ['Sylhet', 'Habiganj', 'Maulvibazar', 'Sunamganj', 'Comilla', 'Brahamanbaria', 'Chandpur'],
  '09': ['Mymensingh', 'Jamalpur', 'Netrakona', 'Sherpur', 'Tangail', 'Kishoreganj'],
};
const BD_LABELS = {
  '02': 'Dhaka Metro',
  '03': "Chittagong / Cox's Bazar / Noakhali",
  '04': 'Khulna / Barisal / Jessore',
  '05': 'Rangpur / Bogra / Dinajpur',
  '06': 'Greater Dhaka Ring / Faridpur / Gazipur',
  '07': 'Rajshahi / Pabna / Kushtia',
  '08': 'Sylhet / Comilla / Brahmanbaria',
  '09': 'Mymensingh / Tangail / Jamalpur',
};

// 3. Nepal (+977) — 9 East->West zones across 14 NPL_2 historic zones
const NP_CODES = {
  '01': ['Bagmati'],
  '02': ['Mechi', 'Koshi'],
  '03': ['Sagarmatha'],
  '04': ['Janakpur'],
  '05': ['Narayani'],
  '06': ['Gandaki', 'Dhaualagiri'],
  '07': ['Lumbini'],
  '08': ['Rapti', 'Bheri', 'Karnali'],
  '09': ['Seti', 'Mahakali'],
};
const NP_LABELS = {
  '01': 'Kathmandu Valley / Bagmati',
  '02': 'Biratnagar / Dharan / Jhapa (Far East)',
  '03': 'Rajbiraj / Lahan / Sagarmatha',
  '04': 'Janakpur / Dolakha',
  '05': 'Birgunj / Bharatpur / Hetauda',
  '06': 'Pokhara / Baglung / Mustang',
  '07': 'Butwal / Bhairahawa / Lumbini',
  '08': 'Nepalgunj / Dang / Surkhet',
  '09': 'Dhangadhi / Mahendranagar (Far West)',
};

// 4. Georgia (+995) — 12 regional zones across 12 GEO_1 regions (grouped 3x East / 4x West)
const GE_CODES = {
  '32': ['Tbilisi'],
  '34': ['Mtskheta-Mtianeti'],
  '341': ['KvemoKartli'],
  '35': ['Kakheti'],
  '36': ['Samtskhe-Javakheti'],
  '37': ['ShidaKartli'],
  '41': ['Samegrelo-ZemoSvaneti'],
  '42': ['Ajaria'],
  '43': ['Imereti'],
  '44': ['Abkhazia'],
  '47': ['Racha-Lechkhumi-KvemoSvaneti'],
  '49': ['Guria'],
};
const GE_LABELS = {
  '32': 'Tbilisi',
  '34': 'Mtskheta / Kazbegi / Dusheti',
  '341': 'Rustavi / Marneuli (Kvemo Kartli)',
  '35': 'Telavi / Sighnaghi (Kakheti)',
  '36': 'Akhaltsikhe / Borjomi (Samtskhe-Javakheti)',
  '37': 'Gori / Khashuri (Shida Kartli)',
  '41': 'Zugdidi / Poti / Mestia (Samegrelo-Svaneti)',
  '42': 'Batumi / Kobuleti (Adjara)',
  '43': 'Kutaisi / Zestafoni (Imereti)',
  '44': 'Sukhumi / Gagra (Abkhazia)',
  '47': 'Ambrolauri / Oni (Racha-Lechkhumi)',
  '49': 'Ozurgeti / Lanchkhuti (Guria)',
};
const GE_GROUPS = {
  '3': 'East Georgia (Tbilisi, Rustavi, Kakheti, Gori)',
  '4': 'West Georgia (Batumi, Kutaisi, Zugdidi, Abkhazia)',
};

// 5. Nigeria (+234) — 35 codes across 37 NGA_1 states + FCT
const NG_CODES = {
  '01': ['Lagos'],
  '02': ['Oyo'],
  '030': ['Ekiti'],
  '031': ['Kwara'],
  '034': ['Ondo'],
  '035': ['Osun'],
  '039': ['Ogun'],
  '042': ['Enugu'],
  '043': ['Ebonyi'],
  '044': ['Benue'],
  '047': ['Nasarawa'],
  '048/046': ['Anambra'],
  '052': ['Edo'],
  '053/056': ['Delta'],
  '058': ['Kogi'],
  '060': ['Sokoto', 'Zamfara'],
  '062': ['Kaduna'],
  '064': ['Kano', 'Jigawa'],
  '065': ['Katsina'],
  '066': ['Niger'],
  '068': ['Kebbi'],
  '072': ['Gombe'],
  '073': ['Plateau'],
  '074': ['Yobe'],
  '075': ['Adamawa'],
  '076': ['Borno'],
  '077': ['Bauchi'],
  '079': ['Taraba'],
  '082/088': ['Abia'],
  '083': ['Imo'],
  '084': ['Rivers'],
  '085': ['AkwaIbom'],
  '087': ['CrossRiver'],
  '089': ['Bayelsa'],
  '09': ['FederalCapitalTerritory'],
};
const NG_LABELS = {
  '01': 'Lagos',
  '02': 'Ibadan / Oyo',
  '030': 'Ado Ekiti (Ekiti)',
  '031': 'Ilorin (Kwara)',
  '034': 'Akure / Ondo',
  '035': 'Osogbo / Ile-Ife (Osun)',
  '039': 'Abeokuta / Ijebu-Ode (Ogun)',
  '042': 'Enugu / Nsukka',
  '043': 'Abakaliki (Ebonyi)',
  '044': 'Makurdi (Benue)',
  '047': 'Lafia / Keffi (Nasarawa)',
  '048/046': 'Awka / Onitsha (Anambra)',
  '052': 'Benin City / Auchi (Edo)',
  '053/056': 'Warri / Asaba / Sapele (Delta)',
  '058': 'Lokoja (Kogi)',
  '060': 'Sokoto / Gusau (Zamfara)',
  '062': 'Kaduna / Zaria',
  '064': 'Kano / Dutse (Jigawa)',
  '065': 'Katsina',
  '066': 'Minna (Niger)',
  '068': 'Birnin Kebbi (Kebbi)',
  '072': 'Gombe',
  '073': 'Jos (Plateau)',
  '074': 'Damaturu (Yobe)',
  '075': 'Yola (Adamawa)',
  '076': 'Maiduguri (Borno)',
  '077': 'Bauchi / Azare',
  '079': 'Jalingo (Taraba)',
  '082/088': 'Aba / Umuahia (Abia)',
  '083': 'Owerri (Imo)',
  '084': 'Port Harcourt (Rivers)',
  '085': 'Uyo (Akwa Ibom)',
  '087': 'Calabar (Cross River)',
  '089': 'Yenagoa (Bayelsa)',
  '09': 'Abuja (FCT)',
};
const NG_GROUPS = {
  '01': 'Lagos',
  '02': 'Ibadan / Oyo',
  '03': 'South-West (Abeokuta, Akure, Osogbo, Ilorin)',
  '04': 'South-East & Middle Belt (Enugu, Onitsha, Makurdi)',
  '05': 'Edo, Delta & Kogi (Benin City, Warri, Lokoja)',
  '06': 'North-West (Kano, Kaduna, Sokoto, Minna)',
  '07': 'North-East & Plateau (Jos, Maiduguri, Bauchi, Yola)',
  '08': 'Niger Delta & East (Port Harcourt, Owerri, Calabar, Aba)',
  '09': 'Abuja (FCT)',
};

async function main() {
  const kenGadm = JSON.parse(await fs.readFile('/tmp/gadm41_KEN_1.json', 'utf8'));
  const ke = await writeCountryFile({
    slug: 'ke',
    country: 'Kenya',
    name: 'Kenya — Phone Codes',
    title: 'Kenya phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Kenya',
    prefixLen: 2,
    groupNames: KE_GROUPS,
    byCode: groupFeaturesByMap(kenGadm, buildCodeMap(KE_CODES), 'Kenya', 'NAME_1'),
    labels: KE_LABELS,
    tol: 0.01,
  });

  const bgdGadm = JSON.parse(await fs.readFile('/tmp/gadm41_BGD_2.json', 'utf8'));
  const bd = await writeCountryFile({
    slug: 'bd',
    country: 'Bangladesh',
    name: 'Bangladesh — Phone Codes',
    title: 'Bangladesh phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Bangladesh',
    prefixLen: 2,
    byCode: groupFeaturesByMap(bgdGadm, buildCodeMap(BD_CODES), 'Bangladesh', 'NAME_2'),
    labels: BD_LABELS,
    tol: 0.008,
  });

  const nplGadm = JSON.parse(await fs.readFile('/tmp/gadm41_NPL_2.json', 'utf8'));
  const np = await writeCountryFile({
    slug: 'np',
    country: 'Nepal',
    name: 'Nepal — Phone Codes',
    title: 'Nepal phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Nepal',
    prefixLen: 2,
    byCode: groupFeaturesByMap(nplGadm, buildCodeMap(NP_CODES), 'Nepal', 'NAME_2'),
    labels: NP_LABELS,
    tol: 0.008,
  });

  const geoGadm = JSON.parse(await fs.readFile('/tmp/gadm41_GEO_1.json', 'utf8'));
  const ge = await writeCountryFile({
    slug: 'ge',
    country: 'Georgia',
    name: 'Georgia — Phone Codes',
    title: 'Georgia phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Georgia_(country)',
    prefixLen: 1,
    groupNames: GE_GROUPS,
    byCode: groupFeaturesByMap(geoGadm, buildCodeMap(GE_CODES), 'Georgia', 'NAME_1'),
    labels: GE_LABELS,
    tol: 0.006,
  });

  const ngaGadm = JSON.parse(await fs.readFile('/tmp/gadm41_NGA_1.json', 'utf8'));
  const ng = await writeCountryFile({
    slug: 'ng',
    country: 'Nigeria',
    name: 'Nigeria — Phone Codes',
    title: 'Nigeria phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Nigeria',
    prefixLen: 2,
    groupNames: NG_GROUPS,
    byCode: groupFeaturesByMap(ngaGadm, buildCodeMap(NG_CODES), 'Nigeria', 'NAME_1'),
    labels: NG_LABELS,
    tol: 0.01,
  });

  // Upsert into data/countries.json
  const countriesPath = path.join('data', 'countries.json');
  const countries = JSON.parse(await fs.readFile(countriesPath, 'utf8'));
  const upsert = (entry) => {
    const idx = countries.findIndex((c) => c.slug === entry.slug);
    if (idx >= 0) countries[idx] = { ...countries[idx], ...entry };
    else countries.push(entry);
  };

  upsert({
    slug: 'ke',
    country: 'Kenya',
    name: 'Kenya — Phone Codes',
    shortName: 'Kenya',
    file: 'data/ke.json',
    featureCount: ke.count,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Kenya',
    flag: '🇰🇪',
    callingCode: '+254',
    evTier: 3,
    svRating: 'Low',
    signNote: '020 Nairobi, 04x Coast/SE (041 Mombasa, 044 Machakos), 05x Rift Valley & Lake Victoria (051 Nakuru, 053 Eldoret, 057 Kisumu), 06x Central/North (067/066 Thika, 061 Nyeri, 064 Meru)',
    ignoreNote: '07xx and 01xx (nationwide mobile — dominates Street View signs), 0800 (toll-free)',
    starterRank: 99,
    findability: 0.16,
  });
  upsert({
    slug: 'bd',
    country: 'Bangladesh',
    name: 'Bangladesh — Phone Codes',
    shortName: 'Bangladesh',
    file: 'data/bd.json',
    featureCount: bd.count,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Bangladesh',
    flag: '🇧🇩',
    callingCode: '+880',
    evTier: 3,
    svRating: 'Low',
    signNote: '8 landline zones: 02 Dhaka Metro, 03 Chittagong/Cox\'s Bazar, 04 Khulna/Barisal, 05 Rangpur/Bogra, 06 Greater Dhaka Ring/Faridpur, 07 Rajshahi/Pabna/Kushtia, 08 Sylhet/Comilla, 09 Mymensingh/Tangail',
    ignoreNote: '01x (013–019 11-digit mobile — dominates shopfronts), 0800 (toll-free)',
    starterRank: 99,
    findability: 0.14,
  });
  upsert({
    slug: 'np',
    country: 'Nepal',
    name: 'Nepal — Phone Codes',
    shortName: 'Nepal',
    file: 'data/np.json',
    featureCount: np.count,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Nepal',
    flag: '🇳🇵',
    callingCode: '+977',
    evTier: 3,
    svRating: 'Low',
    signNote: 'Clean East-to-West numbering: 01 Kathmandu Valley, 02 Far East (Biratnagar/Dharan), 03 Sagarmatha, 04 Janakpur, 05 Narayani (Birgunj/Chitwan), 06 Pokhara/Gandaki, 07 Lumbini/Butwal, 08 Mid-West (Nepalgunj/Surkhet), 09 Far West (Dhangadhi)',
    ignoreNote: '98x and 97x (10-digit mobile — dominates signs), 1660 (toll-free)',
    starterRank: 99,
    findability: 0.2,
  });
  upsert({
    slug: 'ge',
    country: 'Georgia',
    name: 'Georgia — Phone Codes',
    shortName: 'Georgia',
    file: 'data/ge.json',
    featureCount: ge.count,
    defaultPrefixLen: 1,
    availablePrefixLens: [1],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Georgia_(country)',
    flag: '🇬🇪',
    callingCode: '+995',
    evTier: 3,
    svRating: 'Low',
    signNote: 'Clean East/West split: 3x East Georgia (32 Tbilisi, 34 Mtskheta, 341 Rustavi, 35 Kakheti, 36 Samtskhe-Javakheti, 37 Gori) vs 4x West Georgia (41 Samegrelo, 42 Batumi, 43 Kutaisi, 44 Abkhazia, 47 Racha, 49 Guria)',
    ignoreNote: '5xx (555/577/595/599 mobile — dominates Street View), 0800 (toll-free)',
    starterRank: 99,
    findability: 0.24,
  });
  upsert({
    slug: 'ng',
    country: 'Nigeria',
    name: 'Nigeria — Phone Codes',
    shortName: 'Nigeria',
    file: 'data/ng.json',
    featureCount: ng.count,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Nigeria',
    flag: '🇳🇬',
    callingCode: '+234',
    evTier: 3,
    svRating: 'Very Low',
    signNote: 'Classic Nigerian regional prefixes: 01 Lagos, 02 Ibadan, 03x SW, 04x SE/Middle Belt, 05x Edo/Delta/Kogi, 06x NW (064 Kano, 062 Kaduna), 07x NE/Plateau (073 Jos), 08x Niger Delta (084 Port Harcourt), 09 Abuja (FCT). Recent lines add 20xx after 0.',
    ignoreNote: '080x, 081x, 070x, 090x, 091x (11-digit GSM mobile — nearly every sign), 0800 (toll-free)',
    starterRank: 99,
    findability: 0.12,
  });

  countries.sort((a, b) => a.evTier - b.evTier || a.country.localeCompare(b.country));
  await fs.writeFile(countriesPath, JSON.stringify(countries, null, 2) + '\n');

  // Update data/place-name-overrides.json
  const overridesPath = path.join('data', 'place-name-overrides.json');
  const overrides = JSON.parse(await fs.readFile(overridesPath, 'utf8'));
  overrides.codes = overrides.codes || {};
  overrides.groups = overrides.groups || {};
  overrides.codes.ke = { ...KE_LABELS };
  overrides.groups.ke = { ...KE_GROUPS };
  overrides.codes.bd = { ...BD_LABELS };
  overrides.groups.bd = { ...BD_LABELS };
  overrides.codes.np = { ...NP_LABELS };
  overrides.groups.np = { ...NP_LABELS };
  overrides.codes.ge = { ...GE_LABELS };
  overrides.groups.ge = { ...GE_GROUPS };
  overrides.codes.ng = { ...NG_LABELS };
  overrides.groups.ng = { ...NG_GROUPS };
  await fs.writeFile(overridesPath, JSON.stringify(overrides, null, 2) + '\n');

  // Update data/country-editorial.json
  const edPath = path.join('data', 'country-editorial.json');
  const ed = JSON.parse(await fs.readFile(edPath, 'utf8'));
  ed.countries = ed.countries || {};
  ed.countries.ke = {
    mapWeight: 1.4,
    findability: 0.16,
    pattern: '020 Nairobi; 04x Coast & SE; 05x Rift Valley & Lake Victoria; 06x Central Highlands & North.',
    signNote: '020 Nairobi, 041 Mombasa, 051 Nakuru, 053 Eldoret, 057 Kisumu, 067/066 Thika.',
    ignoreNote: '07xx and 01xx nationwide mobile numbers dominate Street View signs.',
  };
  ed.countries.bd = {
    mapWeight: 1.2,
    findability: 0.14,
    pattern: '02 Dhaka Metro surrounded by 06 ring; 03 SE Chittagong; 04 SW Khulna/Barisal; 05 North; 07 West; 08 NE Sylhet/Comilla; 09 Mymensingh.',
    signNote: '02 Dhaka, 03 Chittagong, 04 Khulna/Barisal, 05 Rangpur/Bogra, 07 Rajshahi, 08 Sylhet.',
    ignoreNote: '013–019 11-digit mobile prefixes dominate shopfronts.',
  };
  ed.countries.np = {
    mapWeight: 0.9,
    findability: 0.2,
    pattern: '01 Kathmandu Valley, then clean East-to-West progression: 02 Far East through 09 Far West.',
    signNote: '01 Kathmandu, 02 Biratnagar, 04 Janakpur, 05 Birgunj/Chitwan, 06 Pokhara, 07 Butwal, 08 Nepalgunj, 09 Dhangadhi.',
    ignoreNote: '98x and 97x 10-digit mobile numbers dominate signs.',
  };
  ed.countries.ge = {
    mapWeight: 0.8,
    findability: 0.24,
    pattern: 'East vs West split: 3x East Georgia (Tbilisi, Rustavi, Kakheti, Gori) vs 4x West Georgia (Batumi, Kutaisi, Samegrelo, Abkhazia).',
    signNote: '32 Tbilisi, 341 Rustavi, 35 Kakheti, 37 Gori, 42 Batumi, 43 Kutaisi, 41 Zugdidi.',
    ignoreNote: '5xx mobile prefixes (555, 577, 595, 599) dominate Street View signs.',
  };
  ed.countries.ng = {
    mapWeight: 1.5,
    findability: 0.12,
    pattern: '01 Lagos, 02 Ibadan, 03x SW, 04x SE/Middle Belt, 05x Edo/Delta/Kogi, 06x NW, 07x NE/Plateau, 08x Niger Delta, 09 Abuja.',
    signNote: '01 Lagos, 02 Ibadan, 064 Kano, 062 Kaduna, 084 Port Harcourt, 09 Abuja (modern format inserts 20xx).',
    ignoreNote: '080x, 081x, 070x, 090x, and 091x 11-digit GSM mobiles appear on almost every sign.',
  };
  await fs.writeFile(edPath, JSON.stringify(ed, null, 2) + '\n');

  console.log('Updated countries.json, place-name-overrides.json, country-editorial.json');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
