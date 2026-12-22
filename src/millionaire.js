/**
 * "Who Wants to Be a Goiás Cow Millionaire" game engine, escalating 15-rung
 * phone-code question generator, mobile-bait traps, and 80s arcade highscore store.
 */

import { buildGroups } from '../lib/map-core.js';
import { getCountryContinent } from './regions.js';
import {
  COW_LADDER,
  formatCows,
  getSafetyCows,
  STORAGE_HIGHSCORES_KEY,
  STORAGE_PLAYER_NAME_KEY,
  STORAGE_RECENT_KEYS,
  shuffleList,
  loadRecentKeys,
  recordRecentKey,
  sortHighscores,
  loadSavedPlayerName,
  loadHighscoresFor,
  saveHighscoreFor,
  pickRandom,
  haversineKm as sharedHaversineKm,
  simulateAudiencePoll,
  simulatePhoneFriend,
} from './millionaire-shared.js';
import {
  SEEDED_HIGHSCORES,
  MOBILE_BAIT_CHOICE,
  MOBILE_BAIT_POOL,
  CAPITAL_CODE_ENTRIES,
  LANDMARK_METRO_KEYS,
  SWEEP_DIRECTION_ITEMS,
  EXTRA_MACRO_ZONE_DECOYS,
  SIGN_SURFACES,
  firstCodeDigits,
  DYNAMIC_SIGN_COUNTRIES,
  HARD_NON_PATTERN_SLUGS,
  US_SINGLE_STATE_CODES,
  US_TERRITORY_CODES,
  US_ICONIC_METRO_CODES,
  US_GIANT_RURAL_CODES,
  US_OG_X0X_CODES,
  POPULAR_T2_SLUGS,
  S_TIER_WARMUP_SLUGS,
  ICONIC_EASY_SLUGS,
} from './millionaire-tables.js';

export {
  COW_LADDER,
  formatCows,
  getSafetyCows,
  STORAGE_HIGHSCORES_KEY,
  STORAGE_PLAYER_NAME_KEY,
  STORAGE_RECENT_KEYS,
  shuffleList,
  sortHighscores,
  loadSavedPlayerName,
  SEEDED_HIGHSCORES,
  MOBILE_BAIT_POOL,
};

const haversineKm = (a, b) => sharedHaversineKm(a, b, 0);

const MAX_RECENT_KEYS = 90;

export function loadRecentQuestionKeys(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  return loadRecentKeys(STORAGE_RECENT_KEYS, MAX_RECENT_KEYS, storage);
}

export function recordRecentQuestionKey(key, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  recordRecentKey(STORAGE_RECENT_KEYS, key, MAX_RECENT_KEYS, storage);
}

function isFreshKey(key, { usedKeys, recentKeys, allowRecent = false }) {
  if (usedKeys?.has(key)) return false;
  if (!allowRecent && recentKeys?.has(key)) return false;
  return true;
}

function isAllowedSlug(slug, recentSlugs = [], relaxMode = 'strict') {
  if (!slug || !recentSlugs.length) return true;
  if (relaxMode !== 'full' && recentSlugs[recentSlugs.length - 1] === slug) return false;
  if (relaxMode === 'strict') {
    let count = 0;
    for (const s of recentSlugs) if (s === slug) count += 1;
    if (count >= 2) return false;
  }
  return true;
}

