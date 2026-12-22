/**
 * "World Geography & Placenames Millionaire" pure game engine.
 *
 * - Neutral findability (1.0 for every country); country sampling follows blended
 *   competitive GeoGuessr map weights (ACW + AMW + AIW) across all 107 SV countries.
 * - Dual-axis difficulty: General Knowledge -> Specialist (fameScore) x 4-Option Spread.
 * - 10 classic Millionaire question archetypes with physical-geography weighting
 *   (rivers, mountains, lakes, straits, islands, deserts, coasts, homonyms).
 * - MapLibre basemap spoiler protection (`hideBasemapLabels: true`) on spatial questions.
 */

import {
  COW_LADDER,
  shuffleList,
  GEO_STORAGE_HIGHSCORES_KEY,
  GEO_STORAGE_RECENT_KEYS,
  loadRecentKeys,
  recordRecentKey,
  loadHighscoresFor,
  saveHighscoreFor,
  pickRandom,
  haversineKm,
  applySmartFiftyFifty,
  simulateAudiencePoll,
  simulatePhoneFriend,
} from './millionaire-shared.js';

export { GEO_STORAGE_HIGHSCORES_KEY, GEO_STORAGE_RECENT_KEYS };

const MAX_RECENT_KEYS = 240;

export const GEO_SEEDED_HIGHSCORES = [
  {
    id: 'geo-cpu-humboldt',
    name: 'HUMBOLDT',
    cows: 1000000,
    rungReached: 15,
    timeMs: 78500,
    status: 'MILLIONAIRE',
    isCpu: true,
    date: '1986-05-12',
  },
  {
    id: 'geo-cpu-zi8gzag',
    name: 'ZI8GZAG',
    cows: 500000,
    rungReached: 14,
    timeMs: 81200,
    status: 'CASHED OUT',
    isCpu: true,
    date: '1986-06-21',
  },
  {
    id: 'geo-cpu-magellan',
    name: 'MAGELLAN',
    cows: 125000,
    rungReached: 12,
    timeMs: 68900,
    status: 'CASHED OUT',
    isCpu: true,
    date: '1986-08-03',
  },
  {
    id: 'geo-cpu-mercator',
    name: 'MERCATOR',
    cows: 32000,
    rungReached: 11,
    timeMs: 57400,
    status: 'BUSTED',
    isCpu: true,
    date: '1986-09-14',
  },
  {
    id: 'geo-cpu-tourist',
    name: 'TOURIST',
    cows: 4000,
    rungReached: 7,
    timeMs: 49200,
    status: 'CASHED OUT',
    isCpu: true,
    date: '1986-11-08',
  },
];

// Estuarine / tidal-river & major inland-lake waterfront cities excluded from coast-vs-inland to avoid debates
const AMBIGUOUS_COAST_CITIES = new Set([
  'london', 'seville', 'hamburg', 'bordeaux', 'bremen', 'antwerp', 'rotterdam', 'rouen', 'nantes',
  'shanghai', 'kolkata', 'bangkok', 'ho chi minh city', 'buenos aires', 'new orleans', 'houston',
  'portland', 'philadelphia', 'washington', 'guayaquil', 'belem', 'belém', 'porto alegre',
  'st. petersburg', 'cairo', 'dhaka', 'palembang', 'banjarmasin', 'pontianak', 'samarinda',
  'barranquilla', 'montreal', 'montréal', 'quebec', 'québec city', 'bilbao', 'lisbon', 'porto',
  'manaus', 'santarem', 'santarém', 'macapa', 'macapá', 'adelaide', 'brisbane', 'perth',
  'rome', 'pisa', 'athens', 'glasgow', 'bristol', 'liverpool', 'manchester', 'newcastle',
  'newcastle upon tyne', 'guangzhou', 'shenzhen', 'dongguan', 'tianjin', 'launceston',
  'savannah', 'jacksonville', 'basildon', 'langley', 'lamia', 'lamía',
  // Great Lakes / major inland-lake / Caspian waterfront cities (players picture water shorelines!)
  'chicago', 'toronto', 'milwaukee', 'cleveland', 'detroit', 'buffalo', 'hamilton', 'rochester',
  'thunder bay', 'duluth', 'toledo', 'green bay', 'erie', 'kingston', 'windsor',
  'geneva', 'lausanne', 'zurich', 'konstanz', 'irkutsk', 'kampala', 'kisumu', 'entebbe', 'puno', 'baku', 'astrakhan',
]);

// Only universally famous Admin-1 regions are eligible for "Capital of <Region>" on Easy rungs (Q4-Q5);
// regional/state names like Bahia, Jalisco, Maharashtra, Gauteng, or Kanagawa wait until Q6+.
const HOUSEHOLD_ADMIN1 = new Set([
  'california', 'texas', 'florida', 'new york', 'alaska', 'hawaii', 'colorado', 'arizona', 'massachusetts',
  'ontario', 'quebec', 'québec', 'british columbia',
  'bavaria', 'bayern',
  'tuscany', 'toscana', 'sicily', 'sicilia',
  'catalonia', 'catalunya', 'andalusia', 'andalucia', 'andalucía',
  'scotland', 'wales', 'northern ireland',
  'queensland', 'new south wales', 'victoria', 'western australia', 'tasmania',
  'hokkaido',
]);

// Exclude lexical coastline/port giveaways (e.g. "Cape Coast", "Ponta Delgada", "Virginia Beach") from coast-vs-inland
const COAST_WORD_SPOILER_RE = /\b(coast|beach|harbor|harbour|playa|praia|plage|mar|mer|sea|bay|cabo|cape|ponta|puerto|porto|port|island|isla|ilha|key|reef|fjord|firth)\b|(hafen|haven)$/i;

function inCountry(name) {
  const n = String(name || '');
  if (/^(United States|United Kingdom|Netherlands|Philippines|United Arab Emirates|UAE|Faroe Islands)$/i.test(n)) {
    return `the ${n}`;
  }
  return n;
}

function editDistanceLeq2(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 2) return false;
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    let rowMin = dp[0];
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
      if (dp[j] < rowMin) rowMin = dp[j];
    }
    if (rowMin > 2) return false;
  }
  return dp[b.length] <= 2;
}

function formatIslandPhrase(name) {
  return /\bisland\b/i.test(String(name || '')) ? name : `the island of ${name}`;
}

function formatRiverName(name) {
  return /\briver\b/i.test(String(name || '')) ? name : `${name} River`;
}

const PHYSICAL_KINDS = new Set([
  'river-city',
  'mountain-lake-sea',
  'coast-vs-inland',
  'eponymous-twin',
]);

