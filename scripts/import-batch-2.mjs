#!/usr/bin/env node
/**
 * Imports Batch 2 (5 GeoGuessr Street View countries):
 *   1. Paraguay (py, +595) — 15 zones across 18 departments (02x-08x)
 *   2. Tunisia (tn, +216) — 8 zones (71-78) across 24 governorates
 *   3. Botswana (bw, +267) — 5 zones (2-6) across 16 districts
 *   4. Oman (om, +968) — 4 zones (23-26) across 11 governorates
 *   5. Jordan (jo, +962) — 4 zones (02, 03, 05, 06) across 12 governorates
 *
 * Run: node scripts/import-batch-2.mjs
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

function clipRingLat(ring, yCut, keepNorth) {
  const inside = (p) => (keepNorth ? p[1] >= yCut : p[1] <= yCut);
  const intersect = (a, b) => {
    const dy = b[1] - a[1];
    if (Math.abs(dy) < 1e-12) return [a[0], yCut];
    const t = (yCut - a[1]) / dy;
    return [a[0] + t * (b[0] - a[0]), yCut];
  };
  const pts = ring.slice(0, -1);
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const cur = pts[i];
    const prev = pts[(i + pts.length - 1) % pts.length];
    const cIn = inside(cur);
    const pIn = inside(prev);
    if (cIn) {
      if (!pIn) out.push(intersect(prev, cur));
      out.push(cur);
    } else if (pIn) {
      out.push(intersect(prev, cur));
    }
  }
  if (out.length < 3) return null;
  out.push([out[0][0], out[0][1]]);
  return out;
}

function clipMultiPolyLatBand(mp, minLat, maxLat) {
  const out = [];
  for (const poly of mp) {
    const rings = [];
    for (let i = 0; i < poly.length; i++) {
      let r = poly[i];
      if (minLat != null) r = clipRingLat(r, minLat, true);
      if (r && maxLat != null) r = clipRingLat(r, maxLat, false);
      if (r && r.length >= 4 && Math.abs(ringSignedArea(r)) > 1e-6) rings.push(r);
      else if (i === 0) break;
    }
    if (rings.length) out.push(rings);
  }
  return out;
}

async function writeCountryFile({ slug, country, name, title, sourceUrl, prefixLen, groupNames, byCode, labels, tol }) {
  const features = [];
  const allPolys = [];
  for (const code of [...byCode.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    let geom = dissolveMultiPolygons(byCode.get(code), tol);
    if (!geom.length) {
      geom = byCode.get(code).flat().map((poly) => poly.map((r) => simplifyClosedRing(r, tol) || r).filter((r) => r.length >= 4)).filter((p) => p.length > 0);
    }
    const coords = roundCoords(geom, false);
    const bbox = computeBbox(coords);
    const { label, labelRadius } = findLabelPoint(coords);
    allPolys.push(...coords);
    features.push({
      key: `${slug}-${code}`,
      code,
      codeDigits: code,
      prefix: prefixLen === 1 ? code : code.slice(0, prefixLen),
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
  console.log(`Wrote ${outPath}: ${features.length} zones (${kb} KB)`);
  return { count: features.length };
}

// ============================================================
// 1. PARAGUAY (py, +595)
// ============================================================
const PY_DEPT_TO_CODE = new Map([
  ['asuncion', '021'],
  ['central', '021'],
  ['presidentehayes', '026'],
  ['concepcion', '031'],
  ['amambay', '036'],
  ['sanpedro', '042'],
  ['canindeyu', '046'],
  ['boqueron', '049'],
  ['altoparaguay', '049'],
  ['cordillera', '051'],
  ['caaguazu', '052'],
  ['paraguari', '053'],
  ['guaira', '054'],
  ['caazapa', '054'],
  ['altoparana', '061'],
  ['itapua', '071'],
  ['misiones', '081'],
  ['neembucu', '086'],
]);
const PY_LABELS = {
  '021': 'Asunción & Central (Luque / San Lorenzo / Capiatá)',
  '026': 'Villa Hayes / Benjamín Aceval (Presidente Hayes)',
  '031': 'Concepción / Horqueta / Valle Mí',
  '036': 'Pedro Juan Caballero / Capitán Bado (Amambay)',
  '042': 'San Pedro / San Estanislao',
  '046': 'Salto del Guairá / Curuguaty (Canindeyú)',
  '049': 'Filadelfia / Loma Plata (Chaco — Boquerón & Alto Paraguay)',
  '051': 'Caacupé / Piribebuy (Cordillera)',
  '052': 'Coronel Oviedo / Caaguazú',
  '053': 'Paraguarí / Carapeguá',
  '054': 'Villarrica / Caazapá (Guairá & Caazapá)',
  '061': 'Ciudad del Este / Hernandarias (Alto Paraná)',
  '071': 'Encarnación / Hohenau / Coronel Bogado (Itapúa)',
  '081': 'San Juan Bautista / San Ignacio (Misiones)',
  '086': 'Pilar / Alberdi (Ñeembucú — also 0786)',
};
const PY_GROUPS = {
  '02': 'Asunción, Central & Presidente Hayes',
  '03': 'North (Concepción & Amambay)',
  '04': 'Chaco, San Pedro & Canindeyú',
  '05': 'Central-East (Caacupé, Coronel Oviedo, Villarrica)',
  '06': 'East (Ciudad del Este / Alto Paraná)',
  '07': 'Southeast (Encarnación / Itapúa)',
  '08': 'Southwest (Misiones & Ñeembucú)',
};

// ============================================================
// 2. TUNISIA (tn, +216)
// ============================================================
const TN_GOV_TO_CODE = new Map([
  ['tunis', '71'],
  ['ariana', '71'],
  ['benaroustunissud', '71'],
  ['manubah', '71'],
  ['bizerte', '72'],
  ['nabeul', '72'],
  ['zaghouan', '72'],
  ['sousse', '73'],
  ['monastir', '73'],
  ['mahdia', '73'],
  ['sfax', '74'],
  ['gabes', '75'],
  ['kebili', '75'],
  ['medenine', '75'],
  ['tataouine', '75'],
  ['gafsa', '76'],
  ['sidibouzid', '76'],
  ['tozeur', '76'],
  ['kairouan', '77'],
  ['kasserine', '77'],
  ['beja', '78'],
  ['jendouba', '78'],
  ['lekef', '78'],
  ['siliana', '78'],
]);
const TN_LABELS = {
  '71': 'Tunis / Ariana / Ben Arous / Manouba (also 70/79)',
  '72': 'Bizerte / Nabeul / Zaghouan (Cap Bon & North)',
  '73': 'Sousse / Monastir / Mahdia (Sahel)',
  '74': 'Sfax',
  '75': 'Gabès / Djerba / Médenine / Tataouine (South)',
  '76': 'Gafsa / Tozeur / Sidi Bouzid (Southwest)',
  '77': 'Kairouan / Kasserine (Central)',
  '78': 'Béja / Jendouba / Le Kef / Siliana (Northwest)',
};

// ============================================================
// 3. BOTSWANA (bw, +267)
// ============================================================
const BW_LABELS = {
  '2': 'Francistown / Selebi-Phikwe / Orapa (Northeast)',
  '3': 'Gaborone',
  '4': 'Serowe / Palapye / Mahalapye (Central)',
  '5': 'Molepolole / Kanye / Mochudi / Lobatse (South)',
  '6': 'Maun / Kasane / Ghanzi / Kgalagadi (West & Okavango)',
};

// ============================================================
// 4. OMAN (om, +968)
// ============================================================
const OM_GOV_TO_CODE = new Map([
  ['dhofar', '23'],
  ['alwusta', '23'],
  ['muscat', '24'],
  ['addakhliyah', '25'],
  ['ashsharqiyahnorth', '25'],
  ['ashsharqiyahsouth', '25'],
  ['aldhahira', '25'],
  ['albatinahnorth', '26'],
  ['albatinahsouth', '26'],
  ['alburaymi', '26'],
  ['musandam', '26'],
]);
const OM_LABELS = {
  '23': 'Salalah / Dhofar & Al Wusta (South)',
  '24': 'Muscat (also 22)',
  '25': 'Nizwa / Sur / Ibri (Interior & Sharqiyah)',
  '26': 'Sohar / Al Batinah / Al Buraimi / Musandam (North)',
};

// ============================================================
// 5. JORDAN (jo, +962)
// ============================================================
const JO_GOV_TO_CODE = new Map([
  ['irbid', '02'],
  ['ajlun', '02'],
  ['jarash', '02'],
  ['mafraq', '02'],
  ['aqaba', '03'],
  ['maan', '03'],
  ['karak', '03'],
  ['tafilah', '03'],
  ['zarqa', '05'],
  ['balqa', '05'],
  ['madaba', '05'],
  ['amman', '06'],
]);
const JO_LABELS = {
  '02': 'Irbid / Jerash / Ajloun / Mafraq (North)',
  '03': "Aqaba / Petra (Ma'an) / Karak / Tafilah (South)",
  '05': 'Zarqa / Salt (Balqa) / Madaba (Central Ring)',
  '06': 'Amman',
};

function groupFeaturesByMap(gadm, map, label) {
  const byCode = new Map();
  const unmapped = [];
  for (const f of gadm.features) {
    const k = norm(f.properties.NAME_1);
    const code = map.get(k);
    if (!code) {
      unmapped.push(f.properties.NAME_1);
      continue;
    }
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(normalizeMultiPolygon(f.geometry));
  }
  if (unmapped.length) throw new Error(`Unmapped ${label} regions: ${unmapped.join(', ')}`);
  return byCode;
}

async function main() {
  // Paraguay
  const pryGadm = JSON.parse(await fs.readFile('/tmp/gadm41_PRY_1.json', 'utf8'));
  const py = await writeCountryFile({
    slug: 'py',
    country: 'Paraguay',
    name: 'Paraguay — Phone Codes',
    title: 'Paraguay phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Paraguay',
    prefixLen: 2,
    groupNames: PY_GROUPS,
    byCode: groupFeaturesByMap(pryGadm, PY_DEPT_TO_CODE, 'Paraguay'),
    labels: PY_LABELS,
    tol: 0.008,
  });

  // Tunisia
  const tunGadm = JSON.parse(await fs.readFile('/tmp/gadm41_TUN_1.json', 'utf8'));
  const tn = await writeCountryFile({
    slug: 'tn',
    country: 'Tunisia',
    name: 'Tunisia — Phone Codes',
    title: 'Tunisia phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Tunisia',
    prefixLen: 2,
    byCode: groupFeaturesByMap(tunGadm, TN_GOV_TO_CODE, 'Tunisia'),
    labels: TN_LABELS,
    tol: 0.006,
  });

  // Botswana (split Central district cleanly at -22.05° lat)
  const bwaGadm = JSON.parse(await fs.readFile('/tmp/gadm41_BWA_1.json', 'utf8'));
  const bwByCode = new Map([['2', []], ['3', []], ['4', []], ['5', []], ['6', []]]);
  for (const f of bwaGadm.features) {
    const k = norm(f.properties.NAME_1);
    const mp = normalizeMultiPolygon(f.geometry);
    if (['francistown', 'northeast', 'selibephikwe', 'sowa'].includes(k)) {
      bwByCode.get('2').push(mp);
    } else if (k === 'gaborone') {
      bwByCode.get('3').push(mp);
    } else if (k === 'central') {
      const north2 = clipMultiPolyLatBand(mp, -22.05, null);
      const south4 = clipMultiPolyLatBand(mp, null, -22.05);
      if (north2.length) bwByCode.get('2').push(north2);
      if (south4.length) bwByCode.get('4').push(south4);
    } else if (['southeast', 'lobatse', 'southern', 'jwaneng', 'kweneng', 'kgatleng'].includes(k)) {
      bwByCode.get('5').push(mp);
    } else if (['northwest', 'chobe', 'ghanzi', 'kgalagadi'].includes(k)) {
      bwByCode.get('6').push(mp);
    } else {
      throw new Error(`Unmapped Botswana district: ${f.properties.NAME_1}`);
    }
  }
  const bw = await writeCountryFile({
    slug: 'bw',
    country: 'Botswana',
    name: 'Botswana — Phone Codes',
    title: 'Botswana phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Botswana',
    prefixLen: 1,
    byCode: bwByCode,
    labels: BW_LABELS,
    tol: 0.008,
  });

  // Oman
  const omnGadm = JSON.parse(await fs.readFile('/tmp/gadm41_OMN_1.json', 'utf8'));
  const om = await writeCountryFile({
    slug: 'om',
    country: 'Oman',
    name: 'Oman — Phone Codes',
    title: 'Oman phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Oman',
    prefixLen: 2,
    byCode: groupFeaturesByMap(omnGadm, OM_GOV_TO_CODE, 'Oman'),
    labels: OM_LABELS,
    tol: 0.006,
  });

  // Jordan
  const jorGadm = JSON.parse(await fs.readFile('/tmp/gadm41_JOR_1.json', 'utf8'));
  const jo = await writeCountryFile({
    slug: 'jo',
    country: 'Jordan',
    name: 'Jordan — Phone Codes',
    title: 'Jordan phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Jordan',
    prefixLen: 2,
    byCode: groupFeaturesByMap(jorGadm, JO_GOV_TO_CODE, 'Jordan'),
    labels: JO_LABELS,
    tol: 0.005,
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
    slug: 'py',
    country: 'Paraguay',
    name: 'Paraguay — Phone Codes',
    shortName: 'Paraguay',
    file: 'data/py.json',
    featureCount: py.count,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Paraguay',
    flag: '🇵🇾',
    callingCode: '+595',
    evTier: 2,
    svRating: 'Low',
    signNote: '021 Asunción, 061 Ciudad del Este, 071 Encarnación, 049x Chaco — regional landlines start 02–08',
    ignoreNote: '09x (096/097/098/099 mobile — dominates billboards), 0800 (toll-free)',
    starterRank: 99,
    findability: 0.25,
  });
  upsert({
    slug: 'tn',
    country: 'Tunisia',
    name: 'Tunisia — Phone Codes',
    shortName: 'Tunisia',
    file: 'data/tn.json',
    featureCount: tn.count,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Tunisia',
    flag: '🇹🇳',
    callingCode: '+216',
    evTier: 2,
    svRating: 'Low',
    signNote: '8-digit landlines start with 7: 71 Tunis, 72 Bizerte/Nabeul, 73 Sousse/Monastir, 74 Sfax, 75 Gabès/Djerba, 76 Gafsa/Tozeur, 77 Kairouan, 78 NW',
    ignoreNote: '2x, 4x, 5x, 9x (mobile — Ooredoo, Tunisie Telecom, Orange), 80 (toll-free)',
    starterRank: 99,
    findability: 0.3,
  });
  upsert({
    slug: 'bw',
    country: 'Botswana',
    name: 'Botswana — Phone Codes',
    shortName: 'Botswana',
    file: 'data/bw.json',
    featureCount: bw.count,
    defaultPrefixLen: 1,
    availablePrefixLens: [1],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Botswana',
    flag: '🇧🇼',
    callingCode: '+267',
    evTier: 2,
    svRating: 'Low',
    signNote: '7-digit landlines with 5 regional prefixes: 2 Francistown/NE, 3 Gaborone, 4 Central/Serowe, 5 South/Kanye/Mochudi, 6 West/Maun/Kasane',
    ignoreNote: '7x (8-digit mobile — 71–78), 0800 (toll-free)',
    starterRank: 99,
    findability: 0.25,
  });
  upsert({
    slug: 'om',
    country: 'Oman',
    name: 'Oman — Phone Codes',
    shortName: 'Oman',
    file: 'data/om.json',
    featureCount: om.count,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Oman',
    flag: '🇴🇲',
    callingCode: '+968',
    evTier: 2,
    svRating: 'Low',
    signNote: '8-digit landlines start with 2: 24/22 Muscat, 23 Salalah/Dhofar & Al Wusta, 25 Interior/Nizwa/Sur, 26 Al Batinah/Sohar/Musandam',
    ignoreNote: '9x, 7x (8-digit mobile), 800 (toll-free)',
    starterRank: 99,
    findability: 0.28,
  });
  upsert({
    slug: 'jo',
    country: 'Jordan',
    name: 'Jordan — Phone Codes',
    shortName: 'Jordan',
    file: 'data/jo.json',
    featureCount: jo.count,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Jordan',
    flag: '🇯🇴',
    callingCode: '+962',
    evTier: 2,
    svRating: 'Medium',
    signNote: 'Only 4 landline zones: 06 Amman, 02 North (Irbid/Jerash/Mafraq), 03 South (Aqaba/Petra/Karak), 05 Zarqa/Balqa/Madaba',
    ignoreNote: '07x (077/078/079 mobile — dominates signs), 0800 (toll-free)',
    starterRank: 99,
    findability: 0.38,
  });

  countries.sort((a, b) => a.evTier - b.evTier || a.country.localeCompare(b.country));
  await fs.writeFile(countriesPath, JSON.stringify(countries, null, 2) + '\n');

  // Update data/place-name-overrides.json
  const overridesPath = path.join('data', 'place-name-overrides.json');
  const overrides = JSON.parse(await fs.readFile(overridesPath, 'utf8'));
  overrides.codes = overrides.codes || {};
  overrides.groups = overrides.groups || {};
  overrides.codes.py = { ...PY_LABELS };
  overrides.groups.py = { ...PY_GROUPS };
  overrides.codes.tn = { ...TN_LABELS };
  overrides.codes.bw = { ...BW_LABELS };
  overrides.codes.om = { ...OM_LABELS };
  overrides.codes.jo = { ...JO_LABELS };
  await fs.writeFile(overridesPath, JSON.stringify(overrides, null, 2) + '\n');

  // Update data/country-editorial.json
  const edPath = path.join('data', 'country-editorial.json');
  const ed = JSON.parse(await fs.readFile(edPath, 'utf8'));
  ed.countries = ed.countries || {};
  ed.countries.py = { mapWeight: 0.65, findability: 0.25 };
  ed.countries.tn = { mapWeight: 0.70, findability: 0.30 };
  ed.countries.bw = { mapWeight: 0.75, findability: 0.25 };
  ed.countries.om = { mapWeight: 0.60, findability: 0.28 };
  ed.countries.jo = { mapWeight: 0.55, findability: 0.38 };
  await fs.writeFile(edPath, JSON.stringify(ed, null, 2) + '\n');

  console.log('Updated countries.json, place-name-overrides.json, country-editorial.json');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
