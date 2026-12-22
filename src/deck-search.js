/**
 * Smart multi-word tokenized search for training decks.
 * Supports multi-token AND matching (e.g. "mex 8", "br 62", "uk 01x1", "+52"),
 * prefix & full-code resolution, leading-zero tolerance, and ranked ordering.
 */

export function normalizeSearchText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const SLUG_ALIASES = {
  us: 'usa',
  gb: 'uk',
};

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getDeckSearchMeta(deck) {
  let primaryPrefix = '';
  if (
    (deck.kind === 'group' || deck.kind === 'zone-detail') &&
    Array.isArray(deck.selector?.prefixes) &&
    deck.selector.prefixes.length === 1
  ) {
    primaryPrefix = String(deck.selector.prefixes[0] || '').toLowerCase();
  } else if (deck.kind === 'subzones') {
    primaryPrefix = String(deck.id || '').split(':').pop().toLowerCase();
  }

  const numericPrefix = /^\d[\dx]*$/.test(primaryPrefix) ? primaryPrefix : '';

  const rawTitle = String(deck.title || '');
  const sepIdx = rawTitle.indexOf('·');
  const rawAfterSep = sepIdx >= 0 ? rawTitle.slice(sepIdx + 1) : rawTitle;
  const titleCode = normalizeSearchText(
    rawAfterSep.replace(/\(3-digit\)/gi, '')
  );

  const slugBase = String(deck.slug || '')
    .toLowerCase()
    .replace(/-3digit$/, '');
  const aliases = SLUG_ALIASES[slugBase] || '';
  const worldKeywords =
    deck.slug === 'world'
      ? 'dial dialing calling codes country codes phone flags africa asia europe americas world street view'
      : '';

  const titleNoSep = rawTitle.replace(/[·•–—/()]/g, ' ');
  const regionClean = String(deck.regionLabel || '').replace(/[·•–—/(),]/g, ' ');
  const callingCode = normalizeSearchText(deck.callingCode || '');

  // Deliberately omit callingCode from textHaystack so bare digits like "5"
  // do not match every Mexico deck via "+52".
  const textHaystack = normalizeSearchText(
    `${titleNoSep} ${regionClean} ${deck.country || ''} ${slugBase} ${aliases} ${deck.kind || ''} ep${deck.episode} ${worldKeywords}`
  );
  const textWords = textHaystack.split(/\s+/).filter(Boolean);

  return {
    deck,
    numericPrefix,
    titleCode,
    slugBase,
    callingCode,
    textHaystack,
    textWords,
  };
}

function scorePrefixToken(meta, token) {
  const { deck, numericPrefix, titleCode } = meta;
  const hasInnerX = /x.*\d/.test(token);
  const hasTrailingX = /x+$/.test(token);
  const digits = token.replace(/x+$/g, '');
  const digitsNoZero = digits.replace(/^0+/, '');

  if (hasInnerX) {
    if (!numericPrefix) return 0;
    if (numericPrefix === token) return 100;
    if (numericPrefix.includes(token) || titleCode.includes(token)) return 70;
    return 0;
  }

  if (numericPrefix) {
    const pHasInnerX = /x.*\d/.test(numericPrefix);
    const p = pHasInnerX ? numericPrefix : numericPrefix.replace(/x+$/g, '');
    const pNoZero = p.replace(/^0+/, '');

    if (p === digits) return 100;
    if (!digits.startsWith('0') && digitsNoZero && pNoZero === digitsNoZero) {
      return 95;
    }

    if (p.startsWith(digits)) {
      return hasTrailingX ? 65 : 80;
    }
    if (!digits.startsWith('0') && digitsNoZero && pNoZero.startsWith(digitsNoZero)) {
      return hasTrailingX ? 60 : 75;
    }

    if (!hasTrailingX && deck.kind === 'group' && digits.length > p.length) {
      if (
        digits.startsWith(p) ||
        (!digits.startsWith('0') && pNoZero && digitsNoZero.startsWith(pNoZero))
      ) {
        return 40;
      }
    }

    return 0;
  }

  // Non-prefix decks (e.g. "1-Digit", "Essentials 3"): only standalone word match
  if (!hasTrailingX && digits) {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(digits)}([^a-z0-9]|$)`);
    if (re.test(titleCode)) return 10;
  }
  return 0;
}

function scoreToken(meta, token) {
  // 1. Calling-code token (e.g. +52, +39)
  if (/^\+\d+$/.test(token)) {
    if (!meta.callingCode) return 0;
    if (meta.callingCode === token) return 100;
    if (meta.callingCode.startsWith(token)) return 70;
    return 0;
  }

  // 2. Code / prefix pattern token (e.g. 8, 8x, 83, 83x, 082x, 833, 01x1)
  if (/^\d[\dx]*$/.test(token)) {
    return scorePrefixToken(meta, token);
  }

  // 3. Text token (e.g. mex, mexico, tampico, blitz, exam, ep4, 3-digit, uk, usa)
  if (meta.slugBase === token || meta.textWords.includes(token)) return 100;
  if (meta.textWords.some((w) => w.startsWith(token))) return 80;
  if (meta.textHaystack.includes(token)) return 50;
  return 0;
}

export function searchDecks(decks, rawQuery) {
  const q = normalizeSearchText(rawQuery);
  if (!q) return decks;
  const tokens = q.split(/\s+/).filter(Boolean);
  if (!tokens.length) return decks;

  const scored = [];
  for (const deck of decks) {
    const meta = getDeckSearchMeta(deck);
    let totalScore = 0;
    let matchedAll = true;
    for (const token of tokens) {
      const s = scoreToken(meta, token);
      if (s <= 0) {
        matchedAll = false;
        break;
      }
      totalScore += s;
    }
    if (matchedAll) {
      scored.push({ deck, score: totalScore });
    }
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.deck.episode - b.deck.episode ||
      a.deck.levelNum - b.deck.levelNum
  );

  return scored.map((entry) => entry.deck);
}