function normStr(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Efraimidis-Spirakis weighted random order without replacement. */
function weightedOrder(items, weightFn) {
  return items
    .map((item) => {
      const w = Math.max(0.0001, Number(weightFn(item)) || 0.0001);
      return { item, key: Math.pow(Math.random(), 1 / w) };
    })
    .sort((a, b) => b.key - a.key)
    .map((x) => x.item);
}

function isFreshKey(key, { usedKeys, recentKeys, allowRecent = false }) {
  if (!key) return false;
  if (usedKeys?.has(key)) return false;
  if (!allowRecent && recentKeys?.has(key)) return false;
  return true;
}

function isFreshEntity(qKey, entityKey, ctx) {
  if (!isFreshKey(qKey, ctx)) return false;
  if (entityKey && !isFreshKey(entityKey, ctx)) return false;
  return true;
}

function isAllowedSlug(slug, recentSlugs = [], relaxMode = 'strict') {
  if (!slug || !recentSlugs.length) return true;
  if (relaxMode !== 'full' && recentSlugs[recentSlugs.length - 1] === slug) return false;
  if (relaxMode === 'strict') {
    let count = 0;
    for (const s of recentSlugs) if (s === slug) count++;
    if (count >= 2) return false;
  }
  return true;
}

function isAllowedKind(kind, recentKinds = [], relaxMode = 'strict') {
  if (!kind || !recentKinds.length) return true;
  if (relaxMode !== 'full' && recentKinds[recentKinds.length - 1] === kind) return false;
  if (relaxMode === 'strict') {
    let count = 0;
    for (const k of recentKinds) if (k === kind) count++;
    const maxPerRun = kind === 'pin-hunt' || kind === 'mystery-spot' ? 3 : 2;
    if (count >= maxPerRun) return false;
  }
  return true;
}

function computeBoundsFromPoints(points, padDeg = 2.0) {
  const valid = points.filter((p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!valid.length) return null;
  // Detect antimeridian-spanning set (lon span > 180)
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const [lon, lat] of valid) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  if (maxLon - minLon > 180) return null; // fall back to world camera
  const spanLon = Math.max(2.5, maxLon - minLon);
  const spanLat = Math.max(2.0, maxLat - minLat);
  const pLon = Math.max(padDeg, spanLon * 0.22);
  const pLat = Math.max(padDeg * 0.8, spanLat * 0.22);
  return [
    [Math.max(-179, minLon - pLon), Math.max(-75, minLat - pLat)],
    [Math.min(179, maxLon + pLon), Math.min(78, maxLat + pLat)],
  ];
}

function bboxToLngLatBounds(bbox, padDeg = 1.5) {
  if (!Array.isArray(bbox) || bbox.length < 4) return null;
  const [w, s, e, n] = bbox;
  if (e - w > 180) return null;
  const maxSpan = Math.max(0.5, e - w, n - s);
  const effPad = Math.min(padDeg, Math.max(0.35, maxSpan * 0.26));
  return [
    [Math.max(-179, w - effPad), Math.max(-75, s - effPad)],
    [Math.min(179, e + effPad), Math.min(78, n + effPad)],
  ];
}

function finalizeChoices(correctLabel, wrongLabels, { anchors = null, meta = null } = {}) {
  const cleanCorrect = String(correctLabel || '').trim();
  if (!cleanCorrect) return null;
  const seen = new Set([normStr(cleanCorrect)]);
  const uniqueWrong = [];
  for (const w of wrongLabels) {
    const clean = String(w || '').trim();
    const norm = normStr(clean);
    if (!clean || !norm || seen.has(norm)) continue;
    seen.add(norm);
    uniqueWrong.push(clean);
    if (uniqueWrong.length === 3) break;
  }
  if (uniqueWrong.length < 3) return null;

  const letters = ['A', 'B', 'C', 'D'];
  return shuffleList([
    { label: cleanCorrect, isCorrect: true },
    ...uniqueWrong.map((label) => ({ label, isCorrect: false })),
  ]).map((c, idx) => ({
    id: letters[idx],
    letter: letters[idx],
    label: c.label,
    isCorrect: c.isCorrect,
    anchor: anchors?.get(c.label) || null,
    meta: meta?.get(c.label) || null,
  }));
}

/** Smooth 15-rung target schedule: prevents mid-run difficulty inversions (e.g. Upington before Patagonia). */
const RUNG_SCHEDULE = [
  // Q1-Q5 (100..1,000 — Safe Haven 1: Pure Household General Knowledge)
  { band: 'warmup', fameMin: 0.86, fameMax: 1.00, targetFame: 0.93, minKm: 900, maxKm: 12000, weightExp: 0.75, sameCountryPreferred: false, cardinalMarginDeg: 3.4 },
  { band: 'warmup', fameMin: 0.82, fameMax: 0.96, targetFame: 0.89, minKm: 750, maxKm: 10000, weightExp: 0.78, sameCountryPreferred: false, cardinalMarginDeg: 3.1 },
  { band: 'easy',   fameMin: 0.76, fameMax: 0.91, targetFame: 0.83, minKm: 550, maxKm: 6500,  weightExp: 0.84, sameCountryPreferred: true,  cardinalMarginDeg: 2.7 },
  { band: 'easy',   fameMin: 0.70, fameMax: 0.86, targetFame: 0.78, minKm: 450, maxKm: 5000,  weightExp: 0.88, sameCountryPreferred: true,  cardinalMarginDeg: 2.4 },
  { band: 'easy',   fameMin: 0.64, fameMax: 0.80, targetFame: 0.72, minKm: 380, maxKm: 3800,  weightExp: 0.92, sameCountryPreferred: true,  cardinalMarginDeg: 2.2 },
  // Q6-Q10 (2,000..32,000 — Safe Haven 2: Informed Geography & Major Regional Cities)
  { band: 'medium-early', fameMin: 0.56, fameMax: 0.73, targetFame: 0.64, minKm: 300, maxKm: 2400, weightExp: 1.0, sameCountryPreferred: true, cardinalMarginDeg: 1.9 },
  { band: 'medium-early', fameMin: 0.49, fameMax: 0.66, targetFame: 0.57, minKm: 250, maxKm: 1900, weightExp: 1.0, sameCountryPreferred: true, cardinalMarginDeg: 1.7 },
  { band: 'medium-early', fameMin: 0.42, fameMax: 0.58, targetFame: 0.50, minKm: 200, maxKm: 1400, weightExp: 1.0, sameCountryPreferred: true, cardinalMarginDeg: 1.5 },
  { band: 'medium-late',  fameMin: 0.35, fameMax: 0.50, targetFame: 0.42, minKm: 150, maxKm: 1000, weightExp: 1.0, sameCountryPreferred: true, cardinalMarginDeg: 1.3 },
  { band: 'medium-late',  fameMin: 0.29, fameMax: 0.43, targetFame: 0.36, minKm: 120, maxKm: 750,  weightExp: 1.0, sameCountryPreferred: true, cardinalMarginDeg: 1.15 },
  // Q11-Q13 (64,000..250,000 — Hard Competitive Map Knowledge)
  { band: 'hard', fameMin: 0.24, fameMax: 0.37, targetFame: 0.30, minKm: 95, maxKm: 540, weightExp: 1.0, sameCountryPreferred: true, cardinalMarginDeg: 1.0 },
  { band: 'hard', fameMin: 0.20, fameMax: 0.33, targetFame: 0.26, minKm: 80, maxKm: 440, weightExp: 1.0, sameCountryPreferred: true, cardinalMarginDeg: 0.95 },
  { band: 'hard', fameMin: 0.16, fameMax: 0.29, targetFame: 0.22, minKm: 70, maxKm: 370, weightExp: 1.0, sameCountryPreferred: true, cardinalMarginDeg: 0.9 },
  // Q14-Q15 (500,000..1,000,000 — Boss Finishers)
  { band: 'boss', fameMin: 0.11, fameMax: 0.24, targetFame: 0.18, minKm: 60, maxKm: 300, weightExp: 1.0, sameCountryPreferred: true, cardinalMarginDeg: 0.85 },
  { band: 'boss', fameMin: 0.08, fameMax: 0.21, targetFame: 0.15, minKm: 58, maxKm: 260, weightExp: 1.0, sameCountryPreferred: true, cardinalMarginDeg: 0.85 },
];

/** Rung configuration: dual-axis fame band + distractor spatial band. */
export function getGeoRungSpec(rungIndex) {
  const clamped = Math.max(0, Math.min(RUNG_SCHEDULE.length - 1, Number(rungIndex) || 0));
  return RUNG_SCHEDULE[clamped];
}

/** Build cached indexes once per geoData object. */
const indexCache = new WeakMap();
function getGeoIndexes(geoData) {
  if (indexCache.has(geoData)) return indexCache.get(geoData);
  const countryBySlug = new Map();
  for (const c of geoData.countries || []) countryBySlug.set(c.s, c);

  const placesBySlug = new Map();
  const placesByCont = new Map();
  const placeByNorm = new Map();
  for (const p of geoData.places || []) {
    if (!placesBySlug.has(p.s)) placesBySlug.set(p.s, []);
    placesBySlug.get(p.s).push(p);
    const cont = p.cont || countryBySlug.get(p.s)?.cont || 'World';
    if (!placesByCont.has(cont)) placesByCont.set(cont, []);
    placesByCont.get(cont).push(p);
    const nk = normStr(p.n);
    if (!placeByNorm.has(nk)) placeByNorm.set(nk, []);
    placeByNorm.get(nk).push(p);
  }

  const physicalByKind = new Map();
  for (const f of geoData.physical || []) {
    if (!physicalByKind.has(f.kind)) physicalByKind.set(f.kind, []);
    physicalByKind.get(f.kind).push(f);
  }

  const idx = { countryBySlug, placesBySlug, placesByCont, placeByNorm, physicalByKind };
  indexCache.set(geoData, idx);
  return idx;
}

/** Approximate bounding-box diagonal in km for scaling compact-country pin separation. */
export function countryDiagonalKm(country) {
  const b = country?.bbox;
  if (!Array.isArray(b) || b.length < 4) return 800;
  if (Math.abs(b[2] - b[0]) > 160) return 4000;
  return Math.max(15, haversineKm([b[0], b[1]], [b[2], b[3]]));
}

/** Minimum pairwise pin separation in km: 58 km for large countries, scaling down to 17 km for compact ones (e.g. Slovenia ~21 km). */
export function countryMinPairwiseKm(country) {
  return Math.max(17, Math.min(58, Math.round(countryDiagonalKm(country) * 0.08)));
}

/**
 * Option-adjusted pin spread multiplier:
 * - Cross-country: absolute km thresholds.
 * - Same-country: blends absolute km with fraction of country diagonal so 130 km
 *   in Belgium/NL/CH isn't penalized as tight, while 320 km in RU/BR/US/CA is.
 */
function computePinSpreadFactor(nearestDecoyKm, diagKm, allSameCountry) {
  const effKm = allSameCountry
    ? 0.55 * nearestDecoyKm + 0.45 * (nearestDecoyKm / Math.max(160, Math.min(3600, diagKm || 800))) * 1100
    : nearestDecoyKm;
  return effKm >= 360 ? 1.0 : effKm >= 200 ? 0.93 : effKm >= 115 ? 0.85 : 0.76;
}

/** Select 3 decoys obeying pairwise minPairwiseKm, matching fame/coast profile when requested, and preferring [minKm, maxKm]. */
function selectSpatialDecoys(
  target,
  pool,
  { minKm, maxKm, minPairwiseKm = 55, preferSameCoast = false, avoidHighFameAbove = null }
) {
  const scored = [];
  for (const p of pool) {
    if (p.id === target.id || normStr(p.n) === normStr(target.n)) continue;
    const d = haversineKm(target.ll, p.ll);
    if (!Number.isFinite(d) || d < minPairwiseKm) continue;
    const inBand = d >= minKm && d <= maxKm;
    const distErr = inBand ? 0 : d < minKm ? (minKm - d) / minKm : (d - maxKm) / Math.max(100, maxKm);
    const fameGap = Math.abs((p.fame ?? 0.5) - (target.fame ?? 0.5));
    let mult = 1.0;
    if (avoidHighFameAbove !== null) {
      if ((p.fame ?? 0.5) > avoidHighFameAbove) mult *= 0.04;
      if (p.fc === 'PPLC' && target.fc !== 'PPLC') mult *= 0.02;
    }
    if (preferSameCoast && typeof target.coast === 'boolean' && typeof p.coast === 'boolean') {
      mult *= p.coast === target.coast ? 2.4 : 0.45;
    }
    const score = mult * Math.exp(-distErr * 2.2) * Math.exp(-fameGap * 1.6) * (0.7 + 0.6 * Math.random());
    scored.push({ p, d, inBand, score });
  }
  scored.sort((a, b) => b.score - a.score);

  const picked = [];
  const tryAdd = (cand) => {
    for (const prev of picked) {
      if (normStr(prev.n) === normStr(cand.n)) return false;
      if (haversineKm(prev.ll, cand.ll) < minPairwiseKm) return false;
    }
    picked.push(cand);
    return true;
  };

  for (const s of scored) {
    if (!s.inBand) continue;
    tryAdd(s.p);
    if (picked.length === 3) break;
  }
  if (picked.length < 3) {
    for (const s of scored) {
      if (s.inBand) continue;
      tryAdd(s.p);
      if (picked.length === 3) break;
    }
  }
  return picked.length === 3 ? picked : null;
}

/** Pick a target city via country-first competitive map weighting (neutral findability = 1.0). */
function pickCountryWeightedCityCandidates(geoData, idx, spec, { recentSlugs, relaxMode, filterPlace = null }) {
  const eligibleCountries = [];
  for (const c of geoData.countries || []) {
    if (!isAllowedSlug(c.s, recentSlugs, relaxMode)) continue;
    const list = (idx.placesBySlug.get(c.s) || []).filter(
      (p) =>
        p.fame >= spec.fameMin &&
        p.fame <= spec.fameMax &&
        (!filterPlace || filterPlace(p, c))
    );
    if (list.length > 0) eligibleCountries.push({ c, list });
  }
  const orderedCountries = weightedOrder(eligibleCountries, ({ c }) => Math.pow(c.w, spec.weightExp));
  const out = [];
  for (const { c, list } of orderedCountries.slice(0, 28)) {
    const orderedPlaces = weightedOrder(list, (p) => {
      const fameFit = Math.exp(-(((p.fame - spec.targetFame) / 0.14) ** 2)) + 0.08;
      const physMult = p.featBoost ? 1.45 : 1.0;
      return fameFit * physMult;
    });
    out.push({ country: c, place: orderedPlaces[0] });
  }
  return out;
}

function cityCluePhrase(p) {
  if (p.rivers?.length) return `on the ${p.rivers[0]} River`;
  if (p.mtn) return `near ${p.mtn}`;
  if (p.lakes?.length) return `beside ${p.lakes[0]}`;
  if (p.a1 && normStr(p.a1) !== normStr(p.n)) return `in ${p.a1}`;
  return p.coast ? 'on the coast' : 'inland';
}

function compassSector(ll, center) {
  const dx = ll[0] - center[0];
  const dy = ll[1] - center[1];
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (angle >= -22.5 && angle < 22.5) return 'East';
  if (angle >= 22.5 && angle < 67.5) return 'Northeast';
  if (angle >= 67.5 && angle < 112.5) return 'North';
  if (angle >= 112.5 && angle < 157.5) return 'Northwest';
  if (angle >= 157.5 || angle < -157.5) return 'West';
  if (angle >= -157.5 && angle < -112.5) return 'Southwest';
  if (angle >= -112.5 && angle < -67.5) return 'South';
  return 'Southeast';
}

// --- 1. PIN HUNT (Map Pins A-D -> Find Named City / Island / Lake) -----------
function buildPinHuntQuestion(ctx) {
  const { geoData, idx, spec, usedKeys, recentKeys, recentSlugs, allowRecent, relaxMode, rungIndex } = ctx;

  // 18% chance to do an Island/Lake Pin Hunt on rungs where physical features fit
  if (Math.random() < 0.18) {
    const subKind = Math.random() < 0.56 ? 'island' : 'lake';
    const minF = rungIndex <= 1 ? 0.90 : spec.fameMin;
    const maxF = rungIndex >= 9 ? spec.fameMax : Math.min(1, spec.fameMax + 0.04);
    const allSub = (idx.physicalByKind.get(subKind) || []).filter((f) => f.ll);
    const pool = allSub.filter((f) => f.fame >= minF && f.fame <= maxF);
    for (const target of shuffleList(pool)) {
      const qKey = `pin-phys:${target.id}`;
      const entityKey = `ent:${target.id}`;
      if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;
      if (target.slug && !isAllowedSlug(target.slug, recentSlugs, relaxMode)) continue;
      const sameCont = allSub.filter((f) => f.id !== target.id && f.cont === target.cont);
      const globalFamous = allSub.filter((f) => f.id !== target.id && f.fame >= 0.72);
      const decoyPool =
        rungIndex <= 2 && globalFamous.length >= 6
          ? globalFamous
          : sameCont.length >= 3
            ? sameCont
            : allSub.filter((f) => f.id !== target.id);
      const decoys = selectSpatialDecoys(
        target,
        decoyPool,
        {
          minKm: rungIndex <= 2 ? Math.max(900, spec.minKm) : Math.max(120, spec.minKm * 0.5),
          maxKm: spec.maxKm,
          minPairwiseKm: rungIndex <= 2 ? 450 : 100,
        }
      );
      if (!decoys) continue;
      const letters = ['A', 'B', 'C', 'D'];
      const items = shuffleList([
        { item: target, isCorrect: true },
        ...decoys.map((d) => ({ item: d, isCorrect: false })),
      ]);
      const choices = items.map((x, i) => ({
        id: letters[i],
        letter: letters[i],
        label: `Pin ${letters[i]}`,
        isCorrect: x.isCorrect,
        anchor: x.item.ll,
        revealName: x.item.n,
      }));
      const nearestDecoyKm = Math.round(Math.min(...decoys.map((d) => haversineKm(target.ll, d.ll))));
      const cEntry = target.slug ? idx.countryBySlug.get(target.slug) : null;
      return {
        questionKey: qKey,
        entityKey,
        kind: 'pin-hunt',
        isPhysical: true,
        isSingleCountry: false,
        badge: `${target.cont} · ${subKind === 'island' ? 'Island' : 'Lake'} Hunt`,
        prompt: `Which pin on the map marks ${subKind === 'island' ? formatIslandPhrase(target.n) : target.n}?`,
        slug: target.slug || null,
        flag: cEntry?.flag || '🗺️',
        countryName: cEntry?.n || target.cont,
        choices,
        fame: target.fame,
        nearestDecoyKm,
        hideBasemapLabels: true,
        revealAnchor: target.ll,
        revealLabel: target.n,
        cameraBounds: computeBoundsFromPoints(choices.map((c) => c.anchor), 3.0),
        customOverlayGeoJson: target.geom
          ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { role: 'reveal-only', kind: subKind }, geometry: target.geom }] }
          : null,
        hintText: `${target.n} is located in ${target.cont}${cEntry ? ` (${cEntry.n})` : ''}.`,
        revealText: `${choices.find((c) => c.isCorrect).letter} is ${target.n}! ${target.fact || ''}`.trim(),
      };
    }
  }

  // City Pin Hunt (Country-weighted with neutral findability = 1.0)
  const candidates = pickCountryWeightedCityCandidates(geoData, idx, spec, { recentSlugs, relaxMode });
  for (const { country, place } of candidates) {
    const qKey = `pin:${place.id}`;
    const entityKey = `ent:${place.id}`;
    if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;

    const countryPlaces = idx.placesBySlug.get(country.s) || [];
    const contPlaces = idx.placesByCont.get(country.cont) || [];
    const diagKm = countryDiagonalKm(country);
    const minPw = countryMinPairwiseKm(country);

    // On Q5-Q15 (1,000 .. 1,000,000), ALL 4 pins MUST sit inside the target country so visible borders never give away 1 lone pin!
    let decoyPool;
    let pairwiseFloor = minPw;
    let effMinKm = Math.min(spec.minKm, Math.max(minPw, Math.round(diagKm * 0.2)));
    if (rungIndex >= 4) {
      if (countryPlaces.length < 4) continue;
      decoyPool = countryPlaces;
    } else if (rungIndex <= 1 && !spec.sameCountryPreferred) {
      decoyPool = contPlaces.length >= 12 ? contPlaces : geoData.places;
      pairwiseFloor = 58;
      effMinKm = spec.minKm;
    } else if (countryPlaces.length >= 4) {
      decoyPool = countryPlaces;
    } else {
      decoyPool = contPlaces.length >= 8 ? contPlaces : geoData.places;
      pairwiseFloor = 58;
      effMinKm = spec.minKm;
    }

    let decoys = selectSpatialDecoys(place, decoyPool, {
      minKm: effMinKm,
      maxKm: spec.maxKm,
      minPairwiseKm: pairwiseFloor,
    });
    // On Easy rungs (Q1-Q4), if a compact country forced tight pins (< 320 km), expand to continental pins!
    if (decoys && rungIndex <= 3) {
      const checkNearest = Math.min(...decoys.map((d) => haversineKm(place.ll, d.ll)));
      if (checkNearest < 320 && contPlaces.length >= 12) {
        const wideDecoys = selectSpatialDecoys(place, contPlaces.filter((p) => p.fame >= 0.55), {
          minKm: Math.max(380, spec.minKm),
          maxKm: spec.maxKm,
          minPairwiseKm: 180,
        });
        if (wideDecoys) decoys = wideDecoys;
      }
    }
    if (!decoys) continue;

    const allSameCountry = decoys.every((d) => d.s === country.s);
    if (rungIndex >= 4 && !allSameCountry) continue;

    const nearestDecoyKm = Math.round(Math.min(...decoys.map((d) => haversineKm(place.ll, d.ll))));
    // Option-adjusted effective fame: country-relative pin spread!
    const spreadFactor = computePinSpreadFactor(nearestDecoyKm, diagKm, allSameCountry);
    const effFame = Math.round(place.fame * spreadFactor * 1000) / 1000;
    if (effFame < spec.fameMin - 0.03 || effFame > spec.fameMax + 0.03) continue;

    const letters = ['A', 'B', 'C', 'D'];
    const items = shuffleList([
      { p: place, isCorrect: true },
      ...decoys.map((d) => ({ p: d, isCorrect: false })),
    ]);
    const choices = items.map((x, i) => ({
      id: letters[i],
      letter: letters[i],
      label: `Pin ${letters[i]}`,
      isCorrect: x.isCorrect,
      anchor: x.p.ll,
      revealName: x.p.n,
      choiceSlug: x.p.s,
    }));
    const correctCh = choices.find((c) => c.isCorrect);
    const camBounds = allSameCountry
      ? bboxToLngLatBounds(country.bbox, 1.4) || computeBoundsFromPoints(choices.map((c) => c.anchor), 2.0)
      : computeBoundsFromPoints(choices.map((c) => c.anchor), 3.0);

    const prompt = allSameCountry
      ? `In ${inCountry(country.n)}, which pin marks the city of ${place.n}?`
      : `Which pin on the map marks ${place.n} (${country.n})?`;

    return {
      questionKey: qKey,
      entityKey,
      kind: 'pin-hunt',
      isPhysical: Boolean(place.featBoost),
      isSingleCountry: true,
      badge: `${country.n} · Map Pins`,
      prompt,
      slug: country.s,
      flag: country.flag,
      countryName: country.n,
      choices,
      fame: effFame,
      nearestDecoyKm,
      hideBasemapLabels: true,
      revealAnchor: place.ll,
      revealLabel: place.n,
      cameraBounds: camBounds,
      hintText: `${place.n} lies ${compassSector(place.ll, country.center)} in ${country.n} (${cityCluePhrase(place)}).`,
      revealText: `${correctCh.letter} is ${place.n} (${country.n})${place.a1 && normStr(place.a1) !== normStr(place.n) ? `, ${place.a1}` : ''}!`,
    };
  }
  return null;
}

