/**
 * Cloudflare Pages Function: /api/poll
 * GET  -> aggregated pairwise votes + Bradley-Terry findability standings
 * POST -> upsert anonymous pairwise vote (rate-limited by hashed IP, validated by slug)
 */

import { computePollStandings, normalizeVotePayload } from '../../lib/poll-stats.js';
import { getClientIpHash, jsonResponse, readJsonBody, sha256Short } from '../../lib/api-utils.js';

async function queryPollSummary(env) {
  const [pairRes, totalsRow] = await Promise.all([
    env.DB.prepare(
      `SELECT slug_a, slug_b,
              SUM(CASE WHEN outcome = 'a_easier' THEN 1 ELSE 0 END) AS a_easier,
              SUM(CASE WHEN outcome = 'b_easier' THEN 1 ELSE 0 END) AS b_easier,
              SUM(CASE WHEN outcome = 'tie' THEN 1 ELSE 0 END) AS ties,
              COUNT(*) AS total
       FROM findability_votes
       GROUP BY slug_a, slug_b
       ORDER BY total DESC`
    ).all(),
    env.DB.prepare(
      `SELECT COUNT(*) AS total_votes,
              COUNT(DISTINCT voter_hash) AS unique_voters,
              SUM(CASE WHEN outcome = 'tie' THEN 1 ELSE 0 END) AS total_ties
       FROM findability_votes`
    ).first(),
  ]);

  const pairs = pairRes?.results || [];
  const countries = computePollStandings(pairs);
  return {
    totalVotes: Number(totalsRow?.total_votes) || 0,
    uniqueVoters: Number(totalsRow?.unique_voters) || 0,
    totalTies: Number(totalsRow?.total_ties) || 0,
    countries,
    pairs,
  };
}

export async function onRequestGet({ env }) {
  try {
    const summary = await queryPollSummary(env);
    return jsonResponse(
      { ok: true, ...summary },
      200,
      { 'Cache-Control': 'no-store' }
    );
  } catch (err) {
    console.error(JSON.stringify({ event: 'poll_get_error', error: String(err?.message || err) }));
    return jsonResponse({ ok: false, error: 'Database unavailable' }, 500);
  }
}

export async function onRequestPost({ request, env }) {
  const { ok: jsonOk, body } = await readJsonBody(request);
  if (!jsonOk) {
    return jsonResponse({ ok: false, error: 'Invalid JSON' }, 400);
  }

  const parsed = normalizeVotePayload(body);
  if (!parsed.ok) {
    return jsonResponse({ ok: false, error: parsed.error }, 400);
  }

  const [voterHash, ipHash] = await Promise.all([
    sha256Short(`voter:${parsed.voterId}`),
    getClientIpHash(request, 'areacodesgg-poll-v1'),
  ]);

  try {
    const rateRow = await env.DB.prepare(
      `SELECT COUNT(*) AS recent_cnt
       FROM findability_votes
       WHERE ip_hash = ? AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 hour')`
    )
      .bind(ipHash)
      .first();

    if ((Number(rateRow?.recent_cnt) || 0) >= 120) {
      return jsonResponse({ ok: false, error: 'Rate limit exceeded — try again shortly' }, 429);
    }

    await env.DB.prepare(
      `INSERT INTO findability_votes (voter_hash, ip_hash, slug_a, slug_b, outcome, source)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(voter_hash, slug_a, slug_b) DO UPDATE SET
         outcome = excluded.outcome,
         source = excluded.source,
         created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
    )
      .bind(voterHash, ipHash, parsed.slug_a, parsed.slug_b, parsed.outcome, parsed.source)
      .run();

    const summary = await queryPollSummary(env);

    console.log(
      JSON.stringify({
        event: 'poll_vote',
        slug_a: parsed.slug_a,
        slug_b: parsed.slug_b,
        outcome: parsed.outcome,
        source: parsed.source,
      })
    );

    return jsonResponse({ ok: true, ...summary }, 200, { 'Cache-Control': 'no-store' });
  } catch (err) {
    console.error(JSON.stringify({ event: 'poll_post_error', error: String(err?.message || err) }));
    return jsonResponse({ ok: false, error: 'Failed to record vote' }, 500);
  }
}
