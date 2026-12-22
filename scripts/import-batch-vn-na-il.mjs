#!/usr/bin/env node
/**
 * Imports Batch 1:
 *   1. Vietnam (vn, +84) — 63 provinces 1:1 with post-2017 02xx area codes (10 macro-zones 020x-029x)
 *   2. Namibia (na, +264) — 7 zones (061-067) dissolved from GADM 4.1 Level-2 constituencies
 *   3. Israel (il, +972) — 5 zones (02, 03, 04, 08, 09) from GADM 4.1 Level-1 districts
 *
 * Also adjusts India (in) slightly above Cambodia (kh) per editorial feedback.
 *
 * Run: node scripts/import-batch-vn-na-il.mjs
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
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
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

  const outers = [];
  const holes = [];
  for (const r of rings) {
    const a = ringSignedArea(r);
    if (Math.abs(a) < 1e-6) continue;
    const simp = simplifyClosedRing(r, tol);
    if (!simp || simp.length < 4) continue;
    if (a > 0) outers.push({ ring: simp, area: a, holes: [] });
    else holes.push({ ring: simp, area: Math.abs(a) });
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

/** Sutherland-Hodgman horizontal latitude clip of a ring (keep y >= yCut if keepNorth, else y <= yCut). */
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
      if (r && r.length >= 4 && Math.abs(ringSignedArea(r)) > 1e-6) {
        rings.push(r);
      } else if (i === 0) {
        break;
      }
    }
    if (rings.length) out.push(rings);
  }
  return out;
}

// ============================================================
// 1. VIETNAM (vn, +84) — 63 provinces 1:1 with post-2017 02xx
// ============================================================
const VN_PROVINCE_TO_CODE = new Map([
  ['quangninh', ['0203', 'Quảng Ninh (Hạ Long)']],
  ['bacgiang', ['0204', 'Bắc Giang']],
  ['langson', ['0205', 'Lạng Sơn']],
  ['caobang', ['0206', 'Cao Bằng']],
  ['tuyenquang', ['0207', 'Tuyên Quang']],
  ['thainguyen', ['0208', 'Thái Nguyên']],
  ['backan', ['0209', 'Bắc Kạn']],
  ['phutho', ['0210', 'Phú Thọ']],
  ['vinhphuc', ['0211', 'Vĩnh Phúc']],
  ['sonla', ['0212', 'Sơn La']],
  ['laichau', ['0213', 'Lai Châu']],
  ['laocai', ['0214', 'Lào Cai (Sa Pa)']],
  ['dienbien', ['0215', 'Điện Biên']],
  ['yenbai', ['0216', 'Yên Bái']],
  ['hoabinh', ['0218', 'Hòa Bình']],
  ['hagiang', ['0219', 'Hà Giang']],
  ['haiduong', ['0220', 'Hải Dương']],
  ['hungyen', ['0221', 'Hưng Yên']],
  ['bacninh', ['0222', 'Bắc Ninh']],
  ['haiphong', ['0225', 'Hải Phòng']],
  ['hanam', ['0226', 'Hà Nam']],
  ['thaibinh', ['0227', 'Thái Bình']],
  ['namdinh', ['0228', 'Nam Định']],
  ['ninhbinh', ['0229', 'Ninh Bình']],
  ['quangbinh', ['0232', 'Quảng Bình (Đồng Hới)']],
  ['quangtri', ['0233', 'Quảng Trị']],
  ['thuathienhue', ['0234', 'Thừa Thiên Huế']],
  ['quangnam', ['0235', 'Quảng Nam (Hội An)']],
  ['danang', ['0236', 'Đà Nẵng']],
  ['thanhhoa', ['0237', 'Thanh Hóa']],
  ['nghean', ['0238', 'Nghệ An (Vinh)']],
  ['hatinh', ['0239', 'Hà Tĩnh']],
  ['hanoi', ['024', 'Hanoi']],
  ['dongnai', ['0251', 'Đồng Nai (Biên Hòa)']],
  ['binhthuan', ['0252', 'Bình Thuận (Phan Thiết)']],
  ['bariavungtau', ['0254', 'Bà Rịa – Vũng Tàu']],
  ['quangngai', ['0255', 'Quảng Ngãi']],
  ['binhdinh', ['0256', 'Bình Định (Quy Nhơn)']],
  ['phuyen', ['0257', 'Phú Yên (Tuy Hòa)']],
  ['khanhhoa', ['0258', 'Khánh Hòa (Nha Trang)']],
  ['ninhthuan', ['0259', 'Ninh Thuận']],
  ['kontum', ['0260', 'Kon Tum']],
  ['daknong', ['0261', 'Đắk Nông']],
  ['daklak', ['0262', 'Đắk Lắk (Buôn Ma Thuột)']],
  ['lamdong', ['0263', 'Lâm Đồng (Đà Lạt)']],
  ['gialai', ['0269', 'Gia Lai (Pleiku)']],
  ['vinhlong', ['0270', 'Vĩnh Long']],
  ['binhphuoc', ['0271', 'Bình Phước']],
  ['longan', ['0272', 'Long An']],
  ['tiengiang', ['0273', 'Tiền Giang (Mỹ Tho)']],
  ['binhduong', ['0274', 'Bình Dương']],
  ['bentre', ['0275', 'Bến Tre']],
  ['tayninh', ['0276', 'Tây Ninh']],
  ['dongthap', ['0277', 'Đồng Tháp']],
  ['hochiminh', ['028', 'Ho Chi Minh City']],
  ['camau', ['0290', 'Cà Mau']],
  ['baclieu', ['0291', 'Bạc Liêu']],
  ['cantho', ['0292', 'Cần Thơ']],
  ['haugiang', ['0293', 'Hậu Giang']],
  ['travinh', ['0294', 'Trà Vinh']],
  ['angiang', ['0296', 'An Giang (Long Xuyên)']],
  ['kiengiang', ['0297', 'Kiên Giang (Phú Quốc)']],
  ['soctrang', ['0299', 'Sóc Trăng']],
]);

