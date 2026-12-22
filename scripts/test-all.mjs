/**
 * Automated verification suite for learnphonecodes / phonecodeguessr data & game logic.
 * Run: node scripts/test-all.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGroups } from '../lib/map-core.js';
import {
  canonicalizePair,
  computePollStandings,
  DEFAULT_COUNTRY_ORDER,
  DEFAULT_COUNTRY_TIERS,
  normalizeVotePayload,
  PRIOR_VIRTUAL_VOTES,
  VALID_SLUGS,
} from '../lib/poll-stats.js';
import { normalizeFeedbackPayload } from '../lib/feedback.js';
import { normalizePlayPayload } from '../lib/play-stats.js';
import { normalizeDeckPlayPayload } from '../lib/deck-stats.js';
import { aggregateDeckRatings, normalizeDeckRatingPayload } from '../lib/deck-ratings.js';
import { normalizeQuestionRatingPayload } from '../lib/question-ratings.js';
import { getClientIpHash, jsonResponse, readJsonBody, sha256Short } from '../lib/api-utils.js';
import {
  createStateHelpers,
  escapeHtml,
  formatDurationMs,
  getDefaultPreset,
  loadProgress,
  saveProgress,
} from '../src/app-helpers.js';
import { renderPollStandingsMarkup } from '../src/poll.js';
import { searchDecks } from '../src/deck-search.js';
import { formatRouteHash, parseRoute } from '../src/router.js';
import {
  BOX_DAYS,
  computeNextSrs,
  DAY_MS,
  getDueDecks,
  getMutedDecks,
  getSuggestedDecks,
  muteDeck,
  snoozeDeck,
  unmuteDeck,
} from '../src/srs.js';
import {
  buildPhoneFriendMessage,
  codeDifficulty,
  effectiveCodeDigits,
  generateAudiencePoll,
  generateMillionaireQuestion,
  isHardCountryOrDeepCode,
  MOBILE_BAIT_POOL,
  zoneDifficulty,
} from '../src/millionaire.js';
import { testGeoMillionaire } from './test-geo-millionaire.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(root, relPath), 'utf8'));
}

async function testDecks(countries) {
  const decksData = readJson('data/decks.json');
  const decks = decksData.decks;
  assert.ok(decks.length > 500, `Expected > 500 decks, got ${decks.length}`);

  const bySlug = new Map(countries.map((c) => [c.slug, c]));
  const quizCache = new Map();
  const getQuiz = (slug) => {
    if (!quizCache.has(slug)) quizCache.set(slug, readJson(bySlug.get(slug).file));
    return quizCache.get(slug);
  };

  const worldSlugs = new Set(readJson('data/calling-codes-world.json').map((c) => c.slug));
  let selectorMismatches = 0;
  let nonDigitZoneDecks = 0;

  for (const deck of decks) {
    const sel = deck.selector;
    if (sel.type === 'world-calling-codes') {
      const validCount = Array.isArray(sel.featureKeys)
        ? sel.featureKeys.filter((k) => worldSlugs.has(k)).length
        : 0;
      if (validCount !== deck.cardCount) selectorMismatches++;
      continue;
    }
    const quiz = getQuiz(sel.slug);
    const groups = buildGroups(quiz.features, sel.prefixLen);
    const selected = groups.filter((g) => sel.prefixes.includes(g.prefix));
    const keySet =
      Array.isArray(sel.featureKeys) && sel.featureKeys.length ? new Set(sel.featureKeys) : null;
    const count =
      sel.level === 'zones'
        ? selected.length
        : selected.reduce(
            (sum, g) => sum + g.features.filter((f) => !keySet || keySet.has(f.key)).length,
            0
          );
    if (count !== deck.cardCount) selectorMismatches++;
    if (sel.level === 'zones') {
      const bad = selected.some((g) => !/\d/.test(String(g.label)) && !/[xX]$/.test(String(g.label)));
      if (bad) nonDigitZoneDecks++;
    }
  }

  const blitzDecks = decks.filter((d) => d.episode === 6 && d.kind === 'blitz');
  assert.ok(blitzDecks.length >= 50, `Expected >= 50 Episode 6 blitz decks, got ${blitzDecks.length}`);
  assert.ok(
    blitzDecks.every(
      (d) =>
        (d.cardCount === 12 || d.cardCount === 15) &&
        (d.selector.level === 'zones'
          ? d.selector.prefixes?.length === d.cardCount
          : d.selector.featureKeys?.length === d.cardCount)
    ),
    'Every Essentials Blitz deck must have 12 or 15 matching prefixes or featureKeys'
  );
  const itWaves = ['it-3digit:blitz', 'it-3digit:blitz2', 'it-3digit:blitz3', 'it-3digit:blitz4'].map((id) =>
    decks.find((d) => d.id === id)
  );
  assert.ok(
    itWaves.every(
      (d) => d && d.selector.level === 'zones' && d.selector.prefixLen === 3 && d.cardCount === 15
    ),
    'Expected 4 2-digit zone Essentials Blitz waves for Italy (15 zones each)'
  );
  const itPrefixes = new Set(itWaves.flatMap((d) => d.selector.prefixes));
  assert.equal(itPrefixes.size, 60, `Expected 60 distinct L1 prefixes across Italy waves, got ${itPrefixes.size}`);
  const itExam2d = decks.find((d) => d.id === 'it-3digit:exam2d');
  assert.ok(
    itExam2d &&
      itExam2d.episode === 5 &&
      itExam2d.selector.level === 'zones' &&
      itExam2d.selector.prefixLen === 3 &&
      itExam2d.cardCount === 71,
    'Expected it-3digit:exam2d in Ep 5 with 71 2-digit zones'
  );
  for (const [slug, count] of [
    ['mx-3digit', 59],
    ['ru-3digit', 18],
    ['tr-3digit', 24],
    ['ar-3digit', 13],
    ['cn', 58],
  ]) {
    const d2d = decks.find((d) => d.id === `${slug}:exam2d`);
    assert.ok(
      d2d && d2d.episode === 5 && d2d.selector.level === 'zones' && d2d.cardCount === count,
      `Expected ${slug}:exam2d in Ep 5 with ${count} 2-digit zones`
    );
  }
  for (const [slug, count] of [
    ['fi', 13],
    ['cz', 14],
    ['no', 19],
  ]) {
    const ex = decks.find((d) => d.id === `${slug}:exam`);
    assert.ok(
      ex && ex.episode === 5 && ex.kind === 'exam' && ex.cardCount === count,
      `Expected ${slug}:exam in Ep 5 with ${count} codes`
    );
  }
  assert.equal(decks.find((d) => d.id === 'tr-3digit:blitz')?.selector?.level, 'detailed');
  assert.equal(decks.find((d) => d.id === 'mx-3digit:blitz')?.selector?.level, 'detailed');

  const mxWaves = ['mx-3digit:blitz', 'mx-3digit:blitz2', 'mx-3digit:blitz3', 'mx-3digit:blitz4'].map((id) =>
    decks.find((d) => d.id === id)
  );
  assert.ok(mxWaves.every(Boolean), 'Expected 4 Essentials Blitz waves for Mexico');
  const mxKeys = new Set(mxWaves.flatMap((d) => d.selector.featureKeys));
  assert.equal(mxKeys.size, 60, `Expected 60 distinct keys across Mexico's 4 waves, got ${mxKeys.size}`);

  for (const [id, count] of [
    ['mx-3digit:blitz2d', 15],
    ['mx-3digit:blitz2d2', 15],
    ['mx-3digit:blitz2d3', 15],
    ['cn:blitz2d', 15],
    ['id:blitz2d', 15],
    ['tr-3digit:blitz2d', 12],
    ['ru-3digit:blitz2d', 12],
  ]) {
    const b2d = decks.find((d) => d.id === id);
    assert.ok(
      b2d && b2d.episode === 6 && b2d.kind === 'blitz' && b2d.selector.level === 'zones' && b2d.cardCount === count,
      `Expected ${id} in Ep 6 with ${count} 2-digit zones`
    );
  }

  const validTiers = new Set(['core', 'useful', 'completionist']);
  assert.ok(
    decks.every((d) => validTiers.has(d.evTierBadge) && Number.isFinite(d.deckEvScore) && d.deckEvScore >= 1 && d.deckEvScore <= 99),
    'Every deck must carry valid evTierBadge and deckEvScore (1-99)'
  );
  const coreDecks = decks.filter((d) => d.evTierBadge === 'core');
  assert.ok(
    coreDecks.length >= 50 && coreDecks.length <= 120,
    `Expected core deck count in [50, 120], got ${coreDecks.length}`
  );

  assert.equal(selectorMismatches, 0, `Deck selector mismatches: ${selectorMismatches}`);
  assert.equal(nonDigitZoneDecks, 0, `Non-digit zone decks: ${nonDigitZoneDecks}`);

  const caD1 = decks.find((d) => d.id === 'ca:d1');
  assert.ok(caD1, 'Expected ca:d1 deck');
  assert.equal(caD1.title, 'Canada · All Codes');
  assert.equal(caD1.selector.level, 'detailed');
  assert.equal(caD1.cardCount, 19);
  assert.equal(decks.some((d) => d.id === 'ca:exam'), false, 'ca:exam should not duplicate ca:d1');
  assert.equal(decks.some((d) => d.id === 'us:d1'), false, 'us:d1 region deck should be omitted');
  assert.equal(decks.filter((d) => d.id.startsWith('us:g:')).length, 10, 'Expected 10 US Ep 3 decks');
  const usExam = decks.find((d) => d.id === 'us:exam');
  assert.ok(usExam && usExam.cardCount === 244, 'Expected us:exam with 244 codes');
  for (const [id, count] of [
    ['us:t:single-states', 14],
    ['us:t:big-rural', 15],
    ['us:t:hacks', 15],
    ['us:t:palindromes-classic', 16],
    ['us:t:og-x0x', 20],
    ['us:t:rotary', 24],
    ['us:t:palindromes', 33],
  ]) {
    const td = decks.find((d) => d.id === id);
    assert.ok(td && td.kind === 'themed' && td.cardCount === count, `Expected ${id} with ${count} cards`);
  }
  const usThemedOrder = decks.filter((d) => d.slug === 'us' && d.kind === 'themed').map((d) => d.id);
  assert.deepEqual(
    usThemedOrder,
    [
      'us:t:single-states',
      'us:t:big-rural',
      'us:t:hacks',
      'us:t:palindromes-classic',
      'us:t:og-x0x',
      'us:t:rotary',
      'us:t:palindromes',
    ],
    'US themed decks must progress cleanly from Easy -> Medium -> Advanced'
  );

  const ar3xx = decks.find((d) => d.id === 'ar-3digit:d3:3');
  assert.ok(
    ar3xx &&
      ar3xx.cardCount === 42 &&
      ar3xx.episode === 4 &&
      ar3xx.kind === 'zone-detail' &&
      ar3xx.selector.level === 'detailed' &&
      ar3xx.selector.prefixLen === 1 &&
      ar3xx.selector.prefixes.length === 1 &&
      ar3xx.selector.prefixes[0] === '3',
    'Expected ar-3digit:d3:3 zone-detail deck with 42 codes'
  );
  const zoneDetailDecks = decks.filter((d) => d.kind === 'zone-detail');
  assert.ok(
    zoneDetailDecks.length >= 35 &&
      zoneDetailDecks.every((d) => d.selector.level === 'detailed' && d.selector.prefixes.length === 1),
    `Expected >= 35 valid zone-detail decks, got ${zoneDetailDecks.length}`
  );
  const mxD26 = decks.find((d) => d.id === 'mx-3digit:d2:6');
  const mxD36 = decks.find((d) => d.id === 'mx-3digit:d3:6');
  assert.equal(mxD26?.title, 'Mexico · 6x', 'Expected mx-3digit:d2:6 title to be Mexico · 6x');
  assert.equal(mxD36?.title, 'Mexico · 6xx (3-Digit)', 'Expected mx-3digit:d3:6 title to be Mexico · 6xx (3-Digit)');
  for (const id of ['world:cc:core', 'world:cc:eu', 'world:cc:americas', 'world:cc:apac', 'world:cc:africa', 'world:cc:all']) {
    const d = decks.find((x) => x.id === id);
    assert.ok(d && d.selector?.type === 'world-calling-codes', `Expected world calling-code deck ${id}`);
  }
  const ltEntry = countries.find((c) => c.slug === 'lt');
  assert.ok(ltEntry && ltEntry.callingCode === '+370', 'Expected lt in countries.json');
  assert.equal(getQuiz('lt').features.length, 47, 'Expected 47 area-code features in data/lt.json');
  const bgEntry = countries.find((c) => c.slug === 'bg');
  assert.ok(bgEntry && bgEntry.callingCode === '+359' && bgEntry.evTier === 2, 'Expected bg evTier 2 in countries.json');
  assert.equal(getQuiz('bg').features.length, 28, 'Expected 28 oblast features in data/bg.json');
  assert.equal(decks.find((d) => d.id === 'bg:d1')?.cardCount, 8, 'Expected bg:d1 with 8 zones');
  assert.equal(decks.find((d) => d.id === 'bg:g:05')?.cardCount, 4, 'Expected bg:g:05 (Varna/Burgas/Shumen/Dobrich) with 4 codes');
  assert.equal(decks.find((d) => d.id === 'bg:exam')?.cardCount, 28, 'Expected bg:exam with 28 oblasts');
  assert.ok(decks.some((d) => d.id === 'bg:blitz'), 'Expected bg:blitz Essentials deck');
  for (const [slug, count, cc] of [
    ['ba', 21, '+387'],
    ['me', 10, '+382'],
    ['mk', 12, '+389'],
    ['xk', 7, '+383'],
    ['al', 36, '+355'],
  ]) {
    const entry = countries.find((c) => c.slug === slug);
    assert.ok(entry && entry.evTier === 3 && entry.callingCode === cc, `Expected low-prio ${slug} (${cc})`);
    assert.equal(getQuiz(slug).features.length, count, `Expected ${count} features in data/${slug}.json`);
  }

  assert.equal(decks.find((d) => d.id === 'no:g:5')?.cardCount, 3, 'Expected no:g:5 to have 3 merged cards');
  assert.equal(decks.find((d) => d.id === 'no:exam')?.cardCount, 19, 'Expected no:exam to have 19 cards');
  assert.equal(decks.find((d) => d.id === 'ch:g:04')?.cardCount, 2, 'Expected ch:g:04 to have 2 merged cards');
  assert.equal(decks.find((d) => d.id === 'ch:exam')?.cardCount, 19, 'Expected ch:exam to have 19 cards');

  console.log(`✓ decks.json: ${decks.length} decks validated, 0 mismatches`);
}

async function testPlaceNamesAndValue(countries) {
  const placeIndex = readJson('data/place-index.json');
  let leafTotal = 0;
  let leafNamed = 0;
  const dupGroups = [];
  const districtJunk = [];

  for (const entry of countries) {
    const q = readJson(entry.file);
    const seenGeoms = new Set();
    for (const f of q.features) {
      const geomSig = JSON.stringify(f.geometry);
      assert.ok(!seenGeoms.has(geomSig), `Duplicate identical geometry in ${entry.slug}:${f.code}`);
      seenGeoms.add(geomSig);
      leafTotal++;
      if (f.placeName) leafNamed++;
      assert.ok(Number.isFinite(f.evScore) && f.evScore >= 1 && f.evScore <= 99, `Bad evScore on ${entry.slug}:${f.code}`);
      assert.ok(['S', 'A', 'B', 'C'].includes(f.evGrade), `Bad evGrade on ${entry.slug}:${f.code}`);
      assert.ok(Number.isFinite(f.distCountryKm), `Bad distCountryKm on ${entry.slug}:${f.code}`);
      assert.ok(Number.isFinite(f.areaKm2), `Bad areaKm2 on ${entry.slug}:${f.code}`);
    }

    const byName = new Map();
    for (const [p, n] of Object.entries(q.groupNames || {})) {
      const k = `${p.length}:${n}`;
      if (!byName.has(k)) byName.set(k, []);
      byName.get(k).push(p);
      if (/kerület|circ[o]?i?scrizione|district\b/i.test(n)) {
        districtJunk.push(`${entry.slug}:${p}=${n}`);
      }
    }
    for (const [k, ps] of byName) {
      if (ps.length > 1) dupGroups.push(`${entry.slug}:${ps.join(',')}=${k}`);
    }
  }

  assert.equal(leafNamed, leafTotal, `Expected 100% named leaves (${leafNamed}/${leafTotal})`);
  assert.equal(dupGroups.length, 0, `Duplicate groupNames: ${dupGroups.join('; ')}`);
  assert.equal(districtJunk.length, 0, `District junk in groupNames: ${districtJunk.join('; ')}`);

  // Key fixes
  const gr = readJson('data/gr-3digit.json');
  assert.equal(gr.groupNames['27'], 'Peloponnese (Tripoli, Kalamata, Corinth)');
  assert.ok(gr.groupNames['26'].includes('Patras') && !gr.groupNames['27'].includes('Patras'));
  assert.equal(gr.features.find((f) => f.code === '262')?.placeName, 'Pyrgos (Ilia)');

  const hu = readJson('data/hu.json');
  assert.notEqual(hu.groupNames['061'], hu.groupNames['062']);
  assert.notEqual(
    hu.features.find((f) => f.code === '061')?.placeName,
    hu.features.find((f) => f.code === '062')?.placeName
  );

  const mxData = readJson('data/mx-3digit.json');
  assert.ok(mxData.features.find((f) => f.code === '656/657')?.placeName.includes('Juárez'), 'MX 656/657 should name Ciudad Juárez');
  assert.ok(mxData.features.find((f) => f.code === '652')?.placeName.includes('Madera'), 'MX 652 should name Madera');
  assert.notEqual(mxData.features.find((f) => f.code === '659')?.placeName, 'Chihuahua', 'MX 659 should not be bare state Chihuahua');
  assert.ok(mxData.features.find((f) => f.code === '322')?.placeName.includes('Puerto Vallarta'), 'MX 322 should name Puerto Vallarta');
  assert.ok(mxData.features.find((f) => f.code === '998')?.placeName.includes('Cancún'), 'MX 998 should name Cancún');
  assert.ok(mxData.features.find((f) => f.code === '427')?.placeName.includes('San Juan del Río'), 'MX 427 should name San Juan del Río');
  const mxCounts = new Map();
  for (const f of mxData.features) {
    mxCounts.set(f.placeName, (mxCounts.get(f.placeName) || 0) + 1);
  }
  const mxDupTotal = [...mxCounts.values()].filter((c) => c > 1).reduce((s, c) => s + c, 0);
  assert.ok(mxDupTotal <= 10, `Expected <= 10 MX codes sharing a duplicate name, got ${mxDupTotal}`);

  const jpData = readJson('data/jp.json');
  assert.ok(jpData.features.find((f) => f.code === '25')?.placeName.includes('Niigata'), 'JP 25 should name Niigata');
  assert.ok(jpData.features.find((f) => f.code === '14')?.placeName.includes('Tomakomai'), 'JP 14 should name Tomakomai');
  assert.equal(jpData.features.find((f) => f.code === '73')?.placeName, 'Wakayama', 'JP 73 should be Wakayama');
  assert.ok(jpData.features.find((f) => f.code === '86')?.placeName.includes('Okayama'), 'JP 86 should name Okayama');
  assert.ok(jpData.features.find((f) => f.code === '98')?.placeName.includes('Okinawa'), 'JP 98 should mention Okinawa');
  assert.equal(new Set(jpData.features.map((f) => f.placeName)).size, 59, 'All 59 JP features should have unique names');

  const jp = countries.find((c) => c.slug === 'jp');
  const nz = countries.find((c) => c.slug === 'nz');
  const mx = countries.find((c) => c.slug === 'mx-3digit');
  const ca = countries.find((c) => c.slug === 'ca');
  const us = countries.find((c) => c.slug === 'us');
  assert.ok(jp.learnScore >= 70 && nz.learnScore >= 70, 'Japan & NZ should have high learnability');
  assert.ok(mx.learnScore <= 35, 'Mexico should have low learnability');
  assert.equal(ca.learnScore, null);
  assert.equal(us.learnScore, null);

  assert.equal(placeIndex.codes.length, leafTotal, 'place-index code count mismatch');
  assert.ok(
    placeIndex.codes.every((c) => Number.isFinite(c.ev) && Number.isFinite(c.lr) && Number.isFinite(c.dc) && Number.isFinite(c.km2)),
    'Every place-index code should carry EV metrics'
  );

  const editorial = readJson('data/country-editorial.json');
  assert.ok(Object.keys(editorial.countries || {}).length >= 50, 'Expected calibrated editorial hints for >= 50 countries');

  console.log(`✓ place-names & EV model: ${leafTotal}/${leafTotal} named, 0 dup groups, 0 district junk`);
  return placeIndex;
}

async function testMillionaire(countries, placeIndex) {
  const bySlug = new Map(countries.map((c) => [c.slug, c]));
  const cache = new Map();
  const fetchQuiz = async (entry) => {
    if (!cache.has(entry.slug)) cache.set(entry.slug, readJson(entry.file));
    return cache.get(entry.slug);
  };

  // Unit checks for isHardCountryOrDeepCode
  assert.equal(isHardCountryOrDeepCode(bySlug.get('us'), '312'), true, 'US (244 non-pattern codes) should be hard');
  assert.equal(isHardCountryOrDeepCode(bySlug.get('ca'), '416'), false, 'CA (19 codes) should not be locked to Q10+');
  assert.equal(isHardCountryOrDeepCode(bySlug.get('gb'), '020'), false, 'GB 020 (17 codes) should not be locked to Q10+');
  assert.equal(isHardCountryOrDeepCode(bySlug.get('gb'), '0161'), false, 'GB 0161 (17 codes) should not be locked to Q10+');
  assert.equal(isHardCountryOrDeepCode(bySlug.get('cn'), '021'), false, 'cn:021 (Shanghai, 2 eff digits) should not be deep');
  assert.equal(isHardCountryOrDeepCode(bySlug.get('cn'), '0571'), true, 'cn:0571 (Hangzhou, 3 eff digits) should be hard/deep');
  assert.equal(isHardCountryOrDeepCode(bySlug.get('it-3digit'), '011'), false, 'it-3digit:011 (Turin, 2 eff digits) should not be deep');
  assert.equal(isHardCountryOrDeepCode(bySlug.get('it-3digit'), '0784'), true, 'it-3digit:0784 (3 eff digits) should be hard/deep');
  assert.equal(isHardCountryOrDeepCode(bySlug.get('fr'), '02 43'), true, 'fr:02 43 (3 eff digits) should be hard/deep');
  assert.equal(isHardCountryOrDeepCode(bySlug.get('ru-3digit'), '473'), true, 'ru-3digit:473 should be hard/deep');
  assert.equal(isHardCountryOrDeepCode(bySlug.get('mx-3digit'), '664'), true, 'mx-3digit:664 should be hard/deep');
  assert.equal(isHardCountryOrDeepCode(bySlug.get('br'), '51'), false, 'br:51 should not be hard');
  assert.equal(isHardCountryOrDeepCode(bySlug.get('it-3digit'), '02'), false, 'it-3digit:02 should not be hard');
  assert.equal(isHardCountryOrDeepCode(bySlug.get('fr'), '01 XX'), false, 'fr:01 XX should not be hard');
  assert.equal(isHardCountryOrDeepCode(bySlug.get('kr'), '02'), false, 'kr:02 should not be hard');
  assert.equal(isHardCountryOrDeepCode(bySlug.get('de'), '30'), false, 'de:30 should not be hard');

  const gb0161 = placeIndex.codes.find((c) => c.s === 'gb' && c.c.startsWith('0161'));
  const nl10 = placeIndex.codes.find((c) => c.s === 'nl' && c.c === '10');
  const mx476 = placeIndex.codes.find((c) => c.s === 'mx-3digit' && c.c === '476');
  const tr226 = placeIndex.codes.find((c) => c.s === 'tr-3digit' && c.c === '226');
  assert.ok(gb0161 && nl10 && mx476 && tr226, 'Expected difficulty benchmark codes in placeIndex');
  assert.ok(
    codeDifficulty(gb0161, bySlug.get('gb'), 0) < codeDifficulty(mx476, bySlug.get('mx-3digit'), 0) &&
      codeDifficulty(gb0161, bySlug.get('gb'), 0) < codeDifficulty(tr226, bySlug.get('tr-3digit'), 0),
    'Major UK metro 0161 should be strictly easier than obscure 3-digit mx:476 and tr:226'
  );
  assert.ok(
    codeDifficulty(nl10, bySlug.get('nl'), 0) < codeDifficulty(mx476, bySlug.get('mx-3digit'), 0) &&
      codeDifficulty(nl10, bySlug.get('nl'), 0) < codeDifficulty(tr226, bySlug.get('tr-3digit'), 0),
    'NL 10 Rotterdam should be strictly easier than obscure 3-digit mx:476 and tr:226'
  );
  assert.ok(
    codeDifficulty(tr226, bySlug.get('tr-3digit')) < codeDifficulty(mx476, bySlug.get('mx-3digit')),
    'Completable 82-code tr:226 should be strictly easier than 395-code haystack mx:476'
  );

  // Unified difficulty scale invariants: ZA < PL < DE < ES, and RU 3d ≈ IT 2d < IT leaf
  const medianOf = (arr) => {
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  };
  const leafMedian = (slug) =>
    medianOf(placeIndex.codes.filter((c) => c.s === slug).map((c) => codeDifficulty(c, bySlug.get(slug))));
  const zaMed = leafMedian('za');
  const plMed = leafMedian('pl');
  const deMed = leafMedian('de');
  const esMed = leafMedian('es-3digit');
  const ruMed = leafMedian('ru-3digit');
  const itMed = leafMedian('it-3digit');
  assert.ok(
    zaMed < plMed && plMed < deMed && deMed < esMed,
    `Expected median diff ZA(${zaMed.toFixed(2)}) < PL(${plMed.toFixed(2)}) < DE(${deMed.toFixed(2)}) < ES(${esMed.toFixed(2)})`
  );
  const areaBySlug = new Map();
  const groupCountBySlugLen = new Map();
  for (const c of placeIndex.codes) areaBySlug.set(c.s, (areaBySlug.get(c.s) || 0) + (c.km2 || 0));
  for (const g of placeIndex.groups) {
    const k = `${g.s}:${g.l}`;
    groupCountBySlugLen.set(k, (groupCountBySlugLen.get(k) || 0) + 1);
  }
  const zoneMeta = { areaBySlug, groupCountBySlugLen };
  const ruL1Diff = zoneDifficulty(bySlug.get('ru-3digit'), 'L1', zoneMeta);
  const itL1Diff = zoneDifficulty(bySlug.get('it-3digit'), 'L1', zoneMeta);
  assert.ok(
    ruL1Diff < itL1Diff - 0.12,
    `RU L1 (${ruL1Diff.toFixed(2)}) should be >0.12 easier than IT L1 (${itL1Diff.toFixed(2)})`
  );
  assert.ok(
    Math.abs(itL1Diff - ruMed) <= 0.08,
    `IT L1 (${itL1Diff.toFixed(2)}) should sit within ±0.08 of RU 3-digit median (${ruMed.toFixed(2)})`
  );
  assert.ok(
    ruMed < itMed - 0.1,
    `RU 3-digit median (${ruMed.toFixed(2)}) should be >0.10 easier than IT leaf median (${itMed.toFixed(2)})`
  );

  let q12LeafSetLeaks = 0;
  let lateZaLeaks = 0;

  let bossCompletableLeaks = 0;
  let earlyIndoLeaks = 0;
  let preMillionIndo3dLeaks = 0;
  let subzoneSeen = 0;
  let q13SubzoneLeaks = 0;

  let nulls = 0;
  let q13Prec = 0;
  let q45SameP1 = 0;
  let hardCc = 0;
  let maxCc = 0;
  let totalCc = 0;
  let fwdCcSeen = 0;
  let revCcSeen = 0;
  let unanchored = 0;
  let dupLeafAnswers = 0;
  let consecutiveSameSlug = 0;
  let superEasySeen = 0;
  let bossSeen = 0;
  let earlyHardLeaks = 0;
  let lateHardSeen = 0;
  let earlyCGradePrecLeaks = 0;
  let earlyMobileBaitSeen = 0;
  let lateMobileBaitLeaks = 0;
  const diffByRung = new Map();
  const signKeys = new Set();
  const signSpoilerViolations = [];

  const callingCountries = readJson('data/calling-codes-world.json');
  assert.ok(callingCountries.length >= 100, `Expected >= 100 calling-code countries, got ${callingCountries.length}`);

  for (let run = 0; run < 100; run++) {
    const usedKeys = new Set();
    const recentSlugs = [];
    let cc = 0;
    for (let rung = 0; rung < 15; rung++) {
      const q = await generateMillionaireQuestion(rung, {
        countries,
        callingCountries,
        placeIndex,
        usedKeys,
        recentKeys: new Set(),
        recentSlugs,
        fetchQuiz,
      });
      if (!q) {
        nulls++;
        continue;
      }
      if (recentSlugs.length && recentSlugs[recentSlugs.length - 1] === q.slug) {
        consecutiveSameSlug++;
      }
      if (q.slug) recentSlugs.push(q.slug);
      const isCcQ = q.kind === 'calling-code' || q.kind === 'calling-code-rev';
      const isMobileBaitAnswer = q.choices.some((c) => c.isCorrect && c.label.includes('mobile / toll-free number'));
      if (rung <= 1 && !isCcQ && !isMobileBaitAnswer && ['pt', 'cy', 'hu', 'si'].includes(q.slug)) {
        q12LeafSetLeaks++;
      }
      if (rung >= 10 && q.slug === 'za' && !isCcQ && (q.questionKey.startsWith('prec:') || q.questionKey.startsWith('boss:') || q.questionKey.includes(':land:'))) {
        lateZaLeaks++;
      }
      assert.equal(
        q.choices.some((c) => /\bbait\b/i.test(c.label) || /🎣|🪝/.test(c.label)),
        false,
        `Choice should not contain "bait" or hook icon: ${q.choices.map((c) => c.label).join(' | ')}`
      );
      if (isMobileBaitAnswer) {
        if (rung <= 4) earlyMobileBaitSeen++;
        else lateMobileBaitLeaks++;
      }
      if (rung <= 2 && (q.questionKey.startsWith('cap:') || q.questionKey.startsWith('sw:'))) {
        superEasySeen++;
      }
      if (rung >= 13 && (q.questionKey.startsWith('boss:') || q.questionKey.startsWith('sign:') && q.questionKey.endsWith(':boss'))) {
        bossSeen++;
      }
      if (rung >= 13 && ['gb', 'ca', 'tr-3digit'].includes(q.slug)) {
        bossCompletableLeaks++;
      }
      if (q.questionKey.startsWith('szm:') || q.questionKey.startsWith('szr:')) {
        subzoneSeen++;
        if (rung === 12) q13SubzoneLeaks++;
      }
      if (q.slug === 'id' && !isMobileBaitAnswer && q.kind !== 'calling-code' && q.kind !== 'calling-code-rev') {
        if (rung < 11) earlyIndoLeaks++;
        if (!q.isZones) {
          const idQuiz = await fetchQuiz(bySlug.get('id'));
          const idFeat = idQuiz.features.find((f) => f.key === (q.highlightKey || q.revealHighlightKey));
          const idCode = q.revealCode || idFeat?.code || '';
          if (effectiveCodeDigits(idCode).length >= 3 && rung < 14) {
            preMillionIndo3dLeaks++;
          }
        }
      }
      if (q.questionKey.startsWith('sign:')) {
        signKeys.add(q.questionKey);
        const hasMobileChoice = q.choices.some((c) => c.label.includes('mobile / toll-free number'));
        const cityPins = q.choices.filter(
          (c) => !c.label.includes('mobile / toll-free number') && Array.isArray(c.anchor) && c.anchor.length === 2
        ).length;
        if (cityPins !== (hasMobileChoice ? 3 : 4)) unanchored++;
        for (const ch of q.choices) {
          if (/\(\s*[\d/ xX]+\s*\)/.test(ch.label)) {
            signSpoilerViolations.push(`${q.questionKey}:${ch.label}`);
          }
        }
        if (q.questionKey.includes(':land:')) {
          const entry = bySlug.get(q.slug);
          const code = q.revealCode || '';
          const hard = isHardCountryOrDeepCode(entry, code);
          if (rung <= 8 && hard) earlyHardLeaks++;
          if (rung >= 9 && hard) lateHardSeen++;
          if (q.slug === 'fr') {
            const match = q.prompt.match(/"([^"]+)"/);
            assert.ok(match, `Missing quoted sign number in FR prompt: ${q.prompt}`);
            assert.match(match[1], /^0[1-5] \d{2} \d{2} \d{2} \d{2}$/, `Bad FR phone format: ${match[1]}`);
            if (code && !code.includes('XX')) {
              const frFirst = code.split('/')[0].trim();
              assert.ok(match[1].startsWith(frFirst), `FR phone ${match[1]} must start with ${frFirst}`);
            }
          }
        }
      }
      if (q.kind === 'calling-code' || q.kind === 'calling-code-rev') {
        cc++;
        totalCc++;
        if (q.kind === 'calling-code') fwdCcSeen++;
        if (q.kind === 'calling-code-rev') revCcSeen++;
        if (rung >= 12) hardCc++;
      }
      if (q.kind === 'zone-to-region' || q.kind === 'code-to-place') {
        if (q.choices.filter((c) => Array.isArray(c.anchor) && c.anchor.length === 2).length !== 4) {
          unanchored++;
        }
      }
      if (Number.isFinite(q.difficulty)) {
        if (!diffByRung.has(rung)) diffByRung.set(rung, []);
        diffByRung.get(rung).push(q.difficulty);
      }
      if (q.questionKey.startsWith('prec:') || q.questionKey.startsWith('boss:')) {
        if (rung <= 2) q13Prec++;
        const entry = bySlug.get(q.slug);
        const quiz = await fetchQuiz(entry);
        const lens0 = (entry.availablePrefixLens || [entry.defaultPrefixLen || 1])[0];
        const getP1 = (f) =>
          typeof lens0 === 'number'
            ? String(f.codeDigits || f.code || '').slice(0, lens0)
            : f.customGroup || f.prefix || '';
        const targetKey = q.highlightKey || q.revealHighlightKey;
        const targetFeat = quiz.features.find((f) => f.key === targetKey);
        if (rung >= 3 && rung <= 8 && q.questionKey.startsWith('prec:') && targetFeat?.evGrade === 'C') {
          earlyCGradePrecLeaks++;
        }
        const hard = isHardCountryOrDeepCode(entry, targetFeat?.code || '');
        if (rung <= 8 && hard) earlyHardLeaks++;
        if (rung >= 9 && hard) lateHardSeen++;
        if (q.kind === 'code-to-place' && !q.questionKey.startsWith('cap:') && targetFeat?.placeName) {
          const norm = targetFeat.placeName.trim().toLowerCase();
          const count = quiz.features.filter((f) => (f.placeName || '').trim().toLowerCase() === norm).length;
          if (count > 1) dupLeafAnswers++;
        }
        const zones = new Set(quiz.features.map(getP1));
        if ((rung === 3 || rung === 4) && targetFeat && zones.size >= 4) {
          const targetP1 = getP1(targetFeat);
          for (const d of q.choices.filter((c) => !c.isCorrect)) {
            const m =
              q.kind === 'map-to-code'
                ? quiz.features.find((f) => f.code === d.label)
                : quiz.features.find((f) => f.placeName === d.label && f.key !== targetKey);
            if (m && getP1(m) === targetP1) q45SameP1++;
          }
        }
      }
    }
    if (cc > maxCc) maxCc = cc;
  }

  // Test cross-run cooldown with shared recentKeys
  const sharedRecent = new Set();
  const run1Keys = new Set();
  const run2Keys = new Set();
  for (let i = 0; i < 15; i++) {
    const q = await generateMillionaireQuestion(i, { countries, placeIndex, usedKeys: run1Keys, recentKeys: sharedRecent, recentSlugs: [], fetchQuiz });
    sharedRecent.add(q.questionKey);
  }
  for (let i = 0; i < 15; i++) {
    const q = await generateMillionaireQuestion(i, { countries, placeIndex, usedKeys: run2Keys, recentKeys: sharedRecent, recentSlugs: [], fetchQuiz });
    sharedRecent.add(q.questionKey);
  }
  const crossRunOverlap = [...run1Keys].filter((k) => run2Keys.has(k)).length;

  assert.equal(nulls, 0, `Null questions: ${nulls}`);
  assert.equal(q13Prec, 0, `Q1-Q3 precision leaks: ${q13Prec}`);
  assert.equal(q45SameP1, 0, `Q4-Q5 same-zone decoys: ${q45SameP1}`);
  assert.ok(maxCc <= 1, `Max calling-code per run > 1 (${maxCc})`);
  assert.ok(totalCc > 0 && fwdCcSeen > 0 && revCcSeen > 0, `Expected both calling-code variants (total=${totalCc}, fwd=${fwdCcSeen}, rev=${revCcSeen})`);
  assert.equal(hardCc, 0, `Calling-code on Q13-Q15: ${hardCc}`);
  assert.equal(unanchored, 0, `Unanchored zone-to-region/code-to-place questions: ${unanchored}`);
  assert.equal(dupLeafAnswers, 0, `Ambiguous duplicate leaf answers: ${dupLeafAnswers}`);
  assert.equal(consecutiveSameSlug, 0, `Consecutive same-country repeats: ${consecutiveSameSlug}`);
  assert.equal(crossRunOverlap, 0, `Immediate back-to-back run overlap: ${crossRunOverlap}`);
  assert.equal(earlyHardLeaks, 0, `Hard country / 3rd-level code leaked onto Q1-Q9: ${earlyHardLeaks}`);
  assert.equal(earlyCGradePrecLeaks, 0, `C-grade precision codes leaked onto Q4-Q9: ${earlyCGradePrecLeaks}`);
  assert.ok(lateHardSeen > 0, 'Expected US/CA/GB or 3rd-level codes on Q10-Q15');
  assert.ok(earlyMobileBaitSeen > 0, 'Expected mobile / toll-free bait questions on Tier 1 (Q1-Q5)');
  assert.equal(lateMobileBaitLeaks, 0, `Mobile / toll-free bait leaked onto Q6-Q15: ${lateMobileBaitLeaks}`);
  const avgDiff = (rungs) => {
    const v = rungs.flatMap((r) => diffByRung.get(r) || []);
    return { avg: v.reduce((a, b) => a + b, 0) / Math.max(1, v.length), n: v.length };
  };
  const dEarly = avgDiff([9]);
  const dLate = avgDiff([13, 14]);
  assert.ok(dEarly.n > 20 && dLate.n > 20, `Too few difficulty samples (${dEarly.n}/${dLate.n})`);
  assert.ok(
    dLate.avg > dEarly.avg + 0.1,
    `Boss difficulty (${dLate.avg.toFixed(2)}) should exceed Q10 (${dEarly.avg.toFixed(2)})`
  );
  // Monotonic progression across all 15-rung bands
  const bands = [
    avgDiff([0, 1]),
    avgDiff([3, 4]),
    avgDiff([5, 6]),
    avgDiff([7, 8]),
    avgDiff([9, 10]),
    avgDiff([11, 12]),
    avgDiff([13, 14]),
  ];
  for (let i = 1; i < bands.length; i++) {
    assert.ok(
      bands[i].avg > bands[i - 1].avg + 0.02,
      `Expected monotonic band difficulty: band ${i} (${bands[i].avg.toFixed(3)}) must exceed band ${i - 1} (${bands[i - 1].avg.toFixed(3)})`
    );
  }
  assert.equal(q12LeafSetLeaks, 0, `Portugal/micro-set leaf countries leaked onto Q1-Q2: ${q12LeafSetLeaks}`);
  assert.equal(lateZaLeaks, 0, `South Africa leaf/street-sign leaked onto Q11-Q15: ${lateZaLeaks}`);
  assert.ok(signKeys.size >= 50, `Expected >= 50 unique dynamic street-sign keys, got ${signKeys.size}`);
  assert.equal(signSpoilerViolations.length, 0, `Code spoilers in dynamic signs: ${signSpoilerViolations.join(', ')}`);
  assert.ok(superEasySeen > 0, 'Expected Super Easy (capital/sweep) questions on Q1-Q3');
  assert.ok(bossSeen > 0, 'Expected Boss questions on Q14-Q15');
  assert.equal(bossCompletableLeaks, 0, `Completable sets (gb/ca/tr) leaked onto Q14-Q15 ($500k-$1M): ${bossCompletableLeaks}`);
  assert.equal(earlyIndoLeaks, 0, `Indonesia area-code Q leaked before Q12: ${earlyIndoLeaks}`);
  assert.equal(preMillionIndo3dLeaks, 0, `3-digit Indonesia leaked before Q15 ($1M): ${preMillionIndo3dLeaks}`);
  assert.ok(subzoneSeen >= 20, `Expected 2-digit sub-zone Qs on Q10-Q12, got ${subzoneSeen}`);
  assert.equal(q13SubzoneLeaks, 0, `2-digit sub-zone Qs leaked onto Q13 (250k): ${q13SubzoneLeaks}`);

  // Test Audience poll and Phone a Friend lifelines
  const sampleQ = {
    hintText: 'Pro hint: check the North-South sweep.',
    choices: [
      { id: 'A', letter: 'A', label: 'Opt A', isCorrect: false },
      { id: 'B', letter: 'B', label: 'Opt B', isCorrect: true },
      { id: 'C', letter: 'C', label: 'Opt C', isCorrect: false },
      { id: 'D', letter: 'D', label: 'Opt D', isCorrect: false },
    ],
  };
  let easyCorrectLeads = 0;
  let hardCorrectLeads = 0;
  for (let i = 0; i < 300; i++) {
    const pEasy = generateAudiencePoll(sampleQ, { rungIndex: 1 });
    assert.equal(pEasy.A + pEasy.B + pEasy.C + pEasy.D, 100);
    if (pEasy.B > pEasy.A && pEasy.B > pEasy.C && pEasy.B > pEasy.D) easyCorrectLeads++;

    const pHard = generateAudiencePoll(sampleQ, { rungIndex: 13 });
    assert.equal(pHard.A + pHard.B + pHard.C + pHard.D, 100);
    if (pHard.B > pHard.A && pHard.B > pHard.C && pHard.B > pHard.D) hardCorrectLeads++;

    const p50 = generateAudiencePoll(sampleQ, { eliminatedIds: new Set(['A', 'D']), rungIndex: 6 });
    assert.equal(p50.A, 0);
    assert.equal(p50.D, 0);
    assert.equal(p50.B + p50.C, 100);
    assert.ok(p50.B >= 1 && p50.C >= 1);
  }
  assert.ok(
    easyCorrectLeads > hardCorrectLeads,
    `Expected audience accuracy higher on easy (${easyCorrectLeads}/300) than hard (${hardCorrectLeads}/300)`
  );
  let friendEasyCorrect = 0;
  let friendBossCorrect = 0;
  for (let i = 0; i < 300; i++) {
    const fEasy = buildPhoneFriendMessage(sampleQ, { rungIndex: 1 });
    assert.ok(fEasy.persona && fEasy.text.includes('%'), 'Easy friend should give % certainty');
    if (fEasy.recommendedId === 'B') friendEasyCorrect++;

    const fBoss = buildPhoneFriendMessage(sampleQ, { rungIndex: 14 });
    assert.ok(fBoss.persona && fBoss.text.length > 10, 'Boss friend message missing');
    if (fBoss.recommendedId === 'B') friendBossCorrect++;

    const f50 = buildPhoneFriendMessage(sampleQ, { eliminatedIds: new Set(['A', 'D']), rungIndex: 7 });
    assert.ok(f50.recommendedId === null || f50.recommendedId === 'B' || f50.recommendedId === 'C', 'Friend must respect 50:50 eliminations');
  }
  assert.ok(
    friendEasyCorrect > friendBossCorrect,
    `Expected friend accuracy higher on easy (${friendEasyCorrect}/300) than boss (${friendBossCorrect}/300)`
  );

  const codeSpoilers = MOBILE_BAIT_POOL.filter((item) =>
    [item.correctLabel, ...item.decoys].some((lbl) => /\(\s*[\d/ xX]+\s*\)/.test(lbl))
  );
  assert.equal(codeSpoilers.length, 0, `MOBILE_BAIT_POOL choices must not spoil codes: ${codeSpoilers.map((x) => x.id).join(', ')}`);

  console.log(`✓ millionaire engine (100x15 = 1500 Qs, ${signKeys.size} dynamic signs, ${lateHardSeen} Q10+ hard Qs, 0 Q1-Q9 hard leaks, audience ${easyCorrectLeads} vs ${hardCorrectLeads}/300, friend ${friendEasyCorrect} vs ${friendBossCorrect}/300)`);
}

/**
 * The value model should agree with how a strong player would prioritise (population, distance from the
 * country's middle, learning cost). These are the cases that exposed the old model.
 */
