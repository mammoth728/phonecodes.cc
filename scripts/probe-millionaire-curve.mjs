#!/usr/bin/env node
/**
 * Offline diagnostic harness for Cow Millionaire's unified 15-rung difficulty curve.
 * Simulates 400 full 15-rung runs (6,000 questions) and prints:
 *  - per-rung target vs empirical mean/p10/p50/p90 difficulty, kinds, and top countries
 *  - rung placement histograms for key benchmark countries & hierarchy levels
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RUNG_SCHEDULE,
  codeDifficulty,
  countryStudyPenalty,
  generateMillionaireQuestion,
  zoneDifficulty,
} from '../src/millionaire.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const RUNS = 400;

function pct(sorted, q) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
}

function fmtPct(arr, total) {
  const n = arr.reduce((a, b) => a + b, 0);
  if (!total) return '0';
  return `${Math.round((n / total) * 100)}%`;
}

async function main() {
  const countries = JSON.parse(await fs.readFile(path.join(root, 'data/countries.json'), 'utf8'));
  const callingCountries = JSON.parse(await fs.readFile(path.join(root, 'data/calling-codes-world.json'), 'utf8'));
  const placeIndex = JSON.parse(await fs.readFile(path.join(root, 'data/place-index.json'), 'utf8'));
  const bySlug = new Map(countries.map((c) => [c.slug, c]));

  const quizCache = new Map();
  const fetchQuiz = async (entry) => {
    if (!quizCache.has(entry.slug)) {
      quizCache.set(entry.slug, JSON.parse(await fs.readFile(path.join(root, entry.file), 'utf8')));
    }
    return quizCache.get(entry.slug);
  };

  // Precompute static indexMeta-like summary for audit printout
  const areaBySlug = new Map();
  const groupCountBySlugLen = new Map();
  for (const c of placeIndex.codes) areaBySlug.set(c.s, (areaBySlug.get(c.s) || 0) + (c.km2 || 0));
  for (const g of placeIndex.groups) {
    const k = `${g.s}:${g.l}`;
    groupCountBySlugLen.set(k, (groupCountBySlugLen.get(k) || 0) + 1);
  }
  const meta = { areaBySlug, groupCountBySlugLen };

  console.log('=== Static Unified Difficulty Benchmarks ===');
  for (const slug of ['br', 'jp', 'za', 'pt', 'es-3digit', 'de', 'pl', 'ru-3digit', 'tr-3digit', 'it-3digit', 'mx-3digit', 'us', 'lk', 'id']) {
    const e = bySlug.get(slug);
    const numLens = (e.availablePrefixLens || []).filter((x) => typeof x === 'number');
    const l0 = numLens[0] ? zoneDifficulty(e, 'L0', meta).toFixed(2) : ' -  ';
    const l1 = numLens[1] ? zoneDifficulty(e, 'L1', meta).toFixed(2) : ' -  ';
    const ds = placeIndex.codes.filter((c) => c.s === slug).map((c) => codeDifficulty(c, e)).sort((a, b) => a - b);
    console.log(
      `${slug.padEnd(10)} n=${String(e.featureCount).padStart(3)} sPen=${countryStudyPenalty(e).toFixed(2)} ` +
      `L0=${l0} L1=${l1} | leaf p25=${pct(ds, 0.25).toFixed(2)} med=${pct(ds, 0.5).toFixed(2)} p75=${pct(ds, 0.75).toFixed(2)}`
    );
  }

  const diffByRung = Array.from({ length: 15 }, () => []);
  const kindByRung = Array.from({ length: 15 }, () => new Map());
  const slugByRung = Array.from({ length: 15 }, () => new Map());

  const trackLabels = [
    'pt',
    'za',
    'br',
    'jp',
    'es-3digit',
    'de',
    'pl',
    'ru-L0',
    'ru-L1',
    'ru-leaf',
    'it-L0',
    'it-L1',
    'it-leaf',
    'id-leaf',
  ];
  const hist = new Map(trackLabels.map((l) => [l, new Array(15).fill(0)]));
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);

  for (let run = 0; run < RUNS; run++) {
    const usedKeys = new Set();
    const recentSlugs = [];
    for (let r = 0; r < 15; r++) {
      const q = await generateMillionaireQuestion(r, {
        countries,
        callingCountries,
        placeIndex,
        usedKeys,
        recentKeys: new Set(),
        recentSlugs,
        fetchQuiz,
      });
      if (!q) continue;
      if (q.slug) recentSlugs.push(q.slug);
      diffByRung[r].push(Number.isFinite(q.difficulty) ? q.difficulty : RUNG_SCHEDULE[r].dTarget);
      const qType =
        q.questionKey.startsWith('cap:') ? 'cap' :
        q.questionKey.startsWith('sw:') ? 'sweep' :
        q.questionKey.startsWith('sz') ? 'subzone' :
        q.questionKey.startsWith('mz:') || q.questionKey.startsWith('zr:') ? 'zone' :
        q.questionKey.startsWith('sign:') || q.questionKey.startsWith('bait:') ? 'sign' :
        q.questionKey.startsWith('cc') ? 'cc' :
        q.questionKey.startsWith('boss:') ? 'boss' : 'prec';
      bump(kindByRung[r], qType);
      if (q.slug && !qType.startsWith('cc')) bump(slugByRung[r], q.slug);

      if (qType === 'cc') continue;
      if (q.slug === 'pt') hist.get('pt')[r]++;
      if (q.slug === 'za') hist.get('za')[r]++;
      if (q.slug === 'br') hist.get('br')[r]++;
      if (q.slug === 'jp') hist.get('jp')[r]++;
      if (q.slug === 'es-3digit') hist.get('es-3digit')[r]++;
      if (q.slug === 'de') hist.get('de')[r]++;
      if (q.slug === 'pl') hist.get('pl')[r]++;
      if (q.slug === 'ru-3digit') {
        if (qType === 'subzone') hist.get('ru-L1')[r]++;
        else if (qType === 'zone' || qType === 'sweep') hist.get('ru-L0')[r]++;
        else hist.get('ru-leaf')[r]++;
      }
      if (q.slug === 'it-3digit') {
        if (qType === 'subzone') hist.get('it-L1')[r]++;
        else if (qType === 'zone' || qType === 'sweep') hist.get('it-L0')[r]++;
        else hist.get('it-leaf')[r]++;
      }
      if (q.slug === 'id' && qType !== 'sign') hist.get('id-leaf')[r]++;
    }
  }

  console.log(`\n=== 15-Rung Curve (${RUNS} runs = ${RUNS * 15} questions) ===`);
  console.log('Rung  Tgt   Mean  p10   p50   p90   | Top Kinds               | Top Countries');
  for (let r = 0; r < 15; r++) {
    const ds = [...diffByRung[r]].sort((a, b) => a - b);
    const mean = ds.reduce((a, b) => a + b, 0) / Math.max(1, ds.length);
    const topKinds = [...kindByRung[r].entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k}:${Math.round((v / RUNS) * 100)}%`).join(' ');
    const topSlugs = [...slugByRung[r].entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k}:${v}`).join(' ');
    console.log(
      `Q${String(r + 1).padEnd(2)}   ${RUNG_SCHEDULE[r].dTarget.toFixed(2)}  ${mean.toFixed(2)}  ` +
      `${pct(ds, 0.1).toFixed(2)}  ${pct(ds, 0.5).toFixed(2)}  ${pct(ds, 0.9).toFixed(2)}  | ` +
      `${topKinds.padEnd(23)} | ${topSlugs}`
    );
  }

  console.log('\n=== Rung Placement Histogram (counts across runs) ===');
  console.log('Label      ' + Array.from({ length: 15 }, (_, i) => `Q${i + 1}`.padStart(4)).join('') + ' | Total  Q1-2  Q11+');
  for (const label of trackLabels) {
    const row = hist.get(label);
    const total = row.reduce((a, b) => a + b, 0);
    console.log(
      label.padEnd(11) +
      row.map((v) => String(v || '.').padStart(4)).join('') +
      ` | ${String(total).padStart(5)}  ${String(row[0] + row[1]).padStart(4)}  ${String(row.slice(10).reduce((a, b) => a + b, 0)).padStart(4)}`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
