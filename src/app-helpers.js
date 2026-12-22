// @ts-check
import { buildGroups } from '../lib/map-core.js';
import { getCountryContinent } from './regions.js';

export const STORAGE_PROGRESS_KEY = 'lpc_progress';
export const STORAGE_DECK_RATINGS_KEY = 'lpc_deck_ratings';
export const STORAGE_CUSTOM_ORDER_KEY = 'lpc_custom_country_order';
export const CREATOR_PROFILE_URL = 'https://www.geoguessr.com/user/6a14984e0f49baf293f42303';

export const WORLD_CALLING_CODES_ENTRY = {
  slug: 'world',
  country: 'World Calling Codes',
  shortName: 'Calling Codes',
  flag: '🌍',
  callingCode: '',
  availablePrefixLens: ['custom'],
  defaultPrefixLen: 'custom',
  noNumericPattern: true,
};

/**
 * @param {StorageLike | null} [storage]
 * @returns {UserProgress}
 */
export function loadProgress(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return { xp: 0, countries: {}, decks: {}, speedruns: {} };
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_PROGRESS_KEY) || '{}');
    return {
      xp: Number(parsed.xp) || 0,
      countries: parsed.countries && typeof parsed.countries === 'object' ? parsed.countries : {},
      decks: parsed.decks && typeof parsed.decks === 'object' ? parsed.decks : {},
      speedruns: parsed.speedruns && typeof parsed.speedruns === 'object' ? parsed.speedruns : {},
    };
  } catch {
    return { xp: 0, countries: {}, decks: {}, speedruns: {} };
  }
}

/**
 * @param {UserProgress | null | undefined} progress
 * @param {StorageLike | null} [storage]
 */
export function saveProgress(
  progress,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
) {
  if (!storage || !progress || typeof progress !== 'object') return;
  storage.setItem(STORAGE_PROGRESS_KEY, JSON.stringify(progress));
}

/**
 * @param {StorageLike | null} [storage]
 * @returns {Record<string, number>}
 */
