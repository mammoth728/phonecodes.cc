/**
 * Cloudflare Pages Function: /api/feedback
 * POST -> save anonymous community feedback / fix suggestions to private D1 table.
 * No public GET endpoint so free-text notes remain private to maintainers.
 */

import { normalizeFeedbackPayload } from '../../lib/feedback.js';
import { getClientIpHash, jsonResponse, readJsonBody } from '../../lib/api-utils.js';

export async function onRequestPost({ request, env }) {
  const { ok: jsonOk, body } = await readJsonBody(request);
  if (!jsonOk) {
    return jsonResponse({ ok: false, error: 'Invalid JSON' }, 400);
  }

  const parsed = normalizeFeedbackPayload(body);
  if (!parsed.ok) {
    return jsonResponse({ ok: false, error: parsed.error }, 400);
  }

  const ipHash = await getClientIpHash(request, 'areacodesgg-feedback-v1');

  try {
    const rateRow = await env.DB.prepare(
      `SELECT COUNT(*) AS recent_cnt
       FROM community_feedback
       WHERE ip_hash = ? AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour')`
    )
      .bind(ipHash)
      .first();

    if ((Number(rateRow?.recent_cnt) || 0) >= 10) {
      return jsonResponse({ ok: false, error: 'Feedback limit reached (10/hr) — please try again later' }, 429);
    }

    const res = await env.DB.prepare(
      `INSERT INTO community_feedback (ip_hash, category, country_slug, area_code, handle, message)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(
        ipHash,
        parsed.category,
        parsed.country_slug,
        parsed.area_code,
        parsed.handle,
        parsed.message
      )
      .run();

    const id = Number(res?.meta?.last_row_id) || null;
    console.log(
      JSON.stringify({
        event: 'feedback_submitted',
        id,
        category: parsed.category,
        country_slug: parsed.country_slug,
      })
    );

    return jsonResponse({ ok: true, id }, 200);
  } catch (err) {
    console.error(JSON.stringify({ event: 'feedback_post_error', error: String(err?.message || err) }));
    return jsonResponse({ ok: false, error: 'Failed to save feedback' }, 500);
  }
}
