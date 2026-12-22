#!/usr/bin/env node
/**
 * Zero-dependency static dev server + local /api/poll handler for AreaCodes GG
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { computePollStandings, normalizeVotePayload } from './lib/poll-stats.js';
import { normalizeFeedbackPayload } from './lib/feedback.js';
import { aggregateDeckRatings, normalizeDeckRatingPayload } from './lib/deck-ratings.js';

const PORT = Number(process.env.PORT || 4173);
const ROOT = process.cwd();
const LOCAL_POLL_PATH = '/tmp/lpc-local-poll.json';
const LOCAL_FEEDBACK_PATH = '/tmp/lpc-local-feedback.json';
const LOCAL_DECK_RATINGS_PATH = '/tmp/lpc-local-deck-ratings.json';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

async function readLocalVotes() {
  try {
    const parsed = JSON.parse(await fs.readFile(LOCAL_POLL_PATH, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function handleLocalPoll(req, res) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
  if (req.method === 'GET') {
    const votes = await readLocalVotes();
    const byPair = new Map();
    const voters = new Set();
    for (const v of votes) {
      voters.add(v.voter_hash);
      const pk = `${v.slug_a}|${v.slug_b}`;
      let row = byPair.get(pk);
      if (!row) {
        row = { slug_a: v.slug_a, slug_b: v.slug_b, a_easier: 0, b_easier: 0, ties: 0, total: 0 };
        byPair.set(pk, row);
      }
      if (v.outcome === 'a_easier') row.a_easier += 1;
      else if (v.outcome === 'b_easier') row.b_easier += 1;
      else row.ties += 1;
      row.total += 1;
    }
    const pairs = [...byPair.values()].sort((a, b) => b.total - a.total);
    const countries = computePollStandings(pairs);
    res.writeHead(200, headers);
    res.end(
      JSON.stringify({
        ok: true,
        totalVotes: votes.length,
        uniqueVoters: voters.size,
        countries,
        pairs,
      })
    );
    return;
  }

  if (req.method === 'POST') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      res.writeHead(400, headers);
      res.end(JSON.stringify({ ok: false, error: 'Invalid JSON' }));
      return;
    }
    const parsed = normalizeVotePayload(body);
    if (!parsed.ok) {
      res.writeHead(400, headers);
      res.end(JSON.stringify({ ok: false, error: parsed.error }));
      return;
    }
    const voterHash = crypto.createHash('sha256').update(`voter:${parsed.voterId}`).digest('hex').slice(0, 16);
    const votes = await readLocalVotes();
    const idx = votes.findIndex(
      (v) => v.voter_hash === voterHash && v.slug_a === parsed.slug_a && v.slug_b === parsed.slug_b
    );
    const entry = {
      voter_hash: voterHash,
      slug_a: parsed.slug_a,
      slug_b: parsed.slug_b,
      outcome: parsed.outcome,
      source: parsed.source,
      created_at: new Date().toISOString(),
    };
    if (idx >= 0) votes[idx] = entry;
    else votes.push(entry);
    await fs.writeFile(LOCAL_POLL_PATH, JSON.stringify(votes));
    res.writeHead(200, headers);
    res.end(JSON.stringify({ ok: true, totalVotes: votes.length }));
    return;
  }

  res.writeHead(405, headers);
  res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
}

async function readLocalFeedback() {
  try {
    const parsed = JSON.parse(await fs.readFile(LOCAL_FEEDBACK_PATH, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function handleLocalFeedback(req, res) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
  if (req.method !== 'POST') {
    res.writeHead(405, headers);
    res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
    return;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    res.writeHead(400, headers);
    res.end(JSON.stringify({ ok: false, error: 'Invalid JSON' }));
    return;
  }
  const parsed = normalizeFeedbackPayload(body);
  if (!parsed.ok) {
    res.writeHead(400, headers);
    res.end(JSON.stringify({ ok: false, error: parsed.error }));
    return;
  }
  const list = await readLocalFeedback();
  const nextId = (list[list.length - 1]?.id || 0) + 1;
  list.push({
    id: nextId,
    category: parsed.category,
    country_slug: parsed.country_slug,
    area_code: parsed.area_code,
    handle: parsed.handle,
    message: parsed.message,
    created_at: new Date().toISOString(),
  });
  await fs.writeFile(LOCAL_FEEDBACK_PATH, JSON.stringify(list));
  res.writeHead(200, headers);
  res.end(JSON.stringify({ ok: true, id: nextId }));
}

async function readLocalDeckRatings() {
  try {
    const parsed = JSON.parse(await fs.readFile(LOCAL_DECK_RATINGS_PATH, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function handleLocalDeckRating(req, res) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
  const rows = await readLocalDeckRatings();

  if (req.method === 'GET') {
    const byDeck = new Map();
    for (const r of rows) {
      const cur = byDeck.get(r.deck_id) || { sum: 0, count: 0 };
      cur.sum += Number(r.rating) || 0;
      cur.count += 1;
      byDeck.set(r.deck_id, cur);
    }
    const aggRows = [...byDeck.entries()].map(([deck_id, v]) => ({
      deck_id,
      count: v.count,
      avg: v.count ? v.sum / v.count : 0,
    }));
    res.writeHead(200, headers);
    res.end(JSON.stringify({ ok: true, ratings: aggregateDeckRatings(aggRows) }));
    return;
  }

  if (req.method === 'POST') {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      res.writeHead(400, headers);
      res.end(JSON.stringify({ ok: false, error: 'Invalid JSON' }));
      return;
    }
    const parsed = normalizeDeckRatingPayload(body);
    if (!parsed.ok) {
      res.writeHead(400, headers);
      res.end(JSON.stringify({ ok: false, error: parsed.error }));
      return;
    }
    const voterHash = crypto.createHash('sha256').update(`voter:${parsed.voterId}`).digest('hex').slice(0, 16);
    const idx = rows.findIndex((r) => r.voter_hash === voterHash && r.deck_id === parsed.deckId);
    const entry = {
      voter_hash: voterHash,
      deck_id: parsed.deckId,
      rating: parsed.rating,
      created_at: new Date().toISOString(),
    };
    if (idx >= 0) rows[idx] = entry;
    else rows.push(entry);
    await fs.writeFile(LOCAL_DECK_RATINGS_PATH, JSON.stringify(rows));

    const deckRows = rows.filter((r) => r.deck_id === parsed.deckId);
    const count = deckRows.length;
    const avg = Math.round((deckRows.reduce((a, x) => a + x.rating, 0) / Math.max(1, count)) * 100) / 100;
    res.writeHead(200, headers);
    res.end(JSON.stringify({ ok: true, deckId: parsed.deckId, rating: parsed.rating, avg, count }));
    return;
  }

  res.writeHead(405, headers);
  res.end(JSON.stringify({ ok: false }));
}

const server = http.createServer(async (req, res) => {
  try {
    const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (reqPath === '/api/poll') {
      await handleLocalPoll(req, res);
      return;
    }
    if (reqPath === '/api/play') {
      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, players: 0, plays: 0, avgCows: 0 }));
        return;
      }
      res.writeHead(204);
      res.end();
      return;
    }
    if (reqPath === '/api/feedback') {
      await handleLocalFeedback(req, res);
      return;
    }
    if (reqPath === '/api/deck-rating') {
      await handleLocalDeckRating(req, res);
      return;
    }
    const safeRel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    let fullPath = path.resolve(ROOT, safeRel);

    if (!fullPath.startsWith(ROOT)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    let data;
    try {
      data = await fs.readFile(fullPath);
    } catch {
      if (path.extname(safeRel) === '') {
        fullPath = `${fullPath}.html`;
        if (!fullPath.startsWith(ROOT)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        data = await fs.readFile(fullPath);
      } else {
        throw new Error('Not found');
      }
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`phonecodes.cc running at http://127.0.0.1:${PORT}`);
});
