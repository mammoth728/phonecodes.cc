#!/usr/bin/env node
/**
 * Private reader for anonymous Train deck play stats (remote D1 `deck_events`).
 * Usage: node scripts/read-deck-stats.mjs
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

async function q(sql) {
  const { stdout } = await execFileAsync(
    'npx',
    ['wrangler@3', 'd1', 'execute', 'areacodesgg-poll', '--remote', '--command', sql, '--json'],
    { maxBuffer: 4 * 1024 * 1024 }
  );
  const parsed = JSON.parse(stdout);
  return (Array.isArray(parsed) ? parsed[0]?.results : parsed?.results) || [];
}

async function main() {
  const [tot] = await q(
    `SELECT SUM(event='start') AS starts, SUM(event='complete') AS completions,
            COUNT(DISTINCT anon_id) AS players,
            MIN(created_at) AS first_seen, MAX(created_at) AS last_seen
     FROM deck_events`
  );
  console.log('=== Train deck play stats (anonymous) ===');
  console.log(tot);

  console.log('\n-- Top 25 decks --');
  for (const r of await q(
    `SELECT deck_id,
            SUM(event='start') AS starts,
            SUM(event='complete') AS completions,
            COUNT(DISTINCT anon_id) AS players,
            ROUND(AVG(CASE WHEN event='complete' THEN acc END), 1) AS avg_acc,
            ROUND(AVG(CASE WHEN event='complete' THEN time_ms END)/1000.0, 1) AS avg_sec
     FROM deck_events
     GROUP BY deck_id
     ORDER BY starts DESC, completions DESC
     LIMIT 25`
  )) {
    console.log(
      `${String(r.deck_id).padEnd(22)}  starts ${String(r.starts).padStart(3)}  done ${String(r.completions).padStart(3)}  players ${String(r.players).padStart(2)}  acc ${r.avg_acc ?? '-'}%  avg ${r.avg_sec ?? '-'}s`
    );
  }

  console.log('\n-- Top 15 countries --');
  for (const r of await q(
    `SELECT slug,
            SUM(event='start') AS starts,
            SUM(event='complete') AS completions,
            COUNT(DISTINCT anon_id) AS players
     FROM deck_events
     GROUP BY slug
     ORDER BY starts DESC, completions DESC
     LIMIT 15`
  )) {
    console.log(`${String(r.slug).padEnd(12)}  starts ${r.starts}  done ${r.completions}  players ${r.players}`);
  }

  console.log('\n-- Direction breakdown --');
  for (const r of await q(
    `SELECT direction,
            SUM(event='start') AS starts,
            SUM(event='complete') AS completions
     FROM deck_events
     GROUP BY direction
     ORDER BY starts DESC`
  )) {
    console.log(`${String(r.direction).padEnd(14)}  starts ${r.starts}  done ${r.completions}`);
  }

  console.log('\n-- Per day (last 14 days) --');
  for (const r of await q(
    `SELECT substr(created_at,1,10) AS day,
            SUM(event='start') AS starts,
            SUM(event='complete') AS completions,
            COUNT(DISTINCT anon_id) AS players
     FROM deck_events
     GROUP BY day
     ORDER BY day DESC
     LIMIT 14`
  )) {
    console.log(`${r.day}  starts ${r.starts}  done ${r.completions}  players ${r.players}`);
  }

  try {
    const rated = await q(
      `SELECT deck_id, COUNT(*) AS votes, ROUND(AVG(rating), 2) AS avg_rating
       FROM deck_ratings
       GROUP BY deck_id
       ORDER BY votes DESC, avg_rating DESC
       LIMIT 30`
    );
    console.log(`\n-- Community deck ratings (1-5★, ${rated.length} rated decks) --`);
    for (const r of rated) {
      console.log(`${String(r.deck_id).padEnd(24)}  ★ ${Number(r.avg_rating).toFixed(2)}  (${r.votes} votes)`);
    }
  } catch {
    // deck_ratings table may not exist yet before migration 0006
  }
}

main().catch((err) => {
  console.error(err.stderr || err.message);
  process.exit(1);
});