async function testValueModel(countries) {
  const population = readJson('data/code-population.json');
  const quizzes = new Map();
  const quizOf = (slug) => {
    if (!quizzes.has(slug)) quizzes.set(slug, readJson(countries.find((c) => c.slug === slug).file));
    return quizzes.get(slug);
  };
  const find = (slug, code) => {
    const f = quizOf(slug).features.find((x) => x.code === code || String(x.code).split('/').includes(code));
    assert.ok(f, `Missing ${slug}:${code}`);
    return f;
  };

  for (const entry of countries) {
    const q = quizOf(entry.slug);
    const pop = population.countries[entry.slug];
    assert.ok(pop, `Missing population for ${entry.slug}`);
    assert.equal(Object.keys(pop.byKey).length, q.features.length, `Population keys != features for ${entry.slug}`);
    const ranks = q.features.map((f) => f.evRank).sort((a, b) => a - b);
    assert.ok(
      ranks.every((r, i) => r === i + 1),
      `evRank must be a 1..n permutation for ${entry.slug}`
    );
    assert.ok(q.features.every((f) => Number.isFinite(f.pop) && Number.isFinite(f.evPts)), `pop/evPts missing for ${entry.slug}`);
  }

  // Mexico: the middle-of-the-country small town is far down, the 6x/8x/9x anchors are near the top
  const mxN = quizOf('mx-3digit').features.length;
  assert.ok(find('mx-3digit', '476').evRank > 0.6 * mxN, 'Mexico 476 should sit in the bottom of the order');
  for (const code of ['55/56', '81', '33', '664/663']) {
    assert.ok(find('mx-3digit', code).evRank <= 10, `Mexico ${code} should be top 10`);
  }
  assert.ok(find('mx-3digit', '999/990').evRank <= 20, 'Mexico 999/990 (Merida) should be top 20');
  assert.ok(find('mx-3digit', '664/663').evRank + 100 < find('mx-3digit', '476').evRank);

  // Argentina: Patagonia codes before Buenos Aires province ones
  assert.ok(find('ar-3digit', '297').evRank < find('ar-3digit', '237').evRank);
  assert.ok(find('ar-3digit', '296').evRank < find('ar-3digit', '236').evRank);
  // Russia: far-east codes individually matter, the compact Black Earth cluster less so
  assert.ok(find('ru-3digit', '411').evRank < find('ru-3digit', '473').evRank);
  assert.ok(find('ru-3digit', '495-499').evRank <= 3);

  // Blitz decks use the learn order, so Mexico's blitz must not contain 476
  const decks = readJson('data/decks.json').decks;
  const mxBlitz = decks.find((d) => d.id === 'mx-3digit:blitz');
  assert.ok(!mxBlitz.selector.featureKeys.includes(find('mx-3digit', '476').key), 'Mexico blitz must not contain 476');
  assert.ok(mxBlitz.selector.featureKeys.includes(find('mx-3digit', '55/56').key), 'Mexico blitz must contain Mexico City');

  // Country-level: Brazil is the clear winner among countries with many codes; the US (no pattern) is not
  const stats = countries
    .map((c) => {
      const f = quizOf(c.slug).features;
      const top = [...f].sort((a, b) => a.evRank - b.evRank).slice(0, 15);
      return {
        slug: c.slug,
        n: f.length,
        avg: f.reduce((s, x) => s + x.evScore, 0) / f.length,
        sCount: f.filter((x) => x.evGrade === 'S').length,
        top15: top.reduce((s, x) => s + x.evScore, 0) / top.length,
      };
    })
    .filter((s) => s.n >= 30);
  const best = [...stats].sort((a, b) => b.avg - a.avg)[0];
  assert.equal(best.slug, 'br', `Brazil should have the highest average EV among big countries (got ${best.slug})`);
  const byKnapsack = [...countries].sort((a, b) => (b.evKnapsack || 0) - (a.evKnapsack || 0));
  assert.equal(byKnapsack[0].slug, 'br', `Brazil should lead worldwide evKnapsack (got ${byKnapsack[0].slug})`);
  const cnEntry = countries.find((c) => c.slug === 'cn');
  assert.ok((cnEntry?.evKnapsack || 0) > 100, `China must remain first-class (evKnapsack=${cnEntry?.evKnapsack})`);
  const trRank = byKnapsack.findIndex((c) => c.slug === 'tr-3digit') + 1;
  assert.ok(trRank >= 1 && trRank <= 28, `Turkey should rank in top 28 by evKnapsack, got #${trRank}`);
  for (const lowSlug of ['bo', 'bg', 'ph', 'ec', 'co', 'pe', 'id']) {
    const lowEntry = countries.find((c) => c.slug === lowSlug);
    const trEntry = countries.find((c) => c.slug === 'tr-3digit');
    assert.ok(
      (trEntry?.evKnapsack || 0) > (lowEntry?.evKnapsack || 0),
      `Turkey (${trEntry?.evKnapsack}) should rank above Tier-3 ${lowSlug} (${lowEntry?.evKnapsack})`
    );
  }

  const mxQuiz = quizOf('mx-3digit');
  const arQuiz = quizOf('ar-3digit');
  assert.ok(mxQuiz.groupEv?.['47'] && arQuiz.groupEv?.['29'], 'Expected groupEv diagnostics for mx:47 and ar:29');
  assert.ok(
    mxQuiz.groupEv['47'].spreadKm < arQuiz.groupEv['29'].spreadKm,
    `mx:47 spread (${mxQuiz.groupEv['47'].spreadKm}) should be tighter than ar:29 (${arQuiz.groupEv['29'].spreadKm})`
  );
  assert.equal(arQuiz.groupEv['29'].zoneSufficient, false, 'ar:29 Patagonia must NOT be zoneSufficient');

  const by = (slug) => stats.find((s) => s.slug === slug);
  assert.ok(
    by('br').sCount > 1.5 * Math.max(...stats.filter((s) => s.slug !== 'br').map((s) => s.sCount)),
    'Brazil should dominate S-grade codes'
  );
  assert.ok(by('br').sCount / by('br').n >= 0.5, 'Most Brazilian codes should be S-grade');
  assert.ok(by('us').top15 < by('br').top15 && by('us').avg < by('br').avg, 'US should rank below Brazil');
  assert.ok(by('us').sCount <= 3, 'Few US codes should reach S-grade (no pattern, expensive to learn)');

  console.log(
    `✓ value model: Mexico 476 #${find('mx-3digit', '476').evRank}/${mxN}, Brazil avg EV ${by('br').avg.toFixed(0)} vs Mexico ${by('mx-3digit').avg.toFixed(0)} vs US ${by('us').avg.toFixed(0)}`
  );
}