// --- 2. MYSTERY SPOT (Single '?' Marker or Highlighted Island/Lake/Range -> 4 Names) ---
function buildMysterySpotQuestion(ctx) {
  const { geoData, idx, spec, usedKeys, recentKeys, recentSlugs, allowRecent, relaxMode, rungIndex } = ctx;

  // 28% chance to highlight an actual vector Island / Lake / Mountain Range polygon!
  if (Math.random() < 0.28) {
    const minF = rungIndex <= 1 ? 0.90 : spec.fameMin;
    const maxF = rungIndex >= 9 ? spec.fameMax : Math.min(1.0, spec.fameMax + 0.04);
    const geomFeatures = (geoData.physical || []).filter(
      (f) =>
        (f.kind === 'island' || f.kind === 'lake' || f.kind === 'mountain') &&
        f.geom &&
        f.fame >= minF &&
        f.fame <= maxF
    );
    for (const target of shuffleList(geomFeatures)) {
      const qKey = `spot-phys:${target.id}`;
      const entityKey = `ent:${target.id}`;
      if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;
      if (target.slug && !isAllowedSlug(target.slug, recentSlugs, relaxMode)) continue;

      const sameKind = (idx.physicalByKind.get(target.kind) || []).filter((f) => f.id !== target.id);
      const sameCont = sameKind.filter((f) => f.cont === target.cont);
      const otherCont = sameKind.filter((f) => f.cont !== target.cont);
      const decoyOrder =
        rungIndex <= 2 && otherCont.length >= 3
          ? [...shuffleList(otherCont.filter((f) => f.fame >= 0.72)), ...shuffleList(otherCont), ...shuffleList(sameCont)]
          : rungIndex >= 6 && sameCont.length >= 3
            ? shuffleList(sameCont)
            : [...shuffleList(sameCont), ...shuffleList(otherCont)];

      const choices = finalizeChoices(
        target.n,
        decoyOrder.map((d) => d.n)
      );
      if (!choices) continue;

      const kindLabel = target.kind === 'island' ? 'island' : target.kind === 'lake' ? 'lake' : 'mountain range';
      const cEntry = target.slug ? idx.countryBySlug.get(target.slug) : null;
      const camPad = target.kind === 'lake' ? 4.5 : target.kind === 'island' ? 3.5 : 5.0;

      return {
        questionKey: qKey,
        entityKey,
        kind: 'mystery-spot',
        isPhysical: true,
        isSingleCountry: false,
        badge: `${target.cont} · ${kindLabel[0].toUpperCase() + kindLabel.slice(1)}`,
        prompt: `Which ${kindLabel} is highlighted in amber on the map?`,
        slug: target.slug || null,
        flag: cEntry?.flag || '🏔️',
        countryName: target.promptCountry || cEntry?.n || target.cont,
        choices,
        fame: target.fame,
        hideBasemapLabels: true,
        questionMarker: target.ll,
        revealAnchor: target.ll,
        revealLabel: target.n,
        cameraBounds: bboxToLngLatBounds(target.bbox, camPad) || computeBoundsFromPoints([target.ll], 6.0),
        customOverlayGeoJson: {
          type: 'FeatureCollection',
          features: [{ type: 'Feature', properties: { role: 'target', kind: target.kind }, geometry: target.geom }],
        },
        hintText: `Look in ${target.cont}${cEntry && target.kind !== 'mountain' ? ` (${cEntry.n})` : ''} — ${target.hub ? `its main hub is ${target.hub}` : 'check the coastline and relief'}.`,
        revealText: `${target.n}! ${target.fact || ''}`.trim(),
      };
    }
  }

  // City Mystery Spot ('?' pin on map -> pick city name A-D)
  const candidates = pickCountryWeightedCityCandidates(geoData, idx, spec, { recentSlugs, relaxMode });
  for (const { country, place } of candidates) {
    const qKey = `spot:${place.id}`;
    const entityKey = `ent:${place.id}`;
    if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;

    const countryPlaces = idx.placesBySlug.get(country.s) || [];
    const contPlaces = idx.placesByCont.get(country.cont) || [];
    const diagKm = countryDiagonalKm(country);
    const minPw = countryMinPairwiseKm(country);
    if (rungIndex >= 4 && countryPlaces.length < 4) continue;
    const useSameCountry = rungIndex >= 4 || countryPlaces.length >= 4;
    let decoyPool = useSameCountry ? countryPlaces : contPlaces;
    if (rungIndex <= 3) {
      const famousPool = decoyPool.filter((p) => p.id !== place.id && p.fame >= 0.36);
      if (famousPool.length >= 4) decoyPool = famousPool;
    }
    let decoys = selectSpatialDecoys(place, decoyPool, {
      minKm: useSameCountry ? Math.min(spec.minKm, Math.max(minPw, Math.round(diagKm * 0.2))) : spec.minKm,
      maxKm: spec.maxKm,
      minPairwiseKm: useSameCountry ? minPw : 55,
      preferSameCoast: rungIndex >= 6,
      avoidHighFameAbove: rungIndex >= 7 ? Math.min(0.56, place.fame + 0.18) : null,
    });
    if (decoys && rungIndex <= 3) {
      const checkNearest = Math.min(...decoys.map((d) => haversineKm(place.ll, d.ll)));
      if (checkNearest < 320 && contPlaces.length >= 12) {
        const wideDecoys = selectSpatialDecoys(place, contPlaces.filter((p) => p.fame >= 0.55), {
          minKm: Math.max(380, spec.minKm),
          maxKm: spec.maxKm,
          minPairwiseKm: 180,
        });
        if (wideDecoys) decoys = wideDecoys;
      }
    }
    if (!decoys) continue;
    const allSameCountry = decoys.every((d) => d.s === country.s);
    if (rungIndex >= 4 && !allSameCountry) continue;

    const choices = finalizeChoices(
      place.n,
      decoys.map((d) => d.n)
    );
    if (!choices) continue;

    const nearestDecoyKm = Math.round(Math.min(...decoys.map((d) => haversineKm(place.ll, d.ll))));
    const spreadFactor = computePinSpreadFactor(nearestDecoyKm, diagKm, allSameCountry);
    const effFame = Math.round(place.fame * spreadFactor * 1000) / 1000;
    if (effFame < spec.fameMin - 0.03 || effFame > spec.fameMax + 0.03) continue;

    return {
      questionKey: qKey,
      entityKey,
      kind: 'mystery-spot',
      isPhysical: Boolean(place.featBoost),
      isSingleCountry: true,
      badge: `${country.n} · Mystery Spot`,
      prompt: allSameCountry
        ? `Which city in ${inCountry(country.n)} sits at the amber "?" marker?`
        : `Which city sits at the amber "?" marker on the map?`,
      slug: country.s,
      flag: country.flag,
      countryName: country.n,
      choices,
      fame: effFame,
      nearestDecoyKm,
      hideBasemapLabels: true,
      questionMarker: place.ll,
      revealAnchor: place.ll,
      revealLabel: place.n,
      cameraBounds: allSameCountry
        ? bboxToLngLatBounds(country.bbox, 1.5) || computeBoundsFromPoints([place.ll], 5.0)
        : computeBoundsFromPoints([place.ll, ...decoys.map((d) => d.ll)], 3.0),
      hintText: `That "?" sits ${compassSector(place.ll, country.center)} in ${country.n}, ${cityCluePhrase(place)}.`,
      revealText: `${place.n} (${country.n})${place.rivers?.length ? ` — on the ${formatRiverName(place.rivers[0])}` : ''}!`,
    };
  }
  return null;
}