const VN_GROUPS = {
  '020': 'Northeast (Quảng Ninh, Thái Nguyên, Lạng Sơn)',
  '021': 'Northwest & Midlands (Lào Cai, Sơn La, Hà Giang)',
  '022': 'Red River Delta (Hải Phòng, Bắc Ninh, Ninh Bình)',
  '023': 'North-Central & Đà Nẵng (Thanh Hóa → Huế → Đà Nẵng)',
  '024': 'Hanoi Capital',
  '025': 'South-Central Coast & Đồng Nai (Nha Trang, Quy Nhơn, Vũng Tàu)',
  '026': 'Central Highlands (Đà Lạt, Đắk Lắk, Gia Lai)',
  '027': 'Southeast & Upper Mekong (Bình Dương, Long An, Mỹ Tho)',
  '028': 'Ho Chi Minh City',
  '029': 'Deep Mekong Delta (Cần Thơ, An Giang, Phú Quốc, Cà Mau)',
};

async function buildVietnam() {
  const gadm = JSON.parse(await fs.readFile('/tmp/gadm41_VNM_1.json', 'utf8'));
  const features = [];
  const allPolys = [];
  const labels = {};
  const unmapped = [];

  for (const f of gadm.features) {
    const k = norm(f.properties.NAME_1);
    const hit = VN_PROVINCE_TO_CODE.get(k);
    if (!hit) {
      unmapped.push(f.properties.NAME_1);
      continue;
    }
    const [code, placeName] = hit;
    const rawMp = normalizeMultiPolygon(f.geometry);
    const simpMp = rawMp
      .map((poly) =>
        poly
          .map((r, i) => {
            if (!r || r.length < 4) return null;
            const s = simplifyClosedRing(r, 0.005);
            return s && s.length >= 4 ? s : i === 0 ? r : null;
          })
          .filter(Boolean)
      )
      .filter((p) => p.length > 0);
    const coords = roundCoords(simpMp, false);
    const bbox = computeBbox(coords);
    const { label, labelRadius } = findLabelPoint(coords);
    allPolys.push(...coords);
    labels[code] = placeName;
    features.push({
      key: `vn-${code}`,
      code,
      codeDigits: code,
      prefix: code.slice(0, 3),
      placeName,
      inset: null,
      bbox,
      label,
      labelRadius,
      geometry: { type: 'MultiPolygon', coordinates: coords },
    });
  }

  if (unmapped.length || features.length !== 63) {
    throw new Error(`VN mismatch: mapped=${features.length}, unmapped=${unmapped.join(', ')}`);
  }
  features.sort((a, b) => a.codeDigits.localeCompare(b.codeDigits, undefined, { numeric: true }));
  const mainBbox = computeBbox(allPolys);

  const payload = {
    slug: 'vn',
    country: 'Vietnam',
    name: 'Vietnam — Phone Codes (02xx)',
    shortName: 'Vietnam',
    title: 'Vietnam phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Vietnam',
    prefixLen: 3,
    defaultPrefixLen: 3,
    availablePrefixLens: [3],
    antimeridianShifted: false,
    groupNames: VN_GROUPS,
    bbox: mainBbox,
    mainBbox,
    featureCount: features.length,
    features,
  };
  await fs.writeFile('data/vn.json', JSON.stringify(payload));
  const kb = ((await fs.stat('data/vn.json')).size / 1024).toFixed(1);
  console.log(`Wrote data/vn.json: ${features.length} provinces (${kb} KB)`);
  return { count: features.length, labels, groups: VN_GROUPS };
}

