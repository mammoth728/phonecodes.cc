/**
 * Cloudflare Pages Function: /api/deck-play
 * POST -> anonymous Train deck play telemetry into D1 table `deck_events`.
 * GET  -> aggregate-only popularity counts per deck (no per-player data).
 */

import { normalizeDeckPlayPayload } from '../../lib/deck-stats.js';
import { getClientIpHash, jsonResponse, readJsonBody } from '../../lib/api-utils.js';

export async function onRequestGet({ env }) {
  try {
    const res = await env.DB.prepare(
      `SELECT deck_id, slug,
              SUM(event = 'start') AS starts,
              SUM(event = 'complete') AS completions,
              COUNT(DISTINCT anon_id) AS players
       FROM deck_events
       GROUP BY deck_id, slug
       ORDER BY starts DESC, completions DESC
       LIMIT 200`
    ).all();
    const decks = (res.results || []).map((r) => ({
      deckId: r.deck_id,
      slug: r.slug,
      starts: Number(r.starts) || 0,
      completions: Number(r.completions) || 0,
      players: Number(r.players) || 0,
    }));
    return jsonResponse({ ok: true, decks }, 200, { 'Cache-Control': 'public, max-age=300' });
  } catch {
    return jsonResponse({ ok: false }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  const { ok: jsonOk, body } = await readJsonBody(request);
  if (!jsonOk) {
    return jsonResponse({ ok: false }, 400);
  }
  const parsed = normalizeDeckPlayPayload(body);
  if (!parsed.ok) {
    return jsonResponse({ ok: false }, 400);
  }

  const ipHash = await getClientIpHash(request, 'areacodesgg-deck-v1');

  try {
    const rateRow = await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM deck_events
       WHERE ip_hash = ? AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour')`
    )
      .bind(ipHash)
      .first();
    if ((Number(rateRow?.c) || 0) >= 180) {
      return jsonResponse({ ok: false }, 429);
    }
    await env.DB.prepare(
      `INSERT INTO deck_events (ip_hash, anon_id, event, deck_id, slug, direction, cards, acc, time_ms, stars)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        ipHash,
        parsed.anon_id,
        parsed.event,
        parsed.deck_id,
        parsed.slug,
        parsed.direction,
        parsed.cards,
        parsed.acc,
        parsed.time_ms,
        parsed.stars
      )
      .run();
    return jsonResponse({ ok: true }, 200);
  } catch (err) {
    console.error(JSON.stringify({ event: 'deck_play_post_error', error: String(err?.message || err) }));
    return jsonResponse({ ok: false }, 500);
  }
}
