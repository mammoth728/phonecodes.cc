#!/usr/bin/env node
/**
 * Wave-2 batch discovery and import of remaining GeoGuessr phone-code countries
 * (excluding USA & Canada) from geo.emily.bz and helloquiz.app.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  choosePrefixOptions,
  computeBbox,
  findLabelPoint,
  importQuiz,
  needsAntimeridianShift,
  normalizeMultiPolygon,
  round4,
  roundCoords,
} from './import-emily.mjs';
import { getSharedLeadingPrefix, getTypicalCodeLen } from '../lib/map-core.js';

const HEADERS = {
  'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
  accept: 'application/json, text/html, */*',
};

const TARGETS = [
  {
    slug: 'id',
    country: 'Indonesia',
    aliases: ['indonesia', 'indonesian'],
    searchQueries: ['indonesia phone', 'indonesia area code'],
    emilyPaths: ['indonesia/phone-codes'],
    flag: '🇮🇩',
    callingCode: '+62',
    evTier: 2,
    svRating: 'Medium',
    ignoreNote: '08xx (mobile), 0800/140xx (toll-free/service) — landlines are 02x–09x',
    expectedBounds: [94, -12, 142, 7],
    starterRank: 99,
  },
  {
    slug: 'th',
    country: 'Thailand',
    aliases: ['thailand', 'thai'],
    searchQueries: ['thailand phone', 'thailand area code'],
    emilyPaths: ['thailand/phone-codes'],
    flag: '🇹🇭',
    callingCode: '+66',
    evTier: 2,
    svRating: 'Medium–High',
    ignoreNote: '06x, 08x, 09x (mobile), 1xxx — landlines are 02 (BKK), 03x, 04x, 05x, 07x',
    expectedBounds: [97, 5, 106, 21],
    starterRank: 99,
  },
  {
    slug: 'my',
    country: 'Malaysia',
    aliases: ['malaysia', 'malaysian'],
    searchQueries: ['malaysia phone', 'malaysia area code'],
    emilyPaths: ['malaysia/phone-codes'],
    flag: '🇲🇾',
    callingCode: '+60',
    evTier: 2,
    svRating: 'Medium',
    ignoreNote: '01x (mobile), 1300/1800 (service) — landlines are 03–09 (Borneo is 08x)',
    expectedBounds: [99, 0.5, 120, 8],
    starterRank: 99,
  },
  {
    slug: 'co',
    country: 'Colombia',
    aliases: ['colombia', 'colombian'],
    searchQueries: ['colombia phone', 'colombia area code'],
    emilyPaths: ['colombia/phone-codes'],
    flag: '🇨🇴',
    callingCode: '+57',
    evTier: 2,
    svRating: 'Medium–High',
    ignoreNote: '3xx (mobile), 018000 (toll-free) — landlines use 60x (or legacy 1, 2, 4–8)',
    expectedBounds: [-82, -5, -66, 14],
    starterRank: 99,
  },
  {
    slug: 'pe',
    country: 'Peru',
    aliases: ['peru', 'peruvian'],
    searchQueries: ['peru phone', 'peru area code'],
    emilyPaths: ['peru/phone-codes'],
    flag: '🇵🇪',
    callingCode: '+51',
    evTier: 2,
    svRating: 'Medium',
    ignoreNote: '9xx (mobile), 0800 (toll-free) — landlines are 01 (Lima), 04x–08x',
    expectedBounds: [-82, -19, -68, 1],
    starterRank: 99,
  },
  {
    slug: 'ph',
    country: 'Philippines',
    aliases: ['philippines', 'philippine'],
    searchQueries: ['philippines phone', 'philippines area code'],
    emilyPaths: ['philippines/phone-codes'],
    flag: '🇵🇭',
    callingCode: '+63',
    evTier: 3,
    svRating: 'Low–Medium',
    ignoreNote: '09xx (mobile — dominates Street View), 1800 (toll-free) — landlines are 02–08x',
    expectedBounds: [116, 4, 127, 22],
    starterRank: 99,
  },
  {
    slug: 'in',
    country: 'India',
    aliases: ['india', 'indian'],
    searchQueries: ['india phone', 'india std code', 'india area code'],
    emilyPaths: ['india/phone-codes'],
    flag: '🇮🇳',
    callingCode: '+91',
    evTier: 3,
    svRating: 'Low–Medium',
    ignoreNote: '6/7/8/9 (10-digit mobile — very common), 1800 (toll-free) — STD landlines start with 0',
    expectedBounds: [67, 6, 98, 38],
    starterRank: 99,
  },
  {
    slug: 'ec',
    country: 'Ecuador',
    aliases: ['ecuador', 'ecuadorian'],
    searchQueries: ['ecuador phone', 'ecuador area code'],
    emilyPaths: ['ecuador/phone-codes'],
    flag: '🇪🇨',
    callingCode: '+593',
    evTier: 3,
    svRating: 'Low–Medium',
    ignoreNote: '09x (mobile), 1800 (toll-free) — landlines are 02–07',
    expectedBounds: [-93, -6, -74, 2.5],
    starterRank: 99,
  },
  {
    slug: 'nl',
    country: 'Netherlands',
    aliases: ['netherlands', 'dutch', 'holland'],
    searchQueries: ['netherlands phone', 'netherlands area code'],
    emilyPaths: ['netherlands/phone-codes'],
    flag: '🇳🇱',
    callingCode: '+31',
    evTier: 2,
    svRating: 'High',
    ignoreNote: '06 (mobile), 0800/0900/088 (toll-free/corporate) — regional landlines are 01x–05x, 07x',
    expectedBounds: [3, 50.4, 7.6, 54],
    starterRank: 99,
  },
  {
    slug: 'ch',
    country: 'Switzerland',
    aliases: ['switzerland', 'swiss'],
    searchQueries: ['switzerland phone', 'switzerland area code'],
    emilyPaths: ['switzerland/phone-codes'],
    flag: '🇨🇭',
    callingCode: '+41',
    evTier: 2,
    svRating: 'High',
    ignoreNote: '076–079 (mobile — watch 071 St. Gallen!), 0800/084x/058 (non-geo)',
    expectedBounds: [5.5, 45.5, 10.8, 48],
    starterRank: 99,
  },
  {
    slug: 'si',
    country: 'Slovenia',
    aliases: ['slovenia', 'slovenian'],
    searchQueries: ['slovenia phone', 'slovenia area code'],
    emilyPaths: ['slovenia/phone-codes'],
    flag: '🇸🇮',
    callingCode: '+386',
    evTier: 2,
    svRating: 'High',
    ignoreNote: '030/031/040/041/051/06x/070 (mobile), 080 (toll-free) — landlines are 01–05, 07',
    expectedBounds: [13, 45, 17, 47.2],
    starterRank: 99,
  },
  {
    slug: 'il',
    country: 'Israel',
    aliases: ['israel', 'israeli'],
    searchQueries: ['israel phone', 'israel area code'],
    emilyPaths: ['israel/phone-codes'],
    flag: '🇮🇱',
    callingCode: '+972',
    evTier: 2,
    svRating: 'High',
    ignoreNote: '05x (mobile), 07x (VoIP), 1800/1700 (toll-free) — landlines are 02/03/04/08/09',
    expectedBounds: [34, 29, 36.2, 33.6],
    starterRank: 99,
  },
  {
    slug: 'no',
    country: 'Norway',
    aliases: ['norway', 'norwegian'],
    searchQueries: ['norway phone', 'norway area code'],
    emilyPaths: ['norway/phone-codes'],
    flag: '🇳🇴',
    callingCode: '+47',
    evTier: 3,
    svRating: 'Low',
    ignoreNote: '4x, 9x (mobile — dominates Street View), 800/815 — landlines start with 2, 3, 5, 6, 7',
    expectedBounds: [4, 57.5, 32, 81.5],
    starterRank: 99,
  },
  {
    slug: 'lk',
    country: 'Sri Lanka',
    aliases: ['sri lanka'],
    searchQueries: ['sri lanka phone', 'sri lanka area code'],
    emilyPaths: ['sri-lanka/phone-codes'],
    flag: '🇱🇰',
    callingCode: '+94',
    evTier: 2,
    svRating: 'Medium–High',
    ignoreNote: '07x (mobile) — geographic landlines are 011, 02x–09x',
    expectedBounds: [79, 5.5, 82.5, 10.5],
    starterRank: 99,
  },
  {
    slug: 'bo',
    country: 'Bolivia',
    aliases: ['bolivia', 'bolivian'],
    searchQueries: ['bolivia phone', 'bolivia area code'],
    emilyPaths: ['bolivia/phone-codes'],
    flag: '🇧🇴',
    callingCode: '+591',
    evTier: 3,
    svRating: 'Low–Medium',
    ignoreNote: '6x, 7x (mobile) — landlines are 2 (West), 3 (East), 4 (Center/South)',
    expectedBounds: [-70.5, -23.5, -56.5, -9],
    starterRank: 99,
  },
  {
    slug: 'ba',
    country: 'Bosnia & Herzegovina',
    aliases: ['bosnia', 'herzegovina'],
    searchQueries: ['bosnia phone', 'bosnia area code'],
    emilyPaths: ['bosnia/phone-codes', 'bosnia-and-herzegovina/phone-codes'],
    flag: '🇧🇦',
    callingCode: '+387',
    evTier: 2,
    svRating: 'Medium–High',
    ignoreNote: '06x (mobile), 0800 — landlines are 03x (Federation), 049 (Brčko), 05x (Rep. Srpska)',
    expectedBounds: [15.4, 42.3, 19.9, 45.5],
    starterRank: 99,
  },
  {
    slug: 'uy',
    country: 'Uruguay',
    aliases: ['uruguay', 'uruguayan'],
    searchQueries: ['uruguay phone', 'uruguay area code'],
    emilyPaths: ['uruguay/phone-codes'],
    flag: '🇺🇾',
    callingCode: '+598',
    evTier: 3,
    svRating: 'Low',
    ignoreNote: '09x (mobile), 0800 — landlines are 2 (Montevideo) and 4xxx',
    expectedBounds: [-59, -35.5, -52.8, -29.8],
    starterRank: 99,
  },
  {
    slug: 'lt',
    country: 'Lithuania',
    aliases: ['lithuania', 'lithuanian'],
    searchQueries: ['lithuania phone', 'lithuania area code'],
    emilyPaths: ['lithuania/phone-codes'],
    flag: '🇱🇹',
    callingCode: '+370',
    evTier: 3,
    svRating: 'Low',
    ignoreNote: '6xx (mobile), 700/800 — landlines are 5 (Vilnius), 3x, 4x',
    expectedBounds: [20.5, 53.6, 27.2, 56.8],
    starterRank: 99,
  },
  {
    slug: 'cy',
    country: 'Cyprus',
    aliases: ['cyprus', 'cypriot'],
    searchQueries: ['cyprus phone', 'cyprus area code'],
    emilyPaths: ['cyprus/phone-codes'],
    flag: '🇨🇾',
    callingCode: '+357',
    evTier: 2,
    svRating: 'High',
    ignoreNote: '9x (mobile), 7000/800 (non-geo/toll-free) — districts are 22 (Nicosia), 23 (Famagusta), 24 (Larnaca), 25 (Limassol), 26 (Paphos)',
    expectedBounds: [32.0, 34.4, 34.8, 35.8],
    starterRank: 99,
  },
];

