#!/usr/bin/env node
/**
 * Fetches map quiz data from helloquiz.app's REST API + external GeoJSON
 * and normalizes it for learnphonecodes.com, updating data/countries.json.
 *
 * Usage:
 *   node scripts/import-helloquiz.mjs [quizIdOrUrl] [slug] [countryName] [shortName]
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  choosePrefixOptions,
  computeBbox,
  findLabelPoint,
  needsAntimeridianShift,
  normalizeMultiPolygon,
  round4,
  roundCoords,
} from './import-emily.mjs';

const DEFAULT_QUIZ = 'WuKkmesNc9ud';
const DEFAULT_SLUG = 'mx-3digit';
const DEFAULT_COUNTRY = 'Mexico';
const DEFAULT_SHORT = 'Mexico (3-digit)';

function extractQuizId(input) {
  const m = String(input).match(/helloquiz\.app\/quiz\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : String(input).trim();
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: {
      'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText} fetching ${url}`);
  }
  return res.json();
}

async function main() {
  const quizId = extractQuizId(process.argv[2] || DEFAULT_QUIZ);
  const slug = process.argv[3] || DEFAULT_SLUG;
  const country = process.argv[4] || DEFAULT_COUNTRY;
  const shortName = process.argv[5] || `${country} (3-digit)`;

  console.log(`Fetching helloquiz.app quiz ${quizId}...`);
  const metaResp = await fetchJson(`https://helloquiz.app/api/quiz/${quizId}`);
  const meta = metaResp?.message;
  if (!meta?.options?.geojson) {
    throw new Error(`Quiz ${quizId} does not expose options.geojson`);
  }

  const questionsResp = await fetchJson(`https://helloquiz.app/api/quiz/${quizId}/question`);
  const questions = questionsResp?.message;
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new Error(`Quiz ${quizId} returned no questions`);
  }

  console.log(`Fetching GeoJSON from ${meta.options.geojson}...`);
  const geojson = await fetchJson(meta.options.geojson);
  const rawFeatures = geojson?.features;
  if (!Array.isArray(rawFeatures) || rawFeatures.length === 0) {
    throw new Error(`GeoJSON at ${meta.options.geojson} has no features`);
  }

  const shiftAntimeridian = needsAntimeridianShift(rawFeatures);

  // Build one normalized feature per question (merging multi-feature answers like Mexico 496)
  const features = questions.map((q) => {
    const code = String(q.question ?? '').trim().replace(/\s*\n+\s*/g, '/');
    const digitMatch = code.match(/\d+/);
    const codeDigits = digitMatch ? digitMatch[0] : code;

    const indices = [...new Set((Array.isArray(q.answer) ? q.answer : [q.answer]).map((idx) => Number(idx)))];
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
      key: q.id || `${slug}-${code}`,
      code,
      codeDigits,
      prefix: codeDigits.slice(0, 1),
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

  const { defaultPrefixLen, availablePrefixLens } = choosePrefixOptions(features);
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

  const sourceUrl = `https://helloquiz.app/quiz/${quizId}`;
  const out = {
    slug,
    sourceUrl,
    quizId,
    title: meta.title || shortName,
    prefixLen: defaultPrefixLen,
    availablePrefixLens,
    antimeridianShifted: shiftAntimeridian,
    bbox: mainBbox,
    mainBbox,
    features,
  };

  const outPath = path.resolve(process.cwd(), 'data', `${slug}.json`);
  await fs.writeFile(outPath, JSON.stringify(out));

  // Upsert into data/countries.json (Spain first, remaining sorted alphabetically)
  const catalogPath = path.resolve(process.cwd(), 'data', 'countries.json');
  const existing = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
  const entry = {
    slug,
    country,
    name: `${country} — Phone Codes (3 digits)`,
    shortName,
    file: `data/${slug}.json`,
    featureCount: features.length,
    defaultPrefixLen,
    availablePrefixLens,
    sourceUrl,
  };

  const filtered = existing.filter((c) => c.slug !== slug);
  filtered.push(entry);
  const spain = filtered.find((c) => c.slug === 'es-3digit');
  const rest = filtered
    .filter((c) => c.slug !== 'es-3digit')
    .sort((a, b) => a.country.localeCompare(b.country));
  const ordered = spain ? [spain, ...rest] : rest;

  await fs.writeFile(catalogPath, JSON.stringify(ordered, null, 2));
  console.log(
    `Wrote ${features.length} features (defaultLen=${defaultPrefixLen}, lens=[${availablePrefixLens.join(',')}]) to ${outPath}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