function cleanCityLabel(raw) {
  return String(raw || '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
}

function getFindability(entry) {
  if (Number.isFinite(entry?.findability)) return Math.max(0.05, entry.findability);
  return (entry?.evTier || 2) >= 3 ? 0.2 : 0.65;
}

function weightedShuffleBy(arr, weightFn) {
  return arr
    .map((x) => ({ x, k: Math.pow(Math.random(), 1 / Math.max(0.015, weightFn(x))) }))
    .sort((a, b) => b.k - a.k)
    .map((o) => o.x);
}

function clamp01(v, lo = 0, hi = 1) {
  return Math.max(lo, Math.min(hi, v));
}

function gaussianFit(d, target, sigma) {
  const s = Math.max(0.02, sigma || 0.065);
  return Math.exp(-(((d - target) / s) ** 2));
}

/**
 * Smooth 15-rung dual-axis schedule (Q1..Q15):
 * pairs a target difficulty window [dMin, dMax, dTarget] on the unified [0, 1] scale
 * with progressive decoy tightness.
 */
export const RUNG_SCHEDULE = [
  { dMin: 0.00, dMax: 0.14, dTarget: 0.05, sigma: 0.050, decoyMode: 'cross-l0' },
  { dMin: 0.03, dMax: 0.18, dTarget: 0.10, sigma: 0.055, decoyMode: 'cross-l0' },
  { dMin: 0.08, dMax: 0.25, dTarget: 0.16, sigma: 0.060, decoyMode: 'cross-l0' },
  { dMin: 0.13, dMax: 0.31, dTarget: 0.22, sigma: 0.065, decoyMode: 'cross-l0' },
  { dMin: 0.18, dMax: 0.36, dTarget: 0.27, sigma: 0.065, decoyMode: 'cross-l0' },
  { dMin: 0.23, dMax: 0.41, dTarget: 0.32, sigma: 0.065, decoyMode: 'spread-220' },
  { dMin: 0.28, dMax: 0.46, dTarget: 0.37, sigma: 0.065, decoyMode: 'spread-180' },
  { dMin: 0.33, dMax: 0.51, dTarget: 0.42, sigma: 0.065, decoyMode: 'same-l0-wide' },
  { dMin: 0.38, dMax: 0.56, dTarget: 0.47, sigma: 0.065, decoyMode: 'same-l0-wide' },
  { dMin: 0.44, dMax: 0.63, dTarget: 0.53, sigma: 0.070, decoyMode: 'same-l0-diff-l1' },
  { dMin: 0.50, dMax: 0.69, dTarget: 0.59, sigma: 0.070, decoyMode: 'same-l0-diff-l1' },
  { dMin: 0.56, dMax: 0.76, dTarget: 0.65, sigma: 0.075, decoyMode: 'regional-near' },
  { dMin: 0.63, dMax: 0.83, dTarget: 0.72, sigma: 0.075, decoyMode: 'subzone-near' },
  { dMin: 0.71, dMax: 0.92, dTarget: 0.80, sigma: 0.080, decoyMode: 'boss-tight' },
  { dMin: 0.78, dMax: 1.00, dTarget: 0.88, sigma: 0.080, decoyMode: 'boss-tight' },
];

function getRungSpec(rungIndex) {
  const idx = Math.max(0, Math.min(RUNG_SCHEDULE.length - 1, Number(rungIndex) || 0));
  return RUNG_SCHEDULE[idx];
}

const SIGN_PROFILE_BY_SLUG = new Map(DYNAMIC_SIGN_COUNTRIES.map((p) => [p.slug, p]));
const millionIndexCache = new WeakMap();

/**
 * Cached metadata derived from placeIndex + countries so every builder shares one
 * precomputed view of area totals, group counts at L0/L1, per-code difficulties,
 * and unique named street-sign candidates.
 */
function getMillionaireIndex(countries, placeIndex) {
  const bySlug = new Map((countries || []).map((c) => [c.slug, c]));
  if (!placeIndex || !Array.isArray(placeIndex.codes)) {
    return {
      bySlug,
      areaBySlug: new Map(),
      groupCountBySlugLen: new Map(),
      codeDiffByKey: new Map(),
      maxCodeDiffBySlug: new Map(),
      uniqueNamedSignCodes: [],
    };
  }
  const cached = millionIndexCache.get(placeIndex);
  if (cached && cached.countryCount === (countries?.length || 0)) {
    return cached;
  }

  const areaBySlug = new Map();
  const nameCountsBySlug = new Map();
  for (const c of placeIndex.codes) {
    areaBySlug.set(c.s, (areaBySlug.get(c.s) || 0) + (c.km2 || 0));
    const nm = cleanCityLabel(c.n).toLowerCase();
    if (nm) {
      let m = nameCountsBySlug.get(c.s);
      if (!m) {
        m = new Map();
        nameCountsBySlug.set(c.s, m);
      }
      m.set(nm, (m.get(nm) || 0) + 1);
    }
  }

  const groupCountBySlugLen = new Map();
  for (const g of placeIndex.groups || []) {
    const k = `${g.s}:${g.l}`;
    groupCountBySlugLen.set(k, (groupCountBySlugLen.get(k) || 0) + 1);
  }

  const codeDiffByKey = new Map();
  const maxCodeDiffBySlug = new Map();
  const uniqueNamedSignCodes = [];
  for (const c of placeIndex.codes) {
    const entry = bySlug.get(c.s);
    const d = codeDifficulty(c, entry);
    codeDiffByKey.set(`${c.s}:${c.k}`, d);
    const prevMax = maxCodeDiffBySlug.get(c.s) ?? 0;
    if (d > prevMax) maxCodeDiffBySlug.set(c.s, d);
    if (SIGN_PROFILE_BY_SLUG.has(c.s) && c.n) {
      const nm = cleanCityLabel(c.n).toLowerCase();
      if (nm && nameCountsBySlug.get(c.s)?.get(nm) === 1 && firstCodeDigits({ code: c.c }).length >= 1) {
        uniqueNamedSignCodes.push(c);
      }
    }
  }

  const built = {
    countryCount: countries?.length || 0,
    bySlug,
    areaBySlug,
    groupCountBySlugLen,
    codeDiffByKey,
    maxCodeDiffBySlug,
    uniqueNamedSignCodes,
  };
  millionIndexCache.set(placeIndex, built);
  return built;
}

/**
 * Continuous GeoGuessr country study penalty: 0 for S-tier high-ROI staples (BR, ZA, AU, CA, JP, RU),
 * higher for secondary Europe (ES, DE, PL, PT), highest for low-findability Tier 3 countries.
 */
export function countryStudyPenalty(entry) {
  if (!entry) return 0.35;
  const tier = entry.evTier || 2;
  const knap = Math.max(100, entry.evKnapsack || 800);
  const evVal = Math.max(5, entry.evValue || 20);
  const find = clamp01(entry.findability ?? 0.5, 0.05, 1);
  const lrn = entry.noNumericPattern ? 15 : (entry.learnScore ?? 55);
  const knapNorm = clamp01((Math.log10(knap) - 2.7) / (4.45 - 2.7));
  const valNorm = clamp01((Math.log10(evVal) - 1.0) / (2.35 - 1.0));
  const lrnNorm = clamp01((lrn - 20) / 60);
  const findPenalty = (1 - find) * 0.22;
  const tierFloor = tier === 1 ? 0 : tier === 2 ? 0.04 : 0.22;
  const roiEase = 0.50 * knapNorm + 0.34 * valNorm + 0.16 * lrnNorm;
  const stapleRelief = tier === 1 && (entry.featureCount || 99) <= 40 && evVal >= 100 ? -0.05 : 0;
  return clamp01(tierFloor + 0.23 * (1 - roiEase) + findPenalty + stapleRelief, 0, 0.48);
}

/**
 * Unified [0, 1] difficulty for L0 macro-zones and L1 2-digit sub-zones.
 * Uses total competing prefixes at that level (e.g. RU L1 = 18 vs IT L1 = 71),
 * geographic footprint relief, country study priority, and leaf-zone detection
 * so Portugal's 9 leaf codes aren't treated as easy macro-zones.
 */
export function zoneDifficulty(entry, level = 'L0', indexMeta = null) {
  if (!entry) return 0.5;
  const numLens = (entry.availablePrefixLens || []).filter((x) => typeof x === 'number');
  const pLen = level === 'L1' ? numLens[1] : numLens[0];
  const gCount =
    (pLen && indexMeta?.groupCountBySlugLen?.get(`${entry.slug}:${pLen}`)) ||
    (level === 'L1' ? Math.max(8, Math.round((entry.featureCount || 30) * 0.35)) : 6);
  const totKm2 = indexMeta?.areaBySlug?.get(entry.slug) || 100000;
  const avgGroupKm2 = totKm2 / Math.max(1, gCount);
  const avgMembers = (entry.featureCount || gCount) / Math.max(1, gCount);
  const isLeafZone = level === 'L0' && avgMembers <= 1.35 && gCount >= 6;

  const setTerm = clamp01((Math.log2(Math.max(2, gCount)) - 1.5) / 6.7);
  const studyPen = countryStudyPenalty(entry);
  const areaBase = level === 'L0' && !isLeafZone ? Math.max(avgGroupKm2, 65000) : avgGroupKm2;
  const areaRelief = -0.042 * clamp01(Math.log10(Math.max(50, areaBase)) - 3.5, -0.6, 2.8);
  const lrnAdj = clamp01((65 - (entry.learnScore ?? 58)) / 320, -0.04, 0.08);
  const levelBonus = level === 'L1' ? 0.14 : isLeafZone ? 0.15 : 0.01;
  const fr3rdDigitAdj = entry.slug === 'fr' && level === 'L0' ? 0.18 : 0;
  const lkOverviewRelief = entry.slug === 'lk' && level === 'L0' ? -0.10 : 0;
  return clamp01(0.46 * setTerm + 0.72 * studyPen + levelBonus + areaRelief + lrnAdj + fr3rdDigitAdj + lkOverviewRelief);
}

function isLeafDisguisedAsZone(entry, indexMeta = null) {
  const numLens = (entry?.availablePrefixLens || []).filter((x) => typeof x === 'number');
  const pLen = numLens[0];
  if (!pLen) return false;
  const gCount = indexMeta?.groupCountBySlugLen?.get(`${entry.slug}:${pLen}`);
  if (!gCount) return false;
  return (entry.featureCount || gCount) / Math.max(1, gCount) <= 1.35 && gCount >= 6;
}

function selectProgressiveDecoys(allCandidates, targetFeat, { lens0, targetP1, targetP2, decoyMode, isBoss = false }) {
  const getP1 = (f) => getFeatureL0Prefix(f, lens0);
  const byDistAsc = (arr) =>
    [...arr].sort((a, b) => haversineKm(a.label, targetFeat.label) - haversineKm(b.label, targetFeat.label));
  const byDistDesc = (arr) =>
    [...arr].sort((a, b) => haversineKm(b.label, targetFeat.label) - haversineKm(a.label, targetFeat.label));

  if (decoyMode === 'cross-l0') {
    const byZone = new Map();
    for (const f of shuffleList(allCandidates)) {
      const zp1 = getP1(f);
      if (zp1 && zp1 !== targetP1 && !byZone.has(zp1)) {
        byZone.set(zp1, f);
      }
    }
    const crossZone = shuffleList([...byZone.values()]);
    if (crossZone.length >= 3) return crossZone;
    const seenKeys = new Set(crossZone.map((f) => f.key));
    const farthest = byDistDesc(allCandidates.filter((f) => !seenKeys.has(f.key)));
    return [...crossZone, ...farthest];
  }

  if (decoyMode === 'spread-220' || decoyMode === 'spread-180') {
    const minKm = decoyMode === 'spread-220' ? 220 : 180;
    const spreadPool = allCandidates.filter((f) => {
      const zp1 = getP1(f);
      return (zp1 && zp1 !== targetP1) || haversineKm(f.label, targetFeat.label) >= minKm;
    });
    return shuffleList(spreadPool.length >= 3 ? spreadPool : allCandidates);
  }

  if (decoyMode === 'same-l0-wide') {
    const sameZone = allCandidates.filter((f) => targetP1 && getP1(f) === targetP1);
    const sameZoneWide = sameZone.filter((f) => haversineKm(f.label, targetFeat.label) >= 80);
    if (sameZoneWide.length >= 3) return shuffleList(sameZoneWide);
    if (sameZone.length >= 3) return shuffleList(sameZone);
    return shuffleList(byDistAsc(allCandidates).slice(0, 10));
  }

  if (decoyMode === 'same-l0-diff-l1') {
    const sameP1DiffL1 = allCandidates.filter((f) => {
      if (!targetP1 || getP1(f) !== targetP1) return false;
      if (!targetP2) return true;
      const fd = String(f.codeDigits || f.code || '');
      return !fd.startsWith(targetP2);
    });
    if (sameP1DiffL1.length >= 3) {
      // Favor moderate 80-380km spacing so knowing the 2-digit prefix cleanly resolves the choice
      const midBand = sameP1DiffL1.filter((f) => {
        const d = haversineKm(f.label, targetFeat.label);
        return d >= 80 && d <= 380;
      });
      return shuffleList(midBand.length >= 3 ? midBand : sameP1DiffL1);
    }
    const midAny = allCandidates.filter((f) => {
      const d = haversineKm(f.label, targetFeat.label);
      return d >= 80 && d <= 380;
    });
    if (midAny.length >= 3) return shuffleList(midAny);
    return shuffleList(byDistAsc(allCandidates).slice(0, 9));
  }

  if (decoyMode === 'regional-near') {
    const sameP1 = targetP1 ? allCandidates.filter((f) => getP1(f) === targetP1) : [];
    const basePool = sameP1.length >= 3 ? sameP1 : allCandidates;
    // Target ~120km (75-180km sweet spot, avoiding <45km micro-twins reserved for Q13-Q15)
    const ranked = [...basePool].sort((a, b) => {
      const da = Math.abs(haversineKm(a.label, targetFeat.label) - 120);
      const db = Math.abs(haversineKm(b.label, targetFeat.label) - 120);
      return da - db;
    });
    return shuffleList(ranked.slice(0, 8));
  }

  // 'subzone-near' (Q13) or 'boss-tight' (Q14-Q15)
  const sameP2 = targetP2
    ? allCandidates.filter((f) => String(f.codeDigits || f.code || '').startsWith(targetP2))
    : [];
  const sameP1 = targetP1 ? allCandidates.filter((f) => getP1(f) === targetP1) : [];
  const basePool = sameP2.length >= 3 ? sameP2 : sameP1.length >= 3 ? sameP1 : allCandidates;
  const sortedNearest = byDistAsc(basePool);
  return shuffleList(sortedNearest.slice(0, isBoss ? 4 : 6));
}

/**
 * Gates leaf-code questions on Q10-Q13 (rungIndex 9..12):
 * - 3-digit Indonesia is strictly Q15 ($1M) only; 2-digit Indonesia is Q12-Q14 only (rare).
 * - Low-findability (<0.35) niche countries (CO, PH, PE, AL...) wait until Q12+.
 * - Giant 200+ haystacks (US, MX, CN, IT) require curated/Essentials learning-deck membership on Q10-Q12
 *   (while 2-digit sub-zones like MX 63x are tested via buildSubzoneQuestion).
 */
function isAllowedHardLeafCode(entry, codeStr, evRank, rungIndex) {
  if (!entry) return false;
  const eff = effectiveCodeDigits(codeStr);
  const rank = evRank ?? 999;

  if (entry.slug === 'id') {
    if (eff.length >= 3) return rungIndex >= 14; // 3-digit Indo is $1,000,000 ONLY
    return rungIndex >= 11; // 2-digit Indo (021, 022) only Q12-Q14
  }

  if (getFindability(entry) < 0.35 && rungIndex <= 10) {
    return false;
  }

  if (entry.slug === 'us') {
    if (US_TERRITORY_CODES.has(eff)) return rungIndex >= 12;
    const isClassicPal = eff.length === 3 && eff[0] === eff[2] && (eff[1] === '0' || eff[1] === '1');
    const isAnyPal = eff.length === 3 && eff[0] === eff[2];
    const inCoreThemed =
      US_SINGLE_STATE_CODES.has(eff) || isClassicPal || US_ICONIC_METRO_CODES.has(eff);
    const inMidThemed =
      inCoreThemed || US_GIANT_RURAL_CODES.has(eff) || US_OG_X0X_CODES.has(eff);
    if (rungIndex <= 9) return inCoreThemed || rank <= 30;
    if (rungIndex === 10) return inMidThemed || rank <= 45;
    if (rungIndex === 11) return inMidThemed || isAnyPal || rank <= 60;
    return inMidThemed || isAnyPal || rank <= 135;
  }

  if ((entry.featureCount || 0) >= 200) {
    // MX (395), CN (318), IT (231): keep Q10-Q12 leaf codes inside Essentials waves
    if (eff.length <= 2) return true;
    if (rungIndex <= 9) return rank <= 30;
    if (rungIndex === 10) return rank <= 45;
    if (rungIndex === 11) return rank <= 60;
    return rank <= Math.round(0.45 * (entry.featureCount || 200));
  }

  return true;
}

export function effectiveCodeDigits(codeStr) {
  const raw = String(codeStr || '')
    .split(/[\/-]/)[0]
    .replace(/\D/g, '');
  return raw.replace(/^0+/, '') || raw;
}

export function isHardCountryOrDeepCode(entry, codeStr) {
  if (!entry) return true;
  if ((entry.evTier || 2) >= 3) return true;
  if (
    HARD_NON_PATTERN_SLUGS.has(entry.slug) ||
    ((entry.noNumericPattern || entry.noZoneView) && (entry.featureCount || 0) >= 40)
  ) {
    return true;
  }
  const eff = effectiveCodeDigits(codeStr);
  if (eff.length >= 4) return true;
  const numLens = (entry.availablePrefixLens || []).filter((x) => typeof x === 'number');
  if ((entry.slug.endsWith('-3digit') || numLens.length >= 2) && eff.length >= 3) {
    return true;
  }
  if (eff.length >= 3 && (entry.featureCount || 0) >= 40) {
    return true;
  }
  return false;
}

/** Label point of the feature closest to the (area-weighted) mean, so the pin stays on land. */
function medoidAnchor(features) {
  const pts = features.filter((f) => !f.inset && Array.isArray(f.label) && f.label.length >= 2);
  const pool = pts.length ? pts : features.filter((f) => Array.isArray(f.label) && f.label.length >= 2);
  if (!pool.length) return null;
  let wSum = 0;
  let lon = 0;
  let lat = 0;
  for (const f of pool) {
    const w = Math.max(1, f.areaKm2 || 1);
    wSum += w;
    lon += f.label[0] * w;
    lat += f.label[1] * w;
  }
  lon /= wSum;
  lat /= wSum;
  let best = pool[0];
  let bestD = Infinity;
  for (const f of pool) {
    const d = (f.label[0] - lon) ** 2 + (f.label[1] - lat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = f;
    }
  }
  return [best.label[0], best.label[1]];
}

/** anchors: optional Map(label -> [lon, lat]) so answers can be pinned on the map. */
function finalizeChoices(correctLabel, wrongLabels, anchors = null) {
  const uniqueWrong = [];
  const seen = new Set([correctLabel.trim().toLowerCase()]);
  for (const w of wrongLabels) {
    const clean = String(w || '').trim();
    const norm = clean.toLowerCase();
    if (!clean || seen.has(norm)) continue;
    seen.add(norm);
    uniqueWrong.push(clean);
    if (uniqueWrong.length === 3) break;
  }
  if (uniqueWrong.length < 3) return null;
  const raw = [
    { label: correctLabel, isCorrect: true },
    ...uniqueWrong.map((w) => ({ label: w, isCorrect: false })),
  ];
  const letters = ['A', 'B', 'C', 'D'];
  return shuffleList(raw).map((c, idx) => ({
    id: letters[idx],
    letter: letters[idx],
    label: c.label,
    isCorrect: c.isCorrect,
    anchor: anchors?.get(c.label) || null,
  }));
}

async function buildCallingCodeQuestion({ countries, callingCountries = null, rungIndex = 0, usedKeys, recentKeys, recentSlugs, allowRecent = false, relaxMode = 'strict', easyOnly = false, obscureOnly = false }) {
  const pool = callingCountries?.length ? callingCountries : countries;
  const spec = getRungSpec(rungIndex);
  const codeCounts = new Map();
  for (const c of pool) {
    if (!c.callingCode) continue;
    codeCounts.set(c.callingCode, (codeCounts.get(c.callingCode) || 0) + 1);
  }

  const eligible = pool.filter(
    (c) =>
      c.callingCode &&
      isAllowedSlug(c.slug, recentSlugs, relaxMode) &&
      (!easyOnly ||
        (rungIndex <= 1
          ? S_TIER_WARMUP_SLUGS.has(c.slug)
          : ICONIC_EASY_SLUGS.has(c.slug))) &&
      (!obscureOnly ||
        (!ICONIC_EASY_SLUGS.has(c.slug) &&
          !POPULAR_T2_SLUGS.has(c.slug) &&
          c.callingCode.replace(/\D/g, '').length >= 3))
  );
  const candidates = easyOnly
    ? shuffleList(eligible)
    : [
        ...shuffleList(eligible.filter((c) => !ICONIC_EASY_SLUGS.has(c.slug))),
        ...shuffleList(eligible.filter((c) => ICONIC_EASY_SLUGS.has(c.slug))),
      ];

  const tryReverseFirst = Math.random() < 0.5;
  for (const target of candidates) {
    const canForward =
      codeCounts.get(target.callingCode) === 1 &&
      isFreshKey(`cc:${target.slug}`, { usedKeys, recentKeys, allowRecent });
    const canReverse = isFreshKey(`ccr:${target.slug}`, { usedKeys, recentKeys, allowRecent });
    const modes = tryReverseFirst ? ['rev', 'fwd'] : ['fwd', 'rev'];

    for (const variant of modes) {
      if (variant === 'fwd' && canForward) {
        const decoys = shuffleList(
          pool.filter((c) => c.slug !== target.slug && c.callingCode !== target.callingCode)
        ).map((c) => `${c.flag || ''} ${c.shortName || c.country}`.trim());
        const choices = finalizeChoices(
          `${target.flag || ''} ${target.shortName || target.country}`.trim(),
          decoys
        );
        if (!choices) continue;
        return {
          questionKey: `cc:${target.slug}`,
          kind: 'calling-code',
          badge: 'Calling Code',
          prompt: `Which country uses international calling code ${target.callingCode}?`,
          slug: target.slug,
          flag: target.flag || '',
          countryName: target.shortName || target.country,
          callingCode: target.callingCode,
          isZones: false,
          prefixLen: null,
          highlightKey: null,
          highlightPrefix: null,
          revealHighlightKey: null,
          revealHighlightPrefix: null,
          choices,
          difficulty: spec.dTarget,
          hintText: `Pro hint: this country is in ${target.continent || getCountryContinent(target.slug)}.`,
          revealText: `${target.callingCode} is ${target.flag || ''} ${target.shortName || target.country}!`,
        };
      }

      if (variant === 'rev' && canReverse) {
        const uniqueDecoys = [];
        const seenCodes = new Set([target.callingCode]);
        for (const c of shuffleList(pool)) {
          if (!c.callingCode || seenCodes.has(c.callingCode)) continue;
          seenCodes.add(c.callingCode);
          uniqueDecoys.push(c.callingCode);
        }
        const choices = finalizeChoices(target.callingCode, uniqueDecoys);
        if (!choices) continue;
        const flagPrefix = target.flag ? `${target.flag} ` : '';
        const name = target.shortName || target.country;
        return {
          questionKey: `ccr:${target.slug}`,
          kind: 'calling-code-rev',
          badge: 'Calling Code',
          prompt: `Which international calling code belongs to ${flagPrefix}${name}?`,
          slug: target.slug,
          flag: target.flag || '',
          countryName: name,
          callingCode: target.callingCode,
          isZones: false,
          prefixLen: null,
          highlightKey: null,
          highlightPrefix: null,
          revealHighlightKey: null,
          revealHighlightPrefix: null,
          choices,
          difficulty: spec.dTarget,
          hintText: `Pro hint: this country is in ${target.continent || getCountryContinent(target.slug)}.`,
          revealText: `${flagPrefix}${name} uses ${target.callingCode}!`,
        };
      }
    }
  }
  return null;
}

async function buildCapitalCodeQuestion({ countries, rungIndex = 0, usedKeys, recentKeys, recentSlugs, fetchQuiz, allowRecent = false, relaxMode = 'strict' }) {
  const bySlug = new Map(countries.map((c) => [c.slug, c]));
  const spec = getRungSpec(rungIndex);
  const scored = [];
  for (const item of CAPITAL_CODE_ENTRIES) {
    const qKey = `cap:${item.slug}:${item.code}`;
    if (!isFreshKey(qKey, { usedKeys, recentKeys, allowRecent })) continue;
    if (!isAllowedSlug(item.slug, recentSlugs, relaxMode)) continue;
    const entry = bySlug.get(item.slug);
    if (!entry) continue;
    const d = clamp01(0.02 + 0.52 * countryStudyPenalty(entry), 0.02, 0.24);
    if (rungIndex <= 1 && (!S_TIER_WARMUP_SLUGS.has(item.slug) || d > spec.dMax)) continue;
    scored.push({ item, entry, qKey, d });
  }
  const ordered = weightedShuffleBy(scored, (x) => gaussianFit(x.d, spec.dTarget, spec.sigma) + 0.03);
  for (const { item, entry, qKey, d } of ordered) {
    const quiz = await fetchQuiz(entry);
    const feat = quiz.features.find((f) => f.code === item.code);
    if (!feat || !feat.placeName) continue;
    const cleanTarget = cleanCityLabel(feat.placeName);
    const others = shuffleList(
      quiz.features.filter(
        (f) => f.key !== feat.key && f.placeName && cleanCityLabel(f.placeName) !== cleanTarget
      )
    );
    const decoyFeats = [];
    const seenNames = new Set([cleanTarget.toLowerCase()]);
    for (const f of others) {
      const nm = cleanCityLabel(f.placeName);
      if (!nm || seenNames.has(nm.toLowerCase())) continue;
      seenNames.add(nm.toLowerCase());
      decoyFeats.push(f);
      if (decoyFeats.length >= 6) break;
    }
    const anchors = new Map([[cleanTarget, [feat.label[0], feat.label[1]]]]);
    for (const f of decoyFeats) {
      const nm = cleanCityLabel(f.placeName);
      if (Array.isArray(f.label)) anchors.set(nm, [f.label[0], f.label[1]]);
    }
    const choices = finalizeChoices(
      cleanTarget,
      decoyFeats.map((f) => cleanCityLabel(f.placeName)),
      anchors
    );
    if (!choices) continue;
    const lens = entry.availablePrefixLens || [1];
    return {
      questionKey: qKey,
      kind: 'code-to-place',
      badge: `${entry.shortName || entry.country} · Major City`,
      prompt: `In ${entry.shortName || entry.country} (${entry.callingCode || ''}), which major city uses area code ${feat.code}?`,
      slug: entry.slug,
      flag: entry.flag || '',
      countryName: entry.shortName || entry.country,
      callingCode: entry.callingCode || '',
      isZones: false,
      prefixLen: lens[lens.length - 1] ?? 1,
      highlightKey: null,
      highlightPrefix: null,
      revealHighlightKey: feat.key,
      revealHighlightPrefix: null,
      choices,
      difficulty: d,
      hintText: `Think of the largest metropolis or capital inside ${entry.shortName || entry.country}!`,
      revealText: `${feat.code} in ${entry.shortName || entry.country} is ${cleanTarget}!`,
    };
  }
  return null;
}

async function buildSweepDirectionQuestion({ countries, rungIndex = 0, usedKeys, recentKeys, recentSlugs, allowRecent = false, relaxMode = 'strict' }) {
  const bySlug = new Map(countries.map((c) => [c.slug, c]));
  const spec = getRungSpec(rungIndex);
  const scored = [];
  for (const item of SWEEP_DIRECTION_ITEMS) {
    const qKey = `sw:${item.slug}`;
    if (!isFreshKey(qKey, { usedKeys, recentKeys, allowRecent })) continue;
    if (!isAllowedSlug(item.slug, recentSlugs, relaxMode)) continue;
    const entry = bySlug.get(item.slug);
    if (!entry) continue;
    const d = clamp01(0.03 + 0.50 * countryStudyPenalty(entry), 0.03, 0.24);
    if (rungIndex <= 1 && (!S_TIER_WARMUP_SLUGS.has(item.slug) || d > spec.dMax)) continue;
    scored.push({ item, entry, qKey, d });
  }
  const ordered = weightedShuffleBy(scored, (x) => gaussianFit(x.d, spec.dTarget, spec.sigma) + 0.03);
  for (const { item, entry, qKey, d } of ordered) {
    const choices = finalizeChoices(item.correct, item.decoys);
    if (!choices) continue;
    return {
      questionKey: qKey,
      kind: 'sweep-direction',
      badge: `${entry.shortName || entry.country} · Pattern Sense`,
      prompt: `How do geographic phone codes generally sweep across ${entry.shortName || entry.country} (${entry.callingCode || ''})?`,
      slug: entry.slug,
      flag: entry.flag || '',
      countryName: entry.shortName || entry.country,
      callingCode: entry.callingCode || '',
      isZones: false,
      prefixLen: (entry.availablePrefixLens || [1])[0],
      highlightKey: null,
      highlightPrefix: null,
      revealHighlightKey: null,
      revealHighlightPrefix: null,
      choices,
      difficulty: d,
      hintText: item.hint,
      revealText: item.explain,
    };
  }
  return null;
}

function selectZoneCandidates(countries, idxMeta, rungIndex, recentSlugs, relaxMode, easyOnly) {
  const spec = getRungSpec(rungIndex);
  const base = countries
    .filter((c) => {
      if (c.noZoneView || c.noNumericPattern) return false;
      if (!isAllowedSlug(c.slug, recentSlugs, relaxMode)) return false;
      if (rungIndex <= 4 && isLeafDisguisedAsZone(c, idxMeta)) return false;
      if (easyOnly) {
        if (rungIndex <= 1 && !S_TIER_WARMUP_SLUGS.has(c.slug)) return false;
        return ICONIC_EASY_SLUGS.has(c.slug);
      }
      return (c.evTier || 2) <= 2 && getFindability(c) >= 0.4;
    })
    .map((entry) => ({ entry, d: zoneDifficulty(entry, 'L0', idxMeta) }));

  const strictWindow = base.filter((x) => x.d >= spec.dMin - 0.04 && x.d <= spec.dMax + 0.02);
  const pickedPool = strictWindow.length >= 3 ? strictWindow : relaxMode === 'strict' && rungIndex <= 1 ? strictWindow : base;
  return weightedShuffleBy(pickedPool, ({ entry, d }) => {
    const roiW = Math.pow(Math.max(500, entry.evKnapsack || 1500) / 5000, 0.35);
    return (gaussianFit(d, spec.dTarget, spec.sigma) + 0.02) * (getFindability(entry) ** 1.1) * roiW;
  });
}

async function buildZoneToRegionQuestion({ countries, placeIndex = null, rungIndex = 0, usedKeys, recentKeys, recentSlugs, fetchQuiz, allowRecent = false, relaxMode = 'strict', easyOnly = false }) {
  const idxMeta = getMillionaireIndex(countries, placeIndex);
  for (const { entry, d } of selectZoneCandidates(countries, idxMeta, rungIndex, recentSlugs, relaxMode, easyOnly)) {
    const quiz = await fetchQuiz(entry);
    const lens = entry.availablePrefixLens || [1];
    const groups = buildGroups(quiz.features, lens[0]).filter(
      (g) => g.features.length > 0 && quiz.groupNames?.[g.prefix]
    );
    if (groups.length < 4) continue;
    const picked = pickRandom(
      groups.filter((g) => isFreshKey(`zr:${entry.slug}:${g.prefix}`, { usedKeys, recentKeys, allowRecent }))
    );
    if (!picked) continue;
    const answerName = quiz.groupNames[picked.prefix];
    const wrongNames = shuffleList(groups.filter((g) => g.prefix !== picked.prefix)).map(
      (g) => quiz.groupNames[g.prefix]
    );
    const anchors = new Map();
    for (const g of groups) {
      const nm = quiz.groupNames[g.prefix];
      const a = medoidAnchor(g.features);
      if (nm && a && !anchors.has(nm)) anchors.set(nm, a);
    }
    const choices = finalizeChoices(answerName, wrongNames, anchors);
    if (!choices) continue;
    return {
      questionKey: `zr:${entry.slug}:${picked.prefix}`,
      kind: 'zone-to-region',
      badge: `${entry.shortName || entry.country} · Zone`,
      prompt: `In ${entry.shortName || entry.country} (${entry.callingCode}), where are "${picked.label}" area codes?`,
      slug: entry.slug,
      flag: entry.flag || '',
      countryName: entry.shortName || entry.country,
      callingCode: entry.callingCode || '',
      isZones: true,
      prefixLen: lens[0],
      highlightKey: null,
      highlightPrefix: null,
      revealHighlightKey: null,
      revealHighlightPrefix: picked.prefix,
      choices,
      difficulty: d,
      hintText: `${picked.label} covers ${picked.features.length} area code${picked.features.length > 1 ? 's' : ''} in ${entry.shortName || entry.country}.`,
      revealText: `${picked.label} in ${entry.shortName || entry.country} is ${answerName}.`,
    };
  }
  return null;
}

async function buildMapZoneQuestion({ countries, placeIndex = null, rungIndex = 0, usedKeys, recentKeys, recentSlugs, fetchQuiz, allowRecent = false, relaxMode = 'strict', easyOnly = false }) {
  const idxMeta = getMillionaireIndex(countries, placeIndex);
  for (const { entry, d } of selectZoneCandidates(countries, idxMeta, rungIndex, recentSlugs, relaxMode, easyOnly)) {
    const quiz = await fetchQuiz(entry);
    const lens = entry.availablePrefixLens || [1];
    const groups = buildGroups(quiz.features, lens[0]);
    const extraDecoys = EXTRA_MACRO_ZONE_DECOYS[entry.slug] || [];
    if (groups.length + extraDecoys.length < 4 || groups.length < 3) continue;
    const target = pickRandom(
      groups.filter((g) => isFreshKey(`mz:${entry.slug}:${g.prefix}`, { usedKeys, recentKeys, allowRecent }))
    );
    if (!target) continue;
    const wrong = [
      ...shuffleList(groups.filter((g) => g.prefix !== target.prefix)).map((g) => g.label),
      ...shuffleList(extraDecoys),
    ];
    const choices = finalizeChoices(target.label, wrong);
    if (!choices) continue;
    const gName = quiz.groupNames?.[target.prefix] || '';
    return {
      questionKey: `mz:${entry.slug}:${target.prefix}`,
      kind: 'map-to-code',
      badge: `${entry.shortName || entry.country} · Zone`,
      prompt: `Which phone-code zone is highlighted in amber in ${entry.shortName || entry.country}?`,
      slug: entry.slug,
      flag: entry.flag || '',
      countryName: entry.shortName || entry.country,
      callingCode: entry.callingCode || '',
      isZones: true,
      prefixLen: lens[0],
      highlightKey: null,
      highlightPrefix: target.prefix,
      revealHighlightKey: null,
      revealHighlightPrefix: target.prefix,
      choices,
      difficulty: d,
      hintText: gName
        ? `Pro hint: this highlighted zone covers ${gName}.`
        : `Think about the numeric sweep across ${entry.shortName || entry.country}!`,
      revealText: gName ? `${target.label} — ${gName}.` : `Zone ${target.label}.`,
    };
  }
  return null;
}

/**
 * 2-digit sub-zone (L1) questions scored by unified `zoneDifficulty` so:
 * - 18-zone Russia L1 (`d ≈ 0.34`) lands on Q7–Q9 (Medium)
 * - 71-zone Italy L1 (`d ≈ 0.55`) & 59-zone Mexico L1 (`d ≈ 0.56`) land on Q10–Q12
 *   right alongside 81-code 3-digit Russia (`med d ≈ 0.53`).
 */
async function buildSubzoneQuestion({
  countries,
  placeIndex = null,
  usedKeys,
  recentKeys,
  recentSlugs,
  fetchQuiz,
  rungIndex = 9,
  preferMap = false,
  allowRecent = false,
  relaxMode = 'strict',
}) {
  const idxMeta = getMillionaireIndex(countries, placeIndex);
  const spec = getRungSpec(rungIndex);
  const basePool = countries
    .filter((c) => {
      if (c.noZoneView || c.noNumericPattern) return false;
      if (!isAllowedSlug(c.slug, recentSlugs, relaxMode)) return false;
      const numLens = (c.availablePrefixLens || []).filter((x) => typeof x === 'number');
      if (numLens.length < 2) return false;
      if (c.slug === 'id') return rungIndex === 11; // 2-digit Indo only Q12, rare
      if ((c.evTier || 2) >= 3 || getFindability(c) < 0.35 || c.slug === 'lt') return rungIndex >= 11;
      return true;
    })
    .map((entry) => ({ entry, d: zoneDifficulty(entry, 'L1', idxMeta) }));

  const minFloor = rungIndex >= 9 ? Math.max(0.44, spec.dMin - 0.04) : spec.dMin - 0.04;
  const maxCeil = spec.dMax + 0.03;
  const inWindow = basePool.filter((x) => x.d >= minFloor && x.d <= maxCeil);
  const pool = inWindow.length ? inWindow : relaxMode === 'full' ? basePool.filter((x) => rungIndex < 9 || x.d >= 0.44) : [];

  const ordered = weightedShuffleBy(pool, ({ entry, d }) => (gaussianFit(d, spec.dTarget, spec.sigma) + 0.02) * (getFindability(entry) ** 1.4));
  for (const { entry, d } of ordered) {
    const quiz = await fetchQuiz(entry);
    const numLens = (entry.availablePrefixLens || []).filter((x) => typeof x === 'number');
    const l0Len = numLens[0];
    const l1Len = numLens[1];
    const allL1 = buildGroups(quiz.features, l1Len).filter(
      (g) => g.features.length >= 2 && quiz.groupNames?.[g.prefix]
    );
    const minL1 = rungIndex >= 11 ? 35 : 5;
    if (allL1.length < minL1) continue;

    const keyPrefix = preferMap ? 'szm' : 'szr';
    const fresh = allL1.filter((g) =>
      isFreshKey(`${keyPrefix}:${entry.slug}:${g.prefix}`, { usedKeys, recentKeys, allowRecent })
    );
    const target = pickRandom(fresh);
    if (!target) continue;

    const targetL0 = target.prefix.slice(0, l0Len);
    const sameL0 = allL1.filter((g) => g.prefix !== target.prefix && g.prefix.slice(0, l0Len) === targetL0);
    const otherL1 = allL1.filter((g) => g.prefix !== target.prefix && g.prefix.slice(0, l0Len) !== targetL0);
    const targetAnchor = medoidAnchor(target.features);
    const nearOthers = targetAnchor
      ? [...otherL1].sort((a, b) => {
          const aa = medoidAnchor(a.features) || [0, 0];
          const bb = medoidAnchor(b.features) || [0, 0];
          return haversineKm(aa, targetAnchor) - haversineKm(bb, targetAnchor);
        })
      : shuffleList(otherL1);
    const decoyGroups = [...shuffleList(sameL0), ...nearOthers.slice(0, 6)];
    const gName = quiz.groupNames[target.prefix];

    if (preferMap) {
      const choices = finalizeChoices(
        target.label,
        decoyGroups.map((g) => g.label)
      );
      if (!choices) continue;
      return {
        questionKey: `szm:${entry.slug}:${target.prefix}`,
        kind: 'map-to-code',
        badge: `${entry.shortName || entry.country} · 2-Digit Zone`,
        prompt: `Which 2-digit phone-code zone is highlighted in amber in ${entry.shortName || entry.country}?`,
        slug: entry.slug,
        flag: entry.flag || '',
        countryName: entry.shortName || entry.country,
        callingCode: entry.callingCode || '',
        isZones: true,
        prefixLen: l1Len,
        highlightKey: null,
        highlightPrefix: target.prefix,
        revealHighlightKey: null,
        revealHighlightPrefix: target.prefix,
        choices,
        difficulty: d,
        hintText: `Pro hint: this 2-digit sub-zone covers ${gName}.`,
        revealText: `${target.label} — ${gName}.`,
      };
    }

    const anchors = new Map();
    for (const g of [target, ...decoyGroups]) {
      const nm = quiz.groupNames[g.prefix];
      const a = medoidAnchor(g.features);
      if (nm && a && !anchors.has(nm)) anchors.set(nm, a);
    }
    const choices = finalizeChoices(
      gName,
      decoyGroups.map((g) => quiz.groupNames[g.prefix]),
      anchors
    );
    if (!choices) continue;
    return {
      questionKey: `szr:${entry.slug}:${target.prefix}`,
      kind: 'zone-to-region',
      badge: `${entry.shortName || entry.country} · 2-Digit Zone`,
      prompt: `In ${entry.shortName || entry.country} (${entry.callingCode}), where are "${target.label}" area codes?`,
      slug: entry.slug,
      flag: entry.flag || '',
      countryName: entry.shortName || entry.country,
      callingCode: entry.callingCode || '',
      isZones: true,
      prefixLen: l1Len,
      highlightKey: null,
      highlightPrefix: null,
      revealHighlightKey: null,
      revealHighlightPrefix: target.prefix,
      choices,
      difficulty: d,
      hintText: `Pro hint: ${target.label} sits inside macro-zone ${targetL0}x (${target.features.length} codes).`,
      revealText: `${target.label} in ${entry.shortName || entry.country} covers ${gName}.`,
    };
  }
  return null;
}

function isBossCandidateCode(entry, codeStr, evGrade, evRank, rungIndex) {
  if (!entry || (entry.featureCount || 0) < 200) return false;
  if (entry.slug === 'id' && rungIndex < 14) return false; // 3-digit Indo is Q15 ($1M) ONLY
  const eff = effectiveCodeDigits(codeStr);
  if (eff.length < 3) return false;
  if (evGrade === 'S' || evGrade === 'A') return false;
  if ((evRank || 1) / Math.max(1, entry.featureCount || 1) < 0.3) return false;
  if (
    entry.slug === 'us' &&
    (US_SINGLE_STATE_CODES.has(eff) ||
      US_TERRITORY_CODES.has(eff) ||
      US_ICONIC_METRO_CODES.has(eff) ||
      US_GIANT_RURAL_CODES.has(eff))
  ) {
    return false;
  }
  return true;
}

async function buildDynamicStreetSignQuestion({ countries, placeIndex = null, rungIndex = 9, usedKeys, recentKeys, recentSlugs, fetchQuiz, tier = 'medium', allowRecent = false, relaxMode = 'strict' }) {
  const idxMeta = getMillionaireIndex(countries, placeIndex);
  const bySlug = idxMeta.bySlug;
  const spec = getRungSpec(rungIndex);
  const surface = pickRandom(SIGN_SURFACES);

  const buildFeatureAnchors = (feats) => {
    const m = new Map();
    for (const f of feats) {
      const nm = cleanCityLabel(f.placeName);
      if (nm && Array.isArray(f.label) && !m.has(nm)) m.set(nm, [f.label[0], f.label[1]]);
    }
    return m;
  };

  // Bait mode (Q1–Q5): S-tier warmups on Q1–Q2, high-findability Tier 1–2 on Q3–Q5
  if (tier === 'easy') {
    const eligibleProfiles = DYNAMIC_SIGN_COUNTRIES.filter((p) => {
      if (!isAllowedSlug(p.slug, recentSlugs, relaxMode)) return false;
      const entry = bySlug.get(p.slug);
      if (!entry) return false;
      if (rungIndex <= 1) return S_TIER_WARMUP_SLUGS.has(p.slug);
      return (entry.evTier || 2) <= 2 && getFindability(entry) >= 0.55;
    });
    const profiles = weightedShuffleBy(eligibleProfiles, (p) => {
      const entry = bySlug.get(p.slug);
      const d = clamp01(0.06 + 0.5 * countryStudyPenalty(entry), 0.05, 0.25);
      return (gaussianFit(d, spec.dTarget, spec.sigma) + 0.04) * getFindability(entry);
    });
    for (const prof of profiles) {
      const entry = bySlug.get(prof.slug);
      if (!entry) continue;
      const qKey = `sign:${prof.slug}:bait:${tier}`;
      if (!isFreshKey(qKey, { usedKeys, recentKeys, allowRecent })) continue;
      const quiz = await fetchQuiz(entry);
      const nameCounts = new Map();
      for (const f of quiz.features) {
        const n = cleanCityLabel(f.placeName).toLowerCase();
        if (n) nameCounts.set(n, (nameCounts.get(n) || 0) + 1);
      }
      const uniqueFeats = quiz.features.filter((f) => {
        const n = cleanCityLabel(f.placeName).toLowerCase();
        return n && nameCounts.get(n) === 1 && firstCodeDigits(f).length >= 1;
      });
      if (uniqueFeats.length < 4) continue;
      const decoyFeats = shuffleList(uniqueFeats).slice(0, 8);
      const choices = finalizeChoices(
        MOBILE_BAIT_CHOICE,
        decoyFeats.map((f) => cleanCityLabel(f.placeName)),
        buildFeatureAnchors(decoyFeats)
      );
      if (!choices) continue;
      const numberText = prof.baitNumber();
      return {
        questionKey: qKey,
        kind: 'mobile-bait',
        badge: `${entry.shortName || entry.country} · Street Sign`,
        prompt: `You spot "${numberText}" on ${surface} in ${entry.shortName || entry.country}. Where does it place you?`,
        slug: entry.slug,
        flag: entry.flag || '',
        countryName: entry.shortName || entry.country,
        callingCode: entry.callingCode || '',
        isZones: false,
        prefixLen: null,
        highlightKey: null,
        highlightPrefix: null,
        revealHighlightKey: null,
        revealHighlightPrefix: null,
        revealCode: null,
        choices,
        difficulty: clamp01(0.06 + 0.5 * countryStudyPenalty(entry), 0.05, 0.25),
        hintText: prof.baitHint,
        revealText: prof.baitExplain,
      };
    }
    return buildMobileBaitQuestion({ countries, rungIndex, usedKeys, recentKeys, recentSlugs, allowRecent, relaxMode, baitOnly: true });
  }

  // Candidate-first landline pooling across ALL eligible DYNAMIC_SIGN_COUNTRIES
  const poolSource = idxMeta.uniqueNamedSignCodes.length
    ? idxMeta.uniqueNamedSignCodes
    : [];
  const baseEligible = poolSource.filter((c) => {
    if (!isAllowedSlug(c.s, recentSlugs, relaxMode)) return false;
    const entry = bySlug.get(c.s);
    if (!entry) return false;
    if (tier === 'boss') {
      return isBossCandidateCode(entry, c.c, c.evG, c.er, rungIndex);
    }
    if (tier === 'hard') {
      if (HARD_NON_PATTERN_SLUGS.has(c.s) && rungIndex < 9) return false;
      if (rungIndex >= 10 && (entry.featureCount || 0) <= 25 && (entry.evTier || 2) <= 2) return false;
      if (rungIndex >= 10 && (idxMeta.maxCodeDiffBySlug.get(c.s) ?? 0) < 0.46) return false;
      if (!isAllowedHardLeafCode(entry, c.c, c.er, rungIndex)) return false;
      return isHardCountryOrDeepCode(entry, c.c);
    }
    // Medium (Q6–Q9): never hard/deep, never C-grade, never Tier 3
    if ((entry.evTier || 2) >= 3) return false;
    if (HARD_NON_PATTERN_SLUGS.has(c.s)) return false;
    if (isHardCountryOrDeepCode(entry, c.c)) return false;
    if (c.evG === 'C') return false;
    return true;
  });

  const inWindow = baseEligible.filter((c) => {
    const d = idxMeta.codeDiffByKey.get(`${c.s}:${c.k}`) ?? codeDifficulty(c, bySlug.get(c.s));
    return d >= spec.dMin && d <= spec.dMax;
  });
  const widerWindow =
    inWindow.length >= 12
      ? inWindow
      : baseEligible.filter((c) => {
          const d = idxMeta.codeDiffByKey.get(`${c.s}:${c.k}`) ?? codeDifficulty(c, bySlug.get(c.s));
          return d >= spec.dMin - 0.08 && d <= spec.dMax + 0.08;
        });
  const candidatePool =
    inWindow.length >= 12 ? inWindow : widerWindow.length >= 8 ? widerWindow : baseEligible;

  const weightedCandidates = weightedShuffleBy(candidatePool, (c) => {
    const entry = bySlug.get(c.s);
    const d = idxMeta.codeDiffByKey.get(`${c.s}:${c.k}`) ?? codeDifficulty(c, entry);
    const findW = getFindability(entry) ** 1.35;
    return (gaussianFit(d, spec.dTarget, spec.sigma) + 0.015) * findW;
  });

  for (const picked of weightedCandidates.slice(0, 32)) {
    const qKey = `sign:${picked.s}:land:${picked.c}:${tier}`;
    if (!isFreshKey(qKey, { usedKeys, recentKeys, allowRecent })) continue;
    const prof = SIGN_PROFILE_BY_SLUG.get(picked.s);
    const entry = bySlug.get(picked.s);
    if (!prof || !entry) continue;
    const quiz = await fetchQuiz(entry);
    const nameCounts = new Map();
    for (const f of quiz.features) {
      const n = cleanCityLabel(f.placeName).toLowerCase();
      if (n) nameCounts.set(n, (nameCounts.get(n) || 0) + 1);
    }
    const targetFeat = quiz.features.find((f) => f.key === picked.k);
    if (!targetFeat) continue;
    const targetNorm = cleanCityLabel(targetFeat.placeName).toLowerCase();
    if (!targetNorm || nameCounts.get(targetNorm) !== 1 || firstCodeDigits(targetFeat).length < 1) continue;

    const others = quiz.features.filter((f) => {
      if (f.key === targetFeat.key) return false;
      const n = cleanCityLabel(f.placeName).toLowerCase();
      return n && nameCounts.get(n) === 1 && firstCodeDigits(f).length >= 1;
    });
    if (others.length < 3) continue;

    const lens = entry.availablePrefixLens || [entry.defaultPrefixLen || 1];
    const lens0 = lens[0] ?? 1;
    const targetP1 = picked.p1 || getFeatureL0Prefix(targetFeat, lens0);
    const targetP2 = picked.p2 || '';
    const decoyOrder = selectProgressiveDecoys(others, targetFeat, {
      lens0,
      targetP1,
      targetP2,
      decoyMode: spec.decoyMode,
      isBoss: tier === 'boss',
    });
    const targetName = cleanCityLabel(targetFeat.placeName);
    // Only include the mobile/toll-free choice as a decoy on ~30% of medium street signs
    const includeMobileDecoy = tier === 'medium' && Math.random() < 0.3;
    const decoyLabels = includeMobileDecoy
      ? [MOBILE_BAIT_CHOICE, ...decoyOrder.map((f) => cleanCityLabel(f.placeName))]
      : decoyOrder.map((f) => cleanCityLabel(f.placeName));
    const choices = finalizeChoices(
      targetName,
      decoyLabels,
      buildFeatureAnchors([targetFeat, ...decoyOrder])
    );
    if (!choices) continue;
    const d = idxMeta.codeDiffByKey.get(`${picked.s}:${picked.k}`) ?? codeDifficulty(picked, entry);
    const numberText = prof.formatLandline(targetFeat);
    return {
      questionKey: qKey,
      kind: 'mobile-bait',
      badge: `${tier === 'boss' ? 'BOSS · ' : ''}${entry.shortName || entry.country} · Street Sign`,
      prompt: `You spot "${numberText}" on ${surface} in ${entry.shortName || entry.country}. Where does it place you?`,
      slug: entry.slug,
      flag: entry.flag || '',
      countryName: entry.shortName || entry.country,
      callingCode: entry.callingCode || '',
      isZones: false,
      prefixLen: null,
      highlightKey: null,
      highlightPrefix: null,
      revealHighlightKey: targetFeat.key,
      revealHighlightPrefix: null,
      revealCode: targetFeat.code,
      choices,
      difficulty: d,
      hintText: prof.landlineHint(targetFeat),
      revealText: `${targetFeat.code} is a genuine ${targetName} landline!`,
    };
  }
  return null;
}

async function buildMobileBaitQuestion({ countries, rungIndex = 0, usedKeys, recentKeys, recentSlugs, allowRecent = false, relaxMode = 'strict', baitOnly = false }) {
  const bySlug = new Map(countries.map((c) => [c.slug, c]));
  const spec = getRungSpec(rungIndex);
  const pool = shuffleList(
    MOBILE_BAIT_POOL.filter((b) => {
      if (baitOnly && !b.isBait) return false;
      if (!isFreshKey(`bait:${b.id}`, { usedKeys, recentKeys, allowRecent })) return false;
      if (!isAllowedSlug(b.slug, recentSlugs, relaxMode)) return false;
      const entry = bySlug.get(b.slug);
      if (!entry) return false;
      if (rungIndex <= 1 && relaxMode !== 'full') return S_TIER_WARMUP_SLUGS.has(b.slug);
      if (rungIndex <= 4 && relaxMode !== 'full') return (entry.evTier || 2) <= 2 && getFindability(entry) >= 0.55;
      return true;
    })
  );
  for (const item of pool) {
    const entry = bySlug.get(item.slug);
    if (!entry) continue;
    const choices = finalizeChoices(item.correctLabel, item.decoys);
    if (!choices) continue;
    return {
      questionKey: `bait:${item.id}`,
      kind: 'mobile-bait',
      badge: `${entry.shortName || entry.country} · Street Sign Check`,
      prompt: `You spot "${item.numberText}" on a van in ${entry.shortName || entry.country}. Where does this number place you?`,
      slug: entry.slug,
      flag: entry.flag || '',
      countryName: entry.shortName || entry.country,
      callingCode: entry.callingCode || '',
      isZones: false,
      prefixLen: null,
      highlightKey: null,
      highlightPrefix: null,
      revealHighlightKey: null,
      revealHighlightPrefix: null,
      revealCode: item.code || null,
      choices,
      difficulty: clamp01(spec.dTarget, 0.04, 0.30),
      hintText: item.hint,
      revealText: item.explain,
    };
  }
  return null;
}

function getFeatureL0Prefix(feat, lens0) {
  if (typeof lens0 === 'number') {
    return String(feat.codeDigits || feat.code || '').slice(0, lens0);
  }
  return feat.customGroup || feat.prefix || '';
}

/**
 * Unified human study-queue difficulty: 0 (universal landmark / tiny S-tier set) .. 1 (deep needle in a 200+ code haystack).
 * Uses log set cardinality, absolute study depth, country ROI penalty, geographic footprint relief,
 * and landmark/metro recognition so e.g. ZA (36 codes) sits below PL/DE/ES and RU (81 codes) sits below IT (231 codes).
 */
export function codeDifficulty(item, entry) {
  const n = entry?.featureCount || 1;
  const codeStr = item?.c ?? item?.code ?? '';
  const eff = effectiveCodeDigits(codeStr);
  const effLen = eff.length;
  const er = Math.max(1, item?.er ?? item?.evRank ?? Math.ceil(n * 0.5));
  const km2 = Math.max(20, item?.km2 ?? item?.areaKm2 ?? 2500);

  const setTerm = clamp01((Math.log2(Math.max(2, n)) - 2) / 6.7);
  const absRankTerm = clamp01(Math.log2(1 + er) / 8.2);
  const relRankTerm = clamp01((er - 1) / Math.max(1, n - 1));
  const rawPatPen = entry?.noNumericPattern
    ? 0.11
    : clamp01((65 - (entry?.learnScore ?? 55)) / 250, -0.04, 0.10);
  const patternPen = n <= 40 ? Math.min(0.015, rawPatPen * 0.25) : rawPatPen;
  const areaRelief = -0.042 * clamp01(Math.log10(km2) - 3.0, -0.6, 2.5);
  const studyPen = countryStudyPenalty(entry);
  const digitBonus = effLen >= 4 ? 0.14 : effLen === 3 ? 0.09 : effLen === 2 ? 0.02 : 0;

  const isCapitalOrMetro = LANDMARK_METRO_KEYS.has(`${entry?.slug}:${codeStr}`);
  let landmarkAdj = 0;
  if (n >= 150 && effLen <= 2) landmarkAdj = -0.26;
  else if (entry?.slug === 'us' && (US_SINGLE_STATE_CODES.has(eff) || US_ICONIC_METRO_CODES.has(eff))) {
    landmarkAdj = -0.24;
  } else if (isCapitalOrMetro) {
    landmarkAdj = -0.14;
  }

  return clamp01(
    0.30 * setTerm +
      0.24 * absRankTerm +
      0.07 * relRankTerm +
      0.72 * studyPen +
      patternPen +
      digitBonus +
      areaRelief +
      landmarkAdj
  );
}

async function buildPrecisionQuestion({
  countries,
  placeIndex,
  usedKeys,
  recentKeys,
  recentSlugs,
  fetchQuiz,
  tier, // 'easy' | 'medium-early' | 'medium-late' | 'hard' | 'boss'
  rungIndex = 9,
  preferMap,
  allowRecent = false,
  relaxMode = 'strict',
}) {
  const idxMeta = getMillionaireIndex(countries, placeIndex);
  const bySlug = idxMeta.bySlug;
  const spec = getRungSpec(rungIndex);
  const allIndexed = (placeIndex?.codes || []).filter(
    (c) => c.n && c.s && isAllowedSlug(c.s, recentSlugs, relaxMode)
  );
  let codesPool = allIndexed;

  if (tier === 'easy') {
    const baseEasy = allIndexed.filter((c) => {
      const entry = bySlug.get(c.s);
      return ICONIC_EASY_SLUGS.has(c.s) && !isHardCountryOrDeepCode(entry, c.c);
    });
    const isShortOrSmallSet = (c) =>
      effectiveCodeDigits(c.c).length <= 2 || (bySlug.get(c.s)?.featureCount || 99) <= 20;
    const evSA = baseEasy.filter(
      (c) =>
        (c.evG === 'S' || c.evG === 'A') &&
        isShortOrSmallSet(c) &&
        ((c.lr ?? 55) >= 60 || (bySlug.get(c.s)?.featureCount || 99) <= 20)
    );
    const nonC = baseEasy.filter(
      (c) => c.evG !== 'C' && isShortOrSmallSet(c) && ((c.lr ?? 55) >= 55 || (bySlug.get(c.s)?.featureCount || 99) <= 20)
    );
    codesPool = evSA.length >= 12 ? evSA : nonC.length >= 12 ? nonC : baseEasy;
  } else if (tier === 'medium-early') {
    const baseMedEarly = allIndexed.filter((c) => {
      const entry = bySlug.get(c.s);
      return entry && (entry.evTier || 2) <= 2 && !isHardCountryOrDeepCode(entry, c.c);
    });
    const evSA = baseMedEarly.filter((c) => (c.evG === 'S' || c.evG === 'A') && (c.lr ?? 55) >= 50);
    const nonC = baseMedEarly.filter((c) => c.evG !== 'C' && (c.lr ?? 55) >= 50);
    codesPool = evSA.length >= 12 ? evSA : nonC.length >= 12 ? nonC : baseMedEarly;
  } else if (tier === 'medium-late') {
    const baseMedLate = allIndexed.filter((c) => {
      const entry = bySlug.get(c.s);
      return entry && (entry.evTier || 2) <= 2 && !isHardCountryOrDeepCode(entry, c.c);
    });
    const evSA = baseMedLate.filter((c) => c.evG === 'S' || c.evG === 'A');
    const nonC = baseMedLate.filter((c) => c.evG !== 'C');
    codesPool = evSA.length >= 12 ? evSA : nonC.length >= 12 ? nonC : baseMedLate;
  } else if (tier === 'boss') {
    const giantBossPool = allIndexed.filter((c) =>
      isBossCandidateCode(bySlug.get(c.s), c.c, c.evG, c.er, rungIndex)
    );
    const obscureBossPool = allIndexed.filter((c) => {
      const entry = bySlug.get(c.s);
      if (!entry || (entry.featureCount || 0) < 35) return false;
      if (c.s === 'id') return false;
      if (!((entry.evTier || 2) >= 3 || c.s === 'lt' || c.s === 'ie')) return false;
      if (c.evG !== 'C') return false;
      return (c.er || 1) / entry.featureCount >= 0.45;
    });
    if (rungIndex < 14 && obscureBossPool.length >= 10 && Math.random() < 0.12) {
      codesPool = obscureBossPool;
    } else if (giantBossPool.length >= 15) {
      codesPool = giantBossPool;
    } else {
      codesPool = [...giantBossPool, ...obscureBossPool];
      if (codesPool.length < 10) {
        codesPool = allIndexed.filter((c) => (bySlug.get(c.s)?.featureCount || 0) >= 150 && (rungIndex >= 14 || c.s !== 'id'));
      }
    }
  } else {
    const hardPrefer = allIndexed.filter((c) => {
      const entry = bySlug.get(c.s);
      if (!entry) return false;
      if (rungIndex >= 10 && (entry.featureCount || 0) <= 25 && (entry.evTier || 2) <= 2) return false;
      if (rungIndex >= 12 && (entry.featureCount || 0) < 35 && (entry.evTier || 2) <= 2) return false;
      if (rungIndex >= 10 && (idxMeta.maxCodeDiffBySlug.get(c.s) ?? 0) < 0.46) return false;
      if (!isAllowedHardLeafCode(entry, c.c, c.er, rungIndex)) return false;
      return isHardCountryOrDeepCode(entry, c.c) || entry.featureCount >= 30;
    });
    const sabOnly = hardPrefer.filter((c) => c.evG === 'S' || c.evG === 'A' || c.evG === 'B');
    const hardBase = rungIndex <= 10 && sabOnly.length >= 20 ? sabOnly : hardPrefer;
    const deepOnly = hardBase.filter((c) => isHardCountryOrDeepCode(bySlug.get(c.s), c.c));
    codesPool = deepOnly.length >= 20 && Math.random() < 0.75 ? deepOnly : hardBase;
  }

  // Apply unified RUNG_SCHEDULE window filtering across ALL rungs (Q4–Q15),
  // widening gracefully only if fewer than 12 candidates match.
  const diffOf = (c) => idxMeta.codeDiffByKey.get(`${c.s}:${c.k}`) ?? codeDifficulty(c, bySlug.get(c.s));
  const inWindow = codesPool.filter((c) => {
    const d = diffOf(c);
    return d >= spec.dMin && d <= spec.dMax;
  });
  const widerWindow =
    inWindow.length >= 12
      ? inWindow
      : codesPool.filter((c) => {
          const d = diffOf(c);
          return d >= spec.dMin - 0.08 && d <= spec.dMax + 0.08;
        });
  const activePool = inWindow.length >= 12 ? inWindow : widerWindow.length >= 12 ? widerWindow : codesPool;

  const weightedOrder = weightedShuffleBy(activePool, (c) => {
    const d = diffOf(c);
    const findW = getFindability(bySlug.get(c.s)) ** (tier === 'hard' || tier === 'boss' ? 1.35 : 0.9);
    const evBoost = tier === 'hard' || tier === 'boss' ? 1 : Math.max(0.5, (c.ev ?? 50) / 60);
    return (gaussianFit(d, spec.dTarget, spec.sigma) + 0.015) * findW * evBoost;
  });

  const keyPrefix = tier === 'boss' ? 'boss' : 'prec';
  for (const picked of weightedOrder.slice(0, 30)) {
    const qKey = `${keyPrefix}:${preferMap ? 'm' : 'p'}:${picked.s}:${picked.c}`;
    if (!isFreshKey(qKey, { usedKeys, recentKeys, allowRecent })) continue;
    const entry = bySlug.get(picked.s);
    if (!entry) continue;
    const quiz = await fetchQuiz(entry);
    const feat = quiz.features.find((f) => f.key === picked.k);
    if (!feat || !feat.placeName) continue;
    if (!preferMap) {
      const targetNorm = feat.placeName.trim().toLowerCase();
      const dupCount = quiz.features.filter(
        (f) => (f.placeName || '').trim().toLowerCase() === targetNorm
      ).length;
      if (dupCount > 1) continue;
    }

    const lens = entry.availablePrefixLens || [entry.defaultPrefixLen || 1];
    const lens0 = lens[0] ?? 1;
    const targetP1 = picked.p1 || getFeatureL0Prefix(feat, lens0);
    const targetP2 = picked.p2 || '';
    const allWithNames = quiz.features.filter((f) => f.key !== feat.key && f.placeName);
    const decoyFeats = selectProgressiveDecoys(allWithNames, feat, {
      lens0,
      targetP1,
      targetP2,
      decoyMode: spec.decoyMode,
      isBoss: tier === 'boss',
    });

    const groupKey = picked.p2 || picked.p1 || '';
    const gName = quiz.groupNames?.[groupKey] || quiz.groupNames?.[picked.p1] || '';
    const evGradeVal = picked.evG ?? feat.evGrade ?? null;
    const evRankVal = picked.er ?? feat.evRank ?? null;
    const evSuffix = evGradeVal
      ? ` · Grade ${evGradeVal}${evRankVal ? ` (#${evRankVal} in ${entry.shortName || entry.country})` : ''}`
      : '';
    const bossTag = tier === 'boss' ? 'BOSS · ' : '';
    const dVal = diffOf(picked);

    if (preferMap) {
      const wrongCodes = decoyFeats.map((f) => f.code);
      const choices = finalizeChoices(feat.code, wrongCodes);
      if (!choices) continue;
      return {
        questionKey: qKey,
        kind: 'map-to-code',
        badge: `${bossTag}${entry.shortName || entry.country} · Map`,
        prompt: `Which ${entry.shortName || entry.country} area code is highlighted in amber?`,
        slug: entry.slug,
        flag: entry.flag || '',
        countryName: entry.shortName || entry.country,
        callingCode: entry.callingCode || '',
        isZones: false,
        prefixLen: lens[lens.length - 1] ?? 1,
        highlightKey: feat.key,
        highlightPrefix: null,
        revealHighlightKey: feat.key,
        revealHighlightPrefix: null,
        choices,
        difficulty: dVal,
        hintText: gName
          ? `Pro hint: ${feat.placeName} sits inside ${gName}.`
          : `Pro hint: look at ${feat.placeName} in ${entry.shortName || entry.country}.`,
        revealText: `${feat.code} — ${feat.placeName}!${evSuffix}`,
      };
    }

    const wrongPlaces = decoyFeats.map((f) => f.placeName);
    const placeAnchors = new Map();
    for (const f of [feat, ...decoyFeats]) {
      if (f.placeName && Array.isArray(f.label) && !placeAnchors.has(f.placeName)) {
        placeAnchors.set(f.placeName, [f.label[0], f.label[1]]);
      }
    }
    const choices = finalizeChoices(feat.placeName, wrongPlaces, placeAnchors);
    if (!choices) continue;
    return {
      questionKey: qKey,
      kind: 'code-to-place',
      badge: `${bossTag}${entry.shortName || entry.country} (${entry.callingCode || ''})`,
      prompt: `In ${entry.shortName || entry.country}, which city or region has area code ${feat.code}?`,
      slug: entry.slug,
      flag: entry.flag || '',
      countryName: entry.shortName || entry.country,
      callingCode: entry.callingCode || '',
      isZones: false,
      prefixLen: lens[lens.length - 1] ?? 1,
      highlightKey: null,
      highlightPrefix: null,
      revealHighlightKey: feat.key,
      revealHighlightPrefix: null,
      choices,
      difficulty: dVal,
      hintText: gName
        ? `Pro hint: ${feat.code} belongs to zone ${groupKey} (${gName}).`
        : `Pro hint: check zone ${groupKey || feat.prefix} on the map!`,
      revealText: `${feat.code} in ${entry.shortName || entry.country} is ${feat.placeName}!${evSuffix}`,
    };
  }
  return null;
}

/**
 * Generates one non-repeating Millionaire question scaled to rungIndex (0..14).
 */
export async function generateMillionaireQuestion(
  rungIndex,
  { countries, callingCountries = null, placeIndex, usedKeys = new Set(), recentKeys = new Set(), recentSlugs = [], fetchQuiz }
) {
  const ladderMeta = COW_LADDER[Math.min(COW_LADDER.length - 1, Math.max(0, rungIndex))];
  const callingCodeCount = [...usedKeys].filter((k) => k.startsWith('cc:') || k.startsWith('ccr:')).length;
  const mobileBaitCount = [...usedKeys].filter((k) => k.includes(':bait:') || k.startsWith('bait:')).length;
  const streetSignCount = [...usedKeys].filter((k) => k.startsWith('sign:') || k.startsWith('bait:')).length;

  // Progressive 15-rung spectrum: Super Easy -> Easy -> Med -> Hard -> Near-Impossible Boss
  let attempts = [];
  if (rungIndex <= 1) {
    attempts = shuffleList(['capital-code', 'sweep-direction', 'map-zone', 'zone-to-region']);
    if (mobileBaitCount === 0 && Math.random() < 0.1) attempts.unshift('mobile-bait-easy');
    if (callingCodeCount === 0 && Math.random() < 0.12) attempts.unshift('calling-code-easy');
  } else if (rungIndex === 2) {
    attempts = shuffleList(['map-zone', 'zone-to-region', 'capital-code', 'sweep-direction']);
    if (mobileBaitCount === 0 && Math.random() < 0.12) attempts.unshift('mobile-bait-easy');
    if (callingCodeCount === 0 && Math.random() < 0.12) attempts.unshift('calling-code-easy');
  } else if (rungIndex === 3 || rungIndex === 4) {
    attempts = shuffleList(['zone-to-region', 'map-zone', 'place-easy', 'map-easy']);
    if (mobileBaitCount === 0 && Math.random() < 0.12) attempts.unshift('mobile-bait-easy');
    if (callingCodeCount === 0 && Math.random() < 0.12) attempts.unshift('calling-code-easy');
  } else if (rungIndex === 5) {
    attempts = shuffleList(
      streetSignCount < 3 ? ['street-sign-med', 'map-med-early', 'place-med-early'] : ['map-med-early', 'place-med-early']
    );
    if (callingCodeCount === 0 && Math.random() < 0.16) attempts.unshift('calling-code-med');
  } else if (rungIndex === 6) {
    attempts = shuffleList(['map-med-early', 'place-med-early', 'zone-med', 'subzone-map', 'subzone-region']);
    if (callingCodeCount === 0 && Math.random() < 0.16) attempts.unshift('calling-code-med');
  } else if (rungIndex === 7 || rungIndex === 8) {
    attempts = shuffleList(
      streetSignCount < 3
        ? ['map-med-late', 'place-med-late', 'street-sign-med', 'subzone-map', 'subzone-region']
        : ['map-med-late', 'place-med-late', 'subzone-map', 'subzone-region']
    );
    if (callingCodeCount === 0 && Math.random() < 0.16) attempts.unshift('calling-code-med');
  } else if (rungIndex === 9 || rungIndex === 10) {
    attempts = shuffleList(
      streetSignCount < 3
        ? ['subzone-map', 'subzone-region', 'place-hard', 'map-hard', 'street-sign-hard']
        : ['subzone-map', 'subzone-region', 'place-hard', 'map-hard']
    );
    if (callingCodeCount === 0 && Math.random() < 0.1) attempts.unshift('calling-code-hard');
  } else if (rungIndex === 11) {
    attempts = shuffleList(
      streetSignCount < 3
        ? ['subzone-map', 'subzone-region', 'place-hard', 'map-hard', 'street-sign-hard']
        : ['subzone-map', 'subzone-region', 'place-hard', 'map-hard']
    );
  } else if (rungIndex <= 12) {
    attempts = shuffleList(
      streetSignCount < 3 ? ['place-hard', 'map-hard', 'street-sign-hard'] : ['place-hard', 'map-hard']
    );
  } else {
    attempts = shuffleList(
      streetSignCount < 3 ? ['boss-place', 'boss-map', 'boss-street-sign'] : ['boss-place', 'boss-map']
    );
  }

  const passes = [
    { allowRecent: false, relaxMode: 'strict' },
    { allowRecent: true, relaxMode: 'soft' },
    { allowRecent: true, relaxMode: 'full' },
  ];

  for (const pass of passes) {
    for (const mode of attempts) {
      const ctx = {
        countries,
        callingCountries,
        placeIndex,
        usedKeys,
        recentKeys,
        recentSlugs,
        fetchQuiz,
        allowRecent: pass.allowRecent,
        relaxMode: pass.relaxMode,
        rungIndex,
      };
      let q = null;
      if (mode === 'calling-code-easy') {
        q = await buildCallingCodeQuestion({ ...ctx, easyOnly: true });
      } else if (mode === 'calling-code-hard') {
        q = await buildCallingCodeQuestion({ ...ctx, easyOnly: false, obscureOnly: true });
      } else if (mode === 'calling-code-med') {
        q = await buildCallingCodeQuestion({ ...ctx, easyOnly: false });
      } else if (mode === 'capital-code') {
        q = await buildCapitalCodeQuestion(ctx);
      } else if (mode === 'sweep-direction') {
        q = await buildSweepDirectionQuestion(ctx);
      } else if (mode === 'zone-to-region') {
        q = await buildZoneToRegionQuestion({ ...ctx, easyOnly: true });
      } else if (mode === 'zone-med') {
        q = await buildZoneToRegionQuestion({ ...ctx, easyOnly: false });
      } else if (mode === 'map-zone') {
        q = await buildMapZoneQuestion({ ...ctx, easyOnly: true });
      } else if (mode === 'subzone-map' || mode === 'subzone-region') {
        q = await buildSubzoneQuestion({ ...ctx, preferMap: mode === 'subzone-map' });
      } else if (mode === 'mobile-bait-easy') {
        q = await buildDynamicStreetSignQuestion({ ...ctx, tier: 'easy' });
      } else if (mode === 'street-sign-med') {
        q = await buildDynamicStreetSignQuestion({ ...ctx, tier: 'medium' });
      } else if (mode === 'street-sign-hard') {
        q = await buildDynamicStreetSignQuestion({ ...ctx, tier: 'hard' });
      } else if (mode === 'boss-street-sign') {
        q = await buildDynamicStreetSignQuestion({ ...ctx, tier: 'boss' });
      } else if (mode === 'place-easy' || mode === 'map-easy') {
        q = await buildPrecisionQuestion({ ...ctx, tier: 'easy', preferMap: mode === 'map-easy' });
      } else if (mode === 'place-med-early' || mode === 'map-med-early') {
        q = await buildPrecisionQuestion({ ...ctx, tier: 'medium-early', preferMap: mode === 'map-med-early' });
      } else if (mode === 'place-med-late' || mode === 'map-med-late') {
        q = await buildPrecisionQuestion({ ...ctx, tier: 'medium-late', preferMap: mode === 'map-med-late' });
      } else if (mode === 'place-hard' || mode === 'map-hard') {
        q = await buildPrecisionQuestion({ ...ctx, tier: 'hard', preferMap: mode === 'map-hard' });
      } else if (mode === 'boss-place' || mode === 'boss-map') {
        q = await buildPrecisionQuestion({ ...ctx, tier: 'boss', preferMap: mode === 'boss-map' });
      }
      if (q) {
        usedKeys.add(q.questionKey);
        return {
          ...q,
          rung: ladderMeta.rung,
          cows: ladderMeta.cows,
          safe: ladderMeta.safe,
          tier: ladderMeta.tier,
        };
      }
    }
  }

  // Ultimate fallback if pools exhausted in repeated play
  const fallback =
    (rungIndex <= 4
      ? await buildMobileBaitQuestion({ countries, rungIndex, usedKeys: new Set(), recentKeys: new Set(), recentSlugs: [], allowRecent: true, relaxMode: 'full', baitOnly: true })
      : null) ||
    (await buildCallingCodeQuestion({ countries, rungIndex, usedKeys: new Set(), recentKeys: new Set(), recentSlugs: [], allowRecent: true, relaxMode: 'full' }));
  return {
    ...fallback,
    rung: ladderMeta.rung,
    cows: ladderMeta.cows,
    safe: ladderMeta.safe,
    tier: ladderMeta.tier,
  };
}

export function generateAudiencePoll(question, { eliminatedIds = new Set(), rungIndex = 0 } = {}) {
  return simulateAudiencePoll(question, {
    eliminatedIds,
    rungIndex,
    getRungProfile(r, twoLeft) {
      if (r <= 4) return { accuracy: 0.90, leadRange: twoLeft ? [70, 88] : [58, 82] };
      if (r <= 9) return { accuracy: 0.74, leadRange: twoLeft ? [58, 74] : [42, 58] };
      if (r <= 12) return { accuracy: 0.58, leadRange: twoLeft ? [52, 64] : [34, 46] };
      return { accuracy: 0.46, leadRange: twoLeft ? [50, 60] : [30, 42] };
    },
  });
}

export function buildPhoneFriendMessage(question, rungOrOpts = 0) {
  const { rungIndex = 0, eliminatedIds = new Set() } =
    typeof rungOrOpts === 'object' && rungOrOpts !== null
      ? rungOrOpts
      : { rungIndex: Number(rungOrOpts) || 0, eliminatedIds: new Set() };

  return simulatePhoneFriend(question, {
    rungIndex,
    eliminatedIds,
    formatChoice(ch) {
      const raw = String(ch.label || '').trim();
      const shortLbl = raw.length > 36 ? `${raw.slice(0, 34).trimEnd()}…` : raw;
      return `${ch.letter} (${shortLbl})`;
    },
    dropText: 'Sorry, connection dropped — trust your gut!',
    getRungProfile(r) {
      if (r <= 4) return { correctChance: 0.90, noClueChance: 0, certRangeCorrect: [85, 95], certRangeWrong: [65, 75] };
      if (r <= 9) return { correctChance: 0.78, noClueChance: 0, certRangeCorrect: [68, 84], certRangeWrong: [55, 68] };
      if (r <= 12) return { correctChance: 0.62, noClueChance: 0.12, certRangeCorrect: [55, 74], certRangeWrong: [50, 64] };
      return { correctChance: 0.48, noClueChance: 0.22, certRangeCorrect: [45, 64], certRangeWrong: [45, 60] };
    },
    buildNoClueLine(active, fmtChoice) {
      return active.length >= 2 && Math.random() < 0.5
        ? `Honestly no clue on this one — total coin flip between ${fmtChoice(active[0])} and ${fmtChoice(active[1])}.`
        : "Sorry, I've got zero clue here — pure blind guess territory!";
    },
    buildAdviceLine({ active, rec, certainty, rungIndex: r, formatChoice: fmtChoice }) {
      const others = active.filter((c) => c.id !== rec.id);
      if (r >= 5 && others.length >= 1 && Math.random() < 0.4) {
        const rival = pickRandom(others);
        return `I'm torn between ${fmtChoice(rec)} and ${fmtChoice(rival)}, leaning ${rec.letter} (${certainty}%).`;
      }
      if (r <= 4) {
        return pickRandom([
          `Easy one — lock ${fmtChoice(rec)} (${certainty}% sure).`,
          `I'd go ${fmtChoice(rec)}, like ${certainty}% certain!`,
          `Classic spot — ${fmtChoice(rec)} (${certainty}% sure).`,
        ]);
      }
      if (r <= 9) {
        return pickRandom([
          `Pretty sure it's ${fmtChoice(rec)} (~${certainty}% certain).`,
          `My read is ${fmtChoice(rec)} — around ${certainty}% sure.`,
          `I'd lean ${fmtChoice(rec)} (${certainty}% sure).`,
        ]);
      }
      return pickRandom([
        `Tough rung! Gun to my head: ${fmtChoice(rec)} (~${certainty}%).`,
        `Not 100%, but my best shout is ${fmtChoice(rec)} (${certainty}%).`,
        `Best hunch I've got is ${fmtChoice(rec)} (~${certainty}% sure).`,
      ]);
    },
  });
}

export function loadHighscores(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  return loadHighscoresFor({
    storageKey: STORAGE_HIGHSCORES_KEY,
    seeded: SEEDED_HIGHSCORES,
    storage,
  });
}

export function saveHighscore(
  run,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
) {
  return saveHighscoreFor({
    storageKey: STORAGE_HIGHSCORES_KEY,
    seeded: SEEDED_HIGHSCORES,
    idPrefix: 'run',
    run,
    storage,
  });
}