// --- 3. RIVER-CITY (Hydrology: "Which river flows through X?" & "Which city sits on River Y?") ---
function buildRiverCityQuestion(ctx) {
  const { idx, spec, usedKeys, recentKeys, allowRecent, rungIndex } = ctx;
  const minF = rungIndex <= 1 ? 0.88 : spec.fameMin;
  const maxF = rungIndex >= 9 ? spec.fameMax + 0.04 : Math.min(1.0, spec.fameMax + 0.04);
  const allRivers = (idx.physicalByKind.get('river') || []).filter((r) => r.cities?.length >= 1);
  const tryReverseFirst = Math.random() < 0.48;

  const lookupCityFame = (cityName) => {
    const hits = idx.placeByNorm.get(normStr(cityName));
    if (!hits || !hits.length) return 0.45;
    return Math.max(...hits.map((p) => p.fame));
  };

  for (const r of shuffleList(allRivers)) {
    const entityKey = `ent:${r.id}`;
    const modes = tryReverseFirst ? ['rev', 'fwd'] : ['fwd', 'rev'];
    for (const mode of modes) {
      if (mode === 'fwd') {
        const qKey = `riv-fwd:${r.id}`;
        if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;

        const rBase = normStr(r.n.replace(/\s+river$/i, ''));
        const nonSpoilerCities = (r.cities || []).filter((cn) => !normStr(cn).includes(rBase));
        if (!nonSpoilerCities.length) continue;

        // Easy rungs show 2-3 cities along the river; Mid/Hard rungs pick 1 city whose fame fits this rung!
        let cityList;
        if (rungIndex <= 5) {
          cityList = nonSpoilerCities.slice(0, Math.min(3, nonSpoilerCities.length));
        } else {
          const fitting = nonSpoilerCities.filter((cn) => {
            const eff = Math.min(r.fame, lookupCityFame(cn));
            return eff >= minF && eff <= maxF;
          });
          if (!fitting.length) continue;
          cityList = [pickRandom(fitting)];
        }

        // Effective difficulty is governed by the bottleneck: you must know BOTH the river and at least one shown city!
        const bestShownCityFame = Math.max(...cityList.map(lookupCityFame));
        const effFame = Math.min(r.fame, bestShownCityFame);
        if (effFame < minF || effFame > maxF) continue;

        const cityText =
          cityList.length === 1
            ? cityList[0]
            : cityList.length === 2
              ? `${cityList[0]} and ${cityList[1]}`
              : `${cityList.slice(0, -1).join(', ')}, and ${cityList[cityList.length - 1]}`;

        const sameCont = allRivers.filter((o) => o.id !== r.id && o.cont === r.cont);
        const otherCont = allRivers.filter((o) => o.id !== r.id && o.cont !== r.cont);
        const decoyPool =
          rungIndex <= 2 && otherCont.length >= 3
            ? [...shuffleList(otherCont.filter((o) => o.fame >= 0.72)), ...shuffleList(otherCont), ...shuffleList(sameCont)]
            : rungIndex >= 5 && sameCont.length >= 3
              ? shuffleList(sameCont)
              : [...shuffleList(sameCont), ...shuffleList(otherCont)];

        const choices = finalizeChoices(
          r.n,
          decoyPool.map((o) => o.n)
        );
        if (!choices) continue;

        return {
          questionKey: qKey,
          entityKey,
          kind: 'river-city',
          isPhysical: true,
          isSingleCountry: false,
          badge: `${r.cont} · Rivers`,
          prompt:
            cityList.length > 1
              ? `Which major river flows through ${cityText}?`
              : `Which major river flows right past ${cityText}?`,
          slug: null,
          flag: '🌊',
          countryName: r.cont,
          choices,
          fame: effFame,
          hideBasemapLabels: true,
          revealAnchor: r.ll,
          revealLabel: r.n,
          cameraBounds: bboxToLngLatBounds(r.bbox, 3.5),
          customOverlayGeoJson: r.geom
            ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { role: 'target', kind: 'river' }, geometry: r.geom }] }
            : null,
          hintText: `This river flows in ${r.cont} and empties into the ${r.outflow}.`,
          revealText: `The ${r.n}! ${r.fact}`,
        };
      }

      if (mode === 'rev') {
        const qKey = `riv-rev:${r.id}`;
        if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;

        const rBase = normStr(r.n.replace(/\s+river$/i, ''));
        // Only pick a target city whose bottleneck fame min(river.fame, city.fame) fits THIS rung! (No Upington on Q8!)
        const validCities = (r.cities || []).filter((cn) => {
          if (normStr(cn).includes(rBase)) return false;
          const eff = Math.min(r.fame, lookupCityFame(cn));
          return eff >= minF && eff <= maxF;
        });
        if (!validCities.length) continue;

        const targetCityName = pickRandom(validCities);
        const targetPlace = (idx.placeByNorm.get(normStr(targetCityName)) || [])[0] || null;
        if (targetPlace?.s && !isAllowedSlug(targetPlace.s, ctx.recentSlugs, ctx.relaxMode)) continue;
        const effFame = Math.min(r.fame, targetPlace?.fame ?? lookupCityFame(targetCityName));

        // Decoy cities must ALSO meet this rung's fameMin and diversify across countries on the continent (never 3 Siberian cities for an Asian river!)
        const rawContPlaces = shuffleList(
          (idx.placesByCont.get(r.cont) || []).filter(
            (p) =>
              normStr(p.n) !== normStr(targetCityName) &&
              !(r.cities || []).some((cn) => normStr(cn) === normStr(p.n)) &&
              !(p.rivers || []).some((rv) => normStr(rv) === normStr(r.n)) &&
              p.fame >= spec.fameMin &&
              p.fame <= Math.min(1.0, spec.fameMax + 0.12)
          )
        );
        const perSlugCount = new Map();
        const diverseContPlaces = rawContPlaces.filter((p) => {
          const cnt = perSlugCount.get(p.s) || 0;
          if (cnt >= 1) return false;
          perSlugCount.set(p.s, cnt + 1);
          return true;
        });
        const sameContPlaces = diverseContPlaces.length >= 4 ? diverseContPlaces : rawContPlaces;
        if (sameContPlaces.length < 3) continue;
        const decoyPlaces = targetPlace
          ? selectSpatialDecoys(targetPlace, sameContPlaces, { minKm: Math.max(120, spec.minKm * 0.6), maxKm: spec.maxKm, minPairwiseKm: 80 })
          : shuffleList(sameContPlaces).slice(0, 3);
        if (!decoyPlaces) continue;

        const choices = finalizeChoices(
          targetCityName,
          decoyPlaces.map((p) => p.n)
        );
        if (!choices) continue;

        return {
          questionKey: qKey,
          entityKey,
          kind: 'river-city',
          isPhysical: true,
          isSingleCountry: false,
          badge: `${r.cont} · River Cities`,
          prompt: `Which of these cities sits along the ${r.n}${/river$/i.test(r.n) ? '' : ' River'}?`,
          slug: targetPlace?.s || null,
          flag: targetPlace ? idx.countryBySlug.get(targetPlace.s)?.flag || '🌊' : '🌊',
          countryName: r.cont,
          choices,
          fame: effFame,
          hideBasemapLabels: true,
          revealAnchor: targetPlace?.ll || r.ll,
          revealLabel: `${targetCityName} · ${r.n}`,
          cameraBounds: bboxToLngLatBounds(r.bbox, 3.5),
          customOverlayGeoJson: r.geom
            ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { role: 'target', kind: 'river' }, geometry: r.geom }] }
            : null,
          hintText: `Trace the amber river line in ${r.cont} heading toward the ${r.outflow}.`,
          revealText: `${targetCityName} sits on the ${r.n}! ${r.fact}`,
        };
      }
    }
  }
  return null;
}

// --- 4. MOUNTAIN / LAKE / STRAIT / DESERT ANCHORS ---
function buildMountainLakeSeaQuestion(ctx) {
  const { geoData, idx, spec, usedKeys, recentKeys, recentSlugs, allowRecent, relaxMode, rungIndex } = ctx;
  const minF = rungIndex <= 1 ? 0.90 : rungIndex <= 4 ? Math.max(0.70, spec.fameMin) : spec.fameMin;
  const maxF = rungIndex >= 9 ? Math.min(0.54, spec.fameMax + 0.06) : Math.min(1.0, spec.fameMax + 0.04);

  const tryMountain = Math.random() < 0.42;
  if (tryMountain) {
    const mtns = (idx.physicalByKind.get('mountain') || []).filter(
      (m) => m.fame >= minF && m.fame <= maxF
    );
    const allMtns = idx.physicalByKind.get('mountain') || [];
    for (const m of shuffleList(mtns)) {
      const qKey = `mtn:${m.id}`;
      const entityKey = `ent:${m.id}`;
      if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;
      if (m.countries?.[0] && !isAllowedSlug(m.countries[0], recentSlugs, relaxMode)) continue;
      const sameCont = allMtns.filter((o) => o.id !== m.id && o.cont === m.cont);
      const otherCont = allMtns.filter((o) => o.id !== m.id && o.cont !== m.cont);
      const decoyPool =
        rungIndex <= 2 && otherCont.length >= 3
          ? [...shuffleList(otherCont.filter((o) => o.fame >= 0.72)), ...shuffleList(otherCont), ...shuffleList(sameCont)]
          : rungIndex >= 5 && sameCont.length >= 3
            ? shuffleList(sameCont)
            : [...shuffleList(sameCont), ...shuffleList(otherCont)];
      const choices = finalizeChoices(m.n, decoyPool.map((o) => o.n));
      if (!choices) continue;
      const cEntry = m.countries?.[0] ? idx.countryBySlug.get(m.countries[0]) : null;
      return {
        questionKey: qKey,
        entityKey,
        kind: 'mountain-lake-sea',
        isPhysical: true,
        isSingleCountry: false,
        badge: `${m.cont} · Mountains`,
        prompt: `Which mountain landmark ${m.promptClue}?`,
        slug: m.countries?.[0] || null,
        flag: '⛰️',
        countryName: cEntry?.n || m.cont,
        choices,
        fame: rungIndex >= 11 ? Math.min(spec.fameMax, m.fame * 0.65) : m.fame,
        hideBasemapLabels: true,
        revealAnchor: m.ll,
        revealLabel: m.n,
        cameraBounds: bboxToLngLatBounds(m.bbox, 4.5) || computeBoundsFromPoints([m.ll], 7.0),
        customOverlayGeoJson: m.geom
          ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { role: 'target', kind: 'mountain' }, geometry: m.geom }] }
          : null,
        hintText: `Think of the iconic mountains of ${m.cont}.`,
        revealText: `${m.n}! ${m.fact}`,
      };
    }
  }

  // Lakes, Straits, Deserts
  const allFacts = geoData.facts?.lakeAndStraitFacts || [];
  const facts = allFacts.filter((f) => f.fame >= minF && f.fame <= maxF);
  for (const item of shuffleList(facts)) {
    const qKey = `gls:${item.id}`;
    const entityKey = `ent:${item.id}`;
    if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;
    if (item.slug && !isAllowedSlug(item.slug, recentSlugs, relaxMode)) continue;

    // On Q1-Q3, prefer globally distinct cross-continent decoys of the same kind (never 4 Swiss lakes on Q1!)
    let decoyNames = shuffleList(item.decoys || []);
    if (rungIndex <= 2) {
      const crossCont = shuffleList(
        allFacts.filter((f) => f.id !== item.id && f.kind === item.kind && f.cont !== item.cont && f.fame >= 0.68)
      ).map((f) => f.name);
      if (crossCont.length >= 3) {
        decoyNames = [...crossCont, ...decoyNames];
      }
    }
    const choices = finalizeChoices(item.name, decoyNames);
    if (!choices) continue;
    const cEntry = item.slug ? idx.countryBySlug.get(item.slug) : null;
    const physMatch = (geoData.physical || []).find((p) => p.id === item.id);
    const kindEmoji = item.kind === 'desert' ? '🏜️' : item.kind === 'strait' ? '⚓' : '💧';
    const kindTag = item.kind === 'desert' ? 'Deserts' : item.kind === 'strait' ? 'Straits' : 'Lakes';

    return {
      questionKey: qKey,
      entityKey,
      kind: 'mountain-lake-sea',
      isPhysical: true,
      isSingleCountry: false,
      badge: `${item.cont} · ${kindTag}`,
      prompt: item.prompt,
      slug: item.slug || null,
      flag: cEntry?.flag || kindEmoji,
      countryName: cEntry?.n || item.cont,
      choices,
      fame: rungIndex >= 11 ? Math.min(spec.fameMax, item.fame * 0.68) : item.fame,
      hideBasemapLabels: true,
      questionMarker: item.ll,
      revealAnchor: item.ll,
      revealLabel: item.name,
      cameraBounds: bboxToLngLatBounds(physMatch?.bbox, 4.5) || computeBoundsFromPoints([item.ll], 6.5),
      customOverlayGeoJson: physMatch?.geom
        ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { role: 'target', kind: item.kind }, geometry: physMatch.geom }] }
        : null,
      hintText: `Focus on ${item.cont}${cEntry ? ` near ${cEntry.n}` : ''}.`,
      revealText: `${item.name}! ${item.fact}`,
    };
  }
  return null;
}

