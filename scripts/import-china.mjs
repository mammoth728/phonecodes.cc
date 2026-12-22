#!/usr/bin/env node
/**
 * Imports Mainland China (+86) landline phone-code regions using:
 *  - Google libphonenumber zh/86.txt + en/86.txt (authoritative ~320 landline area codes)
 *  - AliYun DataV Atlas provincial & prefecture GeoJSONs (https://geo.datav.aliyun.com/areas_v3/bound/)
 *
 * Produces simplified, merged GeoJSON features in data/cn.json with 3-level prefix support:
 *  - Level 1 (prefixLen=2): 01x–09x (North, East, Central-South, Southwest, Northwest, Megacities)
 *  - Level 2 (prefixLen=3): 031x–099x (Provincial/Regional blocks)
 *  - Level 3 (detailed):   010, 020–029, 0310–0999 (Prefectures & Municipalities)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { pointInMultiPolygon } from '../lib/map-core.js';
import { computeBbox, findLabelPoint, round4, roundCoords } from './import-emily.mjs';

const CACHE_DIR = '/tmp/lpc-china-cache';
const ZH_86_URL = 'https://raw.githubusercontent.com/google/libphonenumber/master/resources/geocoding/zh/86.txt';
const EN_86_URL = 'https://raw.githubusercontent.com/google/libphonenumber/master/resources/geocoding/en/86.txt';
const DATAV_BASE = 'https://geo.datav.aliyun.com/areas_v3/bound';

const DIRECT_MUNICIPALITIES = new Map([
  ['110000', { code: '010', en: 'Beijing' }],
  ['120000', { code: '022', en: 'Tianjin' }],
  ['310000', { code: '021', en: 'Shanghai' }],
  ['460000', { code: '0898', en: 'Haikou / Hainan' }],
  ['500000', { code: '023', en: 'Chongqing' }],
]);

const SKIP_PROVINCE_ADCODES = new Set(['710000', '810000', '820000', '100000_JD']);

// Official renames, merged prefectures, county-level sub-provincial cities, & Xinjiang XPCC cities
const EXPLICIT_CITY_CODES = {
  // Hubei
  襄阳: '0710',
  仙桃: '0728',
  潜江: '0728',
  天门: '0728',
  神农架: '0719',
  // Henan
  济源: '0391',
  开封: '0371',
  // Anhui
  亳州: '0558',
  // Hunan
  株洲: '0731',
  // Yunnan
  普洱: '0879',
  德宏: '0692',
  香格里拉: '0887',
  迪庆: '0887',
  // Shandong (Laiwu merged into Jinan in 2019)
  莱芜: '0531',
  // Anhui (Chaohu split between Hefei/Wuhu/Ma'anshan in 2011; primary Hefei)
  巢湖: '0551',
  // Gansu
  嘉峪关: '0937',
  临夏: '0930',
  甘南: '0941',
  金昌: '0935',
  // Sichuan
  凉山: '0834',
  甘孜: '0836',
  阿坝: '0837',
  // Guizhou
  黔东南: '0855',
  黔南: '0854',
  黔西南: '0859',
  毕节: '0857',
  铜仁: '0856',
  // Hunan
  湘西: '0743',
  // Qinghai
  海东: '0972',
  海北: '0970',
  黄南: '0973',
  海南: '0974',
  果洛: '0975',
  玉树: '0976',
  海西: '0977',
  // Tibet
  那曲: '0896',
  昌都: '0895',
  山南: '0893',
  日喀则: '0892',
  阿里: '0897',
  林芝: '0894',
  // Inner Mongolia
  呼伦贝尔: '0470',
  兴安: '0482',
  锡林郭勒: '0479',
  阿拉善: '0483',
  // Heilongjiang
  大兴安岭: '0457',
  // Jilin
  延边: '0433',
  吉林市: '0432',
  // Guangxi
  崇左: '0771',
  防城港: '0770',
  贵港: '0775',
  贺州: '0774',
  来宾: '0772',
  // Hainan
  三沙: '0898',
  // Xinjiang & XPCC cities
  伊犁: '0999',
  博尔塔拉: '0909',
  克孜勒苏: '0908',
  巴音郭楞: '0996',
  吐鲁番: '0995',
  哈密: '0902',
  昌吉: '0994',
  塔城: '0901',
  阿勒泰: '0906',
  阿克苏: '0997',
  喀什: '0998',
  和田: '0903',
  石河子: '0993',
  阿拉尔: '0997',
  图木舒克: '0998',
  五家渠: '0994',
  北屯: '0906',
  铁门关: '0996',
  双河: '0909',
  可克达拉: '0999',
  昆玉: '0903',
  胡杨河: '0992',
  新星: '0902',
  白杨: '0901',
};

const PROVINCE_PREFIXES_ZH = [
  '内蒙古自治区',
  '广西壮族自治区',
  '西藏自治区',
  '宁夏回族自治区',
  '新疆维吾尔自治区',
  '北京市',
  '天津市',
  '上海市',
  '重庆市',
  '黑龙江省',
  '河北省',
  '山西省',
  '辽宁省',
  '吉林省',
  '江苏省',
  '浙江省',
  '安徽省',
  '福建省',
  '江西省',
  '山东省',
  '河南省',
  '湖北省',
  '湖南省',
  '广东省',
  '海南省',
  '四川省',
  '贵州省',
  '云南省',
  '陕西省',
  '甘肃省',
  '青海省',
  '内蒙古',
  '黑龙江',
  '广西',
  '西藏',
  '宁夏',
  '新疆',
  '北京',
  '天津',
  '上海',
  '重庆',
  '河北',
  '山西',
  '辽宁',
  '吉林',
  '江苏',
  '浙江',
  '安徽',
  '福建',
  '江西',
  '山东',
  '河南',
  '湖北',
  '湖南',
  '广东',
  '海南',
  '四川',
  '贵州',
  '云南',
  '陕西',
  '甘肃',
  '青海',
];

function stripZhAdminSuffix(name) {
  let s = String(name || '').trim();
  for (const p of PROVINCE_PREFIXES_ZH) {
    if (s.startsWith(p) && s.length > p.length) {
      s = s.slice(p.length);
      break;
    }
  }
  s = s
    .replace(
      /(壮族|回族|藏族|维吾尔|苗族|彝族|土家族|布依族|侗族|瑶族|白族|哈尼族|哈萨克族|哈萨克|傣族|黎族|傈僳族|佤族|畲族|高山族|拉祜族|水族|东乡族|纳西族|景颇族|柯尔克孜族|柯尔克孜|土族|达斡尔族|仫佬族|羌族|布朗族|撒拉族|毛南族|仡佬族|锡伯族|阿昌族|普米族|塔吉克族|怒族|乌孜别克族|俄罗斯族|鄂温克族|德昂族|保安族|裕固族|京族|塔塔尔族|独龙族|鄂伦春族|赫哲族|门巴族|珞巴族|基诺族|蒙古族|蒙古|满族|朝鲜族|自治州|自治县|自治区)+/g,
      ''
    )
    .replace(/(特别行政区|省直辖县级行政区划|自治州|地区|林区|新区|盟|市|州|县)$/g, '')
    .trim();
  return s;
}

async function ensureCached(relPath, url, acceptMissing = false) {
  const fullPath = path.join(CACHE_DIR, relPath);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  try {
    await fs.stat(fullPath);
    return fs.readFile(fullPath, 'utf8');
  } catch {
    // fetch
  }
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } });
  if (acceptMissing && res.status === 404) {
    await fs.writeFile(fullPath, '');
    return '';
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const txt = await res.text();
  await fs.writeFile(fullPath, txt, 'utf8');
  return txt;
}

function cleanEnLabel(raw) {
  if (!raw) return '';
  let s = String(raw).trim();
  s = s.replace(/\bXiAn\b/g, "Xi'an").replace(/\bUrumqi\b/gi, 'Ürümqi');
  // Trim trailing ", Province" if already descriptive or long
  const commaIdx = s.indexOf(',');
  if (commaIdx > 0) {
    const head = s.slice(0, commaIdx).trim();
    if (head.includes('/') && head.length > 26) {
      s = head.split('/').slice(0, 2).join(' / ');
    } else if (s.length > 28) {
      s = head;
    }
  }
  if (s.includes('/') && s.length > 34) {
    const parts = s.split('/').map((x) => x.trim()).filter(Boolean);
    s = parts.slice(0, 2).join(' / ');
  }
  return s.trim();
}

function parseLibphoneLandlines(zhTxt, enTxt) {
  const enByCode = new Map();
  for (const line of enTxt.split('\n')) {
    const m = line.match(/^86([1-9]\d{1,2})\|(.+)$/);
    if (!m) continue;
    const rawCode = m[1];
    if (/^1[3-9]/.test(rawCode)) continue;
    const domestic = `0${rawCode}`;
    enByCode.set(domestic, cleanEnLabel(m[2]));
  }

  const cityToCode = new Map();
  const codeInfo = new Map();

  for (const line of zhTxt.split('\n')) {
    const m = line.match(/^86([1-9]\d{1,2})\|(.+)$/);
    if (!m) continue;
    const rawCode = m[1];
    if (/^1[3-9]/.test(rawCode)) continue;
    const domestic = `0${rawCode}`;
    let zhBody = m[2].trim();

    let provZh = '';
    for (const p of PROVINCE_PREFIXES_ZH) {
      if (zhBody.startsWith(p)) {
        provZh = p;
        zhBody = zhBody.slice(p.length);
        break;
      }
    }

    const parts = zhBody
      .split(/[、,，]/)
      .map((x) => stripZhAdminSuffix(x))
      .filter(Boolean);

    codeInfo.set(domestic, {
      code: domestic,
      provZh: stripZhAdminSuffix(provZh),
      citiesZh: parts,
      en: enByCode.get(domestic) || m[2].trim(),
    });

    for (const city of parts) {
      if (!cityToCode.has(city)) {
        cityToCode.set(city, domestic);
      }
    }
  }

  return { cityToCode, codeInfo };
}

function sqSegDist(p, a, b) {
  let x = a[0];
  let y = a[1];
  let dx = b[0] - x;
  let dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x = b[0];
      y = b[1];
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }
  dx = p[0] - x;
  dy = p[1] - y;
  return dx * dx + dy * dy;
}

function simplifyDP(pts, sqTolerance) {
  if (pts.length <= 4) return pts;
  const markers = new Uint8Array(pts.length);
  markers[0] = 1;
  markers[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop();
    let maxDist = 0;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const dist = sqSegDist(pts[i], pts[first], pts[last]);
      if (dist > maxDist) {
        index = i;
        maxDist = dist;
      }
    }
    if (maxDist > sqTolerance && index !== -1) {
      markers[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    if (markers[i]) out.push(pts[i]);
  }
  return out;
}

function signedRingArea(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  }
  return Math.abs(a) / 2;
}

function simplifyMultiPolygon(geometry, tol = 0.015) {
  const rawMulti =
    geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const sqTol = tol * tol;
  const polysWithArea = [];

  for (const poly of rawMulti) {
    if (!poly.length) continue;
    const outerArea = signedRingArea(poly[0]);
    const cleanRings = [];
    for (let rIdx = 0; rIdx < poly.length; rIdx++) {
      const ring = poly[rIdx];
      if (rIdx > 0 && signedRingArea(ring) < 0.001) continue;
      const open = ring.slice(0, -1);
      const simp = open.length > 6 ? simplifyDP(open, sqTol) : open;
      if (simp.length < 3) continue;
      simp.push([...simp[0]]);
      cleanRings.push(simp);
    }
    if (cleanRings.length > 0) {
      polysWithArea.push({ area: outerArea, poly: cleanRings });
    }
  }

  polysWithArea.sort((a, b) => b.area - a.area);
  const kept = polysWithArea.filter((item, idx) => idx === 0 || item.area >= 0.0005);
  return roundCoords(kept.map((x) => x.poly), false);
}

function matchPrefectureToCode(prefNameZh, provCodeZh, { cityToCode }) {
  if (EXPLICIT_CITY_CODES[prefNameZh]) {
    return EXPLICIT_CITY_CODES[prefNameZh];
  }
  const clean = stripZhAdminSuffix(prefNameZh);
  if (EXPLICIT_CITY_CODES[clean]) return EXPLICIT_CITY_CODES[clean];
  if (cityToCode.has(clean)) return cityToCode.get(clean);

  // Prefix/substring match inside known city names
  for (const [city, code] of cityToCode.entries()) {
    if (clean.length >= 2 && (clean === city || clean.startsWith(city) || city.startsWith(clean))) {
      return code;
    }
  }
  // Check raw name before stripping suffixes in case ethnic prefix caused truncation
  for (const [alias, code] of Object.entries(EXPLICIT_CITY_CODES)) {
    if (prefNameZh.includes(alias)) return code;
  }
  return null;
}

async function main() {
  const zhTxt = await ensureCached('zh_86.txt', ZH_86_URL);
  const enTxt = await ensureCached('en_86.txt', EN_86_URL);
  const parsed = parseLibphoneLandlines(zhTxt, enTxt);
  console.log(`Parsed ${parsed.codeInfo.size} Mainland China landline area codes from libphonenumber.`);

  const nationalRaw = await ensureCached('100000_full.json', `${DATAV_BASE}/100000_full.json`);
  const nationalGeo = JSON.parse(nationalRaw);

  const featuresByCode = new Map(); // code -> { code, polygons: [], placeNames: Set() }
  const addPolyForCode = (code, coords, placeName) => {
    if (!featuresByCode.has(code)) {
      featuresByCode.set(code, { code, coords: [], placeNames: new Set() });
    }
    const bucket = featuresByCode.get(code);
    bucket.coords.push(...coords);
    if (placeName) bucket.placeNames.add(placeName);
  };

  let unmatchedList = [];
  let matchedPrefCount = 0;

  for (const provFeat of nationalGeo.features) {
    const adcode = String(provFeat.properties?.adcode || '');
    const provName = String(provFeat.properties?.name || '');
    if (!adcode || SKIP_PROVINCE_ADCODES.has(adcode) || !provName) continue;

    if (DIRECT_MUNICIPALITIES.has(adcode)) {
      const info = DIRECT_MUNICIPALITIES.get(adcode);
      let simplified = simplifyMultiPolygon(provFeat.geometry, 0.015);
      if (adcode === '460000') {
        // Keep Hainan Island proper (>= 18.0°N), excluding distant South China Sea reefs
        simplified = simplified.filter((poly) => {
          const lats = poly[0].map((pt) => pt[1]);
          return Math.max(...lats) >= 18.0;
        });
      }
      addPolyForCode(info.code, simplified, info.en);
      matchedPrefCount++;
      continue;
    }

    const provRaw = await ensureCached(`${adcode}_full.json`, `${DATAV_BASE}/${adcode}_full.json`, true);
    if (!provRaw) {
      console.warn(`Missing province GeoJSON for ${adcode} (${provName})`);
      continue;
    }
    const provGeo = JSON.parse(provRaw);
    const provClean = stripZhAdminSuffix(provName);

    const matchedCentroids = [];
    const deferredUnmatched = [];

    for (const pref of provGeo.features || []) {
      const pName = String(pref.properties?.name || '');
      if (!pName || !pref.geometry) continue;
      const simplified = simplifyMultiPolygon(pref.geometry, 0.015);
      if (!simplified.length) continue;
      const code = matchPrefectureToCode(pName, provClean, parsed);
      const bbox = computeBbox(simplified);
      const cx = (bbox[0] + bbox[2]) / 2;
      const cy = (bbox[1] + bbox[3]) / 2;

      if (code) {
        const meta = parsed.codeInfo.get(code);
        addPolyForCode(code, simplified, meta?.en || stripZhAdminSuffix(pName));
        matchedCentroids.push({ code, cx, cy, en: meta?.en });
        matchedPrefCount++;
      } else {
        deferredUnmatched.push({ pName, provName, simplified, cx, cy });
      }
    }

    for (const item of deferredUnmatched) {
      if (matchedCentroids.length > 0) {
        let best = matchedCentroids[0];
        let bestD = Infinity;
        for (const c of matchedCentroids) {
          const d = (c.cx - item.cx) ** 2 + (c.cy - item.cy) ** 2;
          if (d < bestD) {
            bestD = d;
            best = c;
          }
        }
        addPolyForCode(best.code, item.simplified, best.en);
        unmatchedList.push(`${item.provName}:${item.pName}->nearest(${best.code})`);
      } else {
        unmatchedList.push(`${item.provName}:${item.pName}(DROPPED)`);
      }
    }
  }

  const twQuiz = JSON.parse(await fs.readFile(path.resolve(process.cwd(), 'data', 'tw.json'), 'utf8'));
  const twLabels = twQuiz.features.map((tf) => tf.label).filter(Boolean);

  const features = [];
  for (const [code, bucket] of featuresByCode.entries()) {
    // Strip any tiny offshore island sub-polygons claimed by Taiwan (e.g. Kinmen 082 / Matsu 0836)
    const filteredCoords = bucket.coords.filter(
      (poly) => !twLabels.some((lbl) => pointInMultiPolygon(lbl[0], lbl[1], [poly]))
    );
    const coords = filteredCoords.length ? filteredCoords : bucket.coords;
    const bbox = computeBbox(coords);
    const { label, labelRadius } = findLabelPoint(coords);
    const info = parsed.codeInfo.get(code);
    const placeName = info?.en || [...bucket.placeNames][0] || '';
    features.push({
      key: `cn-${code}`,
      code,
      codeDigits: code,
      prefix: code.slice(0, 2),
      inset: null,
      placeName,
      bbox,
      label,
      labelRadius,
      geometry: { type: 'MultiPolygon', coordinates: coords },
    });
  }

  features.sort((a, b) => a.codeDigits.localeCompare(b.codeDigits));

  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const f of features) {
    minLon = Math.min(minLon, f.bbox[0]);
    minLat = Math.min(minLat, f.bbox[1]);
    maxLon = Math.max(maxLon, f.bbox[2]);
    maxLat = Math.max(maxLat, f.bbox[3]);
  }
  const mainBbox = [round4(minLon), round4(minLat), round4(maxLon), round4(maxLat)];

  const out = {
    slug: 'cn',
    sourceUrl: 'https://geo.datav.aliyun.com/ + google/libphonenumber (+86)',
    quizId: 'cn-datav-libphonenumber',
    title: 'China — Phone Codes',
    prefixLen: 2,
    availablePrefixLens: [2, 3],
    antimeridianShifted: false,
    bbox: mainBbox,
    mainBbox,
    features,
  };

  const outPath = path.resolve(process.cwd(), 'data', 'cn.json');
  await fs.writeFile(outPath, JSON.stringify(out));
  const kb = ((await fs.stat(outPath)).size / 1024).toFixed(1);

  console.log(`\n=== China Import Summary ===`);
  console.log(`Saved ${outPath}: ${features.length} area codes, ${matchedPrefCount} matched units (${kb} KB)`);
  console.log(`Main bbox: [${mainBbox.join(', ')}]`);
  if (unmatchedList.length) {
    console.log(`Fallback nearest (${unmatchedList.length}): ${unmatchedList.join(', ')}`);
  } else {
    console.log(`Fallback nearest: 0 (100% clean match!)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
