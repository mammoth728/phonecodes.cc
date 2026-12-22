// @ts-check
/**
 * "Fading Stars" Leitner 5-box spaced repetition helpers + Review / Suggested Next queue.
 */

export const BOX_DAYS = [0, 1, 3, 7, 21, 60];
export const DAY_MS = 86400000;

/**
 * @param {DeckProgress | null | undefined} prevDeckProg
 * @param {{ stars: number, now?: number }} opts
 */
export function computeNextSrs(prevDeckProg, { stars, now = Date.now() }) {
  const prevBox = Number(prevDeckProg?.box) || 0;
  let box;
  let dueAt;

  if (stars === 3) {
    box = Math.min(5, prevBox + 1);
    dueAt = now + BOX_DAYS[box] * DAY_MS;
  } else if (stars === 2) {
    box = Math.max(1, prevBox || 1);
    const prevIntervalDays = BOX_DAYS[Math.max(1, box - 1)] || 1;
    dueAt = now + Math.max(2, prevIntervalDays) * DAY_MS;
  } else if (stars === 1) {
    box = Math.max(1, prevBox - 1);
    dueAt = now + BOX_DAYS[1] * DAY_MS;
  } else {
    box = 1;
    dueAt = now;
  }

  return {
    box,
    dueAt,
    lastPlayedAt: now,
    snoozedUntil: 0,
    muted: Boolean(prevDeckProg?.muted),
  };
}

export function snoozeDeck(prevDeckProg, days = 14, now = Date.now()) {
  const targetTs = now + days * DAY_MS;
  const prevDue = Number(prevDeckProg?.dueAt) || 0;
  return {
    ...(prevDeckProg || {}),
    snoozedUntil: targetTs,
    dueAt: prevDeckProg?.clears > 0 ? Math.max(prevDue, targetTs) : prevDue,
  };
}

export function muteDeck(prevDeckProg, now = Date.now()) {
  return {
    ...(prevDeckProg || {}),
    muted: true,
    mutedAt: now,
  };
}

export function unmuteDeck(prevDeckProg) {
  return {
    ...(prevDeckProg || {}),
    muted: false,
    snoozedUntil: 0,
  };
}

/**
 * @param {DeckProgress | null | undefined} deckProg
 * @param {number} [now]
 * @returns {'muted' | 'new' | 'fading' | 'fresh'}
 */
export function getDeckFreshness(deckProg, now = Date.now()) {
  if (deckProg?.muted) return 'muted';
  if (!deckProg || !deckProg.clears) return 'new';
  if (deckProg.snoozedUntil && now < deckProg.snoozedUntil) return 'fresh';
  if (deckProg.dueAt && now >= deckProg.dueAt) return 'fading';
  return 'fresh';
}

/**
 * @param {DeckEntry[]} decks
 * @param {Record<string, DeckProgress>} [deckStatsMap]
 * @param {number} [now]
 * @returns {DeckEntry[]}
 */
export function getDueDecks(decks, deckStatsMap = {}, now = Date.now()) {
  return decks
    .filter((d) => getDeckFreshness(deckStatsMap[d.id], now) === 'fading')
    .sort((a, b) => (deckStatsMap[a.id]?.dueAt || 0) - (deckStatsMap[b.id]?.dueAt || 0));
}

export function getMutedDecks(decks, deckStatsMap = {}) {
  return decks.filter((d) => Boolean(deckStatsMap[d.id]?.muted));
}

export function formatNextDueLabel(deckProg, now = Date.now()) {
  const freshness = getDeckFreshness(deckProg, now);
  if (freshness === 'muted') return 'Done forever';
  if (freshness === 'new') return 'New';
  if (freshness === 'fading') return 'Due now';
  const targetTs = Math.max(Number(deckProg?.dueAt) || 0, Number(deckProg?.snoozedUntil) || 0) || now;
  const diffMs = Math.max(0, targetTs - now);
  const hours = Math.ceil(diffMs / 3600000);
  if (hours < 24) return `Fresh · ${hours}h`;
  const days = Math.round(diffMs / DAY_MS);
  return `Fresh · ${days}d`;
}

function isEligibleSuggestion(prog, now) {
  if (!prog) return true;
  if (prog.clears > 0) return false;
  if (prog.muted) return false;
  if (prog.snoozedUntil && now < prog.snoozedUntil) return false;
  return true;
}

const WORLD_CC_PRIORITY = new Map([
  ['world:cc:core', 50],
  ['world:cc:eu', 36],
  ['world:cc:americas', 34],
  ['world:cc:apac', 32],
  ['world:cc:africa', 30],
  ['world:cc:all', 18],
]);