async function safeFetchText(url) {
  try {
    const res = await fetch(url, { headers: HEADERS, redirect: 'follow' });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } catch (err) {
    return { ok: false, status: 0, text: '', error: err.message };
  }
}

async function safeFetchJson(url) {
  try {
    const res = await fetch(url, { headers: HEADERS, redirect: 'follow' });
    if (!res.ok) return { ok: false, status: res.status, data: null };
    const data = await res.json();
    return { ok: true, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, data: null, error: err.message };
  }
}

function isBadTitle(title) {
  const t = String(title || '').toLowerCase();
  if (/(postal|post ?code|zip|license|plate|highway|motorway|road|route|flag|capital|municipality|province|region)/i.test(t) && !/(phone|area ?code|prefix|std|dial)/i.test(t)) {
    return true;
  }
  if (/(postal|post ?code|zip|license|plate)/i.test(t)) return true;
  if (/\((north|south|east|west|middle|central|only|part|1|2)\)/i.test(t)) return true;
  if (/\|\s*\d/.test(t) || /\d\s*-\s*\d{2}\)/.test(t)) return true;
  return false;
}

function matchesTarget(title, target) {
  const t = String(title || '').toLowerCase();
  if (isBadTitle(t)) return false;
  const hasCountry = target.aliases.some((a) => {
    const escaped = a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(t);
  });
  const hasPhone = /(phone|area ?code|std ?code|prefix|dial|telecom|calling)/i.test(t);
  return hasCountry && hasPhone;
}

