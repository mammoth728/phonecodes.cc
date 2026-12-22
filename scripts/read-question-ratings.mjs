#!/usr/bin/env node
/**
 * Private reader for 1-3 star Millionaire question ratings (remote D1 `question_ratings`).
 * Usage:
 *   node scripts/read-question-ratings.mjs
 *   node scripts/read-question-ratings.mjs --mode=geography
 *   node scripts/read-question-ratings.mjs --mode=areacodes
 *   node scripts/read-question-ratings.mjs --local
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const args = process.argv.slice(2);
const isLocal = args.includes('--local');
const modeArg = (args.find((a) => a.startsWith('--mode=')) || '').split('=')[1] || '';
const modeFilter = modeArg === 'geography' || modeArg === 'areacodes' ? modeArg : null;
const whereSql = modeFilter ? `WHERE mode = '${modeFilter}'` : '';

async function q(sql) {
  const targetFlag = isLocal ? '--local' : '--remote';
  const { stdout } = await execFileAsync(
    'npx',
    ['wrangler@3', 'd1', 'execute', 'areacodesgg-poll', targetFlag, '--command', sql, '--json'],
    { maxBuffer: 4 * 1024 * 1024 }
  );
  const parsed = JSON.parse(stdout);
  return (Array.isArray(parsed) ? parsed[0]?.results : parsed?.results) || [];
}

async function main() {
  const [tot] = await q(
    `SELECT COUNT(*) AS ratings,
            COUNT(DISTINCT voter_hash) AS raters,
            COUNT(DISTINCT question_key) AS questions,
            ROUND(AVG(rating), 2) AS avg_rating,
            SUM(rating = 1) AS s1,
            SUM(rating = 2) AS s2,
            SUM(rating = 3) AS s3
     FROM question_ratings ${whereSql}`
  );
  console.log(`=== Millionaire Question Ratings (1-3★${modeFilter ? `, mode=${modeFilter}` : ''}) ===`);
  console.log(tot);

  console.log('\n-- By question kind (archetype) --');
  for (const r of await q(
    `SELECT mode, kind, COUNT(*) AS votes, ROUND(AVG(rating), 2) AS avg,
            SUM(rating=1) AS s1, SUM(rating=2) AS s2, SUM(rating=3) AS s3
     FROM question_ratings ${whereSql}
     GROUP BY mode, kind
     ORDER BY avg ASC, votes DESC`
  )) {
    console.log(
      `${String(r.mode).padEnd(10)} ${String(r.kind).padEnd(20)} ★ ${Number(r.avg).toFixed(2)}  (${String(r.votes).padStart(3)} votes · 1★:${r.s1} 2★:${r.s2} 3★:${r.s3})`
    );
  }

  console.log('\n-- Lowest-rated questions (candidates to fix) --');
  for (const r of await q(
    `SELECT mode, question_key, kind, ROUND(AVG(rating), 2) AS avg, COUNT(*) AS votes,
            ROUND(AVG(rung), 1) AS avg_rung, MAX(prompt_preview) AS prompt
     FROM question_ratings ${whereSql}
     GROUP BY mode, question_key, kind
     ORDER BY avg ASC, votes DESC
     LIMIT 25`
  )) {
    console.log(
      `★ ${Number(r.avg).toFixed(2)} (${r.votes}v, Q${r.avg_rung}) [${r.mode}:${r.kind}] ${r.question_key}\n    ${r.prompt || ''}`
    );
  }

  console.log('\n-- Highest-rated questions (crowd favorites) --');
  for (const r of await q(
    `SELECT mode, question_key, kind, ROUND(AVG(rating), 2) AS avg, COUNT(*) AS votes,
            ROUND(AVG(rung), 1) AS avg_rung, MAX(prompt_preview) AS prompt
     FROM question_ratings ${whereSql}
     GROUP BY mode, question_key, kind
     ORDER BY avg DESC, votes DESC
     LIMIT 20`
  )) {
    console.log(
      `★ ${Number(r.avg).toFixed(2)} (${r.votes}v, Q${r.avg_rung}) [${r.mode}:${r.kind}] ${r.question_key}\n    ${r.prompt || ''}`
    );
  }
}

main().catch((err) => {
  console.error(err.stderr || err.message);
  process.exit(1);
});