async function testPollStats() {
  const c1 = canonicalizePair('ru-3digit', 'ar-3digit', 'a_easier');
  assert.deepEqual(c1, { slug_a: 'ar-3digit', slug_b: 'ru-3digit', outcome: 'b_easier' });
  const c2 = canonicalizePair('br', 'co', 'a_easier');
  assert.deepEqual(c2, { slug_a: 'br', slug_b: 'co', outcome: 'a_easier' });
  assert.equal(canonicalizePair('br', 'br', 'tie'), null);
  assert.equal(normalizeVotePayload({ voterId: 'short', slugA: 'br', slugB: 'co', choice: 'a_easier' }).ok, false);
  const okVote = normalizeVotePayload({ voterId: 'v-123456789', slugA: 'us', slugB: 'br', choice: 'b_easier', source: 'arcade' });
  assert.equal(okVote.ok, true);
  assert.equal(okVote.slug_a, 'br');
  assert.equal(okVote.outcome, 'a_easier');

  const rows = [
    { slug_a: 'br', slug_b: 'co', a_easier: 8, b_easier: 0, ties: 0, total: 8 },
    { slug_a: 'br', slug_b: 'tr-3digit', a_easier: 6, b_easier: 1, ties: 1, total: 8 },
    { slug_a: 'ar-3digit', slug_b: 'co', a_easier: 5, b_easier: 1, ties: 0, total: 6 },
    { slug_a: 'co', slug_b: 'tr-3digit', a_easier: 1, b_easier: 4, ties: 1, total: 6 },
  ];
  const standings = computePollStandings(rows);
  const bySlug = new Map(standings.map((s) => [s.slug, s]));
  assert.ok(bySlug.get('br').btScore > bySlug.get('tr-3digit').btScore, 'br should beat tr-3digit');
  assert.ok(bySlug.get('tr-3digit').btScore > bySlug.get('co').btScore, 'tr-3digit should beat co');
  assert.ok(bySlug.get('ar-3digit').btScore > bySlug.get('co').btScore, 'ar-3digit should beat co');
  const countriesData = JSON.parse(fs.readFileSync(path.join(root, 'data/countries.json'), 'utf8'));
  for (const c of countriesData) {
    assert.ok(VALID_SLUGS.has(c.slug), `Country slug "${c.slug}" from data/countries.json is missing from VALID_SLUGS`);
  }
  const newSlugVote = normalizeVotePayload({ voterId: 'v-123456789', slugA: 'in', slugB: 'bw', choice: 'a_easier', source: 'improve' });
  assert.equal(newSlugVote.ok, true, 'Newly added country slugs (in vs bw) must be accepted by /api/poll');

  // Verify curated 300-vote Bradley-Terry prior matches DEFAULT_COUNTRY_ORDER at 0 votes and bends under consensus
  assert.equal(DEFAULT_COUNTRY_ORDER.length, 83, 'DEFAULT_COUNTRY_ORDER must cover 83 countries');
  assert.equal(
    DEFAULT_COUNTRY_TIERS.t1.length + DEFAULT_COUNTRY_TIERS.t2.length + DEFAULT_COUNTRY_TIERS.t3.length,
    83,
    'DEFAULT_COUNTRY_TIERS must partition all 83 countries'
  );
  assert.equal(PRIOR_VIRTUAL_VOTES, 300, 'Expected 300 virtual prior votes');
  const priorOnly = computePollStandings([]);
  assert.deepEqual(
    priorOnly.map((s) => s.slug),
    DEFAULT_COUNTRY_ORDER,
    'Zero live votes must reproduce DEFAULT_COUNTRY_ORDER exactly'
  );
  const oneUpset = computePollStandings([{ slug_a: 'br', slug_b: 'nz', a_easier: 0, b_easier: 1, ties: 0 }]);
  assert.ok(
    oneUpset.findIndex((s) => s.slug === 'br') < oneUpset.findIndex((s) => s.slug === 'nz'),
    'A single upset (nz > br) should not flip br below nz against the 300-vote prior'
  );
  const strongConsensus = computePollStandings([{ slug_a: 'br', slug_b: 'nz', a_easier: 0, b_easier: 15, ties: 0 }]);
  assert.ok(
    strongConsensus.findIndex((s) => s.slug === 'nz') < strongConsensus.findIndex((s) => s.slug === 'br'),
    'Strong consensus (nz beats br 15-0) must override the 300-vote prior'
  );

  // Verify live standings markup surfaces ties, prior rows, and highlights last-voted countries even in the middle
  const syntheticStandings = Array.from({ length: 18 }, (_, i) => ({
    slug: i === 9 ? 'br' : i === 10 ? 'co' : `c${i}`,
    wins: i === 17 ? 0 : 18 - i,
    losses: i === 17 ? 0 : i,
    ties: i === 9 || i === 10 ? 2 : 0,
    appearances: i === 17 ? 0 : 20,
    btScore: 90 - i * 3,
  }));
  const tieHtml = renderPollStandingsMarkup(
    { totalVotes: 42, uniqueVoters: 9, totalTies: 2, countries: syntheticStandings },
    countriesData,
    { slugA: 'br', slugB: 'co', choice: 'tie', deltas: new Map([['br', 1], ['co', -1]]) }
  );
  assert.ok(tieHtml.includes('42 live votes (2 ties)'), 'Standings header should show live votes and tie count');
  assert.ok(tieHtml.includes('300-vote prior'), 'Standings header should mention 300-vote prior');
  assert.ok(tieHtml.includes('9W–9L–2T'), 'Standings row should show W-L-T when ties > 0');
  assert.ok(tieHtml.includes('>prior · <strong>'), 'Zero-appearance prior rows should display prior');
  assert.ok(tieHtml.includes('is-just-voted'), 'Middle-ranked just-voted countries should be surfaced & highlighted');
  assert.ok(tieHtml.includes('≈ tie (+1)'), 'Tie badge should show ≈ tie with delta');
  assert.ok(tieHtml.includes('≈ tie (-1)'), 'Tie badge should show negative delta on tie');

  console.log(`✓ poll stats (${countriesData.length}/${VALID_SLUGS.size} slugs synced + 300-vote prior + Bradley-Terry: br=${bySlug.get('br').btScore} > tr=${bySlug.get('tr-3digit').btScore} > co=${bySlug.get('co').btScore})`);
}