// --- 5. CARDINAL EXTREME ("Which of these 4 cities lies farthest NORTH/SOUTH/EAST/WEST?") ---
function buildCardinalExtremeQuestion(ctx) {
  const { geoData, idx, spec, usedKeys, recentKeys, recentSlugs, allowRecent, relaxMode, rungIndex } = ctx;
  const dirs = shuffleList([
    { key: 'N', word: 'NORTH', val: (p) => p.ll[1], axis: 'lat' },
    { key: 'S', word: 'SOUTH', val: (p) => -p.ll[1], axis: 'lat' },
    { key: 'E', word: 'EAST', val: (p) => p.ll[0], axis: 'lon' },
    { key: 'W', word: 'WEST', val: (p) => -p.ll[0], axis: 'lon' },
  ]);

  // Early/Mid: continent-wide famous cities; Mid-Late/Hard/Boss: same big country!
  const useSameCountry = rungIndex >= 6 && Math.random() < 0.72;
  if (useSameCountry) {
    const bigCountries = weightedOrder(
      (geoData.countries || []).filter(
        (c) =>
          isAllowedSlug(c.s, recentSlugs, relaxMode) &&
          (idx.placesBySlug.get(c.s) || []).filter((p) => p.fame >= spec.fameMin && p.fame <= spec.fameMax).length >= 5
      ),
      (c) => Math.pow(c.w, spec.weightExp)
    );
    for (const country of bigCountries.slice(0, 12)) {
      const pool = (idx.placesBySlug.get(country.s) || []).filter((p) => p.fame >= spec.fameMin && p.fame <= spec.fameMax);
      for (const dir of dirs) {
        const sample = shuffleList(pool).slice(0, 4);
        if (sample.length < 4) continue;
        if (dir.axis === 'lon') {
          const lons = sample.map((p) => p.ll[0]);
          if (Math.max(...lons) - Math.min(...lons) > 150) continue;
        }
        sample.sort((a, b) => dir.val(b) - dir.val(a));
        const margin = dir.val(sample[0]) - dir.val(sample[1]);
        if (margin < spec.cardinalMarginDeg) continue;

        const winner = sample[0];
        const min4Fame = Math.min(...sample.map((p) => p.fame));
        const effFame = Math.round((0.52 * min4Fame + 0.32 * winner.fame + 0.16 * Math.min(1, margin / 10)) * 1000) / 1000;
        if (effFame < spec.fameMin - 0.03 || effFame > spec.fameMax + 0.04) continue;
        const qKey = `card:${country.s}:${dir.key}:${winner.id}`;
        const entityKey = `ent:${winner.id}`;
        if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;

        const choices = finalizeChoices(
          winner.n,
          sample.slice(1).map((p) => p.n)
        );
        if (!choices) continue;

        const coordStr =
          dir.axis === 'lat'
            ? `${Math.abs(winner.ll[1]).toFixed(1)}°${winner.ll[1] >= 0 ? 'N' : 'S'}`
            : `${Math.abs(winner.ll[0]).toFixed(1)}°${winner.ll[0] >= 0 ? 'E' : 'W'}`;

        return {
          questionKey: qKey,
          entityKey,
          kind: 'cardinal-extreme',
          isPhysical: false,
          isSingleCountry: true,
          badge: `${country.n} · Compass`,
          prompt: `Which of these four cities in ${inCountry(country.n)} lies farthest ${dir.word}?`,
          slug: country.s,
          flag: country.flag,
          countryName: country.n,
          choices,
          fame: effFame,
          hideBasemapLabels: true,
          hidePinsUntilReveal: true,
          revealAnchorsAll: sample.map((p) => ({ label: p.n, ll: p.ll, isCorrect: p.id === winner.id })),
          revealAnchor: winner.ll,
          revealLabel: `${winner.n} (${coordStr})`,
          cameraBounds: bboxToLngLatBounds(country.bbox, 1.5),
          hintText: `Picture ${country.n} on the map — ${winner.n} sits in ${winner.a1 || compassSector(winner.ll, country.center)}.`,
          revealText: `${winner.n} wins at ${coordStr} (ahead of ${sample[1].n} by ${margin.toFixed(1)}°)!`,
        };
      }
    }
  }

  // Continental mental-map compass test (at most 1 per continent per 15-question run in strict mode)
  const continents = shuffleList(['Europe', 'Asia', 'South America', 'North America', 'Africa', 'Oceania']);
  for (const cont of continents) {
    const subPatternKey = `pat:card-cont:${cont}`;
    if (relaxMode === 'strict' && usedKeys?.has(subPatternKey)) continue;
    const pool = (idx.placesByCont.get(cont) || []).filter((p) => p.fame >= spec.fameMin && p.fame <= spec.fameMax);
    if (pool.length < 5) continue;
    for (const dir of dirs) {
      const sample = [];
      const seenSlugs = new Set();
      for (const p of shuffleList(pool)) {
        if (seenSlugs.has(p.s) && pool.length >= 10) continue;
        seenSlugs.add(p.s);
        sample.push(p);
        if (sample.length === 4) break;
      }
      if (sample.length < 4) continue;
      if (dir.axis === 'lon') {
        const lons = sample.map((p) => p.ll[0]);
        if (Math.max(...lons) - Math.min(...lons) > 140) continue;
      }
      sample.sort((a, b) => dir.val(b) - dir.val(a));
      const margin = dir.val(sample[0]) - dir.val(sample[1]);
      if (margin < spec.cardinalMarginDeg) continue;

      const winner = sample[0];
      const min4Fame = Math.min(...sample.map((p) => p.fame));
      const effFame = Math.round((0.52 * min4Fame + 0.32 * winner.fame + 0.16 * Math.min(1, margin / 12)) * 1000) / 1000;
      if (effFame < spec.fameMin - 0.03 || effFame > spec.fameMax + 0.04) continue;
      const qKey = `card-cont:${cont}:${dir.key}:${winner.id}`;
      const entityKey = `ent:${winner.id}`;
      if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;

      const choices = finalizeChoices(
        winner.n,
        sample.slice(1).map((p) => p.n)
      );
      if (!choices) continue;

      const cWin = idx.countryBySlug.get(winner.s);
      const coordStr =
        dir.axis === 'lat'
          ? `${Math.abs(winner.ll[1]).toFixed(1)}°${winner.ll[1] >= 0 ? 'N' : 'S'}`
          : `${Math.abs(winner.ll[0]).toFixed(1)}°${winner.ll[0] >= 0 ? 'E' : 'W'}`;

      return {
        questionKey: qKey,
        entityKey,
        subPatternKey,
        kind: 'cardinal-extreme',
        isPhysical: false,
        isSingleCountry: false,
        badge: `${cont} · Mental Map`,
        prompt: `Which of these four cities in ${cont} lies farthest ${dir.word}?`,
        slug: null,
        flag: '🧭',
        countryName: cont,
        choices,
        fame: effFame,
        hideBasemapLabels: true,
        hidePinsUntilReveal: true,
        revealAnchorsAll: sample.map((p) => ({ label: p.n, ll: p.ll, isCorrect: p.id === winner.id })),
        revealAnchor: winner.ll,
        revealLabel: `${winner.n} (${coordStr})`,
        cameraBounds: computeBoundsFromPoints(sample.map((p) => p.ll), 4.0),
        hintText: `Think of ${cont}'s map geometry — ${winner.n} is in ${cWin?.n || cont}.`,
        revealText: `${winner.n} (${cWin?.n || cont}) is farthest ${dir.word.toLowerCase()} at ${coordStr}!`,
      };
    }
  }
  return null;
}

// --- 6. ODD ONE OUT (3 Cities in Same Country / 3 Rivers to Same Sea, 1 Outsider) ---
const ODD_ONE_OUT_LANGUAGE_FAMILIES = [
  ['us', 'ca', 'gb', 'ie', 'au', 'nz', 'za'],
  ['es-3digit', 'mx-3digit', 'ar-3digit', 'co', 'cl', 'pe', 'ec', 'bo', 'uy', 'py', 'cr', 'pa', 'gt', 'do', 'pr'],
  ['br', 'pt', 'es-3digit', 'ar-3digit', 'uy', 'py', 'co', 'pe', 'cl'],
  ['de', 'at', 'ch', 'nl', 'be', 'lu', 'dk', 'se', 'no'],
  ['fr', 'be', 'ch', 'lu', 'mc', 'ca'],
  ['se', 'no', 'dk', 'is', 'fo'],
  ['fi', 'ee'],
  ['lt', 'lv'],
  ['it-3digit', 'sm', 'ch', 'fr', 'es-3digit', 'mt'],
  ['pl', 'cz', 'sk', 'ua', 'ru-3digit', 'hr', 'rs', 'ba', 'me', 'mk', 'si', 'bg'],
  ['ae', 'om', 'qa', 'bh', 'jo', 'lb', 'tn', 'eg', 'ma'],
  ['in', 'np', 'bd', 'lk', 'pk'],
  ['id', 'my', 'sg', 'bn'],
  ['th', 'la', 'kh'],
  ['za', 'na', 'bw', 'ke', 'ug', 'tz', 'rw', 'ng', 'gh', 'sn'],
  ['kz', 'kg', 'mn', 'ru-3digit'],
];

const PEER_FAMILIES_BY_SLUG = new Map();
for (const fam of ODD_ONE_OUT_LANGUAGE_FAMILIES) {
  for (const s of fam) {
    if (!PEER_FAMILIES_BY_SLUG.has(s)) PEER_FAMILIES_BY_SLUG.set(s, new Set());
    for (const peer of fam) {
      if (peer !== s) PEER_FAMILIES_BY_SLUG.get(s).add(peer);
    }
  }
}

export function areLinguisticPeers(slugA, slugB) {
  if (!slugA || !slugB || slugA === slugB) return false;
  return Boolean(PEER_FAMILIES_BY_SLUG.get(slugA)?.has(slugB));
}