// ============================================================
// 2. NAMIBIA (na, +264) — 7 zones (061-067) from NAM_2
// ============================================================
const NA_LABELS = {
  '061': 'Windhoek (Khomas)',
  '062': 'Gobabis / Rehoboth / Okahandja (Central)',
  '063': 'Keetmanshoop / Lüderitz / Mariental (South)',
  '064': 'Walvis Bay / Swakopmund / Omaruru (Erongo Coast)',
  '065': 'Oshakati / Ondangwa / Opuwo (North)',
  '066': 'Rundu / Katima Mulilo (Kavango & Zambezi)',
  '067': 'Otjiwarongo / Tsumeb / Grootfontein (North-Central)',
};

function namibiaConstituencyCode(reg, dist) {
  const r = norm(reg);
  const d = norm(dist);
  if (r === 'khomas') return '061';
  if (r === 'erongo') return '064';
  if (r === 'karas') return '063';
  if (r === 'hardap') return d.startsWith('rehoboth') ? '062' : '063';
  if (r === 'omaheke') return '062';
  if (r === 'kavango' || r === 'zambezi') return '066';
  if (r === 'omusati' || r === 'oshana' || r === 'ohangwena') return '065';
  if (r === 'kunene') return ['epupa', 'opuwo', 'sesfontein'].includes(d) ? '065' : '067';
  if (r === 'oshikoto') return ['tsumeb', 'guinas'].includes(d) ? '067' : '065';
  if (r === 'otjozondjupa') return ['okahandja', 'omatako'].includes(d) ? '062' : '067';
  return null;
}

async function buildNamibia() {
  const gadm = JSON.parse(await fs.readFile('/tmp/gadm41_NAM_2.json', 'utf8'));
  const byCode = new Map();
  for (const f of gadm.features) {
    const code = namibiaConstituencyCode(f.properties.NAME_1, f.properties.NAME_2);
    if (!code) throw new Error(`Unmapped NA constituency: ${f.properties.NAME_1}/${f.properties.NAME_2}`);
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(normalizeMultiPolygon(f.geometry));
  }

  const features = [];
  const allPolys = [];
  for (const code of [...byCode.keys()].sort()) {
    const dissolved = dissolveMultiPolygons(byCode.get(code), 0.01);
    const coords = roundCoords(dissolved, false);
    const bbox = computeBbox(coords);
    const { label, labelRadius } = findLabelPoint(coords);
    allPolys.push(...coords);
    features.push({
      key: `na-${code}`,
      code,
      codeDigits: code,
      prefix: code,
      placeName: NA_LABELS[code],
      inset: null,
      bbox,
      label,
      labelRadius,
      geometry: { type: 'MultiPolygon', coordinates: coords },
    });
  }
  const mainBbox = computeBbox(allPolys);
  const payload = {
    slug: 'na',
    country: 'Namibia',
    name: 'Namibia — Phone Codes',
    shortName: 'Namibia',
    title: 'Namibia phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Namibia',
    prefixLen: 3,
    defaultPrefixLen: 3,
    availablePrefixLens: [3],
    antimeridianShifted: false,
    bbox: mainBbox,
    mainBbox,
    featureCount: features.length,
    features,
  };
  await fs.writeFile('data/na.json', JSON.stringify(payload));
  const kb = ((await fs.stat('data/na.json')).size / 1024).toFixed(1);
  console.log(`Wrote data/na.json: ${features.length} zones (${kb} KB)`);
  return { count: features.length, labels: NA_LABELS };
}