async function testFeedbackValidation() {
  assert.equal(normalizeFeedbackPayload({ category: 'bad', message: 'hello world' }).ok, false);
  assert.equal(normalizeFeedbackPayload({ category: 'ev', message: 'hi' }).ok, false);
  assert.equal(normalizeFeedbackPayload({ category: 'ev', countrySlug: 'not-a-country', message: 'hello world' }).ok, false);
  const okFb = normalizeFeedbackPayload({
    category: 'boundary',
    countrySlug: 'mx-3digit',
    areaCode: '476',
    handle: 'GeoTester',
    message: 'San Francisco del Rincon looks great here.',
  });
  assert.equal(okFb.ok, true);
  assert.equal(okFb.country_slug, 'mx-3digit');
  assert.equal(okFb.area_code, '476');
  assert.equal(okFb.handle, 'GeoTester');
  console.log('✓ feedback validation');
}

async function testPlayStatsValidation() {
  assert.equal(normalizePlayPayload({ event: 'start', anonId: 'bad' }).ok, false);
  const startP = normalizePlayPayload({ event: 'start', anonId: 'player-12345678', rung: 2, questions: [{ r: 1 }] });
  assert.equal(startP.ok, true);
  assert.equal(startP.mode, 'areacodes');
  assert.equal(startP.questions_json, null);

  const geoStart = normalizePlayPayload({ event: 'start', mode: 'geography', anonId: 'player-12345678', rung: 2 });
  assert.equal(geoStart.ok, true);
  assert.equal(geoStart.mode, 'geography');

  const endP = normalizePlayPayload({
    event: 'end',
    anonId: 'player-12345678',
    status: 'BUSTED',
    rung: 11,
    cows: 32000,
    timeMs: 120000,
    lifelines: 2,
    questions: [
      { r: 1, k: 'calling:br', kind: 'calling-code', s: 'br', ok: 1, ms: 2100, ll: '', pick: 'A', ans: 'A' },
      { r: 12, k: 'prec:m:ch:052', kind: 'map-to-code', s: 'ch', ok: 1, ms: 18400, ll: '50,aud,fr', pick: 'C', ans: 'C', aud: 'BCAD', fr: 'B' },
    ],
  });
  assert.equal(endP.ok, true);
  const parsedQs = JSON.parse(endP.questions_json);
  assert.equal(parsedQs.length, 2);
  assert.equal(parsedQs[1].k, 'prec:m:ch:052');
  assert.equal(parsedQs[1].ll, '50,aud,fr');
  assert.equal(parsedQs[1].pick, 'C');
  assert.equal(parsedQs[1].ans, 'C');
  assert.equal(parsedQs[1].aud, 'BCAD');
  assert.equal(parsedQs[1].fr, 'B');

  // Server-side prize ceiling: cannot bank 1,000,000 at rung 7 or keep 1,000 when busted before Q5
  const clampedCash = normalizePlayPayload({
    event: 'end',
    mode: 'geography',
    anonId: 'player-12345678',
    status: 'CASHED OUT',
    rung: 7,
    cows: 1000000,
    timeMs: 95000,
  });
  assert.equal(clampedCash.cows, 4000);
  const clampedBust = normalizePlayPayload({
    event: 'end',
    mode: 'geography',
    anonId: 'player-12345678',
    status: 'BUSTED',
    rung: 4,
    cows: 1000,
    timeMs: 40000,
  });
  assert.equal(clampedBust.cows, 0);
  console.log('✓ play stats & question log validation');
}