function cleanCodeText(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/\s*\n+\s*/g, '/')
    .replace(/â€‘|\u2011|\u2013|\u2014/g, '-');
}

function extractCodeDigits(code) {
  const m = code.match(/^\((\d+)\)\s*(\d+)/);
  if (m) return m[1] + m[2];
  const d = code.match(/\d+/);
  return d ? d[0] : code;
}

function validateDigitQuestions(codes) {
  if (!codes || codes.length < 3) return false;
  const withDigits = codes.filter((c) => /\d/.test(c));
  if (withDigits.length / codes.length < 0.85) return false;
  const lens = withDigits.map((c) => extractCodeDigits(c).length).sort((a, b) => a - b);
  const medianLen = lens[Math.floor(lens.length / 2)];
  return medianLen >= 1 && medianLen <= 5;
}

function bboxMatchesTarget(mainBbox, expected) {
  if (!mainBbox || !expected) return true;
  const midLon = (mainBbox[0] + mainBbox[2]) / 2;
  const midLat = (mainBbox[1] + mainBbox[3]) / 2;
  return (
    midLon >= expected[0] &&
    midLon <= expected[2] &&
    midLat >= expected[1] &&
    midLat <= expected[3]
  );
}

function scoreCandidate(title, count, target) {
  let s = 100;
  const t = String(title || '').toLowerCase();
  if (t.includes('2 digit') || t.includes('3 digit')) s += 40;
  if (count >= 4 && count <= 250) s += 50 + Math.min(40, count);
  else if (count > 250) s += 20;
  if (t.startsWith(target.country.toLowerCase())) s += 20;
  return s;
}