function buildOddOneOutQuestion(ctx) {
  const { geoData, idx, spec, usedKeys, recentKeys, recentSlugs, allowRecent, relaxMode, rungIndex } = ctx;

  // 35% chance: River Outflow Odd One Out (e.g. 3 rivers to Black Sea / North Sea / South China Sea, 1 doesn't)
  if (Math.random() < 0.35) {
    const rivers = idx.physicalByKind.get('river') || [];
    const byOutflow = new Map();
    for (const r of rivers) {
      if (!r.outflow) continue;
      if (!byOutflow.has(r.outflow)) byOutflow.set(r.outflow, []);
      byOutflow.get(r.outflow).push(r);
    }
    const outflowGroups = [...byOutflow.entries()].filter(([, list]) => list.length >= 3);
    for (const [outflow, group] of shuffleList(outflowGroups)) {
      const trio = shuffleList(group).slice(0, 3);
      const avgFame = trio.reduce((s, r) => s + r.fame, 0) / 3;
      if (avgFame < spec.fameMin - 0.18 || avgFame > spec.fameMax + 0.18) continue;
      const outflowNorm = normStr(outflow);
      const isValidOutsider = (r) => {
        if (r.outflow === outflow) return false;
        const rn = normStr(r.n.replace(/\s+river$/i, ''));
        if (rn && outflowNorm.includes(rn)) return false;
        return true;
      };
      const outsiders = rivers.filter((r) => isValidOutsider(r) && r.cont === trio[0].cont);
      const odd = pickRandom(outsiders.length ? outsiders : rivers.filter(isValidOutsider));
      if (!odd) continue;
      const qKey = `odd-riv:${normStr(outflow)}:${odd.id}`;
      const entityKey = `ent:${odd.id}`;
      if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;

      const choices = finalizeChoices(odd.n, trio.map((r) => r.n));
      if (!choices) continue;

      return {
        questionKey: qKey,
        entityKey,
        kind: 'odd-one-out',
        isPhysical: true,
        isSingleCountry: false,
        badge: 'Hydrology · Odd One Out',
        prompt: `Three of these rivers empty into the ${outflow}. Which one does NOT?`,
        slug: null,
        flag: '🌊',
        countryName: odd.cont,
        choices,
        fame: Math.min(spec.fameMax, Math.max(spec.fameMin, avgFame)),
        hideBasemapLabels: true,
        revealAnchor: odd.ll,
        revealLabel: `${odd.n} → ${odd.outflow}`,
        cameraBounds: bboxToLngLatBounds(odd.bbox, 4.0),
        customOverlayGeoJson: odd.geom
          ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { role: 'reveal-only', kind: 'river' }, geometry: odd.geom }] }
          : null,
        hintText: `Check which river drains into a completely different sea or ocean basin.`,
        revealText: `${odd.n} empties into the ${odd.outflow} (not the ${outflow})!`,
      };
    }
  }

  // Country City Odd One Out: 3 cities in Country X, 1 in neighboring/same-continent Country Y
  const eligible = weightedOrder(
    (geoData.countries || []).filter(
      (c) =>
        isAllowedSlug(c.s, recentSlugs, relaxMode) &&
        (idx.placesBySlug.get(c.s) || []).filter((p) => p.fame >= spec.fameMin && p.fame <= spec.fameMax).length >= 3
    ),
    (c) => Math.pow(c.w, spec.weightExp)
  );
  for (const country of eligible.slice(0, 14)) {
    const inPool = (idx.placesBySlug.get(country.s) || []).filter((p) => p.fame >= spec.fameMin && p.fame <= spec.fameMax);
    const trio = shuffleList(inPool).slice(0, 3);
    if (trio.length < 3) continue;

    const trioCont = trio[0].cont || country.cont;
    // Pick outsider from neighboring countries on the same continent (never an obvious world capital on Q5+!)
    // On Q7+ (rungIndex >= 6), prefer shared-language / orthographic peers (no Canada vs Ojinaga!).
    const baseFilter = (p) =>
      p.s !== country.s &&
      (rungIndex < 4 || p.fc !== 'PPLC') &&
      p.fame >= spec.fameMin &&
      p.fame <= spec.fameMax &&
      !trio.some((t) => normStr(t.n) === normStr(p.n));

    let outsiders;
    if (rungIndex >= 6) {
      const sameContPeers = (idx.placesByCont.get(trioCont) || []).filter(
        (p) => baseFilter(p) && areLinguisticPeers(country.s, p.s)
      );
      if (sameContPeers.length >= 2) {
        outsiders = sameContPeers;
      } else {
        const anyContPeers = (geoData.places || []).filter(
          (p) => baseFilter(p) && areLinguisticPeers(country.s, p.s)
        );
        if (anyContPeers.length >= 1) {
          outsiders = anyContPeers;
        } else if (rungIndex >= 8) {
          continue; // Do not serve sharp language-border giveaways on Q9+
        } else {
          outsiders = (idx.placesByCont.get(trioCont) || []).filter(baseFilter);
        }
      }
    } else {
      outsiders = (idx.placesByCont.get(trioCont) || []).filter(baseFilter);
    }
    if (!outsiders.length) continue;
    const minDistToTrio = (cand) => Math.min(...trio.map((t) => haversineKm(cand.ll, t.ll)));
    outsiders.sort((a, b) => minDistToTrio(a) - minDistToTrio(b));
    const bandSlice = rungIndex >= 8 ? outsiders.slice(0, 10) : outsiders.slice(0, 18);
    const odd = pickRandom(bandSlice);
    if (!odd) continue;

    const qKey = `odd-city:${country.s}:${odd.id}`;
    const entityKey = `ent:${odd.id}`;
    if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;

    const choices = finalizeChoices(odd.n, trio.map((t) => t.n));
    if (!choices) continue;
    const oddCountry = idx.countryBySlug.get(odd.s);
    const min4Odd = Math.min(odd.fame, ...trio.map((t) => t.fame));
    const effOddFame = Math.round((0.5 * min4Odd + 0.5 * odd.fame) * 1000) / 1000;

    return {
      questionKey: qKey,
      entityKey,
      kind: 'odd-one-out',
      isPhysical: false,
      isSingleCountry: true,
      badge: `${country.n} · Odd One Out`,
      prompt: `Three of these cities are located in ${inCountry(country.n)}. Which one is NOT?`,
      slug: country.s,
      flag: country.flag,
      countryName: country.n,
      choices,
      fame: effOddFame,
      hideBasemapLabels: true,
      revealAnchor: odd.ll,
      revealLabel: `${odd.n} (${oddCountry?.n || ''})`,
      cameraBounds: bboxToLngLatBounds(country.bbox, 2.5),
      hintText: `Watch out for a neighbor in ${country.cont}!`,
      revealText: `${odd.n} is in ${oddCountry?.flag || ''} ${oddCountry?.n || 'a neighboring country'}, not ${country.n}!`,
    };
  }
  return null;
}

// --- 7. COAST VS INLAND (Graphical Coastline Literacy) ---
function buildCoastVsInlandQuestion(ctx) {
  const { geoData, idx, spec, usedKeys, recentKeys, recentSlugs, allowRecent, relaxMode } = ctx;
  const isClean = (p) => !AMBIGUOUS_COAST_CITIES.has(normStr(p.n)) && !COAST_WORD_SPOILER_RE.test(p.n);
  const isStrictCoast = (p) => Boolean(p.coast) && (p.coastKm === undefined || p.coastKm <= 7);
  const isStrictInland = (p) => !p.coast && (p.coastKm === undefined || p.coastKm >= 55);

  const eligible = weightedOrder(
    (geoData.countries || []).filter((c) => {
      if (!isAllowedSlug(c.s, recentSlugs, relaxMode)) return false;
      const list = (idx.placesBySlug.get(c.s) || []).filter((p) => p.fame >= spec.fameMin && p.fame <= spec.fameMax && isClean(p));
      const coastN = list.filter(isStrictCoast).length;
      const inlandN = list.filter(isStrictInland).length;
      return (coastN >= 3 && inlandN >= 1) || (inlandN >= 3 && coastN >= 1);
    }),
    (c) => Math.pow(c.w, spec.weightExp)
  );

  for (const country of eligible.slice(0, 14)) {
    const list = (idx.placesBySlug.get(country.s) || []).filter((p) => p.fame >= spec.fameMin && p.fame <= spec.fameMax && isClean(p));
    const coastList = shuffleList(list.filter(isStrictCoast));
    const inlandList = shuffleList(list.filter(isStrictInland));

    const askInland = coastList.length >= 3 && inlandList.length >= 1 && (inlandList.length < 3 || Math.random() < 0.5);
    const target = askInland ? inlandList[0] : coastList[0];
    const decoys = askInland ? coastList.slice(0, 3) : inlandList.slice(0, 3);
    if (!target || decoys.length < 3) continue;

    const qKey = `coast:${country.s}:${askInland ? 'in' : 'co'}:${target.id}`;
    const entityKey = `ent:${target.id}`;
    if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;

    const choices = finalizeChoices(target.n, decoys.map((d) => d.n));
    if (!choices) continue;
    const min4Coast = Math.min(target.fame, ...decoys.map((d) => d.fame));
    const effCoastFame = Math.round((0.5 * min4Coast + 0.5 * target.fame) * 1000) / 1000;

    return {
      questionKey: qKey,
      entityKey,
      kind: 'coast-vs-inland',
      isPhysical: true,
      isSingleCountry: true,
      badge: `${country.n} · Coast vs. Inland`,
      prompt: askInland
        ? `Which of these four cities in ${inCountry(country.n)} is INLAND rather than on the sea coast?`
        : `Which of these four cities in ${inCountry(country.n)} sits on the sea coast rather than inland?`,
      slug: country.s,
      flag: country.flag,
      countryName: country.n,
      choices,
      fame: effCoastFame,
      hideBasemapLabels: true,
      hidePinsUntilReveal: true,
      revealAnchorsAll: [
        { label: target.n, ll: target.ll, isCorrect: true },
        ...decoys.map((d) => ({ label: d.n, ll: d.ll, isCorrect: false })),
      ],
      revealAnchor: target.ll,
      revealLabel: target.n,
      cameraBounds: bboxToLngLatBounds(country.bbox, 1.5),
      hintText: `Picture the coastline of ${country.n} — ${target.n} sits ${cityCluePhrase(target)}.`,
      revealText: askInland
        ? `${target.n} is inland (while ${decoys.map((d) => d.n).join(', ')} sit on the coast)!`
        : `${target.n} is a coastal city (while ${decoys.map((d) => d.n).join(', ')} lie inland)!`,
    };
  }
  return null;
}

// --- 8. HOMONYM TRAP (50/50: Pure Plausible-Country Trivia OR "Find the Twin" 4-Pin Hunt) ---
const HOMONYM_FAMILIES = {
  hispanic: ['es-3digit', 'mx-3digit', 'ar-3digit', 'co', 'cl', 'pe', 'ec', 'bo', 'uy', 'py', 'cr', 'pa', 'gt'],
  anglo: ['gb', 'us', 'ca', 'au', 'nz', 'za', 'ie', 'my', 'sg'],
};