async function testDeckStats() {
  assert.equal(normalizeDeckPlayPayload({ event: 'start', anonId: 'short', deckId: 'br:d1', slug: 'br' }).ok, false);
  assert.equal(normalizeDeckPlayPayload({ event: 'bogus', anonId: 'player-12345678', deckId: 'br:d1', slug: 'br' }).ok, false);
  assert.equal(normalizeDeckPlayPayload({ event: 'start', anonId: 'player-12345678', deckId: 'bad deck id!', slug: 'br' }).ok, false);

  const s1 = normalizeDeckPlayPayload({
    event: 'start',
    anonId: 'player-12345678',
    deckId: 'world:cc:eu',
    slug: 'world',
    direction: 'mixed',
    cards: 46,
    acc: 99,
    stars: 3,
  });
  assert.equal(s1.ok, true);
  assert.equal(s1.deck_id, 'world:cc:eu');
  assert.equal(s1.direction, 'mixed');
  assert.equal(s1.acc, 0);
  assert.equal(s1.stars, 0);

  const c1 = normalizeDeckPlayPayload({
    event: 'complete',
    anonId: 'player-12345678',
    deckId: 'ar-3digit:d3:3',
    slug: 'ar-3digit',
    direction: 'map-to-code',
    cards: 42,
    acc: 96,
    timeMs: 38400,
    stars: 2,
  });
  assert.equal(c1.ok, true);
  assert.equal(c1.acc, 96);
  assert.equal(c1.stars, 2);
  assert.equal(c1.time_ms, 38400);

  const custom = normalizeDeckPlayPayload({
    event: 'complete',
    anonId: 'player-12345678',
    deckId: 'custom:br',
    slug: 'br',
    cards: 999,
    acc: 150,
    stars: 9,
  });
  assert.equal(custom.ok, true);
  assert.equal(custom.cards, 500);
  assert.equal(custom.acc, 100);
  assert.equal(custom.stars, 3);
  console.log('✓ deck play stats validation');
}

