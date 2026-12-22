/**
 * Cloudflare Pages Function: /api/question-rating
 * POST -> upsert anonymous 1-3 star question rating into D1 `question_ratings`
 */

import { normalizeQuestionRatingPayload } from '../../lib/question-ratings.js';
import { getClientIpHash, jsonResponse, readJsonBody, sha256Short } from '../../lib/api-utils.js';

export async function onRequestPost({ request, env }) {
  const { ok: jsonOk, body } = await readJsonBody(request);
  if (!jsonOk) {
    return jsonResponse({ ok: false, error: 'Invalid JSON' }, 400);
  }

  const parsed = normalizeQuestionRatingPayload(body);
  if (!parsed.ok) {
    return jsonResponse({ ok: false, error: parsed.error }, 400);
  }

  const [voterHash, ipHash] = await Promise.all([
    sha256Short(`voter:${parsed.voterId}`),
    getClientIpHash(request, 'areacodesgg-qrating-v1'),
  ]);

  try {
    const rateRow = await env.DB.prepare(
      `SELECT COUNT(*) AS c FROM question_ratings
       WHERE ip_hash = ? AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour')`
    )
      .bind(ipHash)
      .first();
    if ((Number(rateRow?.c) || 0) >= 240) {
      return jsonResponse({ ok: false, error: 'Rate limit exceeded' }, 429);
    }

    await env.DB.prepare(
      `INSERT INTO question_ratings (voter_hash, ip_hash, mode, question_key, kind, slug, rung, rating, prompt_preview)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(voter_hash, mode, question_key) DO UPDATE SET
         rating = excluded.rating,
         rung = excluded.rung,
         prompt_preview = COALESCE(excluded.prompt_preview, question_ratings.prompt_preview),
         ip_hash = excluded.ip_hash,
         created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
    )
      .bind(
        voterHash,
        ipHash,
        parsed.mode,
        parsed.questionKey,
        parsed.kind,
        parsed.slug,
        parsed.rung,
        parsed.rating,
        parsed.promptPreview
      )
      .run();

    return jsonResponse(
      {
        ok: true,
        mode: parsed.mode,
        questionKey: parsed.questionKey,
        rating: parsed.rating,
      },
      200
    );
  } catch (err) {
    console.error(JSON.stringify({ event: 'question_rating_post_error', error: String(err?.message || err) }));
    return jsonResponse({ ok: false }, 500);
  }
}
