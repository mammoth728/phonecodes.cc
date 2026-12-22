#!/usr/bin/env node
/**
 * Discovers and imports Italy phone-code map data from geo.emily.bz / helloquiz.app
 * and registers Italy in data/countries.json as Tier 1 (Very High SV EV, +39).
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

const HEADERS = {
  'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
  accept: 'application/json, text/html, */*',
};

async function safeFetchText(url) {
  try {
    const res = await fetch(url, { headers: HEADERS, redirect: 'follow' });
    const text = await res.text();
    return { ok: res.ok, status: res.status, url: res.url, text };
  } catch (err) {
    return { ok: false, status: 0, url, text: '', error: err.message };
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

function extractHelloQuizIds(text) {
  const ids = new Set();
  for (const m of text.matchAll(/helloquiz\.app\/quiz\/([A-Za-z0-9_-]{6,})/g)) {
    ids.add(m[1]);
  }
  return [...ids];
}

function scoreItalyQuiz(title, count) {
  const t = String(title || '').toLowerCase();
  if (!t.includes('ital')) return -1;
  if (!/(phone|code|area|prefix|dial|prefiss)/.test(t)) return -1;
  let score = 0;
  if (/(3|three)[ -]?digit/.test(t) || count >= 40) score += 200;
  else if (/(2|two)[ -]?digit/.test(t)) score += 100;
  else score += 80;
  if (count >= 15 && count <= 250) score += count;
  else score += Math.min(30, count);
  return score;
}

async function probeHelloQuizSearch(helloIds) {
  const getVariants = [
    'https://helloquiz.app/api/quiz/search?query=italy%20phone',
    'https://helloquiz.app/api/quiz/search?search=italy%20phone',
    'https://helloquiz.app/api/quiz/search?text=italy%20phone',
    'https://helloquiz.app/api/quiz/search?term=italy%20phone',
    'https://helloquiz.app/api/quiz/search?title=italy%20phone',
    'https://helloquiz.app/api/quiz/search?q=italy&type=map',
  ];

  const extractItems = (payload) => {
    if (Array.isArray(payload)) return payload;
    if (Array.isArray(payload?.message)) return payload.message;
    if (Array.isArray(payload?.message?.quizzes)) return payload.message.quizzes;
    if (Array.isArray(payload?.quizzes)) return payload.quizzes;
    return [];
  };

  for (const apiUrl of getVariants) {
    try {
      const res = await fetch(apiUrl, { headers: HEADERS, redirect: 'follow' });
      const text = await res.text();
      if (!res.ok) {
        console.log(`[search] GET ${apiUrl} -> ${res.status} ${text.slice(0, 250)}`);
        continue;
      }
      const data = JSON.parse(text);
      const list = extractItems(data);
      console.log(`[search] GET ${apiUrl} -> 200 (${list.length} items)`);
      for (const item of list) {
        const id = item?.id || item?._id || item?.quizId;
        const title = item?.title || item?.name || '';
        if (id && /ital/i.test(title)) {
          console.log(`  candidate from GET search: ${id} | ${title}`);
          helloIds.add(id);
        }
      }
    } catch (err) {
      console.log(`[search] GET ${apiUrl} -> ERR ${err.message}`);
    }
  }

  for (const body of [
    { query: 'italy phone' },
    { search: 'italy phone' },
    { q: 'italy phone' },
  ]) {
    try {
      const res = await fetch('https://helloquiz.app/api/quiz/search', {
        method: 'POST',
        headers: { ...HEADERS, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const text = await res.text();
      if (!res.ok) {
        console.log(`[search] POST ${JSON.stringify(body)} -> ${res.status} ${text.slice(0, 250)}`);
        continue;
      }
      const data = JSON.parse(text);
      const list = extractItems(data);
      console.log(`[search] POST ${JSON.stringify(body)} -> 200 (${list.length} items)`);
      for (const item of list) {
        const id = item?.id || item?._id || item?.quizId;
        const title = item?.title || item?.name || '';
        if (id && /ital/i.test(title)) {
          console.log(`  candidate from POST search: ${id} | ${title}`);
          helloIds.add(id);
        }
      }
    } catch (err) {
      console.log(`[search] POST ${JSON.stringify(body)} -> ERR ${err.message}`);
    }
  }
}

async function discoverItalyQuizzes() {
  const emilyUrls = new Set([
    'https://geo.emily.bz/map-quiz/italy/phone-codes/3-digits',
    'https://geo.emily.bz/map-quiz/italy/phone-codes',
    'https://geo.emily.bz/map-quiz/italy/phone-codes/2-digits',
  ]);
  const helloIds = new Set();

  const discoveryPages = [
    'https://geo.emily.bz/map-quiz/italy/phone-codes/3-digits',
    'https://geo.emily.bz/map-quiz/italy/phone-codes',
    'https://geo.emily.bz/map-quiz/italy',
    'https://geo.emily.bz/map-quiz',
    'https://helloquiz.app/',
  ];

  for (const pageUrl of discoveryPages) {
    const resp = await safeFetchText(pageUrl);
    console.log(`[discover] ${pageUrl} -> ${resp.status} (final=${resp.url}, len=${resp.text.length})`);
    if (!resp.text) continue;
    for (const id of extractHelloQuizIds(resp.text)) helloIds.add(id);
    for (const m of resp.text.matchAll(/\/map-quiz\/italy\/[a-z0-9/-]*phone[a-z0-9/-]*/gi)) {
      emilyUrls.add(`https://geo.emily.bz${m[0]}`);
    }
    const nextMatch = resp.text.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
    if (nextMatch) {
      for (const id of extractHelloQuizIds(nextMatch[1])) helloIds.add(id);
      try {
        const nd = JSON.parse(nextMatch[1]);
        const pp = nd?.props?.pageProps || {};
        console.log(`  __NEXT_DATA__ keys on ${pageUrl}:`, Object.keys(pp).join(', '));
        if (Array.isArray(pp.quizzes)) {
          console.log(`  quizzes array (${pp.quizzes.length}) on ${pageUrl}:`);
          for (const q of pp.quizzes) {
            const raw = JSON.stringify(q);
            const isItalyPage = pageUrl.endsWith('/italy');
            if (isItalyPage || /ital/i.test(raw)) {
              console.log(`    quiz item:`, raw.slice(0, 260));
              for (const id of extractHelloQuizIds(raw)) helloIds.add(id);
              const candidatePath = q?.url || q?.path || q?.route || q?.slug;
              if (candidatePath && typeof candidatePath === 'string') {
                const full = candidatePath.startsWith('http')
                  ? candidatePath
                  : candidatePath.startsWith('/')
                    ? `https://geo.emily.bz${candidatePath}`
                    : `https://geo.emily.bz/map-quiz/${candidatePath.replace(/^map-quiz\//, '')}`;
                if (/helloquiz\.app\/quiz\//.test(full)) {
                  for (const id of extractHelloQuizIds(full)) helloIds.add(id);
                } else if (/phone|code|area|prefix|digit/i.test(raw)) {
                  emilyUrls.add(full);
                }
              }
            }
          }
        }
      } catch {
        // ignore
      }
    }
  }

  await probeHelloQuizSearch(helloIds);

  const candidates = [];

  for (const url of emilyUrls) {
    const resp = await safeFetchText(url);
    const m = resp.text.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
    if (!m) continue;
    try {
      const nd = JSON.parse(m[1]);
      const geoJSONs = nd?.props?.pageProps?.geoJSONs;
      if (Array.isArray(geoJSONs) && geoJSONs.length > 0) {
        const title = nd?.props?.pageProps?.title || url;
        candidates.push({
          source: 'emily',
          url,
          title,
          count: geoJSONs.length,
          score: scoreItalyQuiz(title, geoJSONs.length) + 10,
        });
      }
    } catch {
      // ignore
    }
  }

  for (const id of helloIds) {
    const metaResp = await safeFetchJson(`https://helloquiz.app/api/quiz/${id}`);
    const meta = metaResp.data?.message;
    if (!meta?.options?.geojson) continue;
    const qResp = await safeFetchJson(`https://helloquiz.app/api/quiz/${id}/question`);
    const questions = qResp.data?.message;
    if (!Array.isArray(questions) || !questions.length) continue;
    const title = meta.title || id;
    const sc = scoreItalyQuiz(title, questions.length);
    console.log(`[helloquiz] ${id} | ${title} | questions=${questions.length} | score=${sc}`);
    if (sc > 0) {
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
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

async function importFromHelloQuiz(cand) {
  const geoResp = await safeFetchJson(cand.meta.options.geojson);
  const rawFeatures = geoResp.data?.features;
  if (!Array.isArray(rawFeatures) || rawFeatures.length === 0) {
    throw new Error(`No GeoJSON features at ${cand.meta.options.geojson}`);
  }

  const shiftAntimeridian = needsAntimeridianShift(rawFeatures);
  const features = cand.questions.map((q) => {
    const code = String(q.question ?? '').trim().replace(/\s*\n+\s*/g, '/');
    const digitMatch = code.match(/\d+/);
    const codeDigits = digitMatch ? digitMatch[0] : code;

    const indices = [
      ...new Set((Array.isArray(q.answer) ? q.answer : [q.answer]).map((idx) => Number(idx))),
    ];
    const mergedMulti = [];
    for (const idx of indices) {
      const rf = rawFeatures[idx];
      if (!rf?.geometry) continue;
      mergedMulti.push(...normalizeMultiPolygon(rf.geometry));
    }

    const coords = roundCoords(mergedMulti, shiftAntimeridian);
    const bbox = computeBbox(coords);
    const { label, labelRadius } = findLabelPoint(coords);

    return {
      key: q.id || `it-${code}`,
      code,
      codeDigits,
      prefix: codeDigits.slice(0, 2),
      inset: null,
      bbox,
      label,
      labelRadius,
      geometry: {
        type: 'MultiPolygon',
        coordinates: coords,
      },
    };
  });

  features.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));

  const isMultiDigitDetail = features.length >= 25;
  const slug = isMultiDigitDetail ? 'it-3digit' : 'it';
  const maxLen = Math.max(...features.map((f) => f.codeDigits.length));
  let { defaultPrefixLen, availablePrefixLens } = choosePrefixOptions(features, isMultiDigitDetail ? 2 : null);

  if (isMultiDigitDetail && !availablePrefixLens.includes(2)) {
    availablePrefixLens = [2];
    defaultPrefixLen = 2;
  }

  for (const feat of features) {
    feat.prefix = feat.codeDigits.slice(0, defaultPrefixLen);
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

  const out = {
    slug,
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

  const outPath = path.resolve(process.cwd(), 'data', `${slug}.json`);
  await fs.writeFile(outPath, JSON.stringify(out));
  return { out, outPath, maxLen };
}

async function main() {
  const candidates = await discoverItalyQuizzes();
  if (candidates.length === 0) {
    throw new Error('Could not find any Italy phone-code quiz on geo.emily.bz or helloquiz.app');
  }

  const best = candidates[0];
  console.log(`Selected Italy quiz: [${best.source}] ${best.title} (${best.url}, count=${best.count})`);

  let out;
  let outPath;
  if (best.source === 'emily') {
    const isMulti = best.count >= 25;
    const slug = isMulti ? 'it-3digit' : 'it';
    const res = await importQuiz({ url: best.url, slug, prefixLen: isMulti ? 2 : 1 });
    out = res.out;
    outPath = res.outPath;
  } else {
    const res = await importFromHelloQuiz(best);
    out = res.out;
    outPath = res.outPath;
  }

  const isMulti = out.features.length >= 25;
  const catalogPath = path.resolve(process.cwd(), 'data', 'countries.json');
  const existing = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
  const entry = {
    slug: out.slug,
    country: 'Italy',
    name: isMulti ? 'Italy — Phone Codes (3 digits)' : 'Italy — Phone Codes (2 digits)',
    shortName: isMulti ? 'Italy (3-digit)' : 'Italy',
    file: `data/${out.slug}.json`,
    featureCount: out.features.length,
    defaultPrefixLen: out.prefixLen,
    availablePrefixLens: out.availablePrefixLens,
    sourceUrl: out.sourceUrl,
    flag: '🇮🇹',
    callingCode: '+39',
    evTier: 1,
    svRating: 'Very High',
    ignoreNote: '3xx (mobile), 800 (toll-free), 199/848 (service) — landlines always keep the leading 0!',
    starterRank: 6,
  };

  const filtered = existing.filter((c) => c.slug !== 'it' && c.slug !== 'it-3digit');
  filtered.push(entry);
  filtered.sort((a, b) => {
    const tierDiff = (a.evTier || 2) - (b.evTier || 2);
    if (tierDiff !== 0) return tierDiff;
    const rankDiff = (a.starterRank ?? 99) - (b.starterRank ?? 99);
    if (rankDiff !== 0) return rankDiff;
    return a.country.localeCompare(b.country);
  });

  await fs.writeFile(catalogPath, JSON.stringify(filtered, null, 2));
  console.log(
    `Wrote ${out.features.length} Italy features (prefixLen=${out.prefixLen}, lens=[${out.availablePrefixLens.join(',')}], sample=${out.features.slice(0, 8).map((f) => f.code).join(', ')}) to ${outPath}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