async function testDeckSearch() {
  const { decks } = readJson('data/decks.json');

  const mex8 = searchDecks(decks, 'mex 8').map((d) => d.id);
  assert.deepEqual(mex8, [
    'mx-3digit:d2:8',
    'mx-3digit:d3:8',
    'mx-3digit:g:82',
    'mx-3digit:g:83',
    'mx-3digit:g:84',
    'mx-3digit:g:86',
    'mx-3digit:g:87',
    'mx-3digit:g:89',
  ]);

  for (const q of ['mex 83', 'mex 83x', 'mex 833']) {
    const res = searchDecks(decks, q);
    assert.ok(res.length >= 1, `Expected results for "${q}"`);
    assert.equal(res[0].id, 'mx-3digit:g:83', `Expected mx-3digit:g:83 as #1 for "${q}", got ${res[0].id}`);
  }

  const mexAll = searchDecks(decks, 'mex');
  const mexIds = new Set(mexAll.map((d) => d.id));
  assert.equal(mexAll.length, 81, `Expected all 81 Mexico decks without 60-item cap, got ${mexAll.length}`);
  assert.ok(mexIds.has('mx-3digit:g:84'));
  assert.ok(mexIds.has('mx-3digit:g:99'));
  assert.ok(mexIds.has('mx-3digit:blitz2d'));
  assert.ok(mexIds.has('mx-3digit:exam2d'));
  assert.ok(mexIds.has('mx-3digit:exam'));
  assert.ok(mexIds.has('mx-3digit:blitz4'));

  const mex3 = searchDecks(decks, 'mex 3');
  assert.ok(mex3.length <= 15 && mex3.length >= 9, `Expected <= 15 decks for "mex 3", got ${mex3.length}`);
  assert.equal(mex3.length, 11, `Expected exact 11 decks for "mex 3", got ${mex3.length}`);
  assert.ok(mex3.every((d) => d.slug === 'mx-3digit'));

  const mex4 = searchDecks(decks, 'mex 4');
  assert.ok(mex4.every((d) => d.slug === 'mx-3digit'));
  assert.ok(mex4.length <= 15, `Expected "mex 4" not to match all Ep 4 Mexico decks, got ${mex4.length}`);

  const mex5 = searchDecks(decks, 'mex 5');
  assert.ok(mex5.length <= 6, `Expected "mex 5" not to match +52 on all 81 decks, got ${mex5.length}`);

  const q82x = searchDecks(decks, '82x').map((d) => d.id);
  assert.ok(q82x.includes('mx-3digit:g:82'));
  assert.ok(q82x.includes('cn:g:082'));
  assert.ok(q82x.includes('it-3digit:g:082'));

  const cc52 = searchDecks(decks, '+52');
  assert.equal(cc52.length, 81, `Expected +52 to match all 81 Mexico decks, got ${cc52.length}`);
  assert.ok(cc52.every((d) => d.slug === 'mx-3digit'));

  const br62 = searchDecks(decks, 'br 62');
  assert.ok(br62.length >= 1);
  assert.equal(br62[0].id, 'br:g:6');

  const mexTampico = searchDecks(decks, 'mex tampico').map((d) => d.id);
  assert.ok(mexTampico.includes('mx-3digit:g:83'));

  const mex657 = searchDecks(decks, 'mex 657').map((d) => d.id);
  assert.ok(mex657.includes('mx-3digit:g:65'), 'Expected "mex 657" overlay lookup to find mx-3digit:g:65');

  const ukRes = searchDecks(decks, 'uk');
  assert.ok(ukRes.slice(0, 6).some((d) => d.slug === 'gb'), 'Expected uk to surface gb decks at top');

  const usaRes = searchDecks(decks, 'usa');
  assert.ok(usaRes.slice(0, 15).some((d) => d.slug === 'us'), 'Expected usa to surface us decks at top');

  const ep4Mex = searchDecks(decks, 'ep4 mex');
  assert.equal(ep4Mex.length, 63, `Expected 63 Ep 4 Mexico decks for "ep4 mex", got ${ep4Mex.length}`);
  assert.ok(ep4Mex.every((d) => d.slug === 'mx-3digit' && d.episode === 4));

  const usSingle = searchDecks(decks, 'us single').map((d) => d.id);
  assert.ok(usSingle.includes('us:t:single-states'), 'Expected "us single" to find us:t:single-states');
  const usPal = searchDecks(decks, 'us palindrome').map((d) => d.id);
  assert.ok(usPal.includes('us:t:palindromes-classic') && usPal.includes('us:t:palindromes'), 'Expected "us palindrome" to find both palindrome decks');
  const usRotary = searchDecks(decks, 'us rotary').map((d) => d.id);
  assert.ok(usRotary.includes('us:t:rotary'), 'Expected "us rotary" to find us:t:rotary');

  console.log('✓ smart deck search (multi-word, prefix/code, no 60-cap, aliases)');
}

async function testRouter() {
  const { decks } = readJson('data/decks.json');
  const sampleHash = formatRouteHash({ tab: 'learn', slug: 'us', deckId: 'us:t:single-states' });
  assert.equal(sampleHash, '#/learn/us/t/single-states');
  const parsedSample = parseRoute({ hash: sampleHash, search: '' });
  assert.equal(parsedSample.tab, 'learn');
  assert.equal(parsedSample.slug, 'us');
  assert.equal(parsedSample.deckId, 'us:t:single-states');

  const countryOnly = parseRoute({ hash: '#/learn/ru-3digit', search: '' });
  assert.equal(countryOnly.tab, 'learn');
  assert.equal(countryOnly.slug, 'ru-3digit');
  assert.equal(countryOnly.deckId, null);

  const geoMillRoute = parseRoute({ hash: '#/geo-millionaire', search: '' });
  assert.equal(geoMillRoute.tab, 'geo-millionaire');
  assert.equal(formatRouteHash({ tab: 'geo-millionaire' }), '#/geo-millionaire');
  assert.equal(parseRoute({ hash: '#/millionaire/geo', search: '' }).tab, 'geo-millionaire');

  for (const d of decks) {
    const hash = formatRouteHash({ tab: 'learn', slug: d.slug, deckId: d.id });
    const back = parseRoute({ hash, search: '' });
    assert.equal(back.tab, 'learn');
    assert.equal(back.deckId, d.id, `Round-trip failed for deck ${d.id} -> ${hash}`);
  }
  console.log(`✓ direct deck URLs: ${decks.length}/${decks.length} decks round-trip cleanly`);
}

