/**
 * Pulls live community poll standings from /api/poll and compares them against data/country-editorial.json.
 * Usage: node scripts/analyze-poll.mjs [url]
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const url = process.argv[2] || 'https://phonecodes.cc/api/poll';

async function main() {
  const [res, editorialRaw, countriesRaw] = await Promise.all([
    fetch(url),
    fs.readFile(path.join(root, 'data/country-editorial.json'), 'utf8'),
    fs.readFile(path.join(root, 'data/countries.json'), 'utf8'),
  ]);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Poll API returned ok: false');

  const editorial = JSON.parse(editorialRaw);
  const countriesMeta = new Map(JSON.parse(countriesRaw).map((c) => [c.slug, c]));
  const defFind = editorial.defaults?.findability ?? 0.6;

  console.log(`=== Community Findability Poll (${url}) ===`);
  console.log(`Total votes: ${data.totalVotes} · Unique voters: ${data.uniqueVoters} · Distinct pairs: ${(data.pairs || []).length}`);

  const rows = (data.countries || []).map((c) => {
    const meta = countriesMeta.get(c.slug);
    const edFind = editorial.countries?.[c.slug]?.findability ?? defFind;
    const pollFind = Number((c.btScore / 100).toFixed(2));
    return {
      slug: c.slug,
      name: meta?.shortName || meta?.country || c.slug,
      btScore: c.btScore,
      pollFind,
      edFind,
      diff: pollFind - edFind,
      apps: c.appearances,
      record: `${c.wins}W-${c.losses}L-${c.ties}T`,
    };
  });

  console.log('\nRanked easiest -> hardest (Bradley-Terry):');
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.apps === 0 && i >= 12 && i < rows.length - 8) continue;
    const diffStr = `${r.diff >= 0 ? '+' : ''}${r.diff.toFixed(2)}`;
    console.log(
      `  ${String(i + 1).padStart(2)}. ${r.slug.padEnd(10)} ${r.name.slice(0, 16).padEnd(16)} BT ${String(r.btScore).padStart(2)}  ed ${r.edFind.toFixed(2)} (${diffStr})  [${r.record}, n=${r.apps}]`
    );
  }

  const votedRows = rows.filter((r) => r.apps >= 3);
  if (votedRows.length) {
    votedRows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
    console.log('\nBiggest gaps between community votes and current editorial findability (n>=3):');
    for (const r of votedRows.slice(0, 10)) {
      console.log(
        `  ${r.slug.padEnd(10)} community ~${r.pollFind.toFixed(2)} vs editorial ${r.edFind.toFixed(2)} (${r.diff >= 0 ? 'easier than guessed' : 'harder than guessed'}, n=${r.apps})`
      );
    }
  } else {
    console.log('\nNo countries have >= 3 votes yet — share the poll to gather signal!');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