function computePrefixPlan(features) {
  const sharedLen = getSharedLeadingPrefix(features).length;
  const typLen = getTypicalCodeLen(features);
  let { defaultPrefixLen, availablePrefixLens } = choosePrefixOptions(features);

  availablePrefixLens = availablePrefixLens.filter((len) => {
    const groups = new Set(features.map((f) => f.codeDigits.slice(0, len)));
    return groups.size >= 2 && groups.size < features.length;
  });

  if (sharedLen >= 1 && typLen >= 3) {
    const g2 = new Set(features.map((f) => f.codeDigits.slice(0, 2)));
    const g3 = new Set(features.map((f) => f.codeDigits.slice(0, 3)));
    if (g2.size >= 2 && g2.size < features.length && !availablePrefixLens.includes(2)) {
      availablePrefixLens.push(2);
    }
    if (
      typLen >= 4 &&
      g3.size >= 3 &&
      g3.size <= 80 &&
      g3.size < features.length &&
      !availablePrefixLens.includes(3)
    ) {
      availablePrefixLens.push(3);
    }
    availablePrefixLens.sort((a, b) => a - b);
  }

  if (availablePrefixLens.length > 0) {
    defaultPrefixLen = availablePrefixLens[0];
  } else {
    defaultPrefixLen = Math.min(typLen, Math.max(1, sharedLen + 1));
    availablePrefixLens = [defaultPrefixLen];
  }

  return { defaultPrefixLen, availablePrefixLens };
}

