#!/usr/bin/env node
/**
 * Private reader for anonymous Millionaire play & joker/lifeline stats (remote D1 `play_events`).
 * Usage:
 *   node scripts/read-play-stats.mjs
 *   node scripts/read-play-stats.mjs --mode=geography
 *   node scripts/read-play-stats.mjs --mode=areacodes
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const args = process.argv.slice(2);
const modeArg = (args.find((a) => a.startsWith('--mode=')) || '').split('=')[1] || '';
const modeFilter = modeArg === 'geography' || modeArg === 'areacodes' ? modeArg : null;
const whereMode = modeFilter ? `AND mode = '${modeFilter}'` : '';
const whereModeOnly = modeFilter ? `WHERE mode = '${modeFilter}'` : '';

async function q(sql) {
  const { stdout } = await execFileAsync(
    'npx',
    ['wrangler@3', 'd1', 'execute', 'areacodesgg-poll', '--remote', '--command', sql, '--json'],
    { maxBuffer: 4 * 1024 * 1024 }
  );
  const parsed = JSON.parse(stdout);
  return (Array.isArray(parsed) ? parsed[0]?.results : parsed?.results) || [];
}

function pct(n, d) {
  return d > 0 ? `${Math.round((n / d) * 100)}%` : '–';
}

async function main() {
  const [tot] = await q(
    `SELECT SUM(event='start') AS starts, SUM(event='end') AS ends, COUNT(DISTINCT anon_id) AS players,
            MIN(created_at) AS first_seen, MAX(created_at) AS last_seen FROM play_events ${whereModeOnly}`
  );
  console.log(`=== Millionaire play stats (${modeFilter || 'all modes'}) ===`);
  console.log(tot);

  if (!modeFilter) {
    console.log('\n-- By mode --');
    for (const r of await q(
      `SELECT mode, SUM(event='start') AS starts, SUM(event='end') AS ends, COUNT(DISTINCT anon_id) AS players,
              ROUND(AVG(CASE WHEN event='end' THEN cows END)) AS avg_reward
       FROM play_events GROUP BY mode`
    )) {
      console.log(`${String(r.mode).padEnd(11)} starts:${r.starts}  ends:${r.ends}  players:${r.players}  avg:${r.avg_reward ?? 0}`);
    }
  }

  console.log('\n-- Outcomes (finished runs) --');
  for (const r of await q(
    `SELECT status, COUNT(*) AS n, ROUND(AVG(rung),1) AS avg_rung, ROUND(AVG(time_ms)/1000.0) AS avg_sec
     FROM play_events WHERE event='end' ${whereMode} GROUP BY status ORDER BY n DESC`
  )) console.log(r);

  console.log('\n-- Where runs end (rung reached) --');
  for (const r of await q(
    `SELECT rung, COUNT(*) AS n FROM play_events WHERE event='end' ${whereMode} GROUP BY rung ORDER BY rung`
  )) console.log(`Q${r.rung}: ${r.n}`);

  const logged = await q(
    `SELECT id, mode, substr(anon_id,1,8) AS player, status, rung, cows, time_ms, questions_json, created_at
     FROM play_events WHERE event='end' AND questions_json IS NOT NULL ${whereMode} ORDER BY id DESC LIMIT 200`
  );
  if (!logged.length) {
    console.log('\n(No per-question logs recorded yet)');
    return;
  }

  const byRung = new Map();
  const byKind = new Map();
  const bump = (map, key, ok) => {
    const row = map.get(key) || { right: 0, wrong: 0, cash: 0 };
    if (ok === 1) row.right++;
    else if (ok === -1) row.cash++;
    else row.wrong++;
    map.set(key, row);
  };

  // Joker / Lifeline analytics counters
  const jokers = {
    runsWithAnyJoker: 0,
    totalRuns: logged.length,
    fiftyUsed: 0,
    fiftyWon: 0,
    audUsed: 0,
    audDetailed: 0,
    audTop1Right: 0,
    audFollowedTop1: 0,
    audFollowedTop1Won: 0,
    audPicked2nd: 0,
    audPicked2ndWon: 0,
    aud32kUsed: 0,
    aud32kFollowedTop1: 0,
    aud32kFollowedTop1Won: 0,
    aud32kPicked2nd: 0,
    aud32kPicked2ndWon: 0,
    frUsed: 0,
    frDetailed: 0,
    frNoClue: 0,
    frGavePick: 0,
    frPickRight: 0,
    frFollowed: 0,
    frFollowedWon: 0,
    frOverruled: 0,
    frOverruledWon: 0,
  };

  console.log(`\n-- Recent logged runs (${Math.min(5, logged.length)} of ${logged.length}) --`);
  logged.forEach((run, idx) => {
    let qs = [];
    try {
      qs = JSON.parse(run.questions_json) || [];
    } catch {}
    let usedAnyInRun = false;
    const unit = run.mode === 'geography' ? '🌼' : '🐄';

    for (const item of qs) {
      const rNum = Number(item.r) || 0;
      bump(byRung, rNum, item.ok);
      bump(byKind, item.kind || 'unknown', item.ok);

      const llParts = String(item.ll || '').split(',').filter(Boolean);
      if (llParts.length) usedAnyInRun = true;
      if (llParts.includes('50')) {
        jokers.fiftyUsed++;
        if (item.ok === 1) jokers.fiftyWon++;
      }
      if (llParts.includes('aud')) {
        jokers.audUsed++;
        if (item.aud && item.pick && item.ans) {
          jokers.audDetailed++;
          const top1 = item.aud[0];
          const top2 = item.aud[1];
          if (top1 === item.ans) jokers.audTop1Right++;
          if (item.pick === top1) {
            jokers.audFollowedTop1++;
            if (item.ok === 1) jokers.audFollowedTop1Won++;
          } else if (top2 && item.pick === top2) {
            jokers.audPicked2nd++;
            if (item.ok === 1) jokers.audPicked2ndWon++;
          }
          // Past 32k (Q11-Q15: playing for 64k..1M)
          if (rNum >= 11) {
            jokers.aud32kUsed++;
            if (item.pick === top1) {
              jokers.aud32kFollowedTop1++;
              if (item.ok === 1) jokers.aud32kFollowedTop1Won++;
            } else if (top2 && item.pick === top2) {
              jokers.aud32kPicked2nd++;
              if (item.ok === 1) jokers.aud32kPicked2ndWon++;
            }
          }
        }
      }
      if (llParts.includes('fr')) {
        jokers.frUsed++;
        if (item.fr && item.pick && item.ans) {
          jokers.frDetailed++;
          if (item.fr === '-') {
            jokers.frNoClue++;
          } else {
            jokers.frGavePick++;
            if (item.fr === item.ans) jokers.frPickRight++;
            if (item.pick === item.fr) {
              jokers.frFollowed++;
              if (item.ok === 1) jokers.frFollowedWon++;
            } else {
              jokers.frOverruled++;
              if (item.ok === 1) jokers.frOverruledWon++;
            }
          }
        }
      }
    }
    if (usedAnyInRun) jokers.runsWithAnyJoker++;

    if (idx < 5) {
      console.log(
        `\n#${run.id} [${run.created_at}] ${run.player} (${run.mode}) · ${run.status} at Q${run.rung} (${run.cows} ${unit}, ${Math.round((run.time_ms || 0) / 1000)}s)`
      );
      for (const item of qs) {
        const icon = item.ok === 1 ? '✓' : item.ok === -1 ? '💰' : '✗';
        const jExtra = [
          item.ll ? `ll=${item.ll}` : '',
          item.aud ? `aud=${item.aud}` : '',
          item.fr ? `fr=${item.fr}` : '',
          item.pick ? `pick=${item.pick}/${item.ans || '?'}` : '',
        ].filter(Boolean).join(' ');
        console.log(`  Q${String(item.r).padEnd(2)} ${icon} ${item.k}${jExtra ? ` [${jExtra}]` : ''} (${Math.round((item.ms || 0) / 1000)}s)`);
      }
    }
  });

  console.log('\n-- Joker / Lifeline Analytics --');
  console.log(`Runs using ≥1 joker: ${jokers.runsWithAnyJoker}/${jokers.totalRuns} (${pct(jokers.runsWithAnyJoker, jokers.totalRuns)})`);
  console.log(`50:50     : used ${jokers.fiftyUsed}x · player won ${jokers.fiftyWon}/${jokers.fiftyUsed} (${pct(jokers.fiftyWon, jokers.fiftyUsed)})`);
  console.log(`Audience  : used ${jokers.audUsed}x (${jokers.audDetailed} with pick/order detail)`);
  if (jokers.audDetailed > 0) {
    console.log(`  • Audience #1 was right     : ${jokers.audTop1Right}/${jokers.audDetailed} (${pct(jokers.audTop1Right, jokers.audDetailed)})`);
    console.log(`  • Player followed #1        : ${jokers.audFollowedTop1}/${jokers.audDetailed} (${pct(jokers.audFollowedTop1, jokers.audDetailed)}) -> won ${jokers.audFollowedTop1Won}/${jokers.audFollowedTop1} (${pct(jokers.audFollowedTop1Won, jokers.audFollowedTop1)})`);
    console.log(`  • Player picked #2 instead  : ${jokers.audPicked2nd}/${jokers.audDetailed} (${pct(jokers.audPicked2nd, jokers.audDetailed)}) -> WON ${jokers.audPicked2ndWon}/${jokers.audPicked2nd} (${pct(jokers.audPicked2ndWon, jokers.audPicked2nd)})`);
    console.log(`  • Past 32k (Q11-Q15) #1 pick: ${jokers.aud32kFollowedTop1}/${jokers.aud32kUsed} -> won ${jokers.aud32kFollowedTop1Won}/${jokers.aud32kFollowedTop1} (${pct(jokers.aud32kFollowedTop1Won, jokers.aud32kFollowedTop1)})`);
    console.log(`  • Past 32k (Q11-Q15) #2 pick: ${jokers.aud32kPicked2nd}/${jokers.aud32kUsed} -> WON ${jokers.aud32kPicked2ndWon}/${jokers.aud32kPicked2nd} (${pct(jokers.aud32kPicked2ndWon, jokers.aud32kPicked2nd)})`);
  }
  console.log(`Friend    : used ${jokers.frUsed}x (${jokers.frDetailed} with pick detail, ${jokers.frNoClue} no-clue)`);
  if (jokers.frGavePick > 0) {
    console.log(`  • Friend's recommendation right : ${jokers.frPickRight}/${jokers.frGavePick} (${pct(jokers.frPickRight, jokers.frGavePick)})`);
    console.log(`  • Player followed Friend        : ${jokers.frFollowed}/${jokers.frGavePick} (${pct(jokers.frFollowed, jokers.frGavePick)}) -> won ${jokers.frFollowedWon}/${jokers.frFollowed} (${pct(jokers.frFollowedWon, jokers.frFollowed)})`);
    console.log(`  • Player overruled Friend       : ${jokers.frOverruled}/${jokers.frGavePick} (${pct(jokers.frOverruled, jokers.frGavePick)}) -> won ${jokers.frOverruledWon}/${jokers.frOverruled} (${pct(jokers.frOverruledWon, jokers.frOverruled)})`);
  }

  console.log('\n-- Question breakdown by rung --');
  for (const [r, st] of [...byRung.entries()].sort((a, b) => a[0] - b[0])) {
    const tot = st.right + st.wrong;
    console.log(`Q${String(r).padEnd(2)}: ${st.right}✓ ${st.wrong}✗ ${st.cash}💰 (${pct(st.right, tot)} hit)`);
  }

  console.log('\n-- Question breakdown by kind --');
  for (const [kind, st] of [...byKind.entries()].sort((a, b) => (b[1].right + b[1].wrong) - (a[1].right + a[1].wrong))) {
    const tot = st.right + st.wrong;
    console.log(`${kind.padEnd(18)}: ${st.right}✓ ${st.wrong}✗ ${st.cash}💰 (${pct(st.right, tot)} hit)`);
  }
}

main().catch((e) => {
  console.error('Failed:', e?.stderr || e?.message || e);
  process.exit(1);
});