// ============================================================
// 3. ISRAEL (il, +972) — 5 zones (02, 03, 04, 08, 09)
// ============================================================
const IL_LABELS = {
  '02': 'Jerusalem & Beit Shemesh',
  '03': 'Tel Aviv / Gush Dan / Petah Tikva',
  '04': 'Haifa & North (Galilee / Golan)',
  '08': 'South & Hashfela (Beersheba / Ashdod / Rehovot / Eilat)',
  '09': "HaSharon (Netanya / Kfar Saba / Ra'anana / Herzliya)",
};

async function buildIsrael() {
  const gadm = JSON.parse(await fs.readFile('/tmp/gadm41_ISR_1.json', 'utf8'));
  const byCode = new Map([
    ['02', []],
    ['03', []],
    ['04', []],
    ['08', []],
    ['09', []],
  ]);

  for (const f of gadm.features) {
    const n = f.properties.NAME_1;
    const mp = normalizeMultiPolygon(f.geometry);
    if (n === 'Jerusalem') {
      byCode.get('02').push(mp);
    } else if (n === 'TelAviv') {
      byCode.get('03').push(mp);
    } else if (n === 'Haifa' || n === 'HaZafon' || n === 'Golan') {
      byCode.get('04').push(mp);
    } else if (n === 'HaDarom') {
      byCode.get('08').push(mp);
    } else if (n === 'HaMerkaz') {
      // Split HaMerkaz cleanly by real-world area-code bands:
      // >= 32.14N = HaSharon (09: Netanya, Kfar Saba, Ra'anana, Herzliya)
      // 31.96N..32.14N = East/South Gush Dan (03: Petah Tikva, Rishon LeZion)
      // <= 31.96N = Hashfela (08: Rehovot, Ramla, Lod, Yavne)
      const north09 = clipMultiPolyLatBand(mp, 32.14, null);
      const mid03 = clipMultiPolyLatBand(mp, 31.96, 32.14);
      const south08 = clipMultiPolyLatBand(mp, null, 31.96);
      if (north09.length) byCode.get('09').push(north09);
      if (mid03.length) byCode.get('03').push(mid03);
      if (south08.length) byCode.get('08').push(south08);
    }
  }

  const features = [];
  const allPolys = [];
  for (const code of ['02', '03', '04', '08', '09']) {
    let geom = dissolveMultiPolygons(byCode.get(code), 0.003);
    if (!geom.length) {
      geom = byCode.get(code).flat();
    }
    const coords = roundCoords(geom, false);
    const bbox = computeBbox(coords);
    const { label, labelRadius } = findLabelPoint(coords);
    allPolys.push(...coords);
    features.push({
      key: `il-${code}`,
      code,
      codeDigits: code,
      prefix: code,
      placeName: IL_LABELS[code],
      inset: null,
      bbox,
      label,
      labelRadius,
      geometry: { type: 'MultiPolygon', coordinates: coords },
    });
  }

  const mainBbox = computeBbox(allPolys);
  const payload = {
    slug: 'il',
    country: 'Israel',
    name: 'Israel — Phone Codes',
    shortName: 'Israel',
    title: 'Israel phone codes',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Israel',
    prefixLen: 2,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    antimeridianShifted: false,
    bbox: mainBbox,
    mainBbox,
    featureCount: features.length,
    features,
  };
  await fs.writeFile('data/il.json', JSON.stringify(payload));
  const kb = ((await fs.stat('data/il.json')).size / 1024).toFixed(1);
  console.log(`Wrote data/il.json: ${features.length} zones (${kb} KB)`);
  return { count: features.length, labels: IL_LABELS };
}