/**
 * @param {DeckEntry[]} decks
 * @param {Record<string, DeckProgress>} [deckStatsMap]
 * @param {number} [now]
 * @param {number} [limit]
 * @returns {Array<{ deck: DeckEntry, kind: string, reason: string }>}
 */
export function getSuggestedDecks(decks, deckStatsMap = {}, now = Date.now(), limit = 8) {
  if (!Array.isArray(decks) || !decks.length || limit <= 0) return [];

  const bySlug = new Map();
  for (const d of decks) {
    const arr = bySlug.get(d.slug) || [];
    arr.push(d);
    bySlug.set(d.slug, arr);
  }

  const practicedSlugs = new Set();
  for (const [slug, list] of bySlug) {
    if (list.some((d) => (deckStatsMap[d.id]?.clears || 0) > 0)) {
      practicedSlugs.add(slug);
    }
  }

  const levelUpPool = [];
  for (const slug of practicedSlugs) {
    const list = bySlug.get(slug) || [];
    const clearedList = list.filter((d) => (deckStatsMap[d.id]?.clears || 0) > 0);
    const hasClearedIntro = clearedList.some((d) => d.kind === 'overview' || d.kind === 'blitz');
    const hasClearedEp3 = clearedList.some((d) => d.episode === 3);
    const hasEp3 = list.some((d) => d.episode === 3);

    const countryCandidates = [];
    for (const d of list) {
      if (!isEligibleSuggestion(deckStatsMap[d.id], now)) continue;
      let bonus = 0;
      if (slug === 'world') {
        bonus = WORLD_CC_PRIORITY.get(d.id) ?? 15;
      } else {
        if (d.kind === 'blitz') bonus = 40;
        else if (d.kind === 'themed') bonus = 35;
        else if (d.episode === 3 && (d.kind === 'subzones' || d.kind === 'group')) bonus = 32;
        else if (d.id.endsWith(':exam2d')) bonus = 28;
        else if (d.kind === 'exam' && (d.cardCount || 999) <= 25) bonus = 20;
        else if (d.episode === 4) bonus = hasClearedEp3 || !hasEp3 ? 10 : -8;
        else if (d.kind === 'overview') bonus = 24;
        if (!hasClearedIntro && d.episode === 3) bonus -= 6;
      }
      const score = bonus + (d.deckEvScore || 0) * 0.4;
      const countryLabel = String(d.title || slug).split(' · ')[0];
      countryCandidates.push({
        deck: d,
        kind: 'level-up',
        reason: `Next step · ${countryLabel}`,
        score,
      });
    }
    countryCandidates.sort((a, b) => b.score - a.score || a.deck.levelNum - b.deck.levelNum);
    levelUpPool.push(...countryCandidates.slice(0, 2));
  }
  levelUpPool.sort((a, b) => b.score - a.score || a.deck.levelNum - b.deck.levelNum);

  const discoverPool = decks
    .filter(
      (d) =>
        d.evTierBadge === 'core' &&
        !practicedSlugs.has(d.slug) &&
        isEligibleSuggestion(deckStatsMap[d.id], now)
    )
    .sort(
      (a, b) =>
        (a.episode === 6 ? 1.5 : a.episode) - (b.episode === 6 ? 1.5 : b.episode) ||
        (b.deckEvScore || 0) - (a.deckEvScore || 0) ||
        a.levelNum - b.levelNum
    )
    .map((d) => ({
      deck: d,
      kind: 'discover',
      reason: 'High-value next',
      score: d.deckEvScore || 0,
    }));

  /** @type {Array<{ deck: DeckEntry, kind: string, reason: string }>} */
  const out = [];
  const usedIds = new Set();
  const slugCounts = new Map();
  /** @param {{ deck: DeckEntry, kind: string, reason: string }} item */
  const tryPush = (item) => {
    if (out.length >= limit) return false;
    const id = item.deck.id;
    const slug = item.deck.slug;
    if (usedIds.has(id)) return false;
    if ((slugCounts.get(slug) || 0) >= 2) return false;
    usedIds.add(id);
    slugCounts.set(slug, (slugCounts.get(slug) || 0) + 1);
    out.push({ deck: item.deck, kind: item.kind, reason: item.reason });
    return true;
  };

  const levelUpTarget = Math.min(4, levelUpPool.length);
  for (const item of levelUpPool) {
    if (out.length >= levelUpTarget) break;
    tryPush(item);
  }
  for (const item of discoverPool) {
    if (out.length >= limit) break;
    tryPush(item);
  }
  for (const item of levelUpPool) {
    if (out.length >= limit) break;
    tryPush(item);
  }
  return out;
}
