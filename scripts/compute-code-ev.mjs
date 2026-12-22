/**
 * Offline per-code value scorer ("what is actually worth memorising?").
 *
 * Think of a tiny memory budget. For every area code c we ask:
 *
 *   value(c) = mapWeight(country) x findability(country)     how often it matters at all
 *            x exposure(c)                                   how often a round lands IN this code
 *            x gain(c)                                       how many GeoGuessr points knowing it adds
 *            / cost(c)                                       how hard it is to learn
 *
 * - exposure: mostly population (GeoNames cities assigned to the code polygon, see
 *   build-code-population.mjs), softened with sqrt(area) so empty-but-huge regions
 *   (Patagonia, Yakutia) still get some rounds because Street View follows roads, not people.
 * - gain: score if you KNOW the code minus score if you only had the best blind guess for the
 *   country WITHOUT this code (leave-one-out weighted medoid of every other code). That is why a code
 *   sitting in the middle of the country (Mexico 476) is worth little even though it is 3 digits
 *   of trivia, while a far-flung populated one (Mexico 664 Tijuana, Argentina 29x, Russia 41x) is
 *   worth a lot. Score uses GeoGuessr's own curve, 5000 * exp(-d / 1492.7 km).
 * - cost: digit count, pattern orderliness of the code's group (lib/learnability.js), and how many
 *   look-alike codes compete. No-pattern countries (US, Canada) are the most expensive.
 *
 * Output:
 *   features: evScore (1-99 percentile of value), evGrade (S/A/B/C by percentile), evRank (1 = learn
 *             first within the country), evPts (raw value, expected pts per 1000 rounds per effort unit),
 *             pop (people in the code), learnScore, distCountryKm, areaKm2
 *   place-index.json: ev / evG / lr / dc / km2 / er per code
 *   countries.json: learnScore, evValue (best-15-codes efficiency, for country ordering)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGroups } from '../lib/map-core.js';
import { pathMetrics } from '../lib/learnability.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const DEG_TO_RAD = Math.PI / 180;
const EARTH_RADIUS_KM = 6371;
const KM_PER_DEG_LAT = 111.32;
const NEUTRAL_LEARN = 55;

// --- Tunable model constants -------------------------------------------------
const SCORE_SCALE_KM = 1492.7; // GeoGuessr: 5000 * exp(-d / 1492.7) on a world map
const POP_EXPONENT = 0.85; // <1 flattens megacities a little (coverage is not proportional to people)
const POP_WEIGHT = 0.85; // Fallback exposure when SV locs < MIN_SV_LOCS
const MIN_SV_LOCS = 80; // Require >= 80 assigned SV points before blending real SV exposure
const SV_HYBRID_WEIGHT = 0.45;
const POP_HYBRID_WEIGHT = 0.50;
const AREA_HYBRID_WEIGHT = 0.05;
const ZONE_GAIN_WEIGHT = 0.60; // Hierarchical gain blend for 3+ digit codes inside multi-code numeric zones
const LOCAL_GAIN_WEIGHT = 0.25; // Blend within-country region-pinpointing gain with world-scale gain
const KNAPSACK_BUDGET = 18.0; // Fixed-budget effort knapsack (~one 12-15 code study session) for country EV ranking
const ZONE_SUFFICIENT_SPREAD_KM = 140; // Below this mean internal spread, knowing the 2-digit prefix suffices
const SPREAD_FACTOR = 0.55; // mean miss when you know a code but not exactly where in it, x radius
const NO_PATTERN_LEARN = 8; // US/Canada: nothing to hang the codes on
const NO_PATTERN_COST_MULT = 2.0; // ...and no order to lean on, so every code is a standalone fact
const ALT_CODE_COST = 0.3; // each extra number on one card (212/917/646/332) is more to remember
const ITEM_OVERHEAD = 0.5; // every card costs at least this, however short the code (recall path, upkeep)
const TOP_FOR_COUNTRY_VALUE = 15;
// Learn-order redundancy: once you know a code, its neighbours add less. Siblings in the same zone are
// the most redundant (you already know roughly where the zone is), other zones only a little.
const SAME_ZONE_OVERLAP = 0.65;
const SAME_ZONE_KM = 250;
const OTHER_ZONE_OVERLAP = 0.35;
const OTHER_ZONE_KM = 60;

function haversineKm(llA, llB) {
  if (!Array.isArray(llA) || !Array.isArray(llB) || llA.length < 2 || llB.length < 2) return 0;
  const lat1 = llA[1] * DEG_TO_RAD;
  const lat2 = llB[1] * DEG_TO_RAD;
  const dLat = (llB[1] - llA[1]) * DEG_TO_RAD;
  const dLon = (((llB[0] - llA[0] + 540) % 360) - 180) * DEG_TO_RAD;
  const sLat = Math.sin(dLat / 2);
  const sLon = Math.sin(dLon / 2);
  const a = sLat * sLat + Math.cos(lat1) * Math.cos(lat2) * sLon * sLon;
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function ringAreaKm2(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return 0;
  let latSum = 0;
  for (const pt of ring) latSum += pt[1];
  const cosLat = Math.max(0.05, Math.cos((latSum / ring.length) * DEG_TO_RAD));
  const lon0 = ring[0][0];
  const lat0 = ring[0][1];
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const p1 = ring[i];
    const p2 = ring[(i + 1) % ring.length];
    const x1 = (p1[0] - lon0) * cosLat * KM_PER_DEG_LAT;
    const y1 = (p1[1] - lat0) * KM_PER_DEG_LAT;
    const x2 = (p2[0] - lon0) * cosLat * KM_PER_DEG_LAT;
    const y2 = (p2[1] - lat0) * KM_PER_DEG_LAT;
    twice += x1 * y2 - x2 * y1;
  }
  return Math.abs(twice) * 0.5;
}

function polygonAreaKm2(rings) {
  if (!Array.isArray(rings) || !rings.length) return 0;
  let area = ringAreaKm2(rings[0]);
  for (let i = 1; i < rings.length; i++) area -= ringAreaKm2(rings[i]);
  return Math.max(0, area);
}

function featureAreaKm2(geometry) {
  if (!geometry) return 0;
  if (geometry.type === 'Polygon') return polygonAreaKm2(geometry.coordinates);
  if (geometry.type === 'MultiPolygon') {
    let total = 0;
    for (const poly of geometry.coordinates || []) total += polygonAreaKm2(poly);
    return total;
  }
  return 0;
}

function computeWeightedCenter(features, areaByKey) {
  const pts = features.filter((f) => Array.isArray(f.label) && f.label.length >= 2);
  if (!pts.length) return [0, 0];
  let wSum = 0;
  let lonSum = 0;
  let latSum = 0;
  for (const f of pts) {
    const w = Math.pow(Math.max(10, areaByKey.get(f.key) || 0), 0.35);
    wSum += w;
    lonSum += f.label[0] * w;
    latSum += f.label[1] * w;
  }
  return wSum > 0 ? [lonSum / wSum, latSum / wSum] : pts[0].label.slice(0, 2);
}

function codeSortKey(f) {
  return String(f.codeDigits || f.code || '');
}

/** Same ordering Pattern mode uses: main (non-inset) features sorted by code digits. */
function orderedPoints(features) {
  return features
    .filter((f) => !f.inset && Array.isArray(f.label) && f.label.length >= 2)
    .sort((a, b) => codeSortKey(a).localeCompare(codeSortKey(b)))
    .map((f) => [f.label[0], f.label[1]]);
}