async function main() {
  const vn = await buildVietnam();
  const na = await buildNamibia();
  const il = await buildIsrael();

  // Update data/countries.json
  const countriesPath = path.join('data', 'countries.json');
  const countries = JSON.parse(await fs.readFile(countriesPath, 'utf8'));
  const upsert = (entry) => {
    const idx = countries.findIndex((c) => c.slug === entry.slug);
    if (idx >= 0) countries[idx] = { ...countries[idx], ...entry };
    else countries.push(entry);
  };

  upsert({
    slug: 'vn',
    country: 'Vietnam',
    name: 'Vietnam — Phone Codes (02xx)',
    shortName: 'Vietnam',
    file: 'data/vn.json',
    featureCount: vn.count,
    defaultPrefixLen: 3,
    availablePrefixLens: [3],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Vietnam',
    flag: '🇻🇳',
    callingCode: '+84',
    evTier: 3,
    svRating: 'Low',
    signNote:
      'All provincial landlines start with 02 since 2017: 024 Hanoi, 028 Ho Chi Minh City, 0236 Đà Nẵng, 0225 Hải Phòng, 0292 Cần Thơ — sweeping roughly North (020x–022x) → Central (023x–026x) → South (027x–029x).',
    ignoreNote: '03x, 05x, 07x, 08x, 09x (10-digit mobile — dominates shop signs), 1800/1900 (toll-free/service)',
    starterRank: 99,
    findability: 0.22,
  });

  upsert({
    slug: 'na',
    country: 'Namibia',
    name: 'Namibia — Phone Codes',
    shortName: 'Namibia',
    file: 'data/na.json',
    featureCount: na.count,
    defaultPrefixLen: 3,
    availablePrefixLens: [3],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Namibia',
    flag: '🇳🇦',
    callingCode: '+264',
    evTier: 3,
    svRating: 'Low',
    signNote:
      'Only 7 regional landline codes (061–067): 061 Windhoek, 062 Central/Gobabis, 063 South/Keetmanshoop, 064 Coast/Walvis Bay/Swakopmund, 065 North/Oshakati, 066 NE/Rundu/Katima Mulilo, 067 Otjiwarongo/Tsumeb.',
    ignoreNote: '081, 085 (mobile), 0800 (toll-free) — sparse country so signs are mostly in towns & lodges',
    starterRank: 99,
    findability: 0.25,
  });

  upsert({
    slug: 'il',
    country: 'Israel',
    name: 'Israel — Phone Codes',
    shortName: 'Israel',
    file: 'data/il.json',
    featureCount: il.count,
    defaultPrefixLen: 2,
    availablePrefixLens: [2],
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Israel',
    flag: '🇮🇱',
    callingCode: '+972',
    evTier: 2,
    svRating: 'Medium',
    signNote:
      'Only 5 geographic area codes: 02 Jerusalem, 03 Tel Aviv / Gush Dan, 04 Haifa & North, 08 South & Hashfela, 09 HaSharon (Netanya / Kfar Saba).',
    ignoreNote: '05x (mobile — 050/052/053/054/058), 07x (VoIP), 1-800 / *xxxx (toll-free/short codes)',
    starterRank: 99,
    findability: 0.72,
  });

  // Bump India slightly above Cambodia per user feedback
  const ind = countries.find((c) => c.slug === 'in');
  if (ind) {
    ind.svRating = 'Low';
    ind.findability = 0.22;
  }
  const kh = countries.find((c) => c.slug === 'kh');
  if (kh) {
    kh.svRating = 'Very Low';
    kh.findability = 0.15;
  }

  countries.sort((a, b) => a.evTier - b.evTier || a.country.localeCompare(b.country));
  await fs.writeFile(countriesPath, JSON.stringify(countries, null, 2) + '\n');

  // Update data/place-name-overrides.json under codes/groups
  const overridesPath = path.join('data', 'place-name-overrides.json');
  const overrides = JSON.parse(await fs.readFile(overridesPath, 'utf8'));
  overrides.codes = overrides.codes || {};
  overrides.groups = overrides.groups || {};
  overrides.codes.vn = { ...vn.labels };
  overrides.groups.vn = { ...vn.groups };
  overrides.codes.na = { ...na.labels };
  overrides.codes.il = { ...il.labels };
  await fs.writeFile(overridesPath, JSON.stringify(overrides, null, 2) + '\n');

  // Update data/country-editorial.json
  const edPath = path.join('data', 'country-editorial.json');
  const ed = JSON.parse(await fs.readFile(edPath, 'utf8'));
  ed.countries = ed.countries || {};
  ed.countries.in = { mapWeight: 2.2, findability: 0.22 };
  ed.countries.kh = { mapWeight: 0.6, findability: 0.15 };
  ed.countries.vn = { mapWeight: 1.2, findability: 0.22 };
  ed.countries.na = { mapWeight: 0.8, findability: 0.25 };
  ed.countries.il = { mapWeight: 0.7, findability: 0.72 };
  await fs.writeFile(edPath, JSON.stringify(ed, null, 2) + '\n');

  console.log('Updated countries.json, place-name-overrides.json, country-editorial.json');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