async function importHelloQuizCandidate(cand, target) {
  const geoResp = await safeFetchJson(cand.meta.options.geojson);
  const rawFeatures = geoResp.data?.features;
  if (!Array.isArray(rawFeatures) || rawFeatures.length === 0) {
    throw new Error(`No GeoJSON features at ${cand.meta.options.geojson}`);
  }

  const shiftAntimeridian = needsAntimeridianShift(rawFeatures);
  const features = cand.questions
    .map((q) => {
      const code = cleanCodeText(q.question);
      const codeDigits = extractCodeDigits(code);
      const indices = [
        ...new Set((Array.isArray(q.answer) ? q.answer : [q.answer]).map((idx) => Number(idx))),
      ];
      const mergedMulti = [];
      for (const idx of indices) {
        const rf = rawFeatures[idx];
        if (!rf?.geometry) continue;
        mergedMulti.push(...normalizeMultiPolygon(rf.geometry));
      }
      if (mergedMulti.length === 0) return null;
      const coords = roundCoords(mergedMulti, shiftAntimeridian);
      const bbox = computeBbox(coords);
      const { label, labelRadius } = findLabelPoint(coords);
      return {
        key: q.id || `${target.slug}-${code}`,
        code,
        codeDigits,
        prefix: codeDigits.slice(0, 1),
        inset: null,
        bbox,
        label,
        labelRadius,
        geometry: { type: 'MultiPolygon', coordinates: coords },
      };
    })
    .filter(Boolean);

  if (features.length < 3) {
    throw new Error(`Too few valid polygon features (${features.length})`);
  }

  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const feat of features) {
    minLon = Math.min(minLon, feat.bbox[0]);
    minLat = Math.min(minLat, feat.bbox[1]);
    maxLon = Math.max(maxLon, feat.bbox[2]);
    maxLat = Math.max(maxLat, feat.bbox[3]);
  }
  const mainBbox = [round4(minLon), round4(minLat), round4(maxLon), round4(maxLat)];
  if (!bboxMatchesTarget(mainBbox, target.expectedBounds)) {
    throw new Error(`BBox [${mainBbox.join(',')}] outside expected ${target.country} bounds`);
  }

  features.sort((a, b) => a.codeDigits.localeCompare(b.codeDigits));
  const { defaultPrefixLen, availablePrefixLens } = computePrefixPlan(features);
  for (const feat of features) {
    feat.prefix = feat.codeDigits.slice(0, defaultPrefixLen);
  }

  const out = {
    slug: target.slug,
    sourceUrl: cand.url,
    quizId: cand.id,
    title: cand.title,
    prefixLen: defaultPrefixLen,
    availablePrefixLens,
    antimeridianShifted: shiftAntimeridian,
    bbox: mainBbox,
    mainBbox,
    features,
  };

  const outPath = path.resolve(process.cwd(), 'data', `${target.slug}.json`);
  await fs.writeFile(outPath, JSON.stringify(out));
  return out;
}

async function discoverEmilyCatalog() {
  const indexResp = await safeFetchText('https://geo.emily.bz/map-quiz');
  const m = indexResp.text.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) return [];
  try {
    const nd = JSON.parse(m[1]);
    return Array.isArray(nd?.props?.pageProps?.quizzes) ? nd.props.pageProps.quizzes : [];
  } catch {
    return [];
  }
}

