// @ts-check
/**
 * Lightweight constants & pure helpers shared across app.js and both Millionaire engines
 * so app.js can dynamically import src/millionaire.js and src/geo-millionaire.js on demand.
 */

export const COW_LADDER = [
  { rung: 1, cows: 100, safe: false, tier: 'easy' },
  { rung: 2, cows: 200, safe: false, tier: 'easy' },
  { rung: 3, cows: 300, safe: false, tier: 'easy' },
  { rung: 4, cows: 500, safe: false, tier: 'easy' },
  { rung: 5, cows: 1000, safe: true, tier: 'easy' },
  { rung: 6, cows: 2000, safe: false, tier: 'medium' },
  { rung: 7, cows: 4000, safe: false, tier: 'medium' },
  { rung: 8, cows: 8000, safe: false, tier: 'medium' },
  { rung: 9, cows: 16000, safe: false, tier: 'medium' },
  { rung: 10, cows: 32000, safe: true, tier: 'medium' },
  { rung: 11, cows: 64000, safe: false, tier: 'hard' },
  { rung: 12, cows: 125000, safe: false, tier: 'hard' },
  { rung: 13, cows: 250000, safe: false, tier: 'hard' },
  { rung: 14, cows: 500000, safe: false, tier: 'hard' },
  { rung: 15, cows: 1000000, safe: true, tier: 'hard' },
];

export const STORAGE_HIGHSCORES_KEY = 'lpc_millionaire_scores';
export const STORAGE_PLAYER_NAME_KEY = 'lpc_millionaire_name';
export const STORAGE_RECENT_KEYS = 'lpc_millionaire_recent';

export const GEO_STORAGE_HIGHSCORES_KEY = 'lpc_geo_millionaire_scores';
export const GEO_STORAGE_RECENT_KEYS = 'lpc_geo_millionaire_recent';

/** @param {number | string} n @returns {string} */
export function formatCows(n) {
  return Math.max(0, Number(n) || 0).toLocaleString('en-US');
}

/** @param {number} clearedCount @returns {number} */
export function getSafetyCows(clearedCount) {
  if (clearedCount >= 15) return 1000000;
  if (clearedCount >= 10) return 32000;
  if (clearedCount >= 5) return 1000;
  return 0;
}

/**
 * @template T
 * @param {T[]} arr
 * @returns {T[]}
 */
export function shuffleList(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * @param {string} storageKey
 * @param {number} maxKeys
 * @param {StorageLike | null} [storage]
 * @returns {Set<string>}
 */
export function loadRecentKeys(
  storageKey,
  maxKeys,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
) {
  if (!storage) return new Set();
  try {
    const parsed = JSON.parse(storage.getItem(storageKey) || '[]');
    return Array.isArray(parsed) ? new Set(parsed.filter(Boolean).slice(-maxKeys)) : new Set();
  } catch {
    return new Set();
  }
}

/**
 * @param {string} storageKey
 * @param {string} key
 * @param {number} maxKeys
 * @param {StorageLike | null} [storage]
 */
export function recordRecentKey(
  storageKey,
  key,
  maxKeys,
  storage = typeof localStorage !== 'undefined' ? localStorage : null
) {
  if (!storage || !key) return;
  try {
    const parsed = JSON.parse(storage.getItem(storageKey) || '[]');
    const arr = Array.isArray(parsed) ? parsed.filter((k) => k && k !== key) : [];
    arr.push(key);
    storage.setItem(storageKey, JSON.stringify(arr.slice(-maxKeys)));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * @param {HighscoreEntry[]} list
 * @returns {HighscoreEntry[]}
 */
export function sortHighscores(list) {
  return [...list].sort((a, b) => {
    if ((b.cows || 0) !== (a.cows || 0)) return (b.cows || 0) - (a.cows || 0);
    if ((a.timeMs || 0) !== (b.timeMs || 0)) return (a.timeMs || 0) - (b.timeMs || 0);
    return (b.rungReached || 0) - (a.rungReached || 0);
  });
}

/**
 * @param {StorageLike | null} [storage]
 * @returns {string}
 */
export function loadSavedPlayerName(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return 'PLAYER 1';
  try {
    const raw = storage.getItem(STORAGE_PLAYER_NAME_KEY);
    return raw ? raw.trim().slice(0, 12).toUpperCase() : 'PLAYER 1';
  } catch {
    return 'PLAYER 1';
  }
}

/**
 * @param {{ storageKey: string, seeded: HighscoreEntry[], storage?: StorageLike | null }} opts
 * @returns {HighscoreEntry[]}
 */
export function loadHighscoresFor({
  storageKey,
  seeded,
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
}) {
  let saved = [];
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(storageKey) || '[]');
      if (Array.isArray(parsed)) saved = parsed;
    } catch {
      saved = [];
    }
  }
  const byId = new Map();
  for (const item of [...seeded, ...saved]) {
    if (item && item.id) byId.set(item.id, item);
  }
  return sortHighscores([...byId.values()]);
}