export function loadMyDeckRatings(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return {};
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_DECK_RATINGS_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * @param {Record<string, number> | null | undefined} map
 * @param {StorageLike | null} [storage]
 */
export function saveMyDeckRatings(
  map,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
) {
  if (!storage || !map || typeof map !== 'object') return;
  try {
    storage.setItem(STORAGE_DECK_RATINGS_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

/**
 * @param {StorageLike | null} [storage]
 * @returns {string[]}
 */
export function loadCustomCountryOrder(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return [];
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_CUSTOM_ORDER_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((s) => typeof s === 'string' && s.trim()) : [];
  } catch {
    return [];
  }
}

/**
 * @param {string[] | null | undefined} slugs
 * @param {StorageLike | null} [storage]
 */
export function saveCustomCountryOrder(
  slugs,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
) {
  if (!storage) return;
  try {
    if (!Array.isArray(slugs) || slugs.length === 0) {
      if (typeof storage.removeItem === 'function') {
        storage.removeItem(STORAGE_CUSTOM_ORDER_KEY);
      } else {
        storage.setItem(STORAGE_CUSTOM_ORDER_KEY, '[]');
      }
      return;
    }
    const clean = [...new Set(slugs.filter((s) => typeof s === 'string' && s.length > 0))];
    storage.setItem(STORAGE_CUSTOM_ORDER_KEY, JSON.stringify(clean));
  } catch {
    // ignore quota errors
  }
}

/**
 * Resolves a custom slug order over the full country catalog, preserving default EV order for any unlisted slugs.
 * @param {CountryEntry[]} countries
 * @param {string[]} [savedOrder]
 * @returns {CountryEntry[]}
 */
export function resolveCountryOrder(countries, savedOrder = []) {
  const defaultSorted = [...(countries || [])].sort(
    (a, b) =>
      (b.evKnapsack ?? b.evValue ?? 0) - (a.evKnapsack ?? a.evValue ?? 0) ||
      a.country.localeCompare(b.country)
  );
  if (!Array.isArray(savedOrder) || !savedOrder.length) return defaultSorted;
  const bySlug = new Map(defaultSorted.map((c) => [c.slug, c]));
  const ordered = [];
  const seen = new Set();
  for (const slug of savedOrder) {
    const c = bySlug.get(slug);
    if (c && !seen.has(slug)) {
      ordered.push(c);
      seen.add(slug);
    }
  }
  for (const c of defaultSorted) {
    if (!seen.has(c.slug)) {
      ordered.push(c);
      seen.add(c.slug);
    }
  }
  return ordered;
}

/**
 * Moves `slug` before or after `targetSlug` in `orderSlugs` without mutating the input array.
 * @param {string[]} orderSlugs
 * @param {string} slug
 * @param {string} targetSlug
 * @param {'before' | 'after'} [position]
 * @returns {string[]}
 */
export function moveCountryInOrder(orderSlugs, slug, targetSlug, position = 'before') {
  if (!slug || !targetSlug || slug === targetSlug) return [...orderSlugs];
  const next = orderSlugs.filter((s) => s !== slug);
  const targetIdx = next.indexOf(targetSlug);
  if (targetIdx === -1) return [...orderSlugs];
  const insertIdx = position === 'after' ? targetIdx + 1 : targetIdx;
  next.splice(insertIdx, 0, slug);
  return next;
}

/**
 * @param {unknown} str
 * @returns {string}
 */
export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** @returns {boolean} */
export function isMobileViewport() {
  return window.innerWidth < 900;
}

export function getWorldCamera() {
  return {
    center: [12, 24],
    zoom: isMobileViewport() ? 1.15 : 1.75,
  };
}

export function getStudyFitPadding(isGroupFocused = false) {
  if (isMobileViewport()) {
    return { top: 72, right: 24, bottom: 136, left: 24 };
  }
  const p = isGroupFocused ? 52 : 34;
  return { top: 68, right: p, bottom: 48, left: p };
}

export function getQuizFitPadding() {
  if (isMobileViewport()) {
    return { top: 205, right: 16, bottom: 88, left: 16 };
  }
  return { top: 118, right: 34, bottom: 34, left: 34 };
}

/** @param {CountryEntry} entry */
export function getDefaultPreset(entry) {
  const lens = entry.availablePrefixLens || [entry.defaultPrefixLen || 1];
  const minLen = lens[0];
  if (entry.noZoneView || (entry.featureCount <= 12 && lens.length === 1)) {
    return { prefixLen: entry.defaultPrefixLen ?? minLen, level: 'detailed' };
  }
  return { prefixLen: minLen, level: 'zones' };
}

/**
 * @param {number} ms
 * @returns {string}
 */
export function formatDurationMs(ms) {
  const safeMs = Math.max(0, ms);
  const totalSec = safeMs / 1000;
  if (totalSec < 60) {
    return `${totalSec.toFixed(1)}s`;
  }
  const mins = Math.floor(totalSec / 60);
  const rem = (totalSec % 60).toFixed(1).padStart(4, '0');
  return `${mins}:${rem}`;
}

/**
 * @param {StorageLike | null} [storage]
 * @returns {string}
 */
export function getOrCreateAnonId(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  let anonId = storage.getItem('acgg.anonId');
  if (!anonId) {
    anonId =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    storage.setItem('acgg.anonId', anonId);
  }
  return anonId;
}

/**
 * @param {QuizFeature[]} candidates
 * @returns {QuizFeature}
 */
export function pickCentralFeature(candidates) {
  let sumLat = 0;
  let sumLon = 0;
  for (const f of candidates) {
    sumLat += f.label[1];
    sumLon += f.label[0];
  }
  const avgLat = sumLat / candidates.length;
  const avgLon = sumLon / candidates.length;

  let best = candidates[0];
  let bestScore = Infinity;
  for (const f of candidates) {
    const dSq = (f.label[1] - avgLat) ** 2 + (f.label[0] - avgLon) ** 2;
    const score = dSq / (1 + Math.min(1, f.labelRadius) * 0.45);
    if (score < bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

/**
 * @param {PrefixGroup} grp
 * @returns {Array<{ lat: number, lon: number, label: string }>}
 */
export function getZoneLabelPositions(grp) {
  const mainFeats = grp.features.filter((f) => !f.inset);
  const insetFeats = grp.features.filter((f) => f.inset);
  const positions = [];

  const primaryPool = mainFeats.length ? mainFeats : grp.features;
  if (primaryPool.length) {
    const central = pickCentralFeature(primaryPool);
    positions.push({ lat: central.label[1], lon: central.label[0], label: grp.label });
  }
  if (insetFeats.length && mainFeats.length) {
    const bestInset = [...insetFeats].sort((a, b) => b.labelRadius - a.labelRadius)[0];
    positions.push({ lat: bestInset.label[1], lon: bestInset.label[0], label: grp.label });
  }
  return positions;
}

/** @param {any} state */
export function createStateHelpers(state) {
  function getCurrentStyleKey() {
    return state.basemap === 'none' ? `none:${state.theme}` : state.basemap;
  }

  function isMapStyleReady(map, readyKey) {
    if (!map) return false;
    if (state[readyKey]) return true;
    if (map.isStyleLoaded()) {
      state[readyKey] = true;
      return true;
    }
    return false;
  }

  function getNumericPrefixLens() {
    return (state.quiz?.availablePrefixLens || []).filter((x) => typeof x === 'number');
  }

  function getScopedFeatures() {
    if (!state.quiz) return [];
    if (!state.scopePrefix) return state.quiz.features;
    return state.quiz.features.filter((f) =>
      (f.codeDigits || f.code).startsWith(state.scopePrefix)
    );
  }

  function getExploreRoutePath() {
    const path = [];
    if (state.scopePrefix) path.push(state.scopePrefix);
    if (state.activePrefix && state.activePrefix !== 'all') {
      path.push(state.activePrefix);
    }
    return path;
  }

  function getGroupName(prefix, quizObj = state.quiz) {
    if (!prefix || !quizObj?.groupNames) return '';
    return quizObj.groupNames[prefix] || '';
  }

  function formatItemWithPlace(item) {
    if (!item) return '';
    if (item.feature?.placeName) {
      const flagPrefix = item.feature.flag ? `${item.feature.flag} ` : '';
      return `${flagPrefix}${item.label} — ${item.feature.placeName}`;
    }
    const gName = item.group ? getGroupName(item.group.prefix) : '';
    return gName ? `${item.label} — ${gName}` : item.label;
  }

  function formatItemShortPlace(item) {
    if (!item) return '';
    if (item.feature?.placeName) {
      const flagPrefix = item.feature.flag ? `${item.feature.flag} ` : '';
      return `${flagPrefix}${item.label} (${item.feature.placeName})`;
    }
    const gName = item.group ? getGroupName(item.group.prefix) : '';
    return gName ? `${item.label} (${gName})` : item.label;
  }

  function getScopeGroupLabel() {
    if (!state.scopePrefix || !state.quiz) return '';
    const numLens = getNumericPrefixLens();
    const l0 = numLens[0] ?? 1;
    const topGroups = buildGroups(state.quiz.features, l0);
    return topGroups.find((g) => g.prefix === state.scopePrefix)?.label || `${state.scopePrefix}xx`;
  }

  async function fetchWorldCallingCodesQuiz() {
    if (state.worldCallingCodesQuiz) return state.worldCallingCodesQuiz;
    if (!state.callingCodeCountries.length) {
      const res = await fetch('data/calling-codes-world.json');
      if (!res.ok) throw new Error(`Failed to load calling-codes-world.json (${res.status})`);
      state.callingCodeCountries = await res.json();
    }
    const features = state.callingCodeCountries.map((c) => {
      const rawBbox = Array.isArray(c.bbox) && c.bbox.length === 4 ? c.bbox : [-10, -10, 10, 10];
      return {
        key: c.slug,
        code: c.callingCode || '',
        codeDigits: String(c.callingCode || '').replace(/\D/g, ''),
        placeName: c.shortName || c.country,
        flag: c.flag || '',
        customGroup: c.continent || getCountryContinent(c.slug),
        label: c.center || [(rawBbox[0] + rawBbox[2]) / 2, (rawBbox[1] + rawBbox[3]) / 2],
        bbox: [
          Math.max(-179.9, rawBbox[0]),
          Math.max(-84, rawBbox[1]),
          Math.min(179.9, rawBbox[2]),
          Math.min(84, rawBbox[3]),
        ],
        geometry: c.geometry,
      };
    });
    state.worldCallingCodesQuiz = {
      slug: 'world',
      country: 'International Dialing',
      shortName: '+Dial',
      availablePrefixLens: ['custom'],
      defaultPrefixLen: 'custom',
      noNumericPattern: true,
      features,
    };
    return state.worldCallingCodesQuiz;
  }

  async function fetchQuizForEntry(entry) {
    if (entry?.slug === 'world') {
      return fetchWorldCallingCodesQuiz();
    }
    if (state.quizCache.has(entry.slug)) {
      return state.quizCache.get(entry.slug);
    }
    const res = await fetch(entry.file);
    if (!res.ok) throw new Error(`Failed to load ${entry.file} (${res.status})`);
    const data = await res.json();
    state.quizCache.set(entry.slug, data);
    return data;
  }

  return {
    getCurrentStyleKey,
    isMapStyleReady,
    getNumericPrefixLens,
    getScopedFeatures,
    getExploreRoutePath,
    getGroupName,
    formatItemWithPlace,
    formatItemShortPlace,
    getScopeGroupLabel,
    fetchWorldCallingCodesQuiz,
    fetchQuizForEntry,
  };
}