function buildHomonymTrapQuestion(ctx) {
  const { geoData, idx, spec, usedKeys, recentKeys, recentSlugs, allowRecent, relaxMode, rungIndex } = ctx;
  const groups = (geoData.facts?.homonyms || []).filter(
    (g) => g.fame >= spec.fameMin - 0.06 && g.fame <= spec.fameMax + 0.08
  );
  // Early/mid leans Trivia (no map spoiler), harder rungs lean "Find the Twin" 4-pin hunt; overall ~50/50 mix
  const preferPin = rungIndex >= 10 ? Math.random() < 0.78 : rungIndex >= 7 ? Math.random() < 0.55 : Math.random() < 0.35;
  const modes = preferPin ? ['pin', 'triv'] : ['triv', 'pin'];

  for (const g of shuffleList(groups)) {
    const entries = g.entries || [];
    if (entries.length < 2) continue;

    for (const target of shuffleList(entries)) {
      // Never ask "Which pin in the UK marks London?" or "Where is St. Petersburg (Russia)?" on Q6+!
      if (
        rungIndex >= 4 &&
        target === entries[0] &&
        ['London', 'St. Petersburg', 'Santiago', 'Perth', 'San José'].includes(g.name)
      ) {
        continue;
      }
      if (!isAllowedSlug(target.slug, recentSlugs, relaxMode)) continue;
      const cTarget = idx.countryBySlug.get(target.slug);
      if (!cTarget) continue;
      const known = pickRandom(entries.filter((e) => e.slug !== target.slug));
      const cKnown = known ? idx.countryBySlug.get(known.slug) : null;
      if (!known || !cKnown) continue;

      for (const mode of modes) {
        // Flavor 2: "Find the Twin" — 4 clickable pins A-D inside the target twin's country!
        if (mode === 'pin') {
          const qKey = `hom-pin:${normStr(g.name)}:${target.slug}`;
          const entityKey = `ent:hom:${normStr(g.name)}`;
          if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;

          const minPw = countryMinPairwiseKm(cTarget);
          const diagKm = countryDiagonalKm(cTarget);
          const countryPlaces = (idx.placesBySlug.get(target.slug) || []).filter(
            (p) => normStr(p.n) !== normStr(g.name) && haversineKm(p.ll, target.ll) >= minPw
          );
          if (countryPlaces.length < 3) continue;

          const syntheticTarget = { id: qKey, n: g.name, ll: target.ll, fame: g.fame };
          const decoys = selectSpatialDecoys(syntheticTarget, countryPlaces, {
            minKm: Math.min(spec.minKm, Math.max(minPw, Math.round(diagKm * 0.2)), 220),
            maxKm: Math.max(spec.maxKm, 900),
            minPairwiseKm: minPw,
          });
          if (!decoys) continue;

          const letters = ['A', 'B', 'C', 'D'];
          const items = shuffleList([
            { labelName: g.name, ll: target.ll, isCorrect: true },
            ...decoys.map((d) => ({ labelName: d.n, ll: d.ll, isCorrect: false })),
          ]);
          const choices = items.map((x, i) => ({
            id: letters[i],
            letter: letters[i],
            label: `Pin ${letters[i]}`,
            isCorrect: x.isCorrect,
            anchor: x.ll,
            revealName: x.labelName,
            choiceSlug: target.slug,
          }));
          const correctCh = choices.find((c) => c.isCorrect);
          const nearestDecoyKm = Math.round(Math.min(...decoys.map((d) => haversineKm(target.ll, d.ll))));

          return {
            questionKey: qKey,
            entityKey,
            kind: 'homonym-trap',
            isPhysical: false,
            isSingleCountry: true,
            badge: `Name Twins · ${g.name}`,
            prompt: `You've heard of ${g.name} in ${inCountry(cKnown.n)} — which pin in ${inCountry(cTarget.n)} marks ${g.name}?`,
            slug: target.slug,
            flag: cTarget.flag,
            countryName: cTarget.n,
            choices,
            fame: Math.min(spec.fameMax, Math.max(spec.fameMin, g.fame)),
            nearestDecoyKm,
            hideBasemapLabels: true,
            revealAnchor: target.ll,
            revealLabel: `${g.name} (${target.region})`,
            cameraBounds: computeBoundsFromPoints(choices.map((c) => c.anchor), 2.2) || bboxToLngLatBounds(cTarget.bbox, 1.5),
            hintText: `Look for ${g.name} in ${target.region} (${cTarget.n}).`,
            revealText: `${correctCh.letter} is ${g.name}, ${cTarget.n} (${target.region})!`,
          };
        }

        // Flavor 1: Pure Trivia — NO '?' marker on the map until reveal, 4 plausible same-family countries!
        if (mode === 'triv') {
          // Avoid silly "Besides Canada, where is London (UK)?" — ask about the less-obvious twin when entries[0] is iconic!
          if (target === entries[0] && ['London', 'St. Petersburg', 'Santiago', 'Perth'].includes(g.name)) continue;
          if (!target.clue) continue;
          // Ensure clue never spoils target country name
          if (normStr(target.clue).includes(normStr(cTarget.n))) continue;
          const qKey = `hom-triv:${normStr(g.name)}:${target.slug}`;
          const entityKey = `ent:hom:${normStr(g.name)}`;
          if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;

          const entrySlugs = new Set(entries.map((e) => e.slug));
          const famSlugs = HOMONYM_FAMILIES[g.family] || HOMONYM_FAMILIES.hispanic;
          const sameFam = shuffleList(
            famSlugs
              .filter((s) => !entrySlugs.has(s))
              .map((s) => idx.countryBySlug.get(s))
              .filter(Boolean)
          );
          const sameCont = shuffleList(
            (geoData.countries || []).filter(
              (c) => !entrySlugs.has(c.s) && c.cont === cTarget.cont && !sameFam.some((f) => f.s === c.s)
            )
          );
          const decoyCountries = [...sameFam, ...sameCont];
          const correctLbl = `${cTarget.flag} ${cTarget.n}`.trim();
          const choices = finalizeChoices(
            correctLbl,
            decoyCountries.map((c) => `${c.flag} ${c.n}`.trim())
          );
          if (!choices) continue;

          const article = /^[aeiou]/i.test(g.name) ? 'an' : 'a';
          return {
            questionKey: qKey,
            entityKey,
            kind: 'homonym-trap',
            isPhysical: false,
            isSingleCountry: false,
            badge: `Name Twins · ${g.name}`,
            prompt: `Besides ${inCountry(cKnown.n)}, there is also ${article} ${g.name} that is ${target.clue}. In which country is it?`,
            slug: target.slug,
            flag: '👯',
            countryName: cTarget.n,
            choices,
            fame: Math.min(spec.fameMax, Math.max(spec.fameMin, g.fame)),
            hideBasemapLabels: true,
            questionMarker: null,
            cameraBounds: null,
            revealCameraBounds: computeBoundsFromPoints([target.ll], 5.5),
            revealAnchor: target.ll,
            revealLabel: `${g.name}, ${cTarget.n}`,
            hintText: `Think of where ${target.region} is located!`,
            revealText: `${cTarget.flag} ${cTarget.n} — ${g.name} sits in ${target.region}!`,
          };
        }
      }
    }
  }
  return null;
}

// --- 9. REGION HUB (Island or Admin-1 State/Province -> Capital / Main Hub) ---
function buildRegionHubQuestion(ctx) {
  const { geoData, idx, spec, usedKeys, recentKeys, recentSlugs, allowRecent, relaxMode } = ctx;

  // 38% chance: Island -> Main Hub City (effective fame governed by bottleneck min(island, hub) so Crete->Heraklion isn't Q2!)
  if (Math.random() < 0.38) {
    const minF = ctx.rungIndex <= 1 ? 0.88 : spec.fameMin;
    const maxF = ctx.rungIndex >= 9 ? spec.fameMax : Math.min(1, spec.fameMax + 0.04);
    const lookupHubFame = (hubName) => {
      const hits = idx.placeByNorm.get(normStr(hubName));
      return hits && hits.length ? Math.max(...hits.map((p) => p.fame)) : 0.42;
    };
    const islands = (idx.physicalByKind.get('island') || []).filter((i) => {
      if (!i.hub) return false;
      const eff = Math.min(i.fame, lookupHubFame(i.hub));
      return eff >= minF && eff <= maxF;
    });
    for (const isl of shuffleList(islands)) {
      if (normStr(isl.n).includes(normStr(isl.hub)) || normStr(isl.hub).includes(normStr(isl.n))) continue;
      const qKey = `reg-isl:${isl.id}`;
      const entityKey = `ent:${isl.id}`;
      if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;
      if (isl.slug && !isAllowedSlug(isl.slug, recentSlugs, relaxMode)) continue;

      const effFame = Math.min(isl.fame, lookupHubFame(isl.hub));
      const cEntry = idx.countryBySlug.get(isl.slug);
      const sameCountry = (idx.placesBySlug.get(isl.slug) || []).filter(
        (p) => normStr(p.n) !== normStr(isl.hub)
      );
      const sameCont = (idx.placesByCont.get(isl.cont) || []).filter((p) => normStr(p.n) !== normStr(isl.hub) && p.fame >= 0.45);
      const decoys = [...shuffleList(sameCountry), ...shuffleList(sameCont)].map((p) => p.n);
      const choices = finalizeChoices(isl.hub, decoys);
      if (!choices) continue;

      return {
        questionKey: qKey,
        entityKey,
        kind: 'region-hub',
        isPhysical: true,
        isSingleCountry: Boolean(cEntry),
        badge: `${cEntry?.n || isl.cont} · Island Hub`,
        prompt: `Which city is the main urban hub of ${formatIslandPhrase(isl.n)}?`,
        slug: isl.slug || null,
        flag: cEntry?.flag || '🏝️',
        countryName: cEntry?.n || isl.cont,
        choices,
        fame: effFame,
        hideBasemapLabels: true,
        revealAnchor: isl.ll,
        revealLabel: `${isl.hub} (${isl.n})`,
        cameraBounds: bboxToLngLatBounds(isl.bbox, 3.0) || computeBoundsFromPoints([isl.ll], 5.0),
        customOverlayGeoJson: isl.geom
          ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { role: 'target', kind: 'island' }, geometry: isl.geom }] }
          : null,
        hintText: `${isl.n} is a major island in ${cEntry?.n || isl.cont}.`,
        revealText: `${isl.hub} anchors ${isl.n}! ${isl.fact}`,
      };
    }
  }

  // Admin-1 State / Province -> Capital City (PPLA where a1 !== name)
  // Gate off Q1-Q3 (never "Capital of Bahia?" on Q2!), require world-household Admin-1 on Q4-Q5, and cap to <= 1 in Q10-Q15!
  if (ctx.rungIndex <= 2) return null;
  const lateSubKey = ctx.rungIndex >= 9 ? 'pat:late-reg-a1' : null;
  if (relaxMode === 'strict' && lateSubKey && usedKeys?.has(lateSubKey)) return null;
  const candidates = pickCountryWeightedCityCandidates(geoData, idx, spec, {
    recentSlugs,
    relaxMode,
    filterPlace: (p) => {
      if (p.fc !== 'PPLA' || !p.a1 || p.a1.length < 3) return false;
      const na = normStr(p.a1);
      const np = normStr(p.n);
      if (na === np || na.includes(np) || np.includes(na) || editDistanceLeq2(na, np)) return false;
      const wa = na.split(' ')[0];
      const wp = np.split(' ')[0];
      if (wa.length >= 5 && (wa === wp || editDistanceLeq2(wa, wp))) return false;
      if (ctx.rungIndex <= 4 && !HOUSEHOLD_ADMIN1.has(na)) return false;
      return true;
    },
  });

  for (const { country, place } of candidates) {
    const qKey = `reg-a1:${place.id}`;
    const entityKey = `ent:${place.id}`;
    if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;

    const isAngloOrNorthernCa = country.s === 'ca' && normStr(place.a1) !== 'quebec';
    let countryPlaces = (idx.placesBySlug.get(country.s) || []).filter(
      (p) =>
        p.id !== place.id &&
        p.a1 !== place.a1 &&
        (!isAngloOrNorthernCa || normStr(p.a1) !== 'quebec')
    );
    const nonCapPool = countryPlaces.filter((p) => p.fc !== 'PPLC');
    if (ctx.rungIndex >= 6 && nonCapPool.length >= 4) countryPlaces = nonCapPool;
    if (countryPlaces.length < 3) continue;
    const minPw = countryMinPairwiseKm(country);
    const decoys = selectSpatialDecoys(place, countryPlaces, {
      minKm: Math.max(minPw, spec.minKm * 0.7),
      maxKm: spec.maxKm,
      minPairwiseKm: minPw,
      avoidHighFameAbove: ctx.rungIndex >= 7 ? Math.min(0.58, place.fame + 0.20) : null,
    });
    if (!decoys) continue;

    const choices = finalizeChoices(place.n, decoys.map((d) => d.n));
    if (!choices) continue;

    return {
      questionKey: qKey,
      entityKey,
      subPatternKey: lateSubKey,
      kind: 'region-hub',
      isPhysical: Boolean(place.featBoost),
      isSingleCountry: true,
      badge: `${country.n} · Regional Capital`,
      prompt: `Which city is the capital of ${place.a1} in ${inCountry(country.n)}?`,
      slug: country.s,
      flag: country.flag,
      countryName: country.n,
      choices,
      fame: place.fame,
      hideBasemapLabels: true,
      revealAnchor: place.ll,
      revealLabel: `${place.n} (${place.a1})`,
      cameraBounds: bboxToLngLatBounds(country.bbox, 1.5),
      hintText: `${place.a1} lies in the ${compassSector(place.ll, country.center).toLowerCase()} part of ${country.n}.`,
      revealText: `${place.n} is the capital of ${place.a1}, ${country.n}!`,
    };
  }
  return null;
}

