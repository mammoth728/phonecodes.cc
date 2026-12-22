/**
 * Cloudflare Pages Function: /api/deck-rating
 * GET  -> aggregate-only 1-5 star ratings per deck (`{ ok: true, ratings: { [deckId]: { avg, count } } }`)
 * POST -> upsert anonymous 1-5 star rating (`ON CONFLICT(voter_hash, deck_id) DO UPDATE`)
 */

import { aggregateDeckRatings, normalizeDeckRatingPayload } from '../../lib/deck-ratings.js';
import { getClientIpHash, jsonResponse, readJsonBody, sha256Short } from '../../lib/api-utils.js';

export async function onRequestGet({ env }) {
  try {
    const res = await env.DB.prepare(
      `SELECT deck_id, COUNT(*) AS count, ROUND(AVG(rating), 2) AS avg
       FROM deck_ratings
       GROUP BY deck_id`
    ).all();
    return jsonResponse(
      {
        ok: true,
        ratings: aggregateDeckRatings(res?.results || []),
      },
      200,
      { 'Cache-Control': 'public, max-age=15' }
    );
  } catch (err) {
    console.error(JSON.stringify({ event: 'deck_rating_get_error', error: String(err?.message || err) }));
    return jsonResponse({ ok: false }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  const { ok: jsonOk, body } = await readJsonBody(request);
  if (!jsonOk) {
    return jsonResponse({ ok: false, error: 'Invalid JSON' }, 400);
  }

  const parsed = normalizeDeckRatingPayload(body);
  if (!parsed.ok) {
    return jsonResponse({ ok: false, error: parsed.error }, 400);
  }

  const [voterHash, ipHash] = await Promise.all([
    sha256Short(`voter:${parsed.voterId}`),
    getClientIpHash(request, 'areacodesgg-rating-v1'),
  ]);

  try {
    const rateRow = await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM deck_ratings
       WHERE ip_hash = ? AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour')`
    )
      .bind(ipHash)
      .first();
    if ((Number(rateRow?.c) || 0) >= 120) {
      return jsonResponse({ ok: false, error: 'Rate limit exceeded' }, 429);
    }

    await env.DB.prepare(
      `INSERT INTO deck_ratings (voter_hash, ip_hash, deck_id, rating)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(voter_hash, deck_id) DO UPDATE SET
         rating = excluded.rating,
         ip_hash = excluded.ip_hash,
         created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
    )
      .bind(voterHash, ipHash, parsed.deckId, parsed.rating)
      .run();

    const agg = await env.DB.prepare(
      `SELECT COUNT(*) AS count, ROUND(AVG(rating), 2) AS avg
       FROM deck_ratings
       WHERE deck_id = ?`
    )
      .bind(parsed.deckId)
      .first();

    return jsonResponse(
      {
        ok: true,
        deckId: parsed.deckId,
        rating: parsed.rating,
        avg: Math.round((Number(agg?.avg) || parsed.rating) * 100) / 100,
        count: Number(agg?.count) || 1,
      },
      200
    );
  } catch (err) {
    console.error(JSON.stringify({ event: 'deck_rating_post_error', error: String(err?.message || err) }));
    return jsonResponse({ ok: false }, 500);
  }
}
