// @ts-check
/**
 * Isomorphic validation for anonymous Train deck play telemetry (/api/deck-play).
 * Write endpoint logs individual events; GET exposes aggregate popularity counts only.
 */

const DIRECTIONS = new Set(['code-to-map', 'map-to-code', 'mixed']);

/**
 * @param {any} body
 * @returns {{ ok: false, error: string } | { ok: true, event: 'start' | 'complete', anon_id: string, deck_id: string, slug: string, direction: string, cards: number, acc: number, time_ms: number, stars: number }}
 */
export function normalizeDeckPlayPayload(body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Invalid payload' };

  const event = String(body.event || '').trim();
  if (event !== 'start' && event !== 'complete') {
    return { ok: false, error: 'Invalid event' };
  }

  const anonId = String(body.anonId || '').trim();
  if (!/^[a-z0-9-]{8,64}$/i.test(anonId)) {
    return { ok: false, error: 'Invalid anonId' };
  }

  const deckId = String(body.deckId || '').trim().toLowerCase();
  if (!/^[a-z0-9:_-]{2,64}$/i.test(deckId)) {
    return { ok: false, error: 'Invalid deckId' };
  }

  const slug = String(body.slug || '').trim().toLowerCase();
  if (!/^[a-z0-9-]{2,24}$/i.test(slug)) {
    return { ok: false, error: 'Invalid slug' };
  }

  const dirRaw = String(body.direction || 'code-to-map').trim().toLowerCase();
  const direction = DIRECTIONS.has(dirRaw) ? dirRaw : 'code-to-map';

  /** @param {unknown} v @param {number} min @param {number} max */
  const clamp = (v, min, max) => Math.max(min, Math.min(max, Math.round(Number(v) || 0)));
  const cards = clamp(body.cards, 1, 500);
  const acc = event === 'complete' ? clamp(body.acc, 0, 100) : 0;
  const time_ms = event === 'complete' ? clamp(body.timeMs, 0, 2 * 3600 * 1000) : 0;
  const stars = event === 'complete' ? clamp(body.stars, 0, 3) : 0;

  return {
    ok: true,
    event,
    anon_id: anonId,
    deck_id: deckId,
    slug,
    direction,
    cards,
    acc,
    time_ms,
    stars,
  };
}
