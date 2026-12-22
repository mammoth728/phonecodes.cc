#!/usr/bin/env node
/**
 * Imports Batch 5 (final 4 multi-zone GeoGuessr Street View countries):
 *   1. Bhutan (bt, +975) — 7 zones (02-08) across 20 dzongkhags
 *   2. Mongolia (mn, +976) — 22 zones (11, 0127-0159) across 21 aimags + Ulaanbaatar
 *   3. Madagascar (mg, +261) — 6 provincial zones (20 2, 20 5-20 9) across 6 provinces
 *   4. Panama (pa, +507) — 4 zones (2/3, 4, 7, 9) across 13 provinces/comarcas
 *
 * (Guatemala `gt` and Senegal `sn` only have a 2-zone capital-vs-rest official split
 *  and are intentionally excluded from multi-zone area-code quizzes.)
 *
 * Run: node scripts/import-batch-5.mjs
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
    const codeDigits = code.split('/')[0].replace(/\s+/g, '');
    features.push({
      key: `${slug}-${code.replace(/[\s/]+/g, '-')}`,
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

// 1. Bhutan (+975) — 7 zones across 20 dzongkhags
const BT_CODES = {
  '02': ['Thimphu', 'Punakha', 'WangduePhodrang', 'Gasa'],
  '03': ['Trongsa', 'Bumthang', 'Zhemgang'],
  '04': ['Trashigang', 'Monggar', 'Lhuentse', 'TrashiYangtse'],
  '05': ['Chhukha', 'Samtse'],
  '06': ['Sarpang', 'Tsirang', 'Dagana'],
  '07': ['SamdrupJongkhar', 'PemaGatshel'],
  '08': ['Paro', 'Haa'],
};
const BT_LABELS = {
  '02': 'Thimphu / Punakha / Wangdue Phodrang',
  '03': 'Trongsa / Bumthang (Central)',
  '04': 'Trashigang / Mongar (East)',
  '05': 'Phuentsholing / Samtse (South-West)',
  '06': 'Gelephu / Sarpang / Tsirang (South-Central)',
  '07': 'Samdrup Jongkhar / Pemagatshel (South-East)',
  '08': 'Paro / Haa (West)',
};

// 2. Mongolia (+976) — 22 zones (21 aimags + Ulaanbaatar)
const MN_CODES = {
  '11': ['Ulaanbaatar'],
  '0127': ['Töv'],
  '0132': ['Övörhangay'],
  '0133': ['Arhangay'],
  '0134': ['Bulgan'],
  '0135': ['Orhon'],
  '0136': ['Selenge'],
  '0137': ['Darhan-Uul'],
  '0138': ['Hövsgöl'],
  '0142': ['Bayan-Ölgiy'],
  '0143': ['Hovd'],
  '0144': ['Bayanhongor'],
  '0145': ['Uvs'],
  '0146': ['Dzavhan'],
  '0148': ['Govi-Altay'],
  '0151': ['Sühbaatar'],
  '0152': ['Dornogovi'],
  '0153': ['Ömnögovi'],
  '0154': ['Govisümber'],
  '0156': ['Hentiy'],
  '0158': ['Dornod'],
  '0159': ['Dundgovi'],
};
const MN_LABELS = {
  '11': 'Ulaanbaatar',
  '0127': 'Zuunmod (Töv)',
  '0132': 'Arvaikheer (Övörkhangai)',
  '0133': 'Tsetserleg (Arkhangai)',
  '0134': 'Bulgan',
  '0135': 'Erdenet (Orkhon)',
  '0136': 'Sükhbaatar (Selenge)',
  '0137': 'Darkhan (Darkhan-Uul)',
  '0138': 'Mörön (Khövsgöl)',
  '0142': 'Ölgii (Bayan-Ölgii)',
  '0143': 'Khovd',
  '0144': 'Bayankhongor',
  '0145': 'Ulaangom (Uvs)',
  '0146': 'Uliastai (Zavkhan)',
  '0148': 'Altai (Govi-Altai)',
  '0151': 'Baruun-Urt (Sükhbaatar)',
  '0152': 'Sainshand (Dornogovi)',
  '0153': 'Dalanzadgad (Ömnögovi)',
  '0154': 'Choir (Govisümber)',
  '0156': 'Chinggis City / Öndörkhaan (Khentii)',
  '0158': 'Choibalsan (Dornod)',
  '0159': 'Mandalgovi (Dundgovi)',
};
const MN_GROUPS = {
  '11': 'Ulaanbaatar',
  '012': 'Töv (Ulaanbaatar Ring)',
  '013': 'North & Central (Darkhan, Erdenet, Selenge, Khövsgöl)',
  '014': 'Western Mongolia (Ölgii, Khovd, Uvs, Bayankhongor)',
  '015': 'East & Gobi (Choibalsan, Dalanzadgad, Sainshand)',
};

// 3. Madagascar (+261) — 6 provinces
const MG_CODES = {
  '20 2': ['Antananarivo'],
  '20 5': ['Toamasina'],
  '20 6': ['Mahajanga'],
  '20 7': ['Fianarantsoa'],
  '20 8': ['Antsiranana'],
  '20 9': ['Toliary'],
};
const MG_LABELS = {
  '20 2': 'Antananarivo / Antsirabe',
  '20 5': 'Toamasina / Ambatondrazaka / Moramanga',
  '20 6': 'Mahajanga / Antsohihy',
  '20 7': 'Fianarantsoa / Manakara',
  '20 8': 'Antsiranana (Diego) / Nosy Be / Sambava',
  '20 9': 'Toliara / Taolagnaro / Morondava',
};
const MG_GROUPS = {
  '202': 'Antananarivo / Antsirabe',
  '205': 'Toamasina / East Coast',
  '206': 'Mahajanga / North-West',
  '207': 'Fianarantsoa / Central-South',
  '208': 'Antsiranana (Diego) / North',
  '209': 'Toliara / South-West',
};

// 4. Panama (+507) — 4 first-digit landline zones across 13 provinces/comarcas
const PA_CODES = {
  '2/3': ['Panamá', 'PanamáOeste', 'Darién', 'Emberá', 'KunaYala'],
  '4': ['Colón'],
  '7': ['Chiriquí', 'BocasdelToro', 'NgöbeBuglé'],
  '9': ['Coclé', 'Herrera', 'LosSantos', 'Veraguas'],
};
const PA_LABELS = {
  '2/3': 'Panama City / Panamá Oeste / Darién',
  '4': 'Colón',
  '7': 'David (Chiriquí) / Bocas del Toro',
  '9': 'Coclé / Azuero / Veraguas (Penonomé, Chitré, Santiago)',
};
const PA_GROUPS = {
  '2': 'Panama City / Panamá Oeste / Darién (2/3)',
  '4': 'Colón',
  '7': 'David (Chiriquí) / Bocas del Toro',
  '9': 'Coclé / Azuero / Veraguas',
};

async function main() {
  const btnGadm = JSON.parse(await fs.readFile('/tmp/gadm41_BTN_1.json', 'utf8'));
  const bt = await writeCountryFile({
    slug: 'bt',
    country: 'Bhutan',
    name: 'Bhutan — Phone Codes',
    title: 'Bhutan phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Bhutan',
    prefixLen: 2,
    byCode: groupFeaturesByMap(btnGadm, buildCodeMap(BT_CODES), 'Bhutan', 'NAME_1'),
    labels: BT_LABELS,
    tol: 0.005,
    minArea: 0.0004,
  });

  const mngGadm = JSON.parse(await fs.readFile('/tmp/gadm41_MNG_1.json', 'utf8'));
  const mn = await writeCountryFile({
    slug: 'mn',
    country: 'Mongolia',
    name: 'Mongolia — Phone Codes',
    title: 'Mongolia phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Mongolia',
    prefixLen: 3,
    groupNames: MN_GROUPS,
    byCode: groupFeaturesByMap(mngGadm, buildCodeMap(MN_CODES), 'Mongolia', 'NAME_1'),
    labels: MN_LABELS,
    tol: 0.015,
    minArea: 0.0003,
  });

  const mdgGadm = JSON.parse(await fs.readFile('/tmp/gadm41_MDG_1.json', 'utf8'));
  const mg = await writeCountryFile({
    slug: 'mg',
    country: 'Madagascar',
    name: 'Madagascar — Phone Codes',
    title: 'Madagascar phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Madagascar',
    prefixLen: 3,
    groupNames: MG_GROUPS,
    byCode: groupFeaturesByMap(mdgGadm, buildCodeMap(MG_CODES), 'Madagascar', 'NAME_1'),
    labels: MG_LABELS,
    tol: 0.012,
  });

  const panGadm = JSON.parse(await fs.readFile('/tmp/gadm41_PAN_1.json', 'utf8'));
  const pa = await writeCountryFile({
    slug: 'pa',
    country: 'Panama',
    name: 'Panama — Phone Codes',
    title: 'Panama phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Panama',
    prefixLen: 1,
    groupNames: PA_GROUPS,
    byCode: groupFeaturesByMap(panGadm, buildCodeMap(PA_CODES), 'Panama', 'NAME_1'),
    labels: PA_LABELS,
    tol: 0.008,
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
    slug: 'bt',
    country: 'Bhutan',
    name: 'Bhutan — Phone Codes',
    shortName: 'Bhutan',
    file: 'data/bt.json',
    featureCount: bt.count,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Bhutan',
    flag: '🇧🇹',
    callingCode: '+975',
    evTier: 3,
    svRating: 'Low',
    signNote: '7 tidy zones: 02 Thimphu/Punakha, 03 Central (Trongsa/Bumthang), 04 East (Trashigang), 05 SW (Phuentsholing), 06 South-Central (Gelephu), 07 SE (Samdrup Jongkhar), 08 West (Paro/Haa)',
    ignoreNote: '17xx and 77xx (8-digit mobile — dominates Street View signs)',
    starterRank: 99,
    findability: 0.22,
  });
  upsert({
    slug: 'mn',
    country: 'Mongolia',
    name: 'Mongolia — Phone Codes',
    shortName: 'Mongolia',
    file: 'data/mn.json',
    featureCount: mn.count,
    defaultPrefixLen: 3,
    availablePrefixLens: [3],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Mongolia',
    flag: '🇲🇳',
    callingCode: '+976',
    evTier: 3,
    svRating: 'Low',
    signNote: '11 Ulaanbaatar; aimags use 01xx (or 70xx): 0127 Töv, 013x North/Central (0135 Erdenet, 0137 Darkhan), 014x West (0142 Ölgii, 0143 Khovd), 015x East & Gobi (0153 Dalanzadgad, 0158 Choibalsan)',
    ignoreNote: '99xx, 95xx, 94xx, 88xx, 89xx, 80xx (8-digit mobile — almost every sign)',
    starterRank: 99,
    findability: 0.24,
  });
  upsert({
    slug: 'mg',
    country: 'Madagascar',
    name: 'Madagascar — Phone Codes',
    shortName: 'Madagascar',
    file: 'data/mg.json',
    featureCount: mg.count,
    defaultPrefixLen: 3,
    availablePrefixLens: [3],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Madagascar',
    flag: '🇲🇬',
    callingCode: '+261',
    evTier: 3,
    svRating: 'Very Low',
    signNote: '6 historic provincial zones after 020: 20 2 Antananarivo, 20 5 Toamasina, 20 6 Mahajanga, 20 7 Fianarantsoa, 20 8 Antsiranana (Diego), 20 9 Toliara',
    ignoreNote: '032, 033, 034, 038 (nationwide mobile — dominates shopfronts)',
    starterRank: 99,
    findability: 0.12,
  });
  upsert({
    slug: 'pa',
    country: 'Panama',
    name: 'Panama — Phone Codes',
    shortName: 'Panama',
    file: 'data/pa.json',
    featureCount: pa.count,
    defaultPrefixLen: 1,
    availablePrefixLens: [1],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Panama',
    flag: '🇵🇦',
    callingCode: '+507',
    evTier: 3,
    svRating: 'Low',
    signNote: '4 regional first-digit landline zones (7 digits): 2/3 Panama City & Darién, 4 Colón, 7 Chiriquí & Bocas del Toro, 9 Coclé / Azuero / Veraguas',
    ignoreNote: '6xxx-xxxx (8-digit mobile — dominates signs), 5xx (government), 800 (toll-free)',
    starterRank: 99,
    findability: 0.25,
  });

  countries.sort((a, b) => a.evTier - b.evTier || a.country.localeCompare(b.country));
  await fs.writeFile(countriesPath, JSON.stringify(countries, null, 2) + '\n');

  // Update data/place-name-overrides.json
  const overridesPath = path.join('data', 'place-name-overrides.json');
  const overrides = JSON.parse(await fs.readFile(overridesPath, 'utf8'));
  overrides.codes = overrides.codes || {};
  overrides.groups = overrides.groups || {};
  overrides.codes.bt = { ...BT_LABELS };
  overrides.groups.bt = { ...BT_LABELS };
  overrides.codes.mn = { ...MN_LABELS };
  overrides.groups.mn = { ...MN_GROUPS };
  overrides.codes.mg = { ...MG_LABELS };
  overrides.groups.mg = { ...MG_GROUPS };
  overrides.codes.pa = { ...PA_LABELS };
  overrides.groups.pa = { ...PA_GROUPS };
  await fs.writeFile(overridesPath, JSON.stringify(overrides, null, 2) + '\n');

  // Update data/country-editorial.json
  const edPath = path.join('data', 'country-editorial.json');
  const ed = JSON.parse(await fs.readFile(edPath, 'utf8'));
  ed.countries = ed.countries || {};
  ed.countries.bt = {
    mapWeight: 0.45,
    findability: 0.22,
    pattern: '7 clean zones: 02 Thimphu, 03 Central, 04 East, 05 Phuentsholing, 06 Gelephu, 07 Samdrup Jongkhar, 08 Paro/Haa.',
    signNote: '02 Thimphu, 08 Paro, 05 Phuentsholing, 04 Trashigang.',
    ignoreNote: '17xx and 77xx 8-digit mobile numbers dominate signs.',
  };
  ed.countries.mn = {
    mapWeight: 1.1,
    findability: 0.24,
    pattern: '11 Ulaanbaatar, 0127 Töv ring, 013x North/Central, 014x West, 015x East & Gobi (also dialed as 70xx).',
    signNote: '11 Ulaanbaatar, 0135 Erdenet, 0137 Darkhan, 0142 Ölgii, 0158 Choibalsan.',
    ignoreNote: '99xx, 95xx, 94xx, 88xx, 89xx, and 80xx 8-digit mobiles dominate signs.',
  };
  ed.countries.mg = {
    mapWeight: 0.55,
    findability: 0.12,
    pattern: '6 historic provinces after 020: 20 2 Tana, 20 5 Toamasina, 20 6 Mahajanga, 20 7 Fianarantsoa, 20 8 Antsiranana, 20 9 Toliara.',
    signNote: '020 22 Antananarivo, 020 53 Toamasina, 020 82 Diego, 020 94 Toliara.',
    ignoreNote: '032, 033, 034, and 038 nationwide mobile prefixes dominate shopfronts.',
  };
  ed.countries.pa = {
    mapWeight: 0.6,
    findability: 0.25,
    pattern: '4 landline first-digit zones (7 digits): 2/3 Panama City & Darién, 4 Colón, 7 Chiriquí/Bocas, 9 Coclé/Azuero/Veraguas.',
    signNote: '2xx/3xx Panama City, 4xx Colón, 7xx David/Chiriquí, 9xx Penonomé/Chitré/Santiago.',
    ignoreNote: '6xxx-xxxx 8-digit mobiles dominate Street View signs.',
  };
  await fs.writeFile(edPath, JSON.stringify(ed, null, 2) + '\n');

  console.log('Updated countries.json, place-name-overrides.json, country-editorial.json');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