/**
 * @param {{ storageKey: string, seeded: HighscoreEntry[], idPrefix?: string, run?: Partial<HighscoreEntry>, storage?: StorageLike | null }} opts
 * @returns {{ entry: HighscoreEntry, rank: number, totalRuns: number, board: HighscoreEntry[] }}
 */
export function saveHighscoreFor({
  storageKey,
  seeded,
  idPrefix = 'run',
  run,
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
}) {
  const { name, cows, rungReached, timeMs, status, lifelinesUsed = 0 } = run || {};
  const cleanName =
    String(name || 'ANONYMOUS')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 12)
      .toUpperCase() || 'ANONYMOUS';

  const entry = {
    id: `${idPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    cows: Math.max(0, Number(cows) || 0),
    rungReached: Math.max(0, Number(rungReached) || 0),
    timeMs: Math.max(100, Math.round(Number(timeMs) || 0)),
    status: status || 'CASHED OUT',
    lifelinesUsed,
    isCpu: false,
    date: new Date().toISOString().slice(0, 10),
  };

  let existing = [];
  if (storage) {
    try {
      const parsed = JSON.parse(storage.getItem(storageKey) || '[]');
      if (Array.isArray(parsed)) existing = parsed;
    } catch {
      existing = [];
    }
    const next = sortHighscores([...existing, entry]).slice(0, 50);
    storage.setItem(storageKey, JSON.stringify(next));
    storage.setItem(STORAGE_PLAYER_NAME_KEY, cleanName);
  }

  const board = loadHighscoresFor({ storageKey, seeded, storage });
  const rank = Math.max(1, board.findIndex((r) => r.id === entry.id) + 1);
  return { entry, rank, totalRuns: board.length, board };
}

/**
 * @template T
 * @param {T[] | null | undefined} arr
 * @returns {T | null}
 */
export function pickRandom(arr) {
  if (!arr || !arr.length) return null;
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

const DEG_TO_RAD = Math.PI / 180;

/**
 * @param {[number, number] | number[] | null | undefined} llA
 * @param {[number, number] | number[] | null | undefined} llB
 * @param {number} [invalidFallback]
 * @returns {number}
 */
export function haversineKm(llA, llB, invalidFallback = Infinity) {
  if (!Array.isArray(llA) || !Array.isArray(llB) || llA.length < 2 || llB.length < 2) {
    return invalidFallback;
  }
  const lat1 = llA[1] * DEG_TO_RAD;
  const lat2 = llB[1] * DEG_TO_RAD;
  const dLat = (llB[1] - llA[1]) * DEG_TO_RAD;
  const dLon = (((llB[0] - llA[0] + 540) % 360) - 180) * DEG_TO_RAD;
  const sLat = Math.sin(dLat / 2);
  const sLon = Math.sin(dLon / 2);
  const a = sLat * sLat + Math.cos(lat1) * Math.cos(lat2) * sLon * sLon;
  return 2 * 6371 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

export const FRIEND_PERSONAS = [
  'Rainbolt',
  'Zi8gzag',
  'Jake Lyons',
  'Debre',
  'Finbarr',
  'GeoPeter',
  'Plonk It Discord',
];

/**
 * @param {MillionaireQuestion | null | undefined} question
 * @param {{ rungIndex?: number, spatialMinRung?: number }} [opts]
 * @returns {Set<string>}
 */
export function applySmartFiftyFifty(question, { rungIndex = 0, spatialMinRung = 10 } = {}) {
  const choices = question?.choices || [];
  const correct = choices.find((c) => c.isCorrect);
  const wrongs = choices.filter((c) => !c.isCorrect);
  if (!correct || wrongs.length < 2) return new Set();

  let keepWrong = null;
  if (rungIndex >= spatialMinRung && correct.anchor && wrongs.every((w) => w.anchor)) {
    const sorted = [...wrongs].sort(
      (a, b) => haversineKm(correct.anchor, a.anchor) - haversineKm(correct.anchor, b.anchor)
    );
    keepWrong = sorted[0];
  } else {
    keepWrong = pickRandom(wrongs);
  }
  const toEliminate = wrongs.filter((w) => w.id !== keepWrong.id).slice(0, 2);
  return new Set(toEliminate.map((w) => w.id));
}

/**
 * @param {MillionaireQuestion | null | undefined} question
 * @param {{ eliminatedIds?: Set<string>, rungIndex?: number, getRungProfile: (rungIndex: number, twoLeft: boolean) => { accuracy: number, leadRange: [number, number], baseMin?: number, baseSpan?: number, missedCorrectBoost?: number }, pickWrongLead?: ((wrongs: MillionaireChoice[], correct?: MillionaireChoice) => MillionaireChoice | null | undefined) | null, extraWeight?: ((choice: MillionaireChoice, correct: MillionaireChoice | undefined, correctLeads: boolean) => number) | null }} opts
 * @returns {AudiencePollResult}
 */
export function simulateAudiencePoll(
  question,
  {
    eliminatedIds = new Set(),
    rungIndex = 0,
    getRungProfile,
    pickWrongLead = null,
    extraWeight = null,
  } = /** @type {any} */ ({})
) {
  const poll = { A: 0, B: 0, C: 0, D: 0 };
  const active = (question?.choices || []).filter((c) => !eliminatedIds?.has(c.id));
  if (!active.length) return poll;
  if (active.length === 1) {
    poll[active[0].id] = 100;
    return poll;
  }

  const correct = active.find((c) => c.isCorrect);
  const wrongs = active.filter((c) => !c.isCorrect);
  const {
    accuracy,
    leadRange,
    baseMin = 0.25,
    baseSpan = 1,
    missedCorrectBoost = 0.9,
  } = getRungProfile(rungIndex, active.length === 2);

  const correctLeads = Boolean(correct && (!wrongs.length || Math.random() < accuracy));
  const leadChoice = correctLeads
    ? correct
    : (pickWrongLead ? pickWrongLead(wrongs, correct) : pickRandom(wrongs)) || active[0];
  const leadPct = randInt(leadRange[0], leadRange[1]);

  const remaining = active.filter((c) => c.id !== leadChoice.id);
  const minPerChoice = 1;
  const budget = 100 - leadPct - minPerChoice * remaining.length;
  const rawWeights = remaining.map((c) => {
    let w = baseMin + Math.random() * baseSpan;
    if (!correctLeads && c.isCorrect) w += missedCorrectBoost;
    if (extraWeight) w += extraWeight(c, correct, correctLeads);
    return w;
  });
  const weightSum = rawWeights.reduce((a, b) => a + b, 0) || 1;

  poll[leadChoice.id] = leadPct;
  let allocated = leadPct;
  remaining.forEach((c, idx) => {
    const isLast = idx === remaining.length - 1;
    let val;
    if (isLast) {
      val = 100 - allocated;
    } else {
      val = minPerChoice + Math.round((budget * rawWeights[idx]) / weightSum);
      const reserveAfter = minPerChoice * (remaining.length - 1 - idx);
      val = Math.max(minPerChoice, Math.min(val, 100 - allocated - reserveAfter));
    }
    poll[c.id] = val;
    allocated += val;
  });

  return poll;
}

/**
 * @param {MillionaireQuestion | null | undefined} question
 * @param {{ rungIndex?: number, eliminatedIds?: Set<string>, getRungProfile: (rungIndex: number) => { correctChance: number, noClueChance: number, certRangeCorrect: [number, number], certRangeWrong: [number, number] }, formatChoice: (choice: MillionaireChoice) => string, dropText: string, buildNoClueLine: (active: MillionaireChoice[], formatChoice: (choice: MillionaireChoice) => string) => string, buildAdviceLine: (ctx: { question: MillionaireQuestion | null | undefined, active: MillionaireChoice[], rec: MillionaireChoice, pickCorrect: boolean, certainty: number, rungIndex: number, formatChoice: (choice: MillionaireChoice) => string }) => string }} opts
 * @returns {PhoneFriendResult}
 */
export function simulatePhoneFriend(
  question,
  {
    rungIndex = 0,
    eliminatedIds = new Set(),
    getRungProfile,
    formatChoice,
    dropText,
    buildNoClueLine,
    buildAdviceLine,
  } = /** @type {any} */ ({})
) {
  const persona = pickRandom(FRIEND_PERSONAS) || 'GeoGuessr Friend';
  const active = (question?.choices || []).filter((c) => !eliminatedIds?.has(c.id));
  if (!active.length) {
    return {
      persona,
      recommendedId: null,
      certainty: 0,
      text: `${persona}: "${dropText}"`,
    };
  }

  const { correctChance, noClueChance, certRangeCorrect, certRangeWrong } = getRungProfile(rungIndex);
  const roll = Math.random();
  if (roll < noClueChance) {
    return {
      persona,
      recommendedId: null,
      certainty: 0,
      text: `${persona}: "${buildNoClueLine(active, formatChoice)}"`,
    };
  }

  const correct = active.find((c) => c.isCorrect);
  const wrongs = active.filter((c) => !c.isCorrect);
  const pickCorrect = Boolean(correct && (!wrongs.length || roll < noClueChance + correctChance));
  const rec = pickCorrect ? correct : pickRandom(wrongs) || active[0];
  const [cMin, cMax] = pickCorrect ? certRangeCorrect : certRangeWrong;
  const certainty = randInt(cMin, cMax);

  const line = buildAdviceLine({
    question,
    active,
    rec,
    pickCorrect,
    certainty,
    rungIndex,
    formatChoice,
  });

  return {
    persona,
    recommendedId: rec.id,
    certainty,
    text: `${persona}: "${line}"`,
  };
}