function computeCountryLearnability(entry, quiz, areaByKey) {
  const features = quiz.features || [];
  if (entry.noNumericPattern || quiz.noNumericPattern) {
    return { country: null, byGroup: {}, zone: null, patternable: false };
  }
  const lens = entry.availablePrefixLens || [entry.defaultPrefixLen || 1];
  const numLens = lens.filter((x) => typeof x === 'number');
  const byGroup = {};

  const l0Groups = buildGroups(features, lens[0]);
  const groupSets = [l0Groups];
  if (numLens.length >= 2) groupSets.push(buildGroups(features, numLens[1]));

  for (const set of groupSets) {
    for (const g of set) {
      byGroup[g.prefix] = pathMetrics(orderedPoints(g.features));
    }
  }

  // Zone-level path through L0 group centers (what Pattern mode draws on "All")
  const zoneCenters = l0Groups
    .map((g) => ({
      prefix: String(g.prefix),
      center: computeWeightedCenter(
        g.features.filter((f) => !f.inset).length ? g.features.filter((f) => !f.inset) : g.features,
        areaByKey
      ),
    }))
    .sort((a, b) => a.prefix.localeCompare(b.prefix))
    .map((z) => z.center);
  const zone = pathMetrics(zoneCenters);

  let wSum = 0;
  let sSum = 0;
  for (const g of l0Groups) {
    const m = byGroup[g.prefix];
    if (m && m.score !== null) {
      wSum += m.n;
      sSum += m.score * m.n;
    }
  }
  const groupMean = wSum > 0 ? sSum / wSum : null;

  let country;
  if (zone.score !== null && groupMean !== null) country = 0.5 * zone.score + 0.5 * groupMean;
  else if (groupMean !== null) country = groupMean;
  else if (zone.score !== null) country = zone.score;
  else country = NEUTRAL_LEARN;

  return { country: Math.round(country), byGroup, zone, patternable: true };
}

