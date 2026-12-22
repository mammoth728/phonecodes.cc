#!/usr/bin/env node
/**
 * 1,500-question simulation & quality gate for World Geography & Placenames Millionaire.
 * Run: node scripts/test-geo-millionaire.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyGeoFiftyFifty,
  areLinguisticPeers,
  buildGeoPhoneFriendMessage,
  countryMinPairwiseKm,
  generateGeoAudiencePoll,
  generateGeoMillionaireQuestion,
} from '../src/geo-millionaire.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
}

function haversineKm(llA, llB) {
  const DEG = Math.PI / 180;
  const dLat = (llB[1] - llA[1]) * DEG;
  const dLon = (((llB[0] - llA[0] + 540) % 360) - 180) * DEG;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(llA[1] * DEG) * Math.cos(llB[1] * DEG) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function pearson(xs, ys) {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const vx = xs[i] - mx;
    const vy = ys[i] - my;
    num += vx * vy;
    dx += vx * vx;
    dy += vy * vy;
  }
  return dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : 0;
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function testGeoMillionaire() {
  const geoData = readJson('data/geo-millionaire-data.json');
  const compWeights = readJson('data/comp-map-weights.json');
  const countryBySlug = new Map((geoData.countries || []).map((c) => [c.s, c]));
  const siPlaces = geoData.places.filter((p) => p.s === 'si');
  assert.ok(siPlaces.length >= 6, `Expected Slovenia (si) to have >= 6 cities for same-country 4-pin decoys, got ${siPlaces.length}`);

  // 1. Static dataset hygiene
  assert.ok(geoData.countries.length >= 100, `Expected >= 100 countries, got ${geoData.countries.length}`);
  assert.ok(geoData.places.length >= 2400, `Expected >= 2400 places, got ${geoData.places.length}`);
  assert.ok(geoData.physical.length >= 250, `Expected >= 250 physical features, got ${geoData.physical.length}`);
  assert.ok(
    (geoData.facts?.lakeAndStraitFacts || []).filter((f) => f.kind === 'lake').length >= 50,
    'Expected >= 50 curated lakes for variety'
  );
  assert.equal(geoData.places.filter((p) => p.fc === 'PPLX').length, 0, 'PPLX suburbs must be excluded');
  assert.equal(
    geoData.places.filter((p) => /\bkabupaten\b|\bregency\b/i.test(p.n)).length,
    0,
    'Indonesian Kabupaten/Regency names must be excluded'
  );
  assert.equal(
    geoData.places.filter((p) => (p.pop || 0) < 1500 && p.fc !== 'PPLC').length,
    0,
    'Non-PPLC ghost villages (pop < 1500) must be excluded'
  );
  for (const majorCity of ['Antwerp', 'The Hague', 'Rotterdam', 'Glasgow', 'St. Louis', 'San Diego', 'Monaco', 'Luxembourg']) {
    const rec = geoData.places.find((p) => p.n.toLowerCase() === majorCity.toLowerCase());
    assert.ok(rec && rec.fame >= 0.45, `Expected ${majorCity} fame >= 0.45 (got ${rec?.fame})`);
  }

  // 2. Simulate 100 full 15-rung games (1,500 questions)
  const GAMES = 100;
  const fameByBand = { easy: [], med: [], hard: [], boss: [] };
  const pinDistByBand = { easy: [], med: [], late: [] };
  const slugFreq = new Map();
  const kindCounts = new Map();
  let physTotal = 0;
  let totalPinHunts = 0;

  for (let g = 0; g < GAMES; g++) {
    const usedKeys = new Set();
    const runEntities = new Set();
    const recentSlugs = [];
    const recentKinds = [];
    let prevFame = null;

    for (let r = 0; r < 15; r++) {
      const q = generateGeoMillionaireQuestion(r, {
        geoData,
        usedKeys,
        recentKeys: new Set(),
        recentSlugs,
        recentKinds,
        prevFame,
      });
      prevFame = q.fame;

      assert.ok(q, `Null question at game ${g}, rung ${r}`);
      if (q.entityKey) {
        assert.equal(runEntities.has(q.entityKey), false, `Duplicate entity ${q.entityKey} within game ${g} (rung ${r + 1}, ${q.questionKey})`);
        runEntities.add(q.entityKey);
      }
      if (r <= 1) {
        assert.notEqual(q.entityKey, 'ent:geo:geneva', `Lake Geneva should not appear on Q${r + 1}`);
      }
      assert.equal(q.rung, r + 1);
      assert.equal(q.choices.length, 4, `Expected 4 choices on ${q.questionKey}`);
      const labels = new Set(q.choices.map((c) => c.label.trim().toLowerCase()));
      assert.equal(labels.size, 4, `Duplicate choices on ${q.questionKey}: ${q.choices.map((c) => c.label).join(', ')}`);
      const correct = q.choices.filter((c) => c.isCorrect);
      assert.equal(correct.length, 1, `Expected exactly 1 correct choice on ${q.questionKey}`);
      assert.equal(q.hideBasemapLabels, true, `hideBasemapLabels must be true on ${q.questionKey}`);

      // No verbatim prompt spoiler (except homonym-trap where choices are country names, or pin-hunt where choices are "Pin A")
      if (q.kind !== 'homonym-trap' && q.kind !== 'pin-hunt') {
        const ansClean = correct[0].label.replace(/^The\s+/i, '').trim().toLowerCase();
        const promptLower = q.prompt.toLowerCase();
        const escaped = ansClean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        assert.equal(
          new RegExp(`\\b${escaped}\\b`, 'i').test(promptLower),
          false,
          `Prompt spoiler on ${q.questionKey}: "${correct[0].label}" in "${q.prompt}"`
        );
      }

      // Cooldown checks
      if (recentKinds.length) {
        assert.notEqual(q.kind, recentKinds[recentKinds.length - 1], `Back-to-back duplicate kind ${q.kind} at game ${g} rung ${r}`);
      }
      if (q.slug && recentSlugs.length) {
        assert.notEqual(q.slug, recentSlugs[recentSlugs.length - 1], `Back-to-back duplicate slug ${q.slug} at game ${g} rung ${r}`);
      }

      // Pairwise pin separation (scaled for compact countries) & strict same-country 4-pin rule on Q5-Q15
      if (q.kind === 'pin-hunt' || q.choices.some((c) => Array.isArray(c.anchor))) {
        if (q.kind === 'pin-hunt') totalPinHunts++;
        const minAllowedKm =
          q.isSingleCountry && q.slug && countryBySlug.has(q.slug)
            ? Math.max(16, countryMinPairwiseKm(countryBySlug.get(q.slug)) - 1)
            : 55;
        if (r >= 4 && q.isSingleCountry && q.slug && !q.isPhysical) {
          for (const ch of q.choices) {
            assert.equal(
              ch.choiceSlug,
              q.slug,
              `Cross-border 1-pin giveaway on Q${r + 1} ${q.questionKey}: choice ${ch.letter} (${ch.revealName}) is in ${ch.choiceSlug}, expected ${q.slug}`
            );
          }
        }
        for (let i = 0; i < 4; i++) {
          assert.ok(Array.isArray(q.choices[i].anchor), `Missing pin anchor on ${q.questionKey}`);
          for (let j = i + 1; j < 4; j++) {
            const km = haversineKm(q.choices[i].anchor, q.choices[j].anchor);
            assert.ok(km >= minAllowedKm, `Pin overlap (${km.toFixed(1)} km < ${minAllowedKm} km) on ${q.questionKey}`);
          }
        }
        if (q.kind === 'pin-hunt' && Number.isFinite(q.nearestDecoyKm)) {
          if (r <= 4) pinDistByBand.easy.push(q.nearestDecoyKm);
          else if (r <= 9) pinDistByBand.med.push(q.nearestDecoyKm);
          else pinDistByBand.late.push(q.nearestDecoyKm);
        }
      }

      if (q.isPhysical) physTotal++;
      if (q.kind === 'odd-one-out') {
        assert.ok(r < 13, `odd-one-out must not appear on Boss rungs Q14-Q15 (got Q${r + 1}: ${q.questionKey})`);
        if (r >= 8 && q.questionKey.startsWith('odd-city:')) {
          const oddSlug = q.questionKey.split(':')[2] || '';
          assert.ok(
            areLinguisticPeers(q.slug, oddSlug),
            `Q${r + 1} odd-city paired non-peer languages: ${q.slug} vs ${oddSlug} (${q.questionKey})`
          );
        }
      }
      kindCounts.set(q.kind, (kindCounts.get(q.kind) || 0) + 1);
      if (q.isSingleCountry && q.slug && r >= 4) {
        slugFreq.set(q.slug, (slugFreq.get(q.slug) || 0) + 1);
      }

      if (r <= 4) fameByBand.easy.push(q.fame);
      else if (r <= 9) fameByBand.med.push(q.fame);
      else if (r <= 12) fameByBand.hard.push(q.fame);
      else fameByBand.boss.push(q.fame);

      if (q.slug) recentSlugs.push(q.slug);
      recentKinds.push(q.kind);
    }
  }

  // 3. Monotonic fame progression
  const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const fEasy = avg(fameByBand.easy);
  const fMed = avg(fameByBand.med);
  const fHard = avg(fameByBand.hard);
  const fBoss = avg(fameByBand.boss);
  assert.ok(fEasy > 0.72, `Expected Q1-Q5 mean fame > 0.72, got ${fEasy.toFixed(3)}`);
  assert.ok(fMed >= 0.44 && fMed <= 0.68, `Expected Q6-Q10 mean fame in [0.44, 0.68], got ${fMed.toFixed(3)}`);
  assert.ok(fHard >= 0.22 && fHard <= 0.46, `Expected Q11-Q13 mean fame in [0.22, 0.46], got ${fHard.toFixed(3)}`);
  assert.ok(fBoss < 0.28, `Expected Q14-Q15 mean fame < 0.28, got ${fBoss.toFixed(3)}`);
  assert.ok(fEasy > fMed && fMed > fHard && fHard > fBoss, `Fame not strictly monotonic: ${fEasy.toFixed(3)} > ${fMed.toFixed(3)} > ${fHard.toFixed(3)} > ${fBoss.toFixed(3)}`);

  // 4. Pin distance tightening
  const medEasyKm = median(pinDistByBand.easy);
  const medMedKm = median(pinDistByBand.med);
  const medLateKm = median(pinDistByBand.late);
  assert.ok(
    medEasyKm > medMedKm && medMedKm > medLateKm,
    `Expected pin nearest-decoy median to tighten: easy=${medEasyKm}km > med=${medMedKm}km > late=${medLateKm}km`
  );

  // 5. Country weighting correlation with comp-map-weights (neutral findability = 1.0)
  const wEntries = Object.entries(compWeights.worldCountries || {});
  const xs = wEntries.map(([, v]) => v.effectiveGeoWeight);
  const ys = wEntries.map(([s]) => slugFreq.get(s) || 0);
  const corr = pearson(xs, ys);
  assert.ok(corr >= 0.80, `Expected Pearson r >= 0.80 with comp-map-weights, got ${corr.toFixed(3)}`);
  for (const checkSlug of ['id', 'in', 'co', 'pe', 'ph', 'br', 'us']) {
    assert.ok((slugFreq.get(checkSlug) || 0) >= 2, `Expected neutral-findability representation for ${checkSlug}, got ${slugFreq.get(checkSlug) || 0}`);
  }

  // 6. Archetype diversity & physical geography presence
  assert.ok(kindCounts.size >= 8, `Expected >= 8 distinct question kinds, got ${kindCounts.size}`);
  const physPerRun = physTotal / GAMES;
  assert.ok(physPerRun >= 4.0, `Expected >= 4.0 physical-feature Qs per 15-rung game, got ${physPerRun.toFixed(2)}`);

  // 7. Lifelines validation
  const samplePinQ = {
    choices: [
      { id: 'A', letter: 'A', label: 'Pin A', isCorrect: true, anchor: [-60.02, -3.1] },
      { id: 'B', letter: 'B', label: 'Pin B', isCorrect: false, anchor: [-54.7, -2.44] }, // closest (~600km)
      { id: 'C', letter: 'C', label: 'Pin C', isCorrect: false, anchor: [-46.63, -23.55] },
      { id: 'D', letter: 'D', label: 'Pin D', isCorrect: false, anchor: [-34.88, -8.05] },
    ],
    hintText: 'Manaus sits deep in Amazonas.',
  };
  let keptClosest = 0;
  for (let i = 0; i < 100; i++) {
    const elim = applyGeoFiftyFifty(samplePinQ, 12);
    assert.equal(elim.size, 2);
    assert.equal(elim.has('A'), false);
    if (!elim.has('B')) keptClosest++;
  }
  assert.ok(keptClosest >= 80, `Expected 50:50 on hard rung to keep closest rival >= 80%, got ${keptClosest}%`);

  let audEasy = 0, audBoss = 0, frEasy = 0, frBoss = 0;
  for (let i = 0; i < 300; i++) {
    const pE = generateGeoAudiencePoll(samplePinQ, { rungIndex: 1 });
    assert.equal(pE.A + pE.B + pE.C + pE.D, 100);
    if (pE.A >= Math.max(pE.B, pE.C, pE.D)) audEasy++;

    const pB = generateGeoAudiencePoll(samplePinQ, { rungIndex: 14 });
    assert.equal(pB.A + pB.B + pB.C + pB.D, 100);
    if (pB.A >= Math.max(pB.B, pB.C, pB.D)) audBoss++;

    const p50 = generateGeoAudiencePoll(samplePinQ, { eliminatedIds: new Set(['C', 'D']), rungIndex: 7 });
    assert.equal(p50.C, 0);
    assert.equal(p50.D, 0);
    assert.equal(p50.A + p50.B, 100);

    const fE = buildGeoPhoneFriendMessage(samplePinQ, { rungIndex: 1 });
    if (fE.recommendedId === 'A') frEasy++;
    const fB = buildGeoPhoneFriendMessage(samplePinQ, { rungIndex: 14 });
    if (fB.recommendedId === 'A') frBoss++;
    const f50 = buildGeoPhoneFriendMessage(samplePinQ, { eliminatedIds: new Set(['C', 'D']), rungIndex: 7 });
    assert.ok(f50.recommendedId === null || f50.recommendedId === 'A' || f50.recommendedId === 'B');
  }
  assert.ok(audEasy >= 285, `Expected Q1-Q5 audience accuracy >= 95% (got ${audEasy}/300)`);
  assert.ok(frEasy >= 285, `Expected Q1-Q5 friend accuracy >= 95% (got ${frEasy}/300)`);
  assert.ok(audEasy > audBoss, `Expected audience accuracy higher on easy (${audEasy}) than boss (${audBoss})`);
  assert.ok(frEasy > frBoss, `Expected friend accuracy higher on easy (${frEasy}) than boss (${frBoss})`);

  console.log(
    `✓ geo-millionaire (100x15 = 1500 Qs, ${kindCounts.size} kinds, ${physPerRun.toFixed(1)} phys/run, ` +
    `fame ${fEasy.toFixed(2)}→${fMed.toFixed(2)}→${fHard.toFixed(2)}→${fBoss.toFixed(2)}, ` +
    `pin median ${medEasyKm}→${medMedKm}→${medLateKm} km, comp-weight r=${corr.toFixed(3)})`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  testGeoMillionaire();
  console.log('\nALL GEO MILLIONAIRE TESTS PASSED');
}