async function main() {
  const emilyCatalog = await discoverEmilyCatalog();
  console.log(`Loaded geo.emily.bz index (${emilyCatalog.length} quizzes)`);

  const catalogPath = path.resolve(process.cwd(), 'data', 'countries.json');
  const countriesList = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
  const bySlug = new Map(countriesList.map((c) => [c.slug, c]));

  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const onlySlug = onlyArg ? onlyArg.slice('--only='.length) : null;
  const activeTargets = onlySlug ? TARGETS.filter((t) => t.slug === onlySlug) : TARGETS;

  const imported = [];
  const notFound = [];

  for (const target of activeTargets) {
    console.log(`\n=== ${target.country} (${target.slug}) ===`);
    const candidates = [];

    const emilyUrls = new Set(target.emilyPaths.map((p) => `https://geo.emily.bz/map-quiz/${p}`));
    for (const q of emilyCatalog) {
      const text = `${q?.name || ''} ${q?.altTitle || ''} ${q?.alias || ''}`;
      if (matchesTarget(text, target) && q?.alias) {
        emilyUrls.add(`https://geo.emily.bz/map-quiz/${q.alias}`);
      }
    }

    for (const url of emilyUrls) {
      const resp = await safeFetchText(url);
      const m = resp.text.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
      if (!m) continue;
      try {
        const nd = JSON.parse(m[1]);
        const geoJSONs = nd?.props?.pageProps?.geoJSONs;
        if (Array.isArray(geoJSONs) && geoJSONs.length >= 3) {
          const title = nd?.props?.pageProps?.title || url;
          const codes = geoJSONs.map((f) => cleanCodeText(f.properties?.display?.value));
          if (validateDigitQuestions(codes)) {
            candidates.push({
              source: 'emily',
              url,
              title,
              count: geoJSONs.length,
              score: scoreCandidate(title, geoJSONs.length, target) + 25,
            });
            console.log(`  [emily] ${url} -> ${geoJSONs.length} features`);
          }
        }
      } catch {
        // ignore
      }
    }

    const seenIds = new Set();
    for (const qStr of target.searchQueries) {
      const searchUrl = `https://helloquiz.app/api/quiz/search?query=${encodeURIComponent(qStr)}`;
      const sResp = await safeFetchJson(searchUrl);
      const list = Array.isArray(sResp.data?.message)
        ? sResp.data.message
        : Array.isArray(sResp.data)
          ? sResp.data
          : [];
      for (const item of list) {
        const id = item?.id || item?._id || item?.quizId;
        const title = item?.title || item?.name || '';
        if (!id || seenIds.has(id) || !matchesTarget(title, target)) continue;
        seenIds.add(id);
        const metaResp = await safeFetchJson(`https://helloquiz.app/api/quiz/${id}`);
        const meta = metaResp.data?.message;
        if (!meta?.options?.geojson) continue;
        const qResp = await safeFetchJson(`https://helloquiz.app/api/quiz/${id}/question`);
        const questions = qResp.data?.message;
        if (!Array.isArray(questions) || questions.length < 3) continue;
        const codes = questions.map((q) => cleanCodeText(q.question));
        if (!validateDigitQuestions(codes)) continue;
        const sc = scoreCandidate(title, questions.length, target);
        console.log(`  [helloquiz] ${id} | ${title} | n=${questions.length} | score=${sc}`);
        candidates.push({
          source: 'helloquiz',
          id,
          url: `https://helloquiz.app/quiz/${id}`,
          title,
          meta,
          questions,
          count: questions.length,
          score: sc,
        });
      }
      if (candidates.some((c) => c.source === 'emily' || c.score >= 180)) break;
    }

    candidates.sort((a, b) => b.score - a.score);
    let saved = null;
    for (const best of candidates) {
      try {
        if (best.source === 'emily') {
          const { out } = await importQuiz({ url: best.url, slug: target.slug });
          if (!bboxMatchesTarget(out.mainBbox, target.expectedBounds)) {
            throw new Error(`BBox [${out.mainBbox.join(',')}] outside expected ${target.country} bounds`);
          }
          for (const f of out.features) {
            f.code = cleanCodeText(f.code);
            f.codeDigits = extractCodeDigits(f.code);
          }
          out.features.sort((a, b) => a.codeDigits.localeCompare(b.codeDigits));
          const { defaultPrefixLen, availablePrefixLens } = computePrefixPlan(out.features);
          out.prefixLen = defaultPrefixLen;
          out.availablePrefixLens = availablePrefixLens;
          for (const f of out.features) f.prefix = f.codeDigits.slice(0, defaultPrefixLen);
          await fs.writeFile(
            path.resolve(process.cwd(), 'data', `${target.slug}.json`),
            JSON.stringify(out)
          );
          saved = out;
        } else {
          saved = await importHelloQuizCandidate(best, target);
        }
        break;
      } catch (err) {
        console.log(`  rejected candidate ${best.url}: ${err.message}`);
      }
    }

    if (!saved) {
      console.log(`  -> NOT FOUND / NO VALID DATASET`);
      notFound.push(target.country);
      continue;
    }

    bySlug.set(target.slug, {
      slug: target.slug,
      country: target.country,
      name: `${target.country} — Phone Codes`,
      shortName: target.country,
      file: `data/${target.slug}.json`,
      featureCount: saved.features.length,
      defaultPrefixLen: saved.prefixLen,
      availablePrefixLens: saved.availablePrefixLens,
      sourceUrl: saved.sourceUrl,
      flag: target.flag,
      callingCode: target.callingCode,
      evTier: target.evTier,
      svRating: target.svRating,
      ignoreNote: target.ignoreNote,
      starterRank: target.starterRank,
    });

    const sample = saved.features.slice(0, 8).map((f) => f.code).join(', ');
    console.log(
      `  -> IMPORTED ${target.slug}: ${saved.features.length} features (prefixLen=${saved.prefixLen}, lens=[${saved.availablePrefixLens.join(',')}], sample=[${sample}])`
    );
    imported.push(`${target.country} (${target.slug}: ${saved.features.length})`);
  }

  const updated = [...bySlug.values()].sort((a, b) => {
    const tierDiff = (a.evTier || 2) - (b.evTier || 2);
    if (tierDiff !== 0) return tierDiff;
    const rankDiff = (a.starterRank ?? 99) - (b.starterRank ?? 99);
    if (rankDiff !== 0) return rankDiff;
    return a.country.localeCompare(b.country);
  });

  await fs.writeFile(catalogPath, JSON.stringify(updated, null, 2));
  console.log('\n=== WAVE-2 BATCH SUMMARY ===');
  console.log(`Total countries in catalog: ${updated.length}`);
  console.log(`Imported (${imported.length}): ${imported.join(', ') || 'none'}`);
  console.log(`Not found (${notFound.length}): ${notFound.join(', ') || 'none'}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