// --- 10. EPONYMOUS TWIN (Placename <-> River/Mountain/Lake/Region Connection) ---
function buildEponymousTwinQuestion(ctx) {
  const { geoData, idx, spec, usedKeys, recentKeys, recentSlugs, allowRecent, relaxMode } = ctx;
  const minF = ctx.rungIndex <= 1 ? 0.84 : ctx.rungIndex <= 4 ? Math.max(0.70, spec.fameMin) : spec.fameMin;
  const maxF = ctx.rungIndex >= 9 ? Math.min(0.56, spec.fameMax + 0.06) : Math.min(1, spec.fameMax + 0.04);
  const twins = (geoData.facts?.eponymousTwins || []).filter(
    (t) => t.fame >= minF && t.fame <= maxF
  );
  for (const item of shuffleList(twins)) {
    const qKey = `ep:${item.id}`;
    const entityKey = `ent:${item.id}`;
    if (!isFreshEntity(qKey, entityKey, { usedKeys, recentKeys, allowRecent })) continue;
    if (item.slug && !isAllowedSlug(item.slug, recentSlugs, relaxMode)) continue;

    const choices = finalizeChoices(item.answer, shuffleList(item.decoys || []));
    if (!choices) continue;
    const cEntry = item.slug ? idx.countryBySlug.get(item.slug) : null;

    return {
      questionKey: qKey,
      entityKey,
      kind: 'eponymous-twin',
      isPhysical: true,
      isSingleCountry: false,
      badge: `${cEntry?.n || 'World'} · Geo Trivia`,
      prompt: item.prompt,
      slug: item.slug || null,
      flag: cEntry?.flag || '🌍',
      countryName: cEntry?.n || 'World',
      choices,
      fame: Math.min(spec.fameMax, Math.max(spec.fameMin, item.fame)),
      hideBasemapLabels: true,
      revealAnchor: item.ll,
      revealLabel: item.answer,
      cameraBounds: computeBoundsFromPoints([item.ll], 7.0),
      hintText: `Connect the place name to the nearby river, sea, or landform in ${cEntry?.n || 'the region'}.`,
      revealText: `${item.answer}! ${item.fact}`,
    };
  }
  return null;
}

const BUILDERS = {
  'pin-hunt': buildPinHuntQuestion,
  'mystery-spot': buildMysterySpotQuestion,
  'river-city': buildRiverCityQuestion,
  'mountain-lake-sea': buildMountainLakeSeaQuestion,
  'cardinal-extreme': buildCardinalExtremeQuestion,
  'odd-one-out': buildOddOneOutQuestion,
  'coast-vs-inland': buildCoastVsInlandQuestion,
  'homonym-trap': buildHomonymTrapQuestion,
  'region-hub': buildRegionHubQuestion,
  'eponymous-twin': buildEponymousTwinQuestion,
};

/**
 * Generate one non-repeating World Geography & Placenames Millionaire question for rungIndex (0..14).
 */
export function generateGeoMillionaireQuestion(
  rungIndex,
  { geoData, usedKeys = new Set(), recentKeys = new Set(), recentSlugs = [], recentKinds = [], prevFame = null }
) {
  const ladderMeta = COW_LADDER[Math.min(COW_LADDER.length - 1, Math.max(0, rungIndex))];
  const spec = getGeoRungSpec(rungIndex);
  const idx = getGeoIndexes(geoData);

  // Track physical-geography quota so every 15-rung game features >= 4-5 physical/hydrological questions
  const physCount = recentKinds.filter((k) => PHYSICAL_KINDS.has(k)).length;
  const needPhysical = rungIndex >= 2 && rungIndex <= 9 && physCount < Math.floor((rungIndex + 2) * 0.34);

  let pool;
  if (rungIndex === 0) {
    pool = ['pin-hunt', 'mystery-spot', 'river-city', 'mountain-lake-sea', 'cardinal-extreme'];
  } else if (rungIndex === 1) {
    pool = ['pin-hunt', 'mystery-spot', 'river-city', 'mountain-lake-sea', 'cardinal-extreme', 'region-hub', 'eponymous-twin'];
  } else if (rungIndex <= 4) {
    pool = ['pin-hunt', 'mystery-spot', 'river-city', 'mountain-lake-sea', 'coast-vs-inland', 'odd-one-out', 'region-hub', 'eponymous-twin', 'cardinal-extreme'];
  } else if (rungIndex <= 8) {
    pool = ['pin-hunt', 'mystery-spot', 'river-city', 'mountain-lake-sea', 'cardinal-extreme', 'odd-one-out', 'coast-vs-inland', 'homonym-trap', 'region-hub', 'eponymous-twin'];
  } else if (rungIndex <= 12) {
    // Q10-Q13 (32k..250k): drop eponymous-twin text trivia so 32k+ stays genuinely challenging
    pool = ['pin-hunt', 'mystery-spot', 'cardinal-extreme', 'coast-vs-inland', 'odd-one-out', 'region-hub', 'homonym-trap', 'river-city', 'mountain-lake-sea'];
  } else {
    pool = ['pin-hunt', 'mystery-spot', 'cardinal-extreme', 'coast-vs-inland', 'region-hub', 'homonym-trap'];
  }

  let attempts = shuffleList(pool);
  if (needPhysical) {
    const physFirst = attempts.filter((k) => PHYSICAL_KINDS.has(k));
    const rest = attempts.filter((k) => !PHYSICAL_KINDS.has(k));
    attempts = [...physFirst, ...rest];
  } else if (rungIndex >= 10 && Math.random() < 0.5) {
    // Give pin-hunt and mystery-spot a slight front nudge half the time on hard/boss rungs without starving homonym-trap or odd-one-out
    const spatialLead = shuffleList(['pin-hunt', 'mystery-spot']).filter((k) => attempts.includes(k));
    const rest = attempts.filter((k) => !spatialLead.includes(k));
    attempts = [...spatialLead, ...rest];
  }

  const passes = [
    { allowRecent: false, relaxMode: 'strict', widenFame: 0 },
    { allowRecent: true, relaxMode: 'soft', widenFame: 0.04 },
    { allowRecent: true, relaxMode: 'full', widenFame: 0.12 },
  ];

  for (const pass of passes) {
    const effectiveMaxFame =
      pass.relaxMode === 'strict' && Number.isFinite(prevFame)
        ? Math.max(spec.fameMin + 0.03, Math.min(spec.fameMax, prevFame + 0.03))
        : Math.min(1.0, spec.fameMax + pass.widenFame);
    const passSpec = {
      ...spec,
      fameMin: Math.max(0.05, spec.fameMin - pass.widenFame),
      fameMax: effectiveMaxFame,
    };

    for (const kind of attempts) {
      if (!isAllowedKind(kind, recentKinds, pass.relaxMode)) continue;
      const builder = BUILDERS[kind];
      if (!builder) continue;
      const q = builder({
        geoData,
        idx,
        spec: passSpec,
        usedKeys,
        recentKeys,
        recentSlugs,
        recentKinds,
        allowRecent: pass.allowRecent,
        relaxMode: pass.relaxMode,
        rungIndex,
      });
      if (q) {
        usedKeys.add(q.questionKey);
        if (q.entityKey) usedKeys.add(q.entityKey);
        if (q.subPatternKey) usedKeys.add(q.subPatternKey);
        return {
          ...q,
          isGeoMillionaire: true,
          rung: ladderMeta.rung,
          cows: ladderMeta.cows,
          safe: ladderMeta.safe,
          tier: ladderMeta.tier,
        };
      }
    }
  }

  // Ultimate fallback (should never be hit with 1,794 places)
  const fallback = buildPinHuntQuestion({
    geoData,
    idx,
    spec: { ...spec, fameMin: 0.05, fameMax: 1.0, minKm: 58, maxKm: 12000 },
    usedKeys: new Set(),
    recentKeys: new Set(),
    recentSlugs: [],
    recentKinds: [],
    allowRecent: true,
    relaxMode: 'full',
    rungIndex,
  });
  return {
    ...fallback,
    isGeoMillionaire: true,
    rung: ladderMeta.rung,
    cows: ladderMeta.cows,
    safe: ladderMeta.safe,
    tier: ladderMeta.tier,
  };
}

/** Smart 50:50: on hard/boss rungs (Q11-Q15), leaves the closest spatial rival alongside the answer! */
export function applyGeoFiftyFifty(question, rungIndex = 0) {
  return applySmartFiftyFifty(question, { rungIndex, spatialMinRung: 10 });
}

/** Distance-weighted Ask the Audience simulation. */
export function generateGeoAudiencePoll(question, { eliminatedIds = new Set(), rungIndex = 0 } = {}) {
  return simulateAudiencePoll(question, {
    eliminatedIds,
    rungIndex,
    getRungProfile(r, twoLeft) {
      if (r <= 4) return { accuracy: 0.99, leadRange: twoLeft ? [76, 92] : [66, 86], baseMin: 0.3, baseSpan: 0.7, missedCorrectBoost: 0.95 };
      if (r <= 7) return { accuracy: 0.96, leadRange: twoLeft ? [68, 84] : [54, 72], baseMin: 0.3, baseSpan: 0.7, missedCorrectBoost: 0.95 };
      if (r <= 9) return { accuracy: 0.76, leadRange: twoLeft ? [58, 72] : [42, 56], baseMin: 0.3, baseSpan: 0.7, missedCorrectBoost: 0.95 };
      if (r <= 12) return { accuracy: 0.58, leadRange: twoLeft ? [52, 64] : [34, 46], baseMin: 0.3, baseSpan: 0.7, missedCorrectBoost: 0.95 };
      return { accuracy: 0.45, leadRange: twoLeft ? [50, 60] : [30, 42], baseMin: 0.3, baseSpan: 0.7, missedCorrectBoost: 0.95 };
    },
    pickWrongLead(wrongs, correct) {
      const sorted =
        correct?.anchor && wrongs.every((w) => w.anchor)
          ? [...wrongs].sort((a, b) => haversineKm(correct.anchor, a.anchor) - haversineKm(correct.anchor, b.anchor))
          : shuffleList(wrongs);
      return sorted[0];
    },
    extraWeight(c, correct) {
      if (correct?.anchor && c.anchor && !c.isCorrect) {
        return 300 / Math.max(50, haversineKm(correct.anchor, c.anchor));
      }
      return 0;
    },
  });
}

export function buildGeoPhoneFriendMessage(question, { rungIndex = 0, eliminatedIds = new Set() } = {}) {
  return simulatePhoneFriend(question, {
    rungIndex,
    eliminatedIds,
    formatChoice(ch) {
      const raw = String(ch.label || '').trim();
      const shortLbl = raw.length > 34 ? `${raw.slice(0, 32).trimEnd()}…` : raw;
      return shortLbl === `Pin ${ch.letter}` ? `Pin ${ch.letter}` : `${ch.letter} (${shortLbl})`;
    },
    dropText: 'Signal cut out — go with your gut!',
    getRungProfile(r) {
      if (r <= 4) return { correctChance: 0.99, noClueChance: 0, certRangeCorrect: [88, 98], certRangeWrong: [55, 65] };
      if (r <= 7) return { correctChance: 0.96, noClueChance: 0, certRangeCorrect: [80, 93], certRangeWrong: [54, 66] };
      if (r <= 9) return { correctChance: 0.78, noClueChance: 0.04, certRangeCorrect: [68, 84], certRangeWrong: [54, 68] };
      if (r <= 12) return { correctChance: 0.62, noClueChance: 0.12, certRangeCorrect: [55, 74], certRangeWrong: [50, 64] };
      return { correctChance: 0.48, noClueChance: 0.22, certRangeCorrect: [45, 62], certRangeWrong: [44, 58] };
    },
    buildNoClueLine(active, fmt) {
      return active.length >= 2 && Math.random() < 0.5
        ? `Oof, tough geography rung — coin flip between ${fmt(active[0])} and ${fmt(active[1])}.`
        : 'Honestly blanking on this map scan — trust your instincts!';
    },
    buildAdviceLine({ question: q, rec, pickCorrect, certainty, rungIndex: r, formatChoice: fmt }) {
      const clue = pickCorrect && q?.hintText && Math.random() < 0.65 ? ` ${q.hintText}` : '';
      if (r <= 4) return `Easy scan — lock ${fmt(rec)} (${certainty}% sure).${clue}`;
      if (r <= 9) return `My read is ${fmt(rec)} (~${certainty}% certain).${clue}`;
      return `Brutal rung, gun to my head I'd click ${fmt(rec)} (~${certainty}%).${clue}`;
    },
  });
}

export function loadGeoRecentKeys(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  return loadRecentKeys(GEO_STORAGE_RECENT_KEYS, MAX_RECENT_KEYS, storage);
}

export function recordGeoRecentKey(key, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  recordRecentKey(GEO_STORAGE_RECENT_KEYS, key, MAX_RECENT_KEYS, storage);
}

export function loadGeoHighscores(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  return loadHighscoresFor({
    storageKey: GEO_STORAGE_HIGHSCORES_KEY,
    seeded: GEO_SEEDED_HIGHSCORES,
    storage,
  });
}

export function saveGeoHighscore(
  run,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
) {
  return saveHighscoreFor({
    storageKey: GEO_STORAGE_HIGHSCORES_KEY,
    seeded: GEO_SEEDED_HIGHSCORES,
    idPrefix: 'geo-run',
    run,
    storage,
  });
}