async function testSrs() {
  const { decks } = readJson('data/decks.json');
  const now = 1_700_000_000_000;

  // 2-star slip on Box 4 (21d) schedules gentler >= 7d rather than snapping back to 1d
  const box4 = { box: 4, clears: 4, stars: 3, dueAt: now - 1000 };
  const srs2 = computeNextSrs(box4, { stars: 2, now });
  assert.equal(srs2.box, 4);
  assert.equal(srs2.dueAt, now + BOX_DAYS[3] * DAY_MS);

  // Snooze & Mute lifecycle
  const statsMap = {
    'kr:d1': { box: 2, clears: 2, stars: 3, dueAt: now - 5000 },
    'br:d1': { box: 1, clears: 1, stars: 3, dueAt: now + 5 * DAY_MS },
  };
  assert.deepEqual(
    getDueDecks(decks, statsMap, now).map((d) => d.id),
    ['kr:d1']
  );

  // Suggested Next should surface kr:g:03 (or other kr 2-digit group) right after clearing kr:d1
  const suggested = getSuggestedDecks(decks, statsMap, now, 8);
  assert.ok(suggested.length > 0, 'Expected non-empty suggestions');
  assert.ok(
    suggested.some((s) => s.deck.slug === 'kr' && s.deck.episode === 3 && s.kind === 'level-up'),
    `Expected South Korea 2-digit level-up in suggestions, got ${suggested.map((s) => s.deck.id).join(', ')}`
  );

  // Snoozing kr:d1 for 7d removes it from Due immediately
  statsMap['kr:d1'] = snoozeDeck(statsMap['kr:d1'], 7, now);
  assert.equal(getDueDecks(decks, statsMap, now).length, 0);

  // Muting hides from Due/Suggested and exposes via getMutedDecks; unmuting restores
  statsMap['kr:d1'] = muteDeck({ ...statsMap['kr:d1'], dueAt: now - 1000 }, now);
  assert.equal(getDueDecks(decks, statsMap, now).length, 0);
  assert.deepEqual(getMutedDecks(decks, statsMap).map((d) => d.id), ['kr:d1']);
  statsMap['kr:d1'] = unmuteDeck(statsMap['kr:d1']);
  assert.deepEqual(getDueDecks(decks, statsMap, now).map((d) => d.id), ['kr:d1']);

  console.log('✓ SRS & Review/Suggested queue (2★ schedule, snooze, mute/restore, level-up next)');
}

async function testDeckRatings() {
  const { decks } = readJson('data/decks.json');
  const voterId = 'v-test12345-abcdef99';

  const geoMillRoute = parseRoute({ hash: '#/geo-millionaire', search: '' });
  assert.equal(geoMillRoute.tab, 'geo-millionaire');
  assert.equal(formatRouteHash({ tab: 'geo-millionaire' }), '#/geo-millionaire');
  assert.equal(parseRoute({ hash: '#/millionaire/geo', search: '' }).tab, 'geo-millionaire');

  for (const d of decks) {
    const res = normalizeDeckRatingPayload({ deckId: d.id, voterId, rating: 5 });
    assert.equal(res.ok, true, `Expected deckId "${d.id}" to validate, got ${res.error}`);
    assert.equal(res.deckId, d.id);
    assert.equal(res.rating, 5);
  }

  for (const bad of [
    { deckId: 'us:t:south-locks', voterId, rating: 0 },
    { deckId: 'us:t:south-locks', voterId, rating: 6 },
    { deckId: 'us:t:south-locks', voterId, rating: 4.5 },
    { deckId: 'no-colon', voterId, rating: 4 },
    { deckId: 'us:t:south-locks', voterId: 'short', rating: 4 },
    null,
  ]) {
    assert.equal(normalizeDeckRatingPayload(bad).ok, false);
  }

  const agg = aggregateDeckRatings([
    { deck_id: 'us:t:south-locks', count: 3, avg: 4.6667 },
    { deck_id: 'empty:deck', count: 0, avg: 0 },
  ]);
  assert.deepEqual(agg, {
    'us:t:south-locks': { avg: 4.67, count: 3 },
  });

  console.log(`✓ deck ratings validation (${decks.length}/${decks.length} deck IDs + aggregation)`);
}

function testQuestionRatings() {
  const voterId = 'v-test12345-abcdef99';
  const okGeo = normalizeQuestionRatingPayload({
    mode: 'geography',
    questionKey: 'pin:br:manaus',
    kind: 'pin-hunt',
    slug: 'br',
    rung: 5,
    rating: 3,
    voterId,
    promptPreview: 'In Brazil, which pin marks the city of Manaus?',
  });
  assert.equal(okGeo.ok, true);
  assert.equal(okGeo.mode, 'geography');
  assert.equal(okGeo.rating, 3);
  assert.equal(okGeo.rung, 5);

  const okCode = normalizeQuestionRatingPayload({
    mode: 'areacodes',
    questionKey: 'prec:m:mx-3digit:664',
    kind: 'map-to-code',
    slug: 'mx-3digit',
    rung: 12,
    rating: 1,
    voterId,
    promptPreview: 'x'.repeat(240),
  });
  assert.equal(okCode.ok, true);
  assert.equal(okCode.promptPreview.length, 160);

  for (const bad of [
    { mode: 'bogus', questionKey: 'pin:br:manaus', kind: 'pin-hunt', rung: 1, rating: 2, voterId },
    { mode: 'geography', questionKey: 'pin:br:manaus', kind: 'pin-hunt', rung: 1, rating: 0, voterId },
    { mode: 'geography', questionKey: 'pin:br:manaus', kind: 'pin-hunt', rung: 1, rating: 4, voterId },
    { mode: 'geography', questionKey: 'pin:br:manaus', kind: 'pin-hunt', rung: 16, rating: 2, voterId },
    { mode: 'geography', questionKey: 'bad key!', kind: 'pin-hunt', rung: 1, rating: 2, voterId },
    { mode: 'geography', questionKey: 'pin:br:manaus', kind: 'pin-hunt', rung: 1, rating: 2, voterId: 'short' },
    null,
  ]) {
    assert.equal(normalizeQuestionRatingPayload(bad).ok, false);
  }
  console.log('✓ question ratings validation (1-3★ payload + bounds + prompt cap)');
}

async function testPhase3ARegressions() {
  const geoSrc = fs.readFileSync(path.join(root, 'src/geo-millionaire.js'), 'utf8');
  assert.ok(
    !/from\s+['"]\.\/millionaire\.js['"]/.test(geoSrc),
    'src/geo-millionaire.js must not import from ./millionaire.js'
  );
  assert.ok(
    !/from\s+['"]\.\/millionaire-tables\.js['"]/.test(geoSrc),
    'src/geo-millionaire.js must not import from ./millionaire-tables.js'
  );

  const res = jsonResponse({ ok: true, n: 42 }, 201, { 'Cache-Control': 'no-store' });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('Content-Type'), 'application/json; charset=utf-8');
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await res.json(), { ok: true, n: 42 });

  const h1 = await sha256Short('hello');
  const h2 = await sha256Short('hello');
  assert.equal(h1, h2);
  assert.match(h1, /^[0-9a-f]{16}$/);

  const reqWithIp = new Request('https://example.test/api/poll', {
    headers: { 'CF-Connecting-IP': '203.0.113.10' },
  });
  const ipHashA = await getClientIpHash(reqWithIp, 'areacodesgg-poll-v1');
  const ipHashB = await sha256Short('ip:203.0.113.10:areacodesgg-poll-v1');
  assert.equal(ipHashA, ipHashB);

  const okBody = await readJsonBody(
    new Request('https://example.test/api/poll', {
      method: 'POST',
      body: JSON.stringify({ test: 1 }),
    })
  );
  assert.deepEqual(okBody, { ok: true, body: { test: 1 } });

  const badBody = await readJsonBody(
    new Request('https://example.test/api/poll', {
      method: 'POST',
      body: '{invalid',
    })
  );
  assert.deepEqual(badBody, { ok: false, body: null });

  console.log('✓ Phase 3A regressions (geo-millionaire decoupled + lib/api-utils)');
}

function tokenizeJsCode(src) {
  const out = [];
  let i = 0;
  const n = src.length;
  const tplStack = [];
  let lastSig = '';
  const regexPrevKeywords = new Set(['return', 'typeof', 'case', 'in', 'of', 'new', 'throw', 'void', 'delete', 'else', 'do', 'yield', 'await']);
  while (i < n) {
    const c = src[i];
    const nxt = src[i + 1];
    if (c === '/' && nxt === '/') {
      while (i < n && src[i] !== '\n') i++;
      out.push(' ');
    } else if (c === '/' && nxt === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      out.push(' ');
    } else if (
      c === '/' &&
      (!lastSig ||
        '(=,;:!?&|[+*-~^%{}\n'.includes(lastSig) ||
        regexPrevKeywords.has(lastSig))
    ) {
      i++;
      let inClass = false;
      while (i < n && src[i] !== '\n') {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === '[') inClass = true;
        else if (src[i] === ']') inClass = false;
        else if (src[i] === '/' && !inClass) {
          i++;
          while (i < n && /[a-z]/i.test(src[i])) i++;
          break;
        }
        i++;
      }
      out.push('""');
      lastSig = '"';
    } else if (c === '"' || c === "'") {
      const q = c;
      i++;
      while (i < n && src[i] !== q) {
        if (src[i] === '\\') i++;
        i++;
      }
      i++;
      out.push('""');
      lastSig = '"';
    } else if (c === '`') {
      i++;
      out.push('""');
      lastSig = '"';
      while (i < n) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === '`') {
          i++;
          break;
        }
        if (src[i] === '$' && src[i + 1] === '{') {
          i += 2;
          out.push(' ( ');
          tplStack.push(0);
          lastSig = '(';
          break;
        }
        i++;
      }
    } else if (c === '{' && tplStack.length) {
      tplStack[tplStack.length - 1]++;
      out.push(c);
      lastSig = '{';
      i++;
    } else if (c === '}' && tplStack.length) {
      if (tplStack[tplStack.length - 1] === 0) {
        tplStack.pop();
        out.push(' ) ');
        lastSig = ')';
        i++;
        while (i < n) {
          if (src[i] === '\\') {
            i += 2;
            continue;
          }
          if (src[i] === '`') {
            i++;
            break;
          }
          if (src[i] === '$' && src[i + 1] === '{') {
            i += 2;
            out.push(' ( ');
            tplStack.push(0);
            lastSig = '(';
            break;
          }
          i++;
        }
      } else {
        tplStack[tplStack.length - 1]--;
        out.push(c);
        lastSig = '}';
        i++;
      }
    } else {
      if (/[a-zA-Z_$]/.test(c)) {
        let j = i + 1;
        while (j < n && /[a-zA-Z0-9_$]/.test(src[j])) j++;
        const word = src.slice(i, j);
        out.push(word);
        lastSig = word;
        i = j;
      } else if (!/\s/.test(c)) {
        out.push(c);
        lastSig = c;
        i++;
      } else {
        out.push(c);
        i++;
      }
    }
  }
  return out.join('');
}

