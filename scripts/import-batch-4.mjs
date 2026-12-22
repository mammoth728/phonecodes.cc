#!/usr/bin/env node
/**
 * Imports Batch 4 (5 GeoGuessr Street View countries):
 *   1. Ghana (gh, +233) — 10 codes (030-039) across 16 regions
 *   2. Uganda (ug, +256) — 11 codes (041-0486) across 56 land districts (skipping LakeAlbert & LakeVictoria)
 *   3. Kyrgyzstan (kg, +996) — 8 codes (0312-039) across 9 oblasts/cities
 *   4. Laos (la, +856) — 17 provincial codes (021-088) across 18 provinces
 *   5. Lebanon (lb, +961) — 7 zones (01, 04-09) across 26 districts (30 features in LBN_2)
 *
 * Run: node scripts/import-batch-4.mjs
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
function dissolveMultiPolygons(multiPolys, tol = 0.008, minArea = 0.0008) {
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
    if (Math.abs(a) < minArea) continue;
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

function groupFeaturesByMap(gadm, map, label, prop = 'NAME_1', skipSet = null) {
  const byCode = new Map();
  const unmapped = [];
  const skipped = [];
  for (const f of gadm.features) {
    const rawName = f.properties[prop];
    const k = norm(rawName);
    if (skipSet && skipSet.has(k)) {
      skipped.push(rawName);
      continue;
    }
    const code = map.get(k);
    if (!code) {
      unmapped.push(rawName);
      continue;
    }
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(normalizeMultiPolygon(f.geometry));
  }
  if (unmapped.length) throw new Error(`Unmapped ${label} regions: ${unmapped.join(', ')}`);
  if (skipped.length) console.log(`  (${label} skipped water features: ${skipped.join(', ')})`);
  return byCode;
}

async function writeCountryFile({ slug, country, name, title, sourceUrl, prefixLen, groupNames, byCode, labels, tol, minArea = 0.0008 }) {
  const features = [];
  const allPolys = [];
  let totalRings = 0;
  let totalHoles = 0;

  for (const code of [...byCode.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    let geom = dissolveMultiPolygons(byCode.get(code), tol, minArea);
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

// 1. Ghana (+233) — 10 codes (030-039) across 16 regions
const GH_CODES = {
  '030': ['GreaterAccra'],
  '031': ['Western', 'WesternNorth'],
  '032': ['Ashanti'],
  '033': ['Central'],
  '034': ['Eastern'],
  '035': ['Bono', 'BonoEast', 'Ahafo'],
  '036': ['Volta', 'Oti'],
  '037': ['Northern', 'Savannah', 'NorthEast'],
  '038': ['UpperEast'],
  '039': ['UpperWest'],
};
const GH_LABELS = {
  '030': 'Accra / Tema (Greater Accra)',
  '031': 'Takoradi / Tarkwa (Western)',
  '032': 'Kumasi / Obuasi (Ashanti)',
  '033': 'Cape Coast / Winneba (Central)',
  '034': 'Koforidua / Akosombo (Eastern)',
  '035': 'Sunyani / Techiman (Bono / Ahafo)',
  '036': 'Ho / Hohoe / Aflao (Volta / Oti)',
  '037': 'Tamale / Yendi / Damongo (Northern)',
  '038': 'Bolgatanga / Bawku (Upper East)',
  '039': 'Wa (Upper West)',
};

// 2. Uganda (+256) — 11 codes across 56 land districts (skipping LakeAlbert & LakeVictoria)
const UG_CODES = {
  '041': ['Kampala', 'Wakiso', 'Mukono', 'Mpigi', 'Luwero', 'Kayunga', 'Nakasongola'],
  '043': ['Jinja', 'Iganga', 'Kamuli', 'Bugiri', 'Mayuge'],
  '045': ['Mbale', 'Tororo', 'Busia', 'Pallisa', 'Sironko', 'Kapchorwa', 'Kumi', 'Soroti', 'Katakwi', 'Kaberamaido', 'Moroto', 'Nakapiripirit', 'Kotido'],
  '046': ['Mubende', 'Kiboga', 'Hoima', 'Masindi', 'Kibale'],
  '0471': ['Gulu', 'Kitgum', 'Pader'],
  '0473': ['Lira', 'Apac'],
  '0476': ['Arua', 'Nebbi', 'Moyo', 'Adjumani', 'Yumbe'],
  '0481': ['Masaka', 'Rakai', 'Sembabule', 'Kalangala'],
  '0483': ['Kabarole', 'Kasese', 'Bundibugyo', 'Kamwenge', 'Kyenjojo'],
  '0485': ['Mbarara', 'Bushenyi', 'Ntungamo'],
  '0486': ['Kabale', 'Rukungiri', 'Kanungu', 'Kisoro'],
};
const UG_LABELS = {
  '041': 'Kampala / Entebbe / Mukono',
  '043': 'Jinja / Iganga (Busoga)',
  '045': 'Mbale / Tororo / Soroti (East)',
  '046': 'Mubende / Hoima / Masindi',
  '0471': 'Gulu / Kitgum (Acholi)',
  '0473': 'Lira / Apac (Lango)',
  '0476': 'Arua / Nebbi (West Nile)',
  '0481': 'Masaka / Rakai',
  '0483': 'Fort Portal / Kasese (Rwenzori)',
  '0485': 'Mbarara / Bushenyi (Ankole)',
  '0486': 'Kabale / Kisoro / Rukungiri (Kigezi)',
};
const UG_GROUPS = {
  '041': 'Kampala & Entebbe',
  '043': 'Jinja & Busoga',
  '045': 'Mbale, Tororo & East',
  '046': 'Mubende, Hoima & Masindi',
  '047': 'Northern Uganda (Gulu, Lira, Arua)',
  '048': 'Western & South-West (Masaka, Fort Portal, Mbarara, Kabale)',
};

// 3. Kyrgyzstan (+996) — 8 codes across 9 oblasts/cities
const KG_CODES = {
  '0312': ['Biškek'],
  '0313': ['Chüy'],
  '032': ['Osh', 'Osh(city)'],
  '034': ['Talas'],
  '035': ['Naryn'],
  '036': ['Batken'],
  '037': ['Jalal-Abad'],
  '039': ['Ysyk-Köl'],
};
const KG_LABELS = {
  '0312': 'Bishkek',
  '0313': 'Tokmok / Kara-Balta / Kant (Chuy)',
  '032': 'Osh / Uzgen / Kara-Suu',
  '034': 'Talas',
  '035': 'Naryn / Kochkor',
  '036': 'Batken / Kyzyl-Kiya / Sulukta',
  '037': 'Jalal-Abad / Toktogul / Tash-Kumyr',
  '039': 'Karakol / Cholpon-Ata / Balykchy (Issyk-Kul)',
};
const KG_GROUPS = {
  '031': 'Bishkek & Chuy (0312 / 0313)',
  '032': 'Osh',
  '034': 'Talas',
  '035': 'Naryn',
  '036': 'Batken',
  '037': 'Jalal-Abad',
  '039': 'Issyk-Kul (Karakol, Cholpon-Ata)',
};

// 4. Laos (+856) — 17 provincial codes across 18 provinces
const LA_CODES = {
  '021': ['Vientiane[prefecture]'],
  '023': ['Vientiane', 'Xaisômboun'],
  '031': ['Champasak'],
  '034': ['Saravan'],
  '036': ['Attapu'],
  '038': ['Xékong'],
  '041': ['Savannakhét'],
  '051': ['Khammouan'],
  '054': ['Bolikhamxai'],
  '061': ['Xiangkhoang'],
  '064': ['Houaphan'],
  '071': ['Louangphrabang'],
  '074': ['Xaignabouri'],
  '081': ['Oudômxai'],
  '084': ['Bokeo'],
  '086': ['LouangNamtha'],
  '088': ['Phôngsali'],
};
const LA_LABELS = {
  '021': 'Vientiane Capital',
  '023': 'Vientiane Province / Xaisomboun (Vang Vieng)',
  '031': 'Pakse (Champasak)',
  '034': 'Salavan',
  '036': 'Attapeu',
  '038': 'Sekong',
  '041': 'Savannakhet',
  '051': 'Thakhek (Khammouane)',
  '054': 'Pakxan (Bolikhamsai)',
  '061': 'Phonsavanh (Xiengkhouang)',
  '064': 'Sam Neua (Houaphanh)',
  '071': 'Luang Prabang',
  '074': 'Sainyabuli',
  '081': 'Oudomxay (Muang Xay)',
  '084': 'Ban Houayxay (Bokeo)',
  '086': 'Luang Namtha',
  '088': 'Phongsaly',
};
const LA_GROUPS = {
  '02': 'Vientiane Capital & Province',
  '03': 'Deep South (Pakse / Champasak, Salavan, Attapeu, Sekong)',
  '04': 'Savannakhet',
  '05': 'Central (Thakhek / Khammouane, Bolikhamsai)',
  '06': 'North-East (Phonsavanh / Xiengkhouang, Houaphanh)',
  '07': 'North-Central (Luang Prabang, Sainyabuli)',
  '08': 'Far North (Oudomxay, Bokeo, Luang Namtha, Phongsaly)',
};

// 5. Lebanon (+961) — 7 zones (01, 04-09) across 26 districts (30 features in LBN_2)
const LB_CODES = {
  '01': ['Beirut'],
  '04': ['ElMetn'],
  '05': ['Baabda', 'Aley', 'Chouf'],
  '06': ['Akkar', 'Tripoli', 'Zgharta', 'Koura', 'Bcharre', 'Batroun', 'Minieh-Danieh'],
  '07': ['Saida', 'Sour', 'Jezzine', 'Nabatiyeh', 'BintJbayl', 'Marjaayoun', 'Hasbaya'],
  '08': ['Baalbeck', 'Hermel', 'Zahleh', 'WestBekaa', 'Rachiaya'],
  '09': ['Kasrouane', 'Jubail'],
};
const LB_LABELS = {
  '01': 'Beirut',
  '04': 'Metn (Antelias / Bikfaya)',
  '05': 'Baabda / Aley / Chouf',
  '06': 'Tripoli / Batroun / Akkar (North)',
  '07': 'Sidon (Saida) / Tyre (Sour) / Nabatieh (South)',
  '08': 'Zahle / Baalbek (Beqaa)',
  '09': 'Jounieh (Keserwan) / Byblos (Jbeil)',
};

async function main() {
  const ghaGadm = JSON.parse(await fs.readFile('/tmp/gadm41_GHA_1.json', 'utf8'));
  const gh = await writeCountryFile({
    slug: 'gh',
    country: 'Ghana',
    name: 'Ghana — Phone Codes',
    title: 'Ghana phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Ghana',
    prefixLen: 3,
    byCode: groupFeaturesByMap(ghaGadm, buildCodeMap(GH_CODES), 'Ghana', 'NAME_1'),
    labels: GH_LABELS,
    tol: 0.008,
  });

  const ugaGadm = JSON.parse(await fs.readFile('/tmp/gadm41_UGA_1.json', 'utf8'));
  const ug = await writeCountryFile({
    slug: 'ug',
    country: 'Uganda',
    name: 'Uganda — Phone Codes',
    title: 'Uganda phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Uganda',
    prefixLen: 3,
    groupNames: UG_GROUPS,
    byCode: groupFeaturesByMap(
      ugaGadm,
      buildCodeMap(UG_CODES),
      'Uganda',
      'NAME_1',
      new Set(['lakealbert', 'lakevictoria']),
    ),
    labels: UG_LABELS,
    tol: 0.008,
  });

  const kgzGadm = JSON.parse(await fs.readFile('/tmp/gadm41_KGZ_1.json', 'utf8'));
  const kg = await writeCountryFile({
    slug: 'kg',
    country: 'Kyrgyzstan',
    name: 'Kyrgyzstan — Phone Codes',
    title: 'Kyrgyzstan phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Kyrgyzstan',
    prefixLen: 3,
    groupNames: KG_GROUPS,
    byCode: groupFeaturesByMap(kgzGadm, buildCodeMap(KG_CODES), 'Kyrgyzstan', 'NAME_1'),
    labels: KG_LABELS,
    tol: 0.008,
  });

  const laoGadm = JSON.parse(await fs.readFile('/tmp/gadm41_LAO_1.json', 'utf8'));
  const la = await writeCountryFile({
    slug: 'la',
    country: 'Laos',
    name: 'Laos — Phone Codes',
    title: 'Laos phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Laos',
    prefixLen: 2,
    groupNames: LA_GROUPS,
    byCode: groupFeaturesByMap(laoGadm, buildCodeMap(LA_CODES), 'Laos', 'NAME_1'),
    labels: LA_LABELS,
    tol: 0.008,
  });

  const lbnGadm = JSON.parse(await fs.readFile('/tmp/gadm41_LBN_2.json', 'utf8'));
  const lb = await writeCountryFile({
    slug: 'lb',
    country: 'Lebanon',
    name: 'Lebanon — Phone Codes',
    title: 'Lebanon phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Lebanon',
    prefixLen: 2,
    byCode: groupFeaturesByMap(lbnGadm, buildCodeMap(LB_CODES), 'Lebanon', 'NAME_2'),
    labels: LB_LABELS,
    tol: 0.004,
    minArea: 0.0001,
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
    slug: 'gh',
    country: 'Ghana',
    name: 'Ghana — Phone Codes',
    shortName: 'Ghana',
    file: 'data/gh.json',
    featureCount: gh.count,
    defaultPrefixLen: 3,
    availablePrefixLens: [3],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Ghana',
    flag: '🇬🇭',
    callingCode: '+233',
    evTier: 3,
    svRating: 'Low',
    signNote: '10 tidy regional zones: 030 Accra/Tema, 031 Western/Takoradi, 032 Kumasi/Ashanti, 033 Central/Cape Coast, 034 Eastern, 035 Bono/Ahafo, 036 Volta/Oti, 037 Northern/Tamale, 038 Upper East, 039 Upper West',
    ignoreNote: '02x and 05x (nationwide mobile — 024/020/054/055/059 dominate signs), 0800 (toll-free)',
    starterRank: 99,
    findability: 0.16,
  });
  upsert({
    slug: 'ug',
    country: 'Uganda',
    name: 'Uganda — Phone Codes',
    shortName: 'Uganda',
    file: 'data/ug.json',
    featureCount: ug.count,
    defaultPrefixLen: 3,
    availablePrefixLens: [3],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Uganda',
    flag: '🇺🇬',
    callingCode: '+256',
    evTier: 3,
    svRating: 'Very Low',
    signNote: 'Regional landline prefixes: 041 Kampala/Entebbe, 043 Jinja, 045 Mbale/East, 046 Mubende/Hoima/Masindi, 047x North (0471 Gulu, 0473 Lira, 0476 Arua), 048x West/SW (0481 Masaka, 0483 Fort Portal, 0485 Mbarara, 0486 Kabale)',
    ignoreNote: '07x (070/075/077/078 mobile — dominates signs), 0800 (toll-free)',
    starterRank: 99,
    findability: 0.12,
  });
  upsert({
    slug: 'kg',
    country: 'Kyrgyzstan',
    name: 'Kyrgyzstan — Phone Codes',
    shortName: 'Kyrgyzstan',
    file: 'data/kg.json',
    featureCount: kg.count,
    defaultPrefixLen: 3,
    availablePrefixLens: [3],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Kyrgyzstan',
    flag: '🇰🇬',
    callingCode: '+996',
    evTier: 3,
    svRating: 'Low',
    signNote: '8 oblast/city zones: 0312 Bishkek, 0313 Chuy, 032 Osh, 034 Talas, 035 Naryn, 036 Batken, 037 Jalal-Abad, 039 Issyk-Kul (Karakol/Cholpon-Ata)',
    ignoreNote: '05xx and 07xx (nationwide mobile — dominates Street View signs), 0800 (toll-free)',
    starterRank: 99,
    findability: 0.28,
  });
  upsert({
    slug: 'la',
    country: 'Laos',
    name: 'Laos — Phone Codes',
    shortName: 'Laos',
    file: 'data/la.json',
    featureCount: la.count,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Laos',
    flag: '🇱🇦',
    callingCode: '+856',
    evTier: 3,
    svRating: 'Low',
    signNote: '17 provincial codes: 021 Vientiane Capital, 023 Vientiane Prov, 03x South (031 Pakse), 041 Savannakhet, 05x Central, 06x NE, 071 Luang Prabang, 08x Far North',
    ignoreNote: '020 (mobile — nationwide!) and 030 (wireless desktop — nationwide!), NOT Vientiane or South!',
    starterRank: 99,
    findability: 0.22,
  });
  upsert({
    slug: 'lb',
    country: 'Lebanon',
    name: 'Lebanon — Phone Codes',
    shortName: 'Lebanon',
    file: 'data/lb.json',
    featureCount: lb.count,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Lebanon',
    flag: '🇱🇧',
    callingCode: '+961',
    evTier: 3,
    svRating: 'Low',
    signNote: 'Only 7 landline zones: 01 Beirut, 04 Metn, 05 Baabda/Aley/Chouf, 06 North (Tripoli), 07 South (Sidon/Tyre), 08 Beqaa (Zahle/Baalbek), 09 Keserwan/Byblos',
    ignoreNote: '03, 70, 71, 76, 78, 79, 81 (nationwide mobile — dominates shopfronts)',
    starterRank: 99,
    findability: 0.26,
  });

  countries.sort((a, b) => a.evTier - b.evTier || a.country.localeCompare(b.country));
  await fs.writeFile(countriesPath, JSON.stringify(countries, null, 2) + '\n');

  // Update data/place-name-overrides.json
  const overridesPath = path.join('data', 'place-name-overrides.json');
  const overrides = JSON.parse(await fs.readFile(overridesPath, 'utf8'));
  overrides.codes = overrides.codes || {};
  overrides.groups = overrides.groups || {};
  overrides.codes.gh = { ...GH_LABELS };
  overrides.groups.gh = { ...GH_LABELS };
  overrides.codes.ug = { ...UG_LABELS };
  overrides.groups.ug = { ...UG_GROUPS };
  overrides.codes.kg = { ...KG_LABELS };
  overrides.groups.kg = { ...KG_GROUPS };
  overrides.codes.la = { ...LA_LABELS };
  overrides.groups.la = { ...LA_GROUPS };
  overrides.codes.lb = { ...LB_LABELS };
  overrides.groups.lb = { ...LB_LABELS };
  await fs.writeFile(overridesPath, JSON.stringify(overrides, null, 2) + '\n');

  // Update data/country-editorial.json
  const edPath = path.join('data', 'country-editorial.json');
  const ed = JSON.parse(await fs.readFile(edPath, 'utf8'));
  ed.countries = ed.countries || {};
  ed.countries.gh = {
    mapWeight: 1.0,
    findability: 0.16,
    pattern: 'Clean 030–039 regional numbering: 030 Accra, 031 Western, 032 Ashanti/Kumasi, 033 Central, 034 Eastern, 035 Bono, 036 Volta, 037 North, 038 Upper East, 039 Upper West.',
    signNote: '030 Accra/Tema, 031 Takoradi, 032 Kumasi, 033 Cape Coast, 037 Tamale.',
    ignoreNote: '02x and 05x nationwide mobile numbers dominate signs.',
  };
  ed.countries.ug = {
    mapWeight: 0.85,
    findability: 0.12,
    pattern: '041 Kampala/Entebbe, 043 Jinja, 045 Mbale/East, 046 Mubende/Hoima, 047x North (Gulu, Lira, Arua), 048x West/SW (Masaka, Fort Portal, Mbarara, Kabale).',
    signNote: '041 Kampala, 043 Jinja, 0471 Gulu, 0485 Mbarara, 0483 Fort Portal.',
    ignoreNote: '07x nationwide mobile numbers appear on almost every sign.',
  };
  ed.countries.kg = {
    mapWeight: 0.7,
    findability: 0.28,
    pattern: '8 oblast/city zones: 0312 Bishkek inside 0313 Chuy; 032 Osh, 034 Talas, 035 Naryn, 036 Batken, 037 Jalal-Abad, 039 Issyk-Kul.',
    signNote: '0312 Bishkek, 032 Osh, 039 Karakol/Cholpon-Ata, 037 Jalal-Abad.',
    ignoreNote: '05xx and 07xx mobile numbers dominate Street View signs.',
  };
  ed.countries.la = {
    mapWeight: 0.65,
    findability: 0.22,
    pattern: '17 provinces progressing South to North: 02x Vientiane, 03x South, 041 Savannakhet, 05x Central, 06x NE, 07x Luang Prabang, 08x Far North.',
    signNote: '021 Vientiane, 031 Pakse, 041 Savannakhet, 071 Luang Prabang.',
    ignoreNote: '020 (mobile) and 030 (wireless desktop) are nationwide, not geographic.',
  };
  ed.countries.lb = {
    mapWeight: 0.55,
    findability: 0.26,
    pattern: '7 compact zones: 01 Beirut, 04 Metn, 05 Baabda/Aley/Chouf, 06 North (Tripoli), 07 South (Sidon/Tyre), 08 Beqaa, 09 Keserwan/Byblos.',
    signNote: '01 Beirut, 06 Tripoli, 07 Sidon/Tyre, 08 Zahle/Baalbek, 09 Jounieh/Byblos.',
    ignoreNote: '03, 70, 71, 76, 78, 79, and 81 mobile numbers dominate shopfronts.',
  };
  await fs.writeFile(edPath, JSON.stringify(ed, null, 2) + '\n');

  console.log('Updated countries.json, place-name-overrides.json, country-editorial.json');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
