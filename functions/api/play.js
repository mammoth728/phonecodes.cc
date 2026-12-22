/**
 * Cloudflare Pages Function: /api/play
 * POST only -> anonymous Millionaire play telemetry into private D1 table `play_events`.
 * No GET: stats are read via `node scripts/read-play-stats.mjs`.
 */

import { normalizePlayPayload } from '../../lib/play-stats.js';
import { getClientIpHash, jsonResponse, readJsonBody } from '../../lib/api-utils.js';

export async function onRequestGet({ request, env }) {
  // Public, aggregate-only numbers (no per-player data).
  const url = new URL(request.url);
  const mode = url.searchParams.get('mode') === 'geography' ? 'geography' : 'areacodes';
  try {
    const row = await env.DB.prepare(
      `SELECT COUNT(DISTINCT anon_id) AS players,
              SUM(event = 'start') AS plays,
              AVG(CASE WHEN event = 'end' THEN cows END) AS avg_cows
       FROM play_events
       WHERE rung >= 1 AND mode = ?`
    )
      .bind(mode)
      .first();
    return jsonResponse(
      {
        ok: true,
        mode,
        players: Number(row?.players) || 0,
        plays: Number(row?.plays) || 0,
        avgCows: Math.round(Number(row?.avg_cows) || 0),
      },
      200,
      { 'Cache-Control': 'public, max-age=60' }
    );
  } catch {
    return jsonResponse({ ok: false }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  const { ok: jsonOk, body } = await readJsonBody(request);
  if (!jsonOk) {
    return jsonResponse({ ok: false }, 400);
  }
  const parsed = normalizePlayPayload(body);
  if (!parsed.ok) {
    return jsonResponse({ ok: false }, 400);
  }
  if (parsed.rung < 1) {
    return jsonResponse({ ok: true, skipped: true }, 200);
  }

  const ipHash = await getClientIpHash(request, 'areacodesgg-play-v1');

  try {
    const rateRow = await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM play_events
       WHERE ip_hash = ? AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour')`
    )
      .bind(ipHash)
      .first();
    if ((Number(rateRow?.c) || 0) >= 120) {
      return jsonResponse({ ok: false }, 429);
    }
    await env.DB.prepare(
      `INSERT INTO play_events (ip_hash, anon_id, mode, event, status, rung, cows, time_ms, lifelines, questions_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        ipHash,
        parsed.anon_id,
        parsed.mode,
        parsed.event,
        parsed.status,
        parsed.rung,
        parsed.cows,
        parsed.time_ms,
        parsed.lifelines,
        parsed.questions_json
      )
      .run();
    return jsonResponse({ ok: true }, 200);
  } catch (err) {
    console.error(JSON.stringify({ event: 'play_post_error', error: String(err?.message || err) }));
    return jsonResponse({ ok: false }, 500);
  }
}