/** Digits you really have to remember (trunk 0 is not memory). */
function meaningfulDigits(f) {
  const d = String(f.codeDigits || f.code || '')
    .split(/[\/-]/)[0]
    .replace(/\D/g, '')
    .replace(/^0+/, '');
  return Math.max(1, d.length);
}

function digitCost(n) {
  if (n <= 1) return 0.55;
  if (n === 2) return 1.0;
  if (n === 3) return 1.45;
  if (n === 4) return 2.0;
  return 2.6;
}

/**
 * Value of every code in one country. Returns Map key -> {exposure, gainFrac, gainCountryFrac, gainZoneFrac, cost, value, ...}.
 */
function scoreCountry({
  entry,
  features,
  areaByKey,
  popByKey,
  svByKey,
  svAssignedLocs,
  featLearnByKey,
  zoneByKey,
  parentGroupByKey,
  mapWeight,
  findability,
  noPattern,
}) {
  const main = features.filter((f) => !f.inset && Array.isArray(f.label));
  const n = main.length;
  const out = new Map();
  if (!n) return out;

  // 1. exposure: Sign-Weighted Hybrid Exposure when SV pool has >= 80 points, else pop + sqrt(area)
  let popSum = 0;
  let sqrtAreaSum = 0;
  let svSignedSum = 0;
  const popTerm = main.map((f) => Math.pow(Math.max(0, popByKey[f.key] || 0), POP_EXPONENT));
  const areaTerm = main.map((f) => Math.sqrt(Math.max(1, areaByKey.get(f.key) || 1)));
  const useSv = svAssignedLocs >= MIN_SV_LOCS;
  const svSignedTerm = main.map((f) => {
    if (!useSv) return 0;
    const pop = Math.max(0, popByKey[f.key] || 0);
    const areaKm2 = Math.max(20, areaByKey.get(f.key) || 20);
    const density = pop / areaKm2;
    const signMult = 0.22 + 0.78 * Math.min(1, Math.log10(1 + density) / 2.6);
    return Math.max(0, svByKey[f.key] || 0) * signMult;
  });

  for (let i = 0; i < n; i++) {
    popSum += popTerm[i];
    sqrtAreaSum += areaTerm[i];
    svSignedSum += svSignedTerm[i];
  }

  const expo = main.map((_, i) => {
    const popShare = popSum > 0 ? popTerm[i] / popSum : 1 / n;
    const areaShare = sqrtAreaSum > 0 ? areaTerm[i] / sqrtAreaSum : 1 / n;
    if (useSv && svSignedSum > 0) {
      const svShare = svSignedTerm[i] / svSignedSum;
      return SV_HYBRID_WEIGHT * svShare + POP_HYBRID_WEIGHT * popShare + AREA_HYBRID_WEIGHT * areaShare;
    }
    return POP_WEIGHT * popShare + (1 - POP_WEIGHT) * areaShare;
  });
  const expoSum = expo.reduce((a, b) => a + b, 0) || 1;
  for (let i = 0; i < n; i++) expo[i] /= expoSum;

  // 2. geometry: spread inside each code, pairwise scores S[u][x] = score if you guess at x for a round in u
  const spread = main.map((f) => Math.max(3, SPREAD_FACTOR * Math.sqrt((areaByKey.get(f.key) || 0) / Math.PI)));
  const S = new Array(n);
  const D = new Array(n);
  for (let u = 0; u < n; u++) {
    S[u] = new Float64Array(n);
    D[u] = new Float64Array(n);
    for (let x = 0; x < n; x++) {
      const d = u === x ? 0 : haversineKm(main[u].label, main[x].label);
      D[u][x] = d;
      S[u][x] = Math.exp(-Math.sqrt(d * d + spread[u] * spread[u]) / SCORE_SCALE_KM);
    }
  }

  // Group main indices by hierarchical parent group prefix for gainVsZone
  const groupMembersByPrefix = new Map();
  for (let i = 0; i < n; i++) {
    const gp = parentGroupByKey.get(main[i].key);
    if (!gp) continue;
    if (!groupMembersByPrefix.has(gp)) groupMembersByPrefix.set(gp, []);
    groupMembersByPrefix.get(gp).push(i);
  }

  // 3. blind-guess objective per candidate location x, and its leave-one-out version per code
  const col = new Float64Array(n);
  for (let x = 0; x < n; x++) {
    let s = 0;
    for (let u = 0; u < n; u++) s += expo[u] * S[u][x];
    col[x] = s;
  }

  // Country "plonk" = best single blind guess over every code
  let plonk = 0;
  for (let x = 1; x < n; x++) if (col[x] > col[plonk]) plonk = x;

  // Country-relative spatial scale so compact high-meta countries (KR, TW, PL, DE, IT, TR)
  // reward internal region-pinpointing alongside raw 1492.7 km world-map distance
  let spanSqSum = 0;
  for (let u = 0; u < n; u++) spanSqSum += expo[u] * D[u][plonk] * D[u][plonk];
  const countrySpanKm = Math.max(150, Math.min(SCORE_SCALE_KM, Math.sqrt(spanSqSum)));
  const localScaleKm = Math.max(240, Math.min(SCORE_SCALE_KM, countrySpanKm * 1.6));
  const SLocal = new Array(n);
  for (let u = 0; u < n; u++) {
    SLocal[u] = new Float64Array(n);
    for (let x = 0; x < n; x++) {
      const d = D[u][x];
      SLocal[u][x] = Math.exp(-Math.sqrt(d * d + spread[u] * spread[u]) / localScaleKm);
    }
  }

  const crowding = 1 + 0.15 * Math.log(Math.max(1, n / 40));

  for (let c = 0; c < n; c++) {
    let best = -1;
    let bestX = -1;
    for (let x = 0; x < n; x++) {
      if (x === c) continue; // a blind guess cannot sit exactly on the code you are valuing
      const v = col[x] - expo[c] * S[c][x];
      if (v > best) {
        best = v;
        bestX = x;
      }
    }
    if (bestX < 0) bestX = c;
    const scoreKnown = Math.exp(-spread[c] / SCORE_SCALE_KM);
    const scoreBlind = S[c][bestX];
    const gainWorldFrac = Math.max(0, scoreKnown - scoreBlind); // fraction of a 5000-point world round
    const scoreKnownLocal = Math.exp(-spread[c] / localScaleKm);
    const gainLocalFrac = Math.max(0, scoreKnownLocal - SLocal[c][bestX]);
    const gainCountryFrac = (1 - LOCAL_GAIN_WEIGHT) * gainWorldFrac + LOCAL_GAIN_WEIGHT * gainLocalFrac;
    const f = main[c];

    // Leave-one-out gainVsZone for 3+ digit codes inside multi-code patternable groups
    let gainZoneFrac = gainCountryFrac;
    const parentPrefix = parentGroupByKey.get(f.key);
    const groupIdxs = parentPrefix ? groupMembersByPrefix.get(parentPrefix) : null;
    if (!noPattern && groupIdxs && groupIdxs.length >= 2 && meaningfulDigits(f) >= 3) {
      let bestZoneVal = -1;
      let bestZoneX = -1;
      for (const x of groupIdxs) {
        if (x === c) continue; // CRITICAL: exclude c itself so zone medoids don't get 0 gain
        let v = 0;
        for (const u of groupIdxs) {
          if (u === c) continue;
          v += expo[u] * S[u][x];
        }
        if (v > bestZoneVal) {
          bestZoneVal = v;
          bestZoneX = x;
        }
      }
      if (bestZoneX >= 0) {
        gainZoneFrac = Math.max(0, scoreKnown - S[c][bestZoneX]);
      }
    }

    const useZoneBlend = !noPattern && groupIdxs && groupIdxs.length >= 2 && meaningfulDigits(f) >= 3;
    const prominenceFloor = Math.min(0.08, 0.03 * expo[c] * Math.sqrt(n));
    const effectiveGainFrac =
      (useZoneBlend
        ? (1 - ZONE_GAIN_WEIGHT) * gainCountryFrac + ZONE_GAIN_WEIGHT * gainZoneFrac
        : gainCountryFrac) + prominenceFloor;

    const lrRaw = featLearnByKey.get(f.key);
    const lr = noPattern ? NO_PATTERN_LEARN : (lrRaw ?? NEUTRAL_LEARN);
    const altCodes = Math.min(4, String(f.code || '').split('/').length);
    const altMult = 1 + ALT_CODE_COST * (altCodes - 1);
    const patternCost = (1.75 - 1.15 * (lr / 100)) * (noPattern ? NO_PATTERN_COST_MULT : 1);
    const cost = ITEM_OVERHEAD + digitCost(meaningfulDigits(f)) * patternCost * crowding * altMult;

    const reach = mapWeight * findability * expo[c];
    const value = (reach * effectiveGainFrac) / cost;
    out.set(f.key, {
      exposure: expo[c],
      gainFrac: effectiveGainFrac,
      gainCountryFrac,
      gainZoneFrac,
      blindKm: Math.round(D[c][bestX]),
      cost,
      value,
      pts: value * 5000 * 1000 / 100, // pts per 1000 rounds per effort unit (mapWeight is a percent)
    });
  }

  out.plonkKey = main[plonk].key;
  out.groupEv = {};

  // Compute group-level spread & EV diagnostics for parent groups (and L0 groups via caller)
  for (const [gp, idxs] of groupMembersByPrefix.entries()) {
    if (idxs.length <= 1) {
      const i0 = idxs[0];
      const s0 = out.get(main[i0].key);
      out.groupEv[gp] = {
        gainPts: Math.round((s0?.gainZoneFrac ?? 0) * 5000),
        spreadKm: Math.round(spread[i0] || 0),
        zoneSufficient: false,
      };
      continue;
    }
    let groupExpoSum = 0;
    for (const i of idxs) groupExpoSum += expo[i];
    let medoidX = idxs[0];
    let bestMedoidScore = -1;
    for (const x of idxs) {
      let sc = 0;
      for (const u of idxs) sc += expo[u] * S[u][x];
      if (sc > bestMedoidScore) {
        bestMedoidScore = sc;
        medoidX = x;
      }
    }
    let weightedDist = 0;
    let weightedGain = 0;
    for (const u of idxs) {
      const w = groupExpoSum > 0 ? expo[u] / groupExpoSum : 1 / idxs.length;
      weightedDist += w * D[u][medoidX];
      weightedGain += w * (out.get(main[u].key)?.gainZoneFrac ?? 0);
    }
    out.groupEv[gp] = {
      gainPts: Math.round(weightedGain * 5000),
      spreadKm: Math.round(weightedDist),
      zoneSufficient: idxs.length > 1 && weightedDist < ZONE_SUFFICIENT_SPREAD_KM,
    };
  }

  // 4. Learn order: greedy by value, discounting codes that sit next to ones already picked
  const valueOf = main.map((f) => out.get(f.key).value);
  const picked = [];
  const remaining = new Set(main.map((_, i) => i));
  const order = [];
  while (remaining.size) {
    let bestI = -1;
    let bestAdj = -1;
    let bestMult = 1;
    for (const i of remaining) {
      let mult = 1;
      for (const p of picked) {
        const same = zoneByKey.get(main[i].key) === zoneByKey.get(main[p].key);
        const overlap = same ? SAME_ZONE_OVERLAP : OTHER_ZONE_OVERLAP;
        const km = same ? SAME_ZONE_KM : OTHER_ZONE_KM;
        mult *= 1 - overlap * Math.exp(-D[i][p] / km);
      }
      const adj = valueOf[i] * mult;
      if (adj > bestAdj) {
        bestAdj = adj;
        bestI = i;
        bestMult = mult;
      }
    }
    picked.push(bestI);
    remaining.delete(bestI);
    order.push({ key: main[bestI].key, adjValue: bestAdj, mult: bestMult });
  }
  out.order = order;
  return out;
}

