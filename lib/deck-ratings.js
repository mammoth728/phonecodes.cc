// @ts-check
/**
 * Isomorphic validation & aggregation for 1-5 star community deck ratings (/api/deck-rating).
 */

const DECK_ID_RE = /^[A-Za-z0-9:_ &()-]{2,80}$/;
const VOTER_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;

/**
 * @param {any} body
 * @returns {{ ok: false, error: string } | { ok: true, deckId: string, voterId: string, rating: number }}
 */
export function normalizeDeckRatingPayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid payload' };
  }

  const deckId = String(body.deckId || '').trim();
  if (!DECK_ID_RE.test(deckId) || !deckId.includes(':')) {
    return { ok: false, error: 'Invalid deckId' };
  }

  const voterId = String(body.voterId || '').trim();
  if (!VOTER_ID_RE.test(voterId)) {
    return { ok: false, error: 'Invalid voterId' };
  }

  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { ok: false, error: 'Rating must be an integer 1..5' };
  }

  return {
    ok: true,
    deckId,
    voterId,
    rating,
  };
}

/**
 * @param {Array<{ deck_id?: string, count?: number | string, avg?: number | string }>} [rows]
 * @returns {Record<string, { avg: number, count: number }>}
 */
export function aggregateDeckRatings(rows = []) {
  /** @type {Record<string, { avg: number, count: number }>} */
  const out = {};
  for (const r of rows) {
    const id = r?.deck_id;
    const count = Number(r?.count) || 0;
    const avg = Number(r?.avg);
    if (!id || count <= 0 || !Number.isFinite(avg)) continue;
    out[id] = {
      avg: Math.round(avg * 100) / 100,
      count,
    };
  }
  return out;
}
