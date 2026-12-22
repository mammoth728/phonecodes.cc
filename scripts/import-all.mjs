#!/usr/bin/env node
/**
 * Imports Spain + all 16 bookmarked geo.emily.bz phone-code quizzes into data/<slug>.json
 * and writes the unified data/countries.json catalog.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { importQuiz } from './import-emily.mjs';

const CATALOG = [
  {
    slug: 'es-3digit',
    country: 'Spain',
    name: 'Spain — Phone Codes (3 digits)',
    shortName: 'Spain (3-digit)',
    url: 'https://geo.emily.bz/map-quiz/spain/phone-codes/3-digits',
    prefixLen: 2,
  },
  {
    slug: 'ar-3digit',
    country: 'Argentina',
    name: 'Argentina — Phone Codes (3 digits)',
    shortName: 'Argentina (3-digit)',
    url: 'https://geo.emily.bz/map-quiz/argentina/phone-codes/3-digits',
  },
  {
    slug: 'at',
    country: 'Austria',
    name: 'Austria — Phone Codes',
    shortName: 'Austria',
    url: 'https://geo.emily.bz/map-quiz/austria/phone-codes',
  },
  {
    slug: 'bg',
    country: 'Bulgaria',
    name: 'Bulgaria — Phone Codes',
    shortName: 'Bulgaria',
    url: 'https://geo.emily.bz/map-quiz/bulgaria/phone-codes',
  },
  {
    slug: 'kh',
    country: 'Cambodia',
    name: 'Cambodia — Phone Codes',
    shortName: 'Cambodia',
    url: 'https://geo.emily.bz/map-quiz/cambodia/phone-codes',
  },
  {
    slug: 'fi',
    country: 'Finland',
    name: 'Finland — Phone Codes',
    shortName: 'Finland',
    url: 'https://geo.emily.bz/map-quiz/finland/phone-codes',
  },
  {
    slug: 'fr',
    country: 'France',
    name: 'France — Phone Codes',
    shortName: 'France',
    url: 'https://geo.emily.bz/map-quiz/france/phone-codes',
  },
  {
    slug: 'de',
    country: 'Germany',
    name: 'Germany — Phone Codes',
    shortName: 'Germany',
    url: 'https://geo.emily.bz/map-quiz/germany/phone-codes',
  },
  {
    slug: 'gr-3digit',
    country: 'Greece',
    name: 'Greece — Phone Codes (3 digits)',
    shortName: 'Greece (3-digit)',
    url: 'https://geo.emily.bz/map-quiz/greece/phone-codes/3-digits',
  },
  {
    slug: 'jp',
    country: 'Japan',
    name: 'Japan — Phone Codes',
    shortName: 'Japan',
    url: 'https://geo.emily.bz/map-quiz/japan/phone-codes',
  },
  {
    slug: 'pl',
    country: 'Poland',
    name: 'Poland — Phone Codes',
    shortName: 'Poland',
    url: 'https://geo.emily.bz/map-quiz/poland/phone-codes',
  },
  {
    slug: 'pt',
    country: 'Portugal',
    name: 'Portugal — Phone Codes',
    shortName: 'Portugal',
    url: 'https://geo.emily.bz/map-quiz/portugal/phone-codes',
  },
  {
    slug: 'ru-3digit',
    country: 'Russia',
    name: 'Russia — Phone Codes (3 digits)',
    shortName: 'Russia (3-digit)',
    url: 'https://geo.emily.bz/map-quiz/russia/phone-codes/3-digits',
  },
  {
    slug: 'kr',
    country: 'South Korea',
    name: 'South Korea — Phone Codes',
    shortName: 'South Korea',
    url: 'https://geo.emily.bz/map-quiz/south-korea/provinces/phone-codes',
  },
  {
    slug: 'se',
    country: 'Sweden',
    name: 'Sweden — Phone Codes',
    shortName: 'Sweden',
    url: 'https://geo.emily.bz/map-quiz/sweden/phone-codes',
  },
  {
    slug: 'tw',
    country: 'Taiwan',
    name: 'Taiwan — Phone Codes',
    shortName: 'Taiwan',
    url: 'https://geo.emily.bz/map-quiz/taiwan/phone-codes',
  },
  {
    slug: 'tr-3digit',
    country: 'Turkey',
    name: 'Turkey — Phone Codes (3 digits)',
    shortName: 'Turkey (3-digit)',
    url: 'https://geo.emily.bz/map-quiz/turkey/phone-codes/3-digits',
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const countries = [];

  for (const item of CATALOG) {
    process.stdout.write(`Importing ${item.country} (${item.slug})... `);
    const { out } = await importQuiz({
      url: item.url,
      slug: item.slug,
      prefixLen: item.prefixLen ?? null,
    });

    countries.push({
      slug: item.slug,
      country: item.country,
      name: item.name,
      shortName: item.shortName,
      file: `data/${item.slug}.json`,
      featureCount: out.features.length,
      defaultPrefixLen: out.prefixLen,
      availablePrefixLens: out.availablePrefixLens,
      sourceUrl: item.url,
    });

    const sample = out.features.slice(0, 5).map((f) => f.code).join(', ');
    console.log(
      `${out.features.length} regions (defaultLen=${out.prefixLen}, lens=[${out.availablePrefixLens.join(',')}], sample: ${sample})`
    );
    await sleep(200);
  }

  // Keep Spain first as default, sort remaining alphabetically by country
  const [spain, ...rest] = countries;
  rest.sort((a, b) => a.country.localeCompare(b.country));
  const ordered = [spain, ...rest];

  const catalogPath = path.resolve(process.cwd(), 'data/countries.json');
  await fs.writeFile(catalogPath, JSON.stringify(ordered, null, 2));
  console.log(`\nWrote ${ordered.length} countries to ${catalogPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