async function main() {
  const countriesPath = path.join(root, 'data/countries.json');
  const countries = JSON.parse(await fs.readFile(countriesPath, 'utf8'));
  const placeIndexPath = path.join(root, 'data/place-index.json');
  const placeIndex = JSON.parse(await fs.readFile(placeIndexPath, 'utf8'));
  const editorial = JSON.parse(await fs.readFile(path.join(root, 'data/country-editorial.json'), 'utf8'));
  const population = JSON.parse(await fs.readFile(path.join(root, 'data/code-population.json'), 'utf8'));
  const compWeights = JSON.parse(await fs.readFile(path.join(root, 'data/comp-map-weights.json'), 'utf8'));
  const svExposure = JSON.parse(await fs.readFile(path.join(root, 'data/code-sv-exposure.json'), 'utf8'));
  const defaults = editorial.defaults || {};

  const loaded = [];
  const countryRows = [];
  const allValues = [];

  for (const entry of countries) {
    const filePath = path.join(root, entry.file);
    const quiz = JSON.parse(await fs.readFile(filePath, 'utf8'));
    const features = quiz.features || [];

    const areaByKey = new Map();
    for (const f of features) areaByKey.set(f.key, featureAreaKm2(f.geometry));

    const mainFeatures = features.filter((f) => !f.inset);
    const countryCenter = computeWeightedCenter(mainFeatures.length ? mainFeatures : features, areaByKey);

    const learn = computeCountryLearnability(entry, quiz, areaByKey);
    const countryLearn = learn.country ?? NEUTRAL_LEARN;
    const noPattern = !learn.patternable;

    const lens = entry.availablePrefixLens || [entry.defaultPrefixLen || 1];
    const numLens = lens.filter((x) => typeof x === 'number');
    const lowestGroups = buildGroups(features, numLens.length >= 2 ? numLens[1] : lens[0]);
    const featToLowest = new Map();
    const parentGroupByKey = new Map();
    for (const g of lowestGroups) {
      for (const f of g.features) {
        featToLowest.set(f.key, g);
        parentGroupByKey.set(f.key, g.prefix);
      }
    }
    const zoneByKey = new Map();
    for (const g of buildGroups(features, lens[0])) for (const f of g.features) zoneByKey.set(f.key, g.prefix);

    const featLearnByKey = new Map();
    for (const f of features) {
      const lowest = featToLowest.get(f.key);
      const groupLearnRaw = lowest ? learn.byGroup[lowest.prefix]?.score : null;
      const groupLearn = groupLearnRaw ?? countryLearn;
      featLearnByKey.set(f.key, Math.round(0.6 * groupLearn + 0.4 * countryLearn));
    }

    const ed = editorial.countries?.[entry.slug] || {};
    const compW = compWeights.countries?.[entry.slug]?.blendedWeight;
    const baseMapWeight = Number.isFinite(compW) && compW > 0 ? compW : (ed.mapWeight ?? defaults.mapWeight ?? 1);
    const mapWeight = Math.max(ed.mapWeightFloor ?? 0, baseMapWeight);
    const findability = ed.findability ?? defaults.findability ?? 0.6;
    const popByKey = population.countries?.[entry.slug]?.byKey || {};
    const svCountry = svExposure.countries?.[entry.slug] || {};
    const svByKey = svCountry.byKey || {};
    const svAssignedLocs = Number(svCountry.assignedLocs) || 0;

    const scored = scoreCountry({
      entry,
      features,
      areaByKey,
      popByKey,
      svByKey,
      svAssignedLocs,
      featLearnByKey,
      zoneByKey,
      parentGroupByKey,
      mapWeight,
      findability,
      noPattern,
    });

    for (const f of features) {
      const areaKm2 = Math.round(areaByKey.get(f.key) || 0);
      const s = scored.get(f.key);
      f.learnScore = featLearnByKey.get(f.key);
      f.distCountryKm = Math.round(haversineKm(f.label, countryCenter));
      f.areaKm2 = areaKm2;
      f.pop = Math.round(popByKey[f.key] || 0);
      f.svLocs = Math.round(svByKey[f.key] || 0);
      f.evGainCountryPts = s ? Math.round(s.gainCountryFrac * 5000) : 0;
      f.evGainZonePts = s ? Math.round(s.gainZoneFrac * 5000) : 0;
      f._value = s ? s.value : 0;
      f._pts = s ? s.pts : 0;
      delete f.distParentKm;
      if (s) allValues.push(f._value);
    }

    // Learn order inside the country (1 = learn first), with neighbours discounted
    const adjByKey = new Map();
    const rankByKey = new Map();
    (scored.order || []).forEach((o, i) => {
      rankByKey.set(o.key, i + 1);
      adjByKey.set(o.key, o);
    });
    const ranked = [...features].sort((a, b) => (rankByKey.get(a.key) ?? 1e9) - (rankByKey.get(b.key) ?? 1e9));
    ranked.forEach((f, i) => {
      f.evRank = rankByKey.get(f.key) ?? features.length - ranked.length + i + 1;
    });

    // Country value: Fixed-Budget Knapsack (B = 18 effort units) + pattern overview / tier realism
    let usedCost = 0;
    let knapsackGain = 0;
    for (const f of ranked) {
      if (usedCost >= KNAPSACK_BUDGET) break;
      const s = scored.get(f.key);
      const o = adjByKey.get(f.key);
      if (!s || s.cost <= 0) continue;
      const rem = KNAPSACK_BUDGET - usedCost;
      const frac = Math.min(1, rem / s.cost);
      knapsackGain += frac * mapWeight * findability * s.exposure * s.gainFrac * (o?.mult ?? 1);
      usedCost += frac * s.cost;
    }
    const l0ZoneCount = new Set(zoneByKey.values()).size;
    if (!noPattern && l0ZoneCount >= 3) knapsackGain *= 1.12;
    if ((entry.evTier || 2) >= 3) knapsackGain *= 0.55;

    const topK = ranked.slice(0, TOP_FOR_COUNTRY_VALUE);
    let topGain = 0;
    let topCost = 0;
    for (const f of topK) {
      const s = scored.get(f.key);
      const o = adjByKey.get(f.key);
      if (!s) continue;
      topGain += mapWeight * findability * s.exposure * s.gainFrac * (o?.mult ?? 1);
      topCost += s.cost;
    }
    const evValue = topCost > 0 ? topGain / topCost : 0;
    const evPayoff = topGain;

    quiz.learnability = {
      country: learn.country,
      patternable: learn.patternable,
      zone: learn.zone,
      byGroup: learn.byGroup,
    };
    quiz.groupEv = scored.groupEv || {};
    entry.learnScore = learn.country;
    entry.findability = Number(findability.toFixed(2));
    entry.evValue = Number((evValue * 1e4).toFixed(2));
    entry.evKnapsack = Number((knapsackGain * 5000 * 1000 / 100).toFixed(1));
    delete entry.phoneValueHint;
    loaded.push({ entry, filePath, quiz, scored });
    countryRows.push({
      slug: entry.slug,
      learn: learn.country,
      n: features.length,
      mapWeight: Number(mapWeight.toFixed(2)),
      findability,
      evKnapsack: entry.evKnapsack,
      evValue: entry.evValue,
      evPayoff: Number((evPayoff * 1e4).toFixed(1)),
    });
  }

  // Percentile score + grades across every code in every country
  const sortedVals = [...allValues].sort((a, b) => a - b);
  const pctRank = (v) => {
    let lo = 0;
    let hi = sortedVals.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sortedVals[mid] < v) lo = mid + 1;
      else hi = mid;
    }
    return sortedVals.length > 1 ? lo / (sortedVals.length - 1) : 0;
  };
  const scoreOf = (v) => Math.max(1, Math.min(99, Math.round(1 + 98 * pctRank(v))));

  const allScores = [];
  for (const { quiz } of loaded) {
    for (const f of quiz.features) {
      f.evScore = scoreOf(f._value);
      allScores.push(f.evScore);
    }
  }
  const sorted = [...allScores].sort((a, b) => a - b);
  const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  const cutS = pct(0.95);
  const cutA = pct(0.75);
  const cutB = pct(0.4);
  const gradeOf = (s) => (s >= cutS ? 'S' : s >= cutA ? 'A' : s >= cutB ? 'B' : 'C');

  const gradeCounts = { S: 0, A: 0, B: 0, C: 0 };
  const metricsBySlugKey = new Map();
  const rankedAll = [];

  for (const { entry, filePath, quiz } of loaded) {
    for (const f of quiz.features) {
      f.evGrade = gradeOf(f.evScore);
      f.evPts = Number(f._pts.toFixed(2));
      gradeCounts[f.evGrade] += 1;
      metricsBySlugKey.set(`${entry.slug}:${f.key}`, {
        ev: f.evScore,
        evG: f.evGrade,
        lr: f.learnScore,
        dc: f.distCountryKm,
        km2: f.areaKm2,
        er: f.evRank,
      });
      rankedAll.push({
        slug: entry.slug,
        code: f.code,
        placeName: f.placeName || '',
        evScore: f.evScore,
        evGrade: f.evGrade,
        evRank: f.evRank,
        learn: f.learnScore,
        pop: f.pop,
        pts: f._pts,
      });
      delete f._value;
      delete f._pts;
    }
    await fs.writeFile(filePath, JSON.stringify(quiz));
  }

  let matchedIndex = 0;
  for (const item of placeIndex.codes || []) {
    const m = metricsBySlugKey.get(`${item.s}:${item.k}`);
    if (!m) continue;
    item.ev = m.ev;
    item.evG = m.evG;
    item.lr = m.lr;
    item.dc = m.dc;
    item.km2 = m.km2;
    item.er = m.er;
    delete item.dp;
    matchedIndex += 1;
  }
  placeIndex.generatedAt = new Date().toISOString();
  await fs.writeFile(placeIndexPath, JSON.stringify(placeIndex));
  await fs.writeFile(countriesPath, JSON.stringify(countries, null, 2) + '\n');

  // ---- Audit output --------------------------------------------------------
  console.log('=== Value Model Audit (exposure x gain x findability / cost) ===');
  console.log(`Codes scored: ${rankedAll.length} (place-index updated: ${matchedIndex})`);
  console.log(`Percentile cuts: S>=${cutS}, A>=${cutA}, B>=${cutB}`);
  console.log(`Grades: S=${gradeCounts.S}, A=${gradeCounts.A}, B=${gradeCounts.B}, C=${gradeCounts.C}`);

  const byCountry = [...countryRows].sort((a, b) => b.evKnapsack - a.evKnapsack);
  console.log(`\nCountries by ${KNAPSACK_BUDGET}-unit knapsack EV (pts/1000 rounds):`);
  console.log(
    byCountry
      .map((r, i) => `${String(i + 1).padStart(2)}. ${r.slug.padEnd(10)} ${String(r.evKnapsack).padStart(7)} pts  (ratio ${String(r.evValue).padStart(6)}, learn ${r.learn ?? '-'}, w${r.mapWeight}, f${r.findability})`)
      .join('\n')
  );

  const byPayoff = [...countryRows].sort((a, b) => b.evPayoff - a.evPayoff);
  console.log(`\nCountries by total payoff of their best ${TOP_FOR_COUNTRY_VALUE} codes (ignoring effort):`);
  console.log(byPayoff.slice(0, 20).map((r, i) => `${String(i + 1).padStart(2)}. ${r.slug.padEnd(10)} ${String(r.evPayoff).padStart(7)}`).join('\n'));

  const show = (slug, count = 12) => {
    const sub = rankedAll.filter((x) => x.slug === slug).sort((a, b) => a.evRank - b.evRank).slice(0, count);
    console.log(`\n${slug} learn-first order:`);
    console.log(
      sub
        .map((x) => `  #${x.evRank} ${x.code} ${x.placeName.slice(0, 28).padEnd(28)} EV ${String(x.evScore).padStart(2)} [${x.evGrade}] pop ${(x.pop / 1e6).toFixed(2)}M`)
        .join('\n')
    );
  };
  for (const slug of ['mx-3digit', 'ar-3digit', 'ru-3digit', 'us', 'br', 'jp', 'fr', 'it-3digit', 'tr-3digit', 'es-3digit', 'au', 'za', 'gb', 'ca', 'de', 'cn']) {
    show(slug, slug === 'mx-3digit' || slug === 'us' || slug === 'br' ? 16 : 9);
  }

  rankedAll.sort((a, b) => b.pts - a.pts);
  console.log('\nTop 25 codes worldwide:');
  for (const x of rankedAll.slice(0, 25)) {
    console.log(`  ${x.slug}:${x.code} (${x.placeName}) EV ${x.evScore} [${x.evGrade}] learn ${x.learn}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