function testUiModuleIntegrity() {
  const importCheckFiles = [
    'app.js',
    'src/app-helpers.js',
    'src/shared-map.js',
    'src/atlas-ui.js',
    'src/train-ui.js',
    'src/deck-browser-ui.js',
    'src/quiz-session-ui.js',
    'src/millionaire-ui.js',
    'src/millionaire-shared.js',
    'src/millionaire-tables.js',
    'src/millionaire.js',
    'src/geo-millionaire.js',
    'src/pattern-overlay.js',
    'src/progress-modals-ui.js',
    'src/poll.js',
    'src/map-helpers.js',
  ];

  let checkedImports = 0;
  for (const rel of importCheckFiles) {
    const abs = path.join(root, rel);
    const src = fs.readFileSync(abs, 'utf8');
    for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g)) {
      const names = m[1]
        .split(',')
        .map((s) => s.trim().split(/\s+as\s+/)[0].trim())
        .filter(Boolean);
      const targetRel = m[2].split('?')[0];
      const targetAbs = path.resolve(path.dirname(abs), targetRel);
      assert.ok(fs.existsSync(targetAbs), `${rel} imports missing file ${targetRel}`);
      const tsrc = fs.readFileSync(targetAbs, 'utf8');
      for (const nm of names) {
        const directRe = new RegExp(`export\\s+(?:async\\s+)?(?:function|const|let|var|class)\\s+${nm}\\b`);
        const listRe = new RegExp(`export\\s*\\{[^}]*\\b${nm}\\b[^}]*\\}`);
        assert.ok(
          directRe.test(tsrc) || listRe.test(tsrc),
          `${rel} imports "${nm}" from ${targetRel}, but it is not exported`
        );
        checkedImports += 1;
      }
    }
  }

  const appSrc = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(appSrc, /\bplaceIndex:\s*null\b/, 'app.js must initialize placeIndex to null for lazy loading');

  const elsMatch = appSrc.match(/const els = \{([\s\S]*?)\n\};/);
  assert.ok(elsMatch, 'Could not find els map in app.js');
  const seenEls = new Set();
  for (const m of elsMatch[1].matchAll(/^\s*([a-zA-Z0-9_$]+)\s*:/gm)) {
    const k = m[1];
    assert.ok(!seenEls.has(k), `Duplicate key "${k}" in app.js els object`);
    seenEls.add(k);
  }

  const factories = [
    { name: 'createSharedMapController', file: 'src/shared-map.js', host: 'app.js' },
    { name: 'createProgressModalsUI', file: 'src/progress-modals-ui.js', host: 'app.js' },
    { name: 'createMillionaireUI', file: 'src/millionaire-ui.js', host: 'app.js' },
    { name: 'createPatternOverlay', file: 'src/pattern-overlay.js', host: 'app.js' },
    { name: 'createTrainUI', file: 'src/train-ui.js', host: 'app.js' },
    { name: 'createAtlasUI', file: 'src/atlas-ui.js', host: 'app.js' },
    { name: 'createDeckBrowserUI', file: 'src/deck-browser-ui.js', host: 'src/train-ui.js' },
    { name: 'createQuizSessionUI', file: 'src/quiz-session-ui.js', host: 'src/train-ui.js' },
  ];
  const extractObjectKeys = (src, startIdx) => {
    let depth = 0;
    let bodyStart = -1;
    let bodyEnd = -1;
    for (let i = startIdx; i < src.length; i++) {
      const ch = src[i];
      if (ch === '{') {
        if (depth === 0) bodyStart = i + 1;
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          bodyEnd = i;
          break;
        }
      }
    }
    if (bodyStart < 0 || bodyEnd < 0) return null;
    const body = src.slice(bodyStart, bodyEnd);
    const keys = new Set();
    let d = 0;
    for (const line of body.split('\n')) {
      if (d === 0) {
        const km = line.match(/^\s*([a-zA-Z0-9_$]+)\s*[,:]/);
        if (km) keys.add(km[1]);
      }
      for (const ch of line) {
        if (ch === '{') d += 1;
        else if (ch === '}') d -= 1;
      }
    }
    return keys;
  };
  let checkedDeps = 0;
  for (const { name, file, host } of factories) {
    const hostSrc = host === 'app.js' ? appSrc : fs.readFileSync(path.join(root, host), 'utf8');
    const callIdx = hostSrc.indexOf(`${name}({`);
    assert.ok(callIdx >= 0, `Could not find ${name}(...) wiring in ${host}`);
    const depsIdx = hostSrc.indexOf('deps:', callIdx);
    assert.ok(depsIdx >= 0, `Could not find deps block for ${name} in ${host}`);
    const passed = extractObjectKeys(hostSrc, hostSrc.indexOf('{', depsIdx));
    assert.ok(passed, `Could not parse deps block for ${name} in ${host}`);
    const modSrc = fs.readFileSync(path.join(root, file), 'utf8');
    const used = new Set([...modSrc.matchAll(/\bdeps\.([a-zA-Z0-9_$]+)/g)].map((x) => x[1]));
    for (const dm of modSrc.matchAll(/const\s*\{([^}]+)\}\s*=\s*deps\b/g)) {
      for (const s of dm[1].split(',')) {
        const k = s.trim().split(/[:=]/)[0].trim();
        if (k) used.add(k);
      }
    }
    const missing = [...used].filter((k) => !passed.has(k));
    const unused = [...passed].filter((k) => !used.has(k));
    assert.deepEqual(missing, [], `${name} missing deps: ${missing.join(', ')}`);
    assert.deepEqual(unused, [], `${name} unused deps: ${unused.join(', ')}`);
    checkedDeps += passed.size;
  }

  const globals = new Set([
    'Array', 'Object', 'String', 'Number', 'Boolean', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Promise', 'Date', 'Math', 'JSON', 'RegExp', 'Error', 'TypeError', 'URL', 'URLSearchParams', 'Intl', 'Symbol', 'BigInt', 'Proxy', 'Reflect',
    'Infinity', 'NaN', 'undefined', 'null', 'true', 'false', 'isNaN', 'isFinite', 'parseInt', 'parseFloat', 'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI',
    'window', 'document', 'navigator', 'location', 'history', 'localStorage', 'sessionStorage', 'console', 'crypto', 'performance', 'fetch', 'Request', 'Response', 'Headers', 'AbortController', 'Blob', 'File', 'Image', 'FormData', 'Event', 'CustomEvent', 'MouseEvent', 'KeyboardEvent', 'ResizeObserver', 'IntersectionObserver', 'MutationObserver', 'DOMParser', 'XMLSerializer', 'TextEncoder', 'TextDecoder', 'Uint8Array',
    'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'queueMicrotask', 'atob', 'btoa', 'alert', 'confirm', 'prompt', 'getComputedStyle', 'matchMedia', 'scrollTo', 'HTMLCanvasElement', 'HTMLElement', 'Node',
    'if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'typeof', 'new', 'await', 'async', 'import', 'export', 'from', 'as', 'super', 'this', 'class', 'try', 'throw', 'delete', 'void', 'in', 'of', 'else', 'case', 'default', 'break', 'continue', 'const', 'let', 'var', 'finally', 'do', 'instanceof', 'yield', 'debugger',
  ]);
  const callCheckFiles = ['app.js', ...factories.map((f) => f.file)];
  for (const rel of callCheckFiles) {
    const raw = fs.readFileSync(path.join(root, rel), 'utf8');
    const code = tokenizeJsCode(raw);
    const declared = new Set(globals);
    for (const m of raw.matchAll(/import\s+(?:\{([^}]+)\}|([a-zA-Z0-9_$]+))/g)) {
      if (m[1]) {
        for (const part of m[1].split(',')) {
          const cleaned = part.trim();
          if (!cleaned) continue;
          const asMatch = cleaned.match(/\bas\s+([a-zA-Z0-9_$]+)/);
          declared.add(asMatch ? asMatch[1] : cleaned);
        }
      }
      if (m[2]) declared.add(m[2]);
    }
    for (const m of code.matchAll(/\bfunction\s+([a-zA-Z0-9_$]+)\s*\(/g)) declared.add(m[1]);
    for (const m of code.matchAll(/\b(?:const|let|var)\s+([a-zA-Z0-9_$]+)\b/g)) declared.add(m[1]);
    for (const m of code.matchAll(/\b(?:const|let|var)\s*\{([^}]+)\}/g)) {
      for (const part of m[1].split(',')) {
        const p = part.trim().replace(/=[\s\S]*$/, '').trim();
        if (!p) continue;
        const col = p.split(':');
        const ident = (col[1] || col[0]).trim();
        if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(ident)) declared.add(ident);
      }
    }
    for (const m of code.matchAll(/\b(?:const|let|var)\s*\[([^\]]+)\]/g)) {
      for (const part of m[1].split(',')) {
        const p = part.trim().replace(/^\.\.\./, '').replace(/=[\s\S]*$/, '').trim();
        if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(p)) declared.add(p);
      }
    }
    for (const m of code.matchAll(/(?:function\s*[a-zA-Z0-9_$]*\s*|=>\s*|\b)\(([^()]{0,400})\)\s*(?:=>|\{)/g)) {
      for (const tok of m[1].matchAll(/\b([a-zA-Z_$][a-zA-Z0-9_$]*)\b/g)) declared.add(tok[1]);
    }
    for (const m of code.matchAll(/\b([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=>/g)) declared.add(m[1]);
    for (const m of code.matchAll(/\bcatch\s*\(\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\)/g)) declared.add(m[1]);

    const badCalls = [...new Set([...code.matchAll(/(?<![.\w$])([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(/g)].map((m) => m[1]).filter((nm) => !declared.has(nm)))];
    assert.deepEqual(badCalls, [], `${rel} has unbound function calls: ${badCalls.join(', ')}`);
  }

  const singleCanvasFiles = [
    'app.js',
    ...fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.js')).map((f) => `src/${f}`),
  ];
  for (const rel of singleCanvasFiles) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(
      !/\b(studyMap|quizMap)\b/.test(content),
      `${rel} must use shared state.map instead of studyMap/quizMap`
    );
  }

  // Verify index.html importmap cache-busts every src/*.js and lib/*.js module with app.js's ?v=... token
  const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const appVerMatch = indexHtml.match(/<script\s+type="module"\s+src="app\.js\?v=([^"]+)"/);
  assert.ok(appVerMatch, 'index.html must load app.js?v=<ver> as a module');
  const appVer = appVerMatch[1];
  const importMapMatch = indexHtml.match(/<script\s+type="importmap">\s*([\s\S]*?)\s*<\/script>/);
  assert.ok(importMapMatch, 'index.html must include a <script type="importmap"> block');
  assert.ok(
    importMapMatch.index < appVerMatch.index,
    '<script type="importmap"> must appear before <script type="module" src="app.js?v=...">'
  );
  const importMap = JSON.parse(importMapMatch[1]);
  const mappedImports = importMap?.imports || {};
  const requiredModules = [
    ...fs.readdirSync(path.join(root, 'lib')).filter((f) => f.endsWith('.js')).map((f) => `./lib/${f}`),
    ...fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.js')).map((f) => `./src/${f}`),
  ];
  for (const modPath of requiredModules) {
    assert.equal(
      mappedImports[modPath],
      `${modPath}?v=${appVer}`,
      `index.html importmap must map ${modPath} -> ${modPath}?v=${appVer} (got ${mappedImports[modPath]})`
    );
  }

  console.log(`✓ UI module integrity (${checkedImports} imports, ${checkedDeps} deps, ${seenEls.size} unique els, ${requiredModules.length} importmap entries @ v=${appVer}, 0 unbound calls)`);
}

function testAppHelpers() {
  assert.equal(escapeHtml('<a "x">&'), '&lt;a &quot;x&quot;&gt;&amp;');
  assert.equal(formatDurationMs(4200), '4.2s');
  assert.equal(formatDurationMs(65400), '1:05.4');

  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const validProg = { xp: 10, countries: {}, decks: { 'us:d1': { cleared: true } }, speedruns: {} };
  saveProgress(validProg, mockStorage);
  saveProgress(undefined, mockStorage);
  saveProgress(null, mockStorage);
  assert.deepEqual(loadProgress(mockStorage), validProg);

  assert.deepEqual(
    getDefaultPreset({ availablePrefixLens: [1, 2], featureCount: 40 }),
    { prefixLen: 1, level: 'zones' }
  );
  assert.deepEqual(
    getDefaultPreset({ noZoneView: true, defaultPrefixLen: 2, featureCount: 10 }),
    { prefixLen: 2, level: 'detailed' }
  );

  const helpers = createStateHelpers({
    basemap: 'none',
    theme: 'dark',
    quiz: { groupNames: { '1': 'North' }, features: [] },
    scopePrefix: null,
    activePrefix: '1',
  });
  assert.equal(helpers.getCurrentStyleKey(), 'none:dark');
  assert.equal(helpers.getGroupName('1'), 'North');
  assert.deepEqual(helpers.getExploreRoutePath(), ['1']);

  console.log('✓ app-helpers unit tests (escaping, duration, safe saveProgress, presets, state helpers)');
}

async function main() {
  const countries = readJson('data/countries.json');
  await testDecks(countries);
  await testDeckSearch();
  await testRouter();
  await testSrs();
  await testDeckRatings();
  testQuestionRatings();
  await testPhase3ARegressions();
  testUiModuleIntegrity();
  testAppHelpers();
  const placeIndex = await testPlaceNamesAndValue(countries);
  await testValueModel(countries);
  await testPollStats();
  await testFeedbackValidation();
  await testPlayStatsValidation();
  await testDeckStats();
  await testMillionaire(countries, placeIndex);
  testGeoMillionaire();
  console.log('\nALL TESTS PASSED');
}

main().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
