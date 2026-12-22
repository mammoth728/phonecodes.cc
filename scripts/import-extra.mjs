#!/usr/bin/env node
/**
 * Imports Brazil, Hungary, Croatia, Serbia, and Romania from geo.emily.bz
 * and enriches all 23 entries in data/countries.json with flags, calling codes,
 * EV tiers, SV findability ratings, and mobile/foul prefix notes.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { importQuiz } from './import-emily.mjs';

const NEW_COUNTRIES = [
  {
    slug: 'br',
    country: 'Brazil',
    name: 'Brazil — Phone Codes (2 digits)',
    shortName: 'Brazil',
    url: 'https://geo.emily.bz/map-quiz/brazil/phone-codes',
  },
  {
    slug: 'hu',
    country: 'Hungary',
    name: 'Hungary — Phone Codes',
    shortName: 'Hungary',
    url: 'https://geo.emily.bz/map-quiz/hungary/phone-codes',
  },
  {
    slug: 'hr',
    country: 'Croatia',
    name: 'Croatia — Phone Codes',
    shortName: 'Croatia',
    url: 'https://geo.emily.bz/map-quiz/croatia/phone-codes',
  },
  {
    slug: 'rs',
    country: 'Serbia',
    name: 'Serbia — Phone Codes',
    shortName: 'Serbia',
    url: 'https://geo.emily.bz/map-quiz/serbia/phone-codes',
  },
  {
    slug: 'ro',
    country: 'Romania',
    name: 'Romania — Phone Codes',
    shortName: 'Romania',
    url: 'https://geo.emily.bz/map-quiz/romania/phone-codes',
  },
];

const META_BY_SLUG = {
  br: {
    flag: '🇧🇷',
    callingCode: '+55',
    evTier: 1,
    svRating: 'Very High',
    ignoreNote: '0800 (toll-free), 0300 — mobiles keep the 2-digit DDD area code!',
  },
  'es-3digit': {
    flag: '🇪🇸',
    callingCode: '+34',
    evTier: 1,
    svRating: 'High',
    ignoreNote: '6xx, 7xx (mobile), 900/800 (toll-free), 901/902 (service)',
  },
  fr: {
    flag: '🇫🇷',
    callingCode: '+33',
    evTier: 1,
    svRating: 'Very High',
    ignoreNote: '06, 07 (mobile), 08 (toll-free), 09 (VoIP)',
  },
  'gr-3digit': {
    flag: '🇬🇷',
    callingCode: '+30',
    evTier: 1,
    svRating: 'Very High',
    ignoreNote: '69x (mobile), 800/801 (toll-free), 90x',
  },
  pt: {
    flag: '🇵🇹',
    callingCode: '+351',
    evTier: 1,
    svRating: 'High',
    ignoreNote: '91, 92, 93, 96 (mobile), 800/808, 707',
  },
  'tr-3digit': {
    flag: '🇹🇷',
    callingCode: '+90',
    evTier: 1,
    svRating: 'High',
    ignoreNote: '5xx (mobile), 444 (corporate), 850 (VoIP), 800',
  },
  jp: {
    flag: '🇯🇵',
    callingCode: '+81',
    evTier: 1,
    svRating: 'Very High',
    ignoreNote: '070/080/090 (mobile), 050 (VoIP), 0120/0800 (toll-free)',
  },
  tw: {
    flag: '🇹🇼',
    callingCode: '+886',
    evTier: 1,
    svRating: 'Very High',
    ignoreNote: '09x (mobile), 0800 (toll-free)',
  },
  kr: {
    flag: '🇰🇷',
    callingCode: '+82',
    evTier: 1,
    svRating: 'High',
    ignoreNote: '010 (mobile), 070 (VoIP), 15xx/16xx/18xx (corp), 080',
  },
  'ar-3digit': {
    flag: '🇦🇷',
    callingCode: '+54',
    evTier: 1,
    svRating: 'High',
    ignoreNote: '0800/0810 (toll-free) — mobiles keep the area code (15)',
  },
  'mx-3digit': {
    flag: '🇲🇽',
    callingCode: '+52',
    evTier: 1,
    svRating: 'Very High',
    ignoreNote: '800/900 (toll-free) — all mobiles use the LADA area code!',
  },
  de: {
    flag: '🇩🇪',
    callingCode: '+49',
    evTier: 2,
    svRating: 'Very High',
    ignoreNote: '015x/016x/017x (mobile), 0180, 032 (VoIP), 0800',
  },
  pl: {
    flag: '🇵🇱',
    callingCode: '+48',
    evTier: 2,
    svRating: 'Medium',
    ignoreNote: '50/51/53/57, 60/66/69, 72/73/78/79, 88 (mobile), 800/801',
  },
  'ru-3digit': {
    flag: '🇷🇺',
    callingCode: '+7',
    evTier: 2,
    svRating: 'Medium–High',
    ignoreNote: '9xx (mobile), 8-800 (toll-free)',
  },
  at: {
    flag: '🇦🇹',
    callingCode: '+43',
    evTier: 2,
    svRating: 'High',
    ignoreNote: '0650/0660/0664/067x/068x/0699 (mobile — watch 0662 Salzburg)',
  },
  hu: {
    flag: '🇭🇺',
    callingCode: '+36',
    evTier: 2,
    svRating: 'Medium–High',
    ignoreNote: '20, 30, 50, 70 (mobile), 06-80 (toll-free)',
  },
  hr: {
    flag: '🇭🇷',
    callingCode: '+385',
    evTier: 2,
    svRating: 'Medium–High',
    ignoreNote: '091, 092, 095, 097, 098, 099 (mobile), 0800',
  },
  rs: {
    flag: '🇷🇸',
    callingCode: '+381',
    evTier: 2,
    svRating: 'Medium',
    ignoreNote: '060–069 (mobile), 0800 (toll-free)',
  },
  ro: {
    flag: '🇷🇴',
    callingCode: '+40',
    evTier: 2,
    svRating: 'Medium–High',
    ignoreNote: '07x (mobile), 0800 (toll-free) — landlines start with 02x or 03x',
  },
  se: {
    flag: '🇸🇪',
    callingCode: '+46',
    evTier: 2,
    svRating: 'Medium',
    ignoreNote: '07x (mobile), 010 (corporate/gov), 020 (toll-free)',
  },
  fi: {
    flag: '🇫🇮',
    callingCode: '+358',
    evTier: 2,
    svRating: 'Low–Medium',
    ignoreNote: '04x, 050 (mobile), 010/020/029/030 (corp), 0800',
  },
  bg: {
    flag: '🇧🇬',
    callingCode: '+359',
    evTier: 3,
    svRating: 'Low–Medium',
    ignoreNote: '087, 088, 089, 098, 099 (mobile), 0700/0800',
  },
  kh: {
    flag: '🇰🇭',
    callingCode: '+855',
    evTier: 3,
    svRating: 'Very Low',
    ignoreNote: '01x, 060/061/066–069, 070/071/076–079, 08x, 09x (95%+ signs are mobile)',
  },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const catalogPath = path.resolve(process.cwd(), 'data', 'countries.json');
  const existing = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
  const bySlug = new Map(existing.map((c) => [c.slug, c]));

  for (const item of NEW_COUNTRIES) {
    process.stdout.write(`Importing ${item.country} (${item.slug})... `);
    const { out } = await importQuiz({ url: item.url, slug: item.slug });
    bySlug.set(item.slug, {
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
    const sample = out.features.slice(0, 6).map((f) => f.code).join(', ');
    console.log(
      `${out.features.length} regions (defaultLen=${out.prefixLen}, lens=[${out.availablePrefixLens.join(',')}], sample: ${sample})`
    );
    await sleep(200);
  }

  const enriched = [...bySlug.values()].map((c) => {
    const meta = META_BY_SLUG[c.slug] || {};
    return {
      ...c,
      flag: meta.flag || '🌍',
      callingCode: meta.callingCode || '',
      evTier: meta.evTier || 2,
      svRating: meta.svRating || 'Medium',
      ignoreNote: meta.ignoreNote || '',
    };
  });

  // Sort by EV Tier, with Brazil & Spain leading Tier 1, then alphabetically inside each tier
  const priorityOrder = ['br', 'es-3digit'];
  enriched.sort((a, b) => {
    if (a.evTier !== b.evTier) return a.evTier - b.evTier;
    const pa = priorityOrder.indexOf(a.slug);
    const pb = priorityOrder.indexOf(b.slug);
    if (pa !== -1 || pb !== -1) {
      return (pa === -1 ? 99 : pa) - (pb === -1 ? 99 : pb);
    }
    return a.country.localeCompare(b.country);
  });

  await fs.writeFile(catalogPath, JSON.stringify(enriched, null, 2));
  console.log(`\nUpdated ${enriched.length} countries in ${catalogPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
