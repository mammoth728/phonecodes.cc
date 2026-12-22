#!/usr/bin/env node
/**
 * Auto-generates data/decks.json from data/countries.json + data/*.json,
 * organizing overview, subdivision, precision, and final-exam drills into
 * 5 playable Episodes with stable deck IDs and declarative selectors.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { buildGroups } from '../lib/map-core.js';
import {
  DEFAULT_COUNTRY_ORDER,
  DEFAULT_COUNTRY_TIERS,
  DEFAULT_RANK_BY_SLUG,
} from '../lib/poll-stats.js';
import { getCountryContinent } from '../src/regions.js';

const EPISODES = [
  {
    id: 1,
    name: 'Episode 1 · Core Basics',
    desc: 'Easy 1-digit sweeps & major wins with huge GeoGuessr payoff',
  },
  {
    id: 2,
    name: 'Episode 2 · World Overviews',
    desc: '1-digit sweeps across Europe, Americas & Asia-Pacific',
  },
  {
    id: 3,
    name: 'Episode 3 · 2-Digit Subdivisions',
    desc: 'Bite-sized regional splits inside big countries',
  },
  {
    id: 4,
    name: 'Episode 4 · 3-Digit Precision',
    desc: 'Deep sub-zone drills for 3-digit countries',
  },
  {
    id: 5,
    name: 'Episode 5 · Final Exams',
    desc: 'Full-country endurance challenges',
  },
  {
    id: 6,
    shortLabel: '⚡ Blitz',
    name: 'Episode 6 · Essentials Blitz',
    desc: 'Tiered 12–15 code waves of the most useful area codes in major countries',
  },
];

const EPISODE_1_CORE_SET = new Set([...DEFAULT_COUNTRY_TIERS.t1, 'ca', 'gb']);
const EPISODE_1_PRIORITY = DEFAULT_COUNTRY_ORDER.filter((slug) => EPISODE_1_CORE_SET.has(slug));

const EPISODE_1_STAPLES = new Set(EPISODE_1_PRIORITY);

function approxAreaMetric(features) {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const f of features) {
    if (!f?.bbox) continue;
    minLon = Math.min(minLon, f.bbox[0]);
    minLat = Math.min(minLat, f.bbox[1]);
    maxLon = Math.max(maxLon, f.bbox[2]);
    maxLat = Math.max(maxLat, f.bbox[3]);
  }
  if (!Number.isFinite(minLon)) return 0;
  const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
  const area = Math.max(0, maxLon - minLon) * Math.max(0, maxLat - minLat) * Math.max(0.15, Math.cos(midLatRad));
  return Math.round(area * 100) / 100;
}

function getCountrySortKey(entry) {
  const ep1Idx = EPISODE_1_PRIORITY.indexOf(entry.slug);
  if (ep1Idx !== -1) return ep1Idx;
  if (entry.evTier === 1) return 100 + (entry.starterRank || 99);
  return (entry.evTier || 2) * 1000 + (entry.starterRank || 99) * 10;
}

function computeDeckEvMeta({ episode, entry, quiz, features, groupPrefix = null }) {
  const scores = features
    .map((f) => Number(f.evScore) || 0)
    .filter((s) => s > 0)
    .sort((a, b) => b - a);
  const topSlice = scores.slice(0, Math.min(scores.length, 15));
  const avgEv = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 50;
  const topAvgEv = topSlice.length ? topSlice.reduce((a, b) => a + b, 0) / topSlice.length : avgEv;
  const deckEvScore = Math.max(
    1,
    Math.min(99, Math.round(episode === 1 || episode === 2 ? topAvgEv : avgEv))
  );

  let gEv = groupPrefix && quiz.groupEv ? quiz.groupEv[groupPrefix] : null;
  if (!gEv && groupPrefix && quiz.groupEv) {
    const children = Object.entries(quiz.groupEv).filter(([k]) => k.startsWith(groupPrefix));
    if (children.length > 0) {
      const spreads = children.map(([, v]) => v?.spreadKm).filter((x) => typeof x === 'number');
      gEv = {
        spreadKm: spreads.length ? Math.round(spreads.reduce((a, b) => a + b, 0) / spreads.length) : null,
        zoneSufficient: children.every(([, v]) => Boolean(v?.zoneSufficient)),
      };
    }
  }
  const spreadKm = gEv?.spreadKm ?? null;
  const zoneSufficient = Boolean(gEv?.zoneSufficient);

  let evTierBadge = 'completionist';
  if (episode === 1 || episode === 6) {
    evTierBadge = 'core';
  } else if (episode === 5) {
    evTierBadge = 'completionist';
  } else if (episode === 2) {
    evTierBadge = 'useful';
  } else if (episode === 3) {
    if (entry.evTier === 1 && !zoneSufficient && (spreadKm === null || spreadKm >= 140) && avgEv >= 55) {
      evTierBadge = 'core';
    } else if (!zoneSufficient && avgEv >= 40) {
      evTierBadge = 'useful';
    } else {
      evTierBadge = 'completionist';
    }
  } else if (episode === 4) {
    if (!zoneSufficient && spreadKm !== null && spreadKm >= 160 && avgEv >= 55) {
      evTierBadge = 'useful';
    } else {
      evTierBadge = 'completionist';
    }
  }

  return { deckEvScore, evTierBadge };
}

async function main() {
  const root = process.cwd();
  const countriesPath = path.join(root, 'data', 'countries.json');
  const countries = JSON.parse(await fs.readFile(countriesPath, 'utf8'));
  const compWeights = JSON.parse(await fs.readFile(path.join(root, 'data', 'comp-map-weights.json'), 'utf8')).countries || {};
  const editorial = JSON.parse(await fs.readFile(path.join(root, 'data', 'country-editorial.json'), 'utf8')).countries || {};

  const sortedCountries = [...countries].sort((a, b) => {
    const diff = getCountrySortKey(a) - getCountrySortKey(b);
    if (diff !== 0) return diff;
    return a.country.localeCompare(b.country);
  });

  const baseScoreBySlug = new Map();
  const ep3ScoreBySlug = new Map();
  const ep4ScoreBySlug = new Map();
  const rawDecks = [];

  for (const entry of sortedCountries) {
    const quizPath = path.join(root, entry.file);
    const quiz = JSON.parse(await fs.readFile(quizPath, 'utf8'));
    const lens = entry.availablePrefixLens || [entry.defaultPrefixLen || 1];
    const numLens = lens.filter((x) => typeof x === 'number');
    const shortName = entry.shortName || entry.country;
    const continent = getCountryContinent(entry.slug);
    const mobileDominated = Boolean(
      /mobile.*dominat|mostly mobile|only.*mobile/i.test(entry.ignoreNote || '') ||
        entry.slug === 'co' ||
        entry.slug === 'ph'
    );

    const groupsAtL0 = buildGroups(quiz.features, lens[0]);
    const allL0Prefixes = groupsAtL0.map((g) => g.prefix);
    const hasMultiL0 = groupsAtL0.some((g) => g.features.length > 1);
    const isEp1 = entry.evTier === 1 || EPISODE_1_STAPLES.has(entry.slug);

    // Principled per-episode moving-duel utility scores
    const ed = editorial[entry.slug] || {};
    const compW = compWeights[entry.slug]?.blendedWeight;
    const mapW = Math.max(ed.mapWeightFloor ?? 0, Number.isFinite(compW) && compW > 0 ? compW : (ed.mapWeight ?? 0.5));
    const find = ed.findability ?? entry.findability ?? 0.6;
    const tier = entry.evTier || 2;
    const tierMult = tier === 1 ? 1.35 : tier === 2 ? 0.85 : 0.25;

    baseScoreBySlug.set(
      entry.slug,
      10000 - (DEFAULT_RANK_BY_SLUG.get(entry.slug) || 99) * 100
    );

    const mainF = quiz.features.filter((f) => !f.inset && Array.isArray(f.label));
    const mainL0Groups = buildGroups(mainF, lens[0]);
    let pop0 = 0;
    let sp0 = 0;
    for (const g of mainL0Groups) {
      if (g.features.length < 2) continue;
      const gp = g.features.reduce((s, f) => s + (f.pop || 10000), 0);
      const cx = g.features.reduce((s, f) => s + f.label[0] * (f.pop || 10000), 0) / gp;
      const cy = g.features.reduce((s, f) => s + f.label[1] * (f.pop || 10000), 0) / gp;
      for (const f of g.features) {
        const d = Math.hypot((f.label[0] - cx) * 111 * Math.cos((cy * Math.PI) / 180), (f.label[1] - cy) * 111);
        sp0 += d * (f.pop || 10000);
      }
      pop0 += gp;
    }
    const meanL0SpreadKm = pop0 > 0 ? sp0 / pop0 : 40;
    const ep3PatternMult = entry.noNumericPattern || entry.noZoneView ? 0.07 : 1.0;
    ep3ScoreBySlug.set(
      entry.slug,
      mapW * find * (0.35 * Math.min(420, meanL0SpreadKm) + 0.65 * 220) * tierMult * ep3PatternMult
    );

    const gEvVals = Object.values(quiz.groupEv || {});
    const meanL1SpreadKm = gEvVals.length ? gEvVals.reduce((s, v) => s + (v.spreadKm || 0), 0) / gEvVals.length : 30;
    const subscriber3dMult = entry.slug === 'au' ? 0.35 : 1.0;
    ep4ScoreBySlug.set(
      entry.slug,
      ((mapW * find * (meanL1SpreadKm + 10)) / Math.pow(Math.max(40, quiz.features.length), 0.95)) *
        tierMult *
        subscriber3dMult
    );

    // 1. Overview / 1-Digit Deck (<slug>:d1)
    const d1IsDetailed = Boolean(entry.noZoneView || !hasMultiL0);
    const d1CardCount = d1IsDetailed ? quiz.features.length : groupsAtL0.length;
    if (!(entry.noNumericPattern && !entry.noZoneView)) {
      const epId = isEp1 ? 1 : 2;
      const evMeta = computeDeckEvMeta({ episode: epId, entry, quiz, features: quiz.features });
      rawDecks.push({
        id: `${entry.slug}:d1`,
        episode: epId,
        slug: entry.slug,
        country: entry.country,
        shortName,
        flag: entry.flag || '',
        callingCode: entry.callingCode || '',
        title: entry.slug === 'ca'
          ? `${shortName} · All Codes`
          : entry.noZoneView
            ? `${shortName} · Major Codes`
            : `${shortName} · 1-Digit`,
        subtitle: d1IsDetailed ? `${d1CardCount} codes` : `${d1CardCount} zones`,
        kind: 'overview',
        effectiveDigit: 1,
        cardCount: d1CardCount,
        deckEvScore: evMeta.deckEvScore,
        evTierBadge: evMeta.evTierBadge,
        selector: {
          type: 'country-prefix',
          slug: entry.slug,
          level: d1IsDetailed ? 'detailed' : 'zones',
          prefixLen: entry.noZoneView ? entry.defaultPrefixLen ?? lens[0] : lens[0],
          prefixes: allL0Prefixes,
        },
        metrics: {
          cardCount: d1CardCount,
          bboxArea: approxAreaMetric(quiz.features),
          evTier: entry.evTier || 2,
          svRating: entry.svRating || 'Medium',
          continent,
          mobileDominated,
        },
      });
    }

    // 2. Subdivision Decks -> Episode 3 & Precision Decks -> Episode 4
    if (numLens.length >= 2) {
      const groupsAtL1 = buildGroups(quiz.features, numLens[1]);

      for (const g1 of groupsAtL0) {
        const childGroups = groupsAtL1.filter((g2) =>
          g2.features.some((f) => g1.featureKeys.has(f.key))
        );
        if (childGroups.length >= 2) {
          const regionLabel = quiz.groupNames?.[g1.prefix] || '';
          const evMeta = computeDeckEvMeta({ episode: 3, entry, quiz, features: g1.features, groupPrefix: g1.prefix });
          rawDecks.push({
            id: `${entry.slug}:d2:${g1.prefix}`,
            episode: 3,
            slug: entry.slug,
            country: entry.country,
            shortName,
            flag: entry.flag || '',
            callingCode: entry.callingCode || '',
            title: `${shortName} · ${g1.prefix}x`,
            subtitle: `${childGroups.length} sub-zones`,
            ...(regionLabel ? { regionLabel } : {}),
            kind: 'subzones',
            effectiveDigit: 2,
            cardCount: childGroups.length,
            deckEvScore: evMeta.deckEvScore,
            evTierBadge: evMeta.evTierBadge,
            selector: {
              type: 'country-prefix',
              slug: entry.slug,
              level: 'zones',
              prefixLen: numLens[1],
              prefixes: childGroups.map((c) => c.prefix),
            },
            metrics: {
              cardCount: childGroups.length,
              bboxArea: approxAreaMetric(g1.features),
              evTier: entry.evTier || 2,
              svRating: entry.svRating || 'Medium',
              continent,
              mobileDominated,
            },
          });

          if (g1.features.length > childGroups.length) {
            const evMetaD3 = computeDeckEvMeta({ episode: 4, entry, quiz, features: g1.features, groupPrefix: g1.prefix });
            rawDecks.push({
              id: `${entry.slug}:d3:${g1.prefix}`,
              episode: 4,
              slug: entry.slug,
              country: entry.country,
              shortName,
              flag: entry.flag || '',
              callingCode: entry.callingCode || '',
              title: `${shortName} · ${g1.label} (3-Digit)`,
              subtitle: `All ${g1.features.length} codes`,
              ...(regionLabel ? { regionLabel } : {}),
              kind: 'zone-detail',
              effectiveDigit: 3,
              cardCount: g1.features.length,
              deckEvScore: evMetaD3.deckEvScore,
              evTierBadge: evMetaD3.evTierBadge,
              selector: {
                type: 'country-prefix',
                slug: entry.slug,
                level: 'detailed',
                prefixLen: numLens[0],
                prefixes: [g1.prefix],
              },
              metrics: {
                cardCount: g1.features.length,
                bboxArea: approxAreaMetric(g1.features),
                evTier: entry.evTier || 2,
                svRating: entry.svRating || 'Medium',
                continent,
                mobileDominated,
              },
            });
          }
        }
      }

      for (const g2 of groupsAtL1) {
        if (g2.features.length < 2) continue;
        const regionLabel = quiz.groupNames?.[g2.prefix] || '';
        const evMeta = computeDeckEvMeta({ episode: 4, entry, quiz, features: g2.features, groupPrefix: g2.prefix });
        rawDecks.push({
          id: `${entry.slug}:g:${g2.prefix}`,
          episode: 4,
          slug: entry.slug,
          country: entry.country,
          shortName,
          flag: entry.flag || '',
          callingCode: entry.callingCode || '',
          title: `${shortName} · ${g2.label}`,
          subtitle: `${g2.features.length} codes`,
          ...(regionLabel ? { regionLabel } : {}),
          kind: 'group',
          effectiveDigit: 3,
          cardCount: g2.features.length,
          deckEvScore: evMeta.deckEvScore,
          evTierBadge: evMeta.evTierBadge,
          selector: {
            type: 'country-prefix',
            slug: entry.slug,
            level: 'detailed',
            prefixLen: numLens[1],
            prefixes: [g2.prefix],
          },
          metrics: {
            cardCount: g2.features.length,
            bboxArea: approxAreaMetric(g2.features),
            evTier: entry.evTier || 2,
            svRating: entry.svRating || 'Medium',
            continent,
            mobileDominated,
          },
        });
      }
    } else {
      for (const g of groupsAtL0) {
        if (g.features.length < 2) continue;
        const regionLabel = quiz.groupNames?.[g.prefix] || '';
        const evMeta = computeDeckEvMeta({ episode: 3, entry, quiz, features: g.features, groupPrefix: g.prefix });
        rawDecks.push({
          id: `${entry.slug}:g:${g.prefix}`,
          episode: 3,
          slug: entry.slug,
          country: entry.country,
          shortName,
          flag: entry.flag || '',
          callingCode: entry.callingCode || '',
          title: `${shortName} · ${g.label}`,
          subtitle: `${g.features.length} codes`,
          ...(regionLabel ? { regionLabel } : {}),
          kind: 'group',
          effectiveDigit: 2,
          cardCount: g.features.length,
          deckEvScore: evMeta.deckEvScore,
          evTierBadge: evMeta.evTierBadge,
          selector: {
            type: 'country-prefix',
            slug: entry.slug,
            level: 'detailed',
            prefixLen: lens[0],
            prefixes: [g.prefix],
          },
          metrics: {
            cardCount: g.features.length,
            bboxArea: approxAreaMetric(g.features),
            evTier: entry.evTier || 2,
            svRating: entry.svRating || 'Medium',
            continent,
            mobileDominated,
          },
        });
      }
    }

    const groupsAtL1All = numLens.length >= 2 ? buildGroups(quiz.features, numLens[1]) : [];
    const l1Spreads = groupsAtL1All
      .map((g) => quiz.groupEv?.[g.prefix]?.spreadKm)
      .filter((x) => typeof x === 'number')
      .sort((a, b) => a - b);
    const medianL1SpreadKm = l1Spreads.length ? l1Spreads[Math.floor(l1Spreads.length / 2)] : null;
    const useL1ZoneBlitz =
      numLens.length >= 2 &&
      groupsAtL1All.length >= 50 &&
      medianL1SpreadKm !== null &&
      medianL1SpreadKm <= 35;

    // 3. Full-Country Final Exam -> Episode 5 (plus 2-Digit Exam for all multi-level 3-digit countries)
    if (numLens.length >= 2 && groupsAtL1All.length >= 6 && groupsAtL1All.length < quiz.features.length) {
      const evMeta2d = computeDeckEvMeta({ episode: 5, entry, quiz, features: quiz.features });
      rawDecks.push({
        id: `${entry.slug}:exam2d`,
        episode: 5,
        slug: entry.slug,
        country: entry.country,
        shortName,
        flag: entry.flag || '',
        callingCode: entry.callingCode || '',
        title: `${shortName} · 2-Digit Exam`,
        subtitle: `All ${groupsAtL1All.length} 2-digit zones`,
        kind: 'exam',
        effectiveDigit: 2,
        cardCount: groupsAtL1All.length,
        deckEvScore: evMeta2d.deckEvScore,
        evTierBadge: entry.evTier === 1 ? 'useful' : evMeta2d.evTierBadge,
        selector: {
          type: 'country-prefix',
          slug: entry.slug,
          level: 'zones',
          prefixLen: numLens[1],
          prefixes: groupsAtL1All.map((g) => g.prefix),
        },
        metrics: {
          cardCount: groupsAtL1All.length,
          bboxArea: approxAreaMetric(quiz.features),
          evTier: entry.evTier || 2,
          svRating: entry.svRating || 'Medium',
          continent,
          mobileDominated,
        },
      });
    }

    if (quiz.features.length > d1CardCount) {
      const evMeta = computeDeckEvMeta({ episode: 5, entry, quiz, features: quiz.features });
      rawDecks.push({
        id: `${entry.slug}:exam`,
        episode: 5,
        slug: entry.slug,
        country: entry.country,
        shortName,
        flag: entry.flag || '',
        callingCode: entry.callingCode || '',
        title: `${shortName} · Final Exam`,
        subtitle: `All ${quiz.features.length} codes`,
        kind: 'exam',
        effectiveDigit: 9,
        cardCount: quiz.features.length,
        deckEvScore: evMeta.deckEvScore,
        evTierBadge: evMeta.evTierBadge,
        selector: {
          type: 'country-prefix',
          slug: entry.slug,
          level: 'detailed',
          prefixLen: lens[0],
          prefixes: allL0Prefixes,
        },
        metrics: {
          cardCount: quiz.features.length,
          bboxArea: approxAreaMetric(quiz.features),
          evTier: entry.evTier || 2,
          svRating: entry.svRating || 'Medium',
          continent,
          mobileDominated,
        },
      });
    }

    // 4. Episode 6: Essentials Blitz Waves (<slug>:blitz, :blitz2, :blitz3, :blitz4)
    if (useL1ZoneBlitz && ((entry.evTier || 2) <= 2 || entry.slug === 'ph')) {
      const rankedZones = groupsAtL1All
        .map((g) => ({
          g,
          l0: g.prefix.slice(0, numLens[0]),
          sumPts: g.features.reduce((s, f) => s + (f.evPts || 0), 0),
          maxEv: Math.max(...g.features.map((f) => f.evScore || 0)),
        }))
        .sort(
          (a, b) =>
            b.sumPts - a.sumPts ||
            b.maxEv - a.maxEv ||
            a.g.prefix.localeCompare(b.g.prefix, undefined, { numeric: true })
        );

      const waveSizes = [15, 15, 15, 15];
      const totalWaves = Math.min(waveSizes.length, Math.floor(rankedZones.length / 15));
      const usedPrefixes = new Set();
      let rankCursor = 0;

      for (let w = 0; w < totalWaves; w++) {
        const targetCount = waveSizes[w];
        const picked = [];
        if (w === 0) {
          const perL0Count = new Map();
          for (const item of rankedZones) {
            const cnt = perL0Count.get(item.l0) || 0;
            if (cnt >= 3) continue;
            picked.push(item.g);
            usedPrefixes.add(item.g.prefix);
            perL0Count.set(item.l0, cnt + 1);
            if (picked.length >= targetCount) break;
          }
        }
        if (picked.length < targetCount) {
          for (const item of rankedZones) {
            if (usedPrefixes.has(item.g.prefix)) continue;
            picked.push(item.g);
            usedPrefixes.add(item.g.prefix);
            if (picked.length >= targetCount) break;
          }
        }
        if (picked.length < targetCount) break;

        const startRank = rankCursor + 1;
        const endRank = rankCursor + picked.length;
        rankCursor = endRank;

        const pickedFeatures = picked.flatMap((g) => g.features);
        const evMeta = computeDeckEvMeta({ episode: 6, entry, quiz, features: pickedFeatures });
        const waveBadge =
          w === 0
            ? 'core'
            : w === 1
              ? 'useful'
              : evMeta.deckEvScore >= 45
                ? 'useful'
                : 'completionist';

        rawDecks.push({
          id: w === 0 ? `${entry.slug}:blitz` : `${entry.slug}:blitz${w + 1}`,
          episode: 6,
          sortOrder: 10 + w + 1,
          slug: entry.slug,
          country: entry.country,
          shortName,
          flag: entry.flag || '',
          callingCode: entry.callingCode || '',
          title: `${shortName} · Essentials ${w + 1} (2-Digit)`,
          subtitle: w === 0 ? `Top ${picked.length} 2-digit zones` : `#${startRank}–${endRank} 2-digit zones`,
          kind: 'blitz',
          effectiveDigit: 2,
          cardCount: picked.length,
          deckEvScore: evMeta.deckEvScore,
          evTierBadge: waveBadge,
          selector: {
            type: 'country-prefix',
            slug: entry.slug,
            level: 'zones',
            prefixLen: numLens[1],
            prefixes: picked.map((g) => g.prefix),
          },
          metrics: {
            cardCount: picked.length,
            bboxArea: approxAreaMetric(pickedFeatures),
            evTier: entry.evTier || 2,
            svRating: entry.svRating || 'Medium',
            continent,
            mobileDominated,
          },
        });
      }
    } else if (quiz.features.length >= 25 && ((entry.evTier || 2) <= 2 || entry.slug === 'ph')) {
      const featToL0 = new Map();
      for (const g of groupsAtL0) {
        for (const f of g.features) featToL0.set(f.key, g.prefix);
      }
      // Learn-first order straight from the value model (compute-code-ev.mjs): value per effort,
      // discounted when neighboring an earlier pick so each wave spreads across the country.
      const ranked = [...quiz.features].sort(
        (a, b) => (a.evRank ?? 1e9) - (b.evRank ?? 1e9) || (b.evPts || 0) - (a.evPts || 0)
      );
      const waveSizes = [quiz.features.length >= 60 ? 15 : 12];
      if (quiz.features.length >= 45) waveSizes.push(15);
      if (quiz.features.length >= 65) waveSizes.push(15);
      if (quiz.features.length >= 200) waveSizes.push(15);

      const totalWaves = waveSizes.length;
      const usedKeys = new Set();
      let rankCursor = 0;

      for (let w = 0; w < totalWaves; w++) {
        const targetCount = waveSizes[w];
        const picked = [];
        if (w === 0) {
          const perZoneCount = new Map();
          for (const f of ranked) {
            const zp = featToL0.get(f.key) || '_';
            const cnt = perZoneCount.get(zp) || 0;
            if (cnt >= 5) continue;
            picked.push(f);
            usedKeys.add(f.key);
            perZoneCount.set(zp, cnt + 1);
            if (picked.length >= targetCount) break;
          }
        }
        if (picked.length < targetCount) {
          for (const f of ranked) {
            if (usedKeys.has(f.key)) continue;
            picked.push(f);
            usedKeys.add(f.key);
            if (picked.length >= targetCount) break;
          }
        }
        if (picked.length < targetCount) break;

        const startRank = rankCursor + 1;
        const endRank = rankCursor + picked.length;
        rankCursor = endRank;

        const evMeta = computeDeckEvMeta({ episode: 6, entry, quiz, features: picked });
        const waveBadge =
          w === 0
            ? 'core'
            : w === 1
              ? 'useful'
              : evMeta.deckEvScore >= 45
                ? 'useful'
                : 'completionist';

        rawDecks.push({
          id: w === 0 ? `${entry.slug}:blitz` : `${entry.slug}:blitz${w + 1}`,
          episode: 6,
          sortOrder: 10 + w + 1,
          slug: entry.slug,
          country: entry.country,
          shortName,
          flag: entry.flag || '',
          callingCode: entry.callingCode || '',
          title: totalWaves > 1 ? `${shortName} · Essentials ${w + 1}` : `${shortName} · Essentials`,
          subtitle: w === 0 ? `Top ${picked.length} codes` : `#${startRank}–${endRank} codes`,
          kind: 'blitz',
          effectiveDigit: 8,
          cardCount: picked.length,
          deckEvScore: evMeta.deckEvScore,
          evTierBadge: waveBadge,
          selector: {
            type: 'country-prefix',
            slug: entry.slug,
            level: 'detailed',
            prefixLen: lens[0],
            prefixes: allL0Prefixes,
            featureKeys: picked.map((f) => f.key),
          },
          metrics: {
            cardCount: picked.length,
            bboxArea: approxAreaMetric(picked),
            evTier: entry.evTier || 2,
            svRating: entry.svRating || 'Medium',
            continent,
            mobileDominated,
          },
        });
      }
    }

    // 4b. Episode 6: 2-Digit Essentials Waves for non-L1-blitz multi-level 3-digit countries
    if (!useL1ZoneBlitz && numLens.length >= 2 && groupsAtL1All.length >= 18) {
      const rankedZones = groupsAtL1All
        .map((g) => ({
          g,
          l0: g.prefix.slice(0, numLens[0]),
          sumPts: g.features.reduce((s, f) => s + (f.evPts || 0), 0),
          maxEv: Math.max(...g.features.map((f) => f.evScore || 0)),
        }))
        .sort(
          (a, b) =>
            b.sumPts - a.sumPts ||
            b.maxEv - a.maxEv ||
            a.g.prefix.localeCompare(b.g.prefix, undefined, { numeric: true })
        );

      const waveSizes =
        groupsAtL1All.length >= 50
          ? [15, 15, 15]
          : groupsAtL1All.length >= 35
            ? [15, 15]
            : [12];
      const usedPrefixes = new Set();
      let rankCursor = 0;

      for (let w = 0; w < waveSizes.length; w++) {
        const targetCount = waveSizes[w];
        const picked = [];
        if (w === 0) {
          const perL0Count = new Map();
          for (const item of rankedZones) {
            const cnt = perL0Count.get(item.l0) || 0;
            if (cnt >= 3) continue;
            picked.push(item.g);
            usedPrefixes.add(item.g.prefix);
            perL0Count.set(item.l0, cnt + 1);
            if (picked.length >= targetCount) break;
          }
        }
        if (picked.length < targetCount) {
          for (const item of rankedZones) {
            if (usedPrefixes.has(item.g.prefix)) continue;
            picked.push(item.g);
            usedPrefixes.add(item.g.prefix);
            if (picked.length >= targetCount) break;
          }
        }
        if (picked.length < targetCount) break;

        const startRank = rankCursor + 1;
        const endRank = rankCursor + picked.length;
        rankCursor = endRank;

        const pickedFeatures = picked.flatMap((g) => g.features);
        const evMeta = computeDeckEvMeta({ episode: 6, entry, quiz, features: pickedFeatures });
        const waveBadge =
          w === 0 && (entry.evTier || 2) <= 1
            ? 'core'
            : w <= 1 && (entry.evTier || 2) <= 2
              ? 'useful'
              : 'completionist';

        rawDecks.push({
          id: w === 0 ? `${entry.slug}:blitz2d` : `${entry.slug}:blitz2d${w + 1}`,
          episode: 6,
          sortOrder: w + 1,
          slug: entry.slug,
          country: entry.country,
          shortName,
          flag: entry.flag || '',
          callingCode: entry.callingCode || '',
          title:
            waveSizes.length === 1
              ? `${shortName} · 2-Digit Essentials`
              : `${shortName} · 2-Digit Essentials ${w + 1}`,
          subtitle: w === 0 ? `Top ${picked.length} 2-digit zones` : `#${startRank}–${endRank} 2-digit zones`,
          kind: 'blitz',
          effectiveDigit: 2,
          cardCount: picked.length,
          deckEvScore: evMeta.deckEvScore,
          evTierBadge: waveBadge,
          selector: {
            type: 'country-prefix',
            slug: entry.slug,
            level: 'zones',
            prefixLen: numLens[1],
            prefixes: picked.map((g) => g.prefix),
          },
          metrics: {
            cardCount: picked.length,
            bboxArea: approxAreaMetric(pickedFeatures),
            evTier: entry.evTier || 2,
            svRating: entry.svRating || 'Medium',
            continent,
            mobileDominated,
          },
        });
      }
    }

    // 5. Curated USA themed decks (Episode 6)
    if (entry.slug === 'us') {
      const primaryCode = (f) => String(f.code || '').split('/')[0];
      const rotaryPulses = (code) =>
        [...code].reduce((sum, d) => sum + (d === '0' ? 10 : Number(d)), 0);
      const approxPolygonArea = (f) => {
        let area = 0;
        for (const poly of f.geometry?.coordinates || []) {
          const ring = poly?.[0] || [];
          if (ring.length < 3) continue;
          let a = 0;
          let latSum = 0;
          for (let i = 0; i < ring.length - 1; i++) {
            a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
            latSum += ring[i][1];
          }
          const midLat = latSum / Math.max(1, ring.length - 1);
          area += Math.abs(a / 2) * Math.max(0.15, Math.cos((midLat * Math.PI) / 180));
        }
        return area;
      };

      const byPrimary = new Map(quiz.features.map((f) => [primaryCode(f), f]));
      const pickByPrimary = (codes) => codes.map((c) => byPrimary.get(c)).filter(Boolean);

      const singleStates = pickByPrimary([
        '207', '401', '603', '802', '302', '202', '304',
        '605', '701', '208', '307', '406', '808', '907',
      ]);
      const bigRural = [...quiz.features]
        .sort((a, b) => approxPolygonArea(b) - approxPolygonArea(a))
        .slice(0, 15);
      const palindromesClassic = quiz.features
        .filter((f) => {
          const c = primaryCode(f);
          return c.length === 3 && c[0] === c[2] && (c[1] === '0' || c[1] === '1');
        })
        .sort((a, b) => primaryCode(a).localeCompare(primaryCode(b)));
      const palindromesAll = quiz.features
        .filter((f) => {
          const c = primaryCode(f);
          return c.length === 3 && c[0] === c[2];
        })
        .sort((a, b) => primaryCode(a).localeCompare(primaryCode(b)));
      const rotaryX1X = quiz.features
        .filter((f) => {
          const c = primaryCode(f);
          return c.length === 3 && c[1] === '1';
        })
        .sort(
          (a, b) =>
            rotaryPulses(primaryCode(a)) - rotaryPulses(primaryCode(b)) ||
            (b.evScore || 0) - (a.evScore || 0) ||
            primaryCode(a).localeCompare(primaryCode(b))
        )
        .slice(0, 24);
      const ogHubsX0X = pickByPrimary([
        '201', '203', '205', '206', '301', '303', '305', '402', '404', '405',
        '408', '501', '502', '503', '504', '505', '601', '602', '702', '801',
      ]);
      const statesOnly = quiz.features.filter((f) => f.customGroup !== 'Territories');
      const sortByPrimary = (arr) => [...arr].sort((a, b) => primaryCode(a).localeCompare(primaryCode(b)));

      // 15 pure primary-code locks (zero hidden-overlay traps):
      // 1) NM = 5X5 (505, 575) · 2) All NV = 7XX (702, 775) · 3) All SC = 8XX (803, 843, 864)
      // 4) Every US X04 = South (304 WV, 404 GA, 504 LA, 704 NC, 804 VA, 904 FL)
      // 5) Every US 8X3 = SC/FL (803/843 SC + 813/863 FL)
      const usaHacks = sortByPrimary(
        statesOnly.filter((f) => {
          const p = primaryCode(f);
          if (p.length !== 3) return false;
          return (
            p === '505' ||
            p === '575' ||
            p === '702' ||
            p === '775' ||
            p === '803' ||
            p === '843' ||
            p === '864' ||
            p.slice(1) === '04' ||
            (p[0] === '8' && p[2] === '3')
          );
        })
      );

      // Ordered strictly from Easy -> Medium -> Advanced
      const usThemedSpecs = [
        {
          id: 'us:t:single-states',
          title: `${shortName} · Single-Code States`,
          subtitle: `Easy · ${singleStates.length} whole-state codes`,
          regionLabel: '1 code = 1 entire state: ME, NH, VT, RI, DE, DC, WV, ND, SD, ID, WY, MT, HI, AK',
          evTierBadge: 'core',
          features: singleStates,
        },
        {
          id: 'us:t:big-rural',
          title: `${shortName} · Giant Rural Zones`,
          subtitle: `Easy · Top ${bigRural.length} largest-area codes`,
          regionLabel: 'Rural landmass giants: 907 AK, 406 MT, 775 NV, 307 WY, 575 NM, 928 AZ, 541 OR',
          evTierBadge: 'core',
          features: bigRural,
        },
        {
          id: 'us:t:hacks',
          title: `${shortName} · USA Hacks`,
          subtitle: `Easy/Med · ${usaHacks.length} pure digit-rule locks`,
          regionLabel: 'Zero exceptions: NM = 5X5 · All NV = 7XX · All SC = 8XX · All US X04 = South · All 8X3 = SC/FL',
          evTierBadge: 'core',
          features: usaHacks,
        },
        {
          id: 'us:t:palindromes-classic',
          title: `${shortName} · Classic Palindromes`,
          subtitle: `Med · ${palindromesClassic.length} symmetric X0X / X1X codes`,
          regionLabel: 'Symmetric 1947 codes: 212 NYC, 303 Denver, 404 Atlanta, 505 NM, 707 N. Bay, 808 HI',
          evTierBadge: 'useful',
          features: palindromesClassic,
        },
        {
          id: 'us:t:og-x0x',
          title: `${shortName} · OG Hubs (X0X)`,
          subtitle: `Med · ${ogHubsX0X.length} flagship 1947 X0X hubs`,
          regionLabel: 'Original zero-middle state & metro hubs: 206 Seattle, 301 MD, 305 Miami, 404 Atlanta, 702 Vegas',
          evTierBadge: 'useful',
          features: ogHubsX0X,
        },
        {
          id: 'us:t:rotary',
          title: `${shortName} · OG Rotary (X1X)`,
          subtitle: `Med · ${rotaryX1X.length} fastest-dial 1947 cities`,
          regionLabel: 'Low-pulse rotary OG cities: 212 NYC, 213 LA, 312 Chicago, 214 Dallas, 415 SF, 713 Houston',
          evTierBadge: 'useful',
          features: rotaryX1X,
        },
        {
          id: 'us:t:palindromes',
          title: `${shortName} · All Palindromes`,
          subtitle: `Adv · ${palindromesAll.length} symmetric ABA codes`,
          regionLabel: 'Every symmetric ABA primary code nationwide (pretty codes)',
          evTierBadge: 'useful',
          features: palindromesAll,
        },
      ];

      usThemedSpecs.forEach((spec, idx) => {
        const picked = spec.features;
        const evMeta = computeDeckEvMeta({ episode: 6, entry, quiz, features: picked });
        rawDecks.push({
          id: spec.id,
          episode: 6,
          sortOrder: 10 + idx,
          slug: entry.slug,
          country: entry.country,
          shortName,
          flag: entry.flag || '',
          callingCode: entry.callingCode || '',
          title: spec.title,
          subtitle: spec.subtitle,
          regionLabel: spec.regionLabel,
          kind: 'themed',
          effectiveDigit: 8,
          cardCount: picked.length,
          deckEvScore: evMeta.deckEvScore,
          evTierBadge: spec.evTierBadge,
          selector: {
            type: 'country-prefix',
            slug: entry.slug,
            level: 'detailed',
            prefixLen: lens[0],
            prefixes: allL0Prefixes,
            featureKeys: picked.map((f) => f.key),
          },
          metrics: {
            cardCount: picked.length,
            bboxArea: approxAreaMetric(picked),
            evTier: entry.evTier || 2,
            svRating: entry.svRating || 'Medium',
            continent,
            mobileDominated,
          },
        });
      });
    }
  }

  // World International Dialing (+Dial) decks (Official Street View + China, passive flags + shapes)
  const callingCountries = JSON.parse(
    await fs.readFile(path.join(root, 'data', 'calling-codes-world.json'), 'utf8')
  );
  const ccBySlug = new Map(callingCountries.map((c) => [c.slug, c]));
  const CORE_DIAL_SLUGS = [
    'br', 'jp', 'za', 'fr', 'de', 'gb', 'us', 'ca', 'mx-3digit', 'it-3digit',
    'es-3digit', 'au', 'ru-3digit', 'tr-3digit', 'kr', 'cn', 'in', 'id', 'dk', 'ar-3digit',
  ];
  const ccCoreCountries = CORE_DIAL_SLUGS.map((slug) => ccBySlug.get(slug)).filter(Boolean);
  const ccEuCountries = callingCountries.filter((c) => (c.continent || getCountryContinent(c.slug)) === 'Europe');
  const ccAmericasCountries = callingCountries.filter((c) => (c.continent || getCountryContinent(c.slug)) === 'Americas');
  const ccApacCountries = callingCountries.filter((c) => (c.continent || getCountryContinent(c.slug)) === 'Asia-Pacific');
  const ccAfricaCountries = callingCountries.filter((c) => (c.continent || getCountryContinent(c.slug)) === 'Africa');

  const worldCcSpecs = [
    {
      id: 'world:cc:core',
      episode: 1,
      title: 'Intl. Dialing · Core',
      subtitle: `Top ${ccCoreCountries.length} countries`,
      countries: ccCoreCountries,
      evTierBadge: 'core',
      deckEvScore: 90,
      continent: 'World',
    },
    {
      id: 'world:cc:eu',
      episode: 2,
      title: 'Intl. Dialing · Europe',
      subtitle: `${ccEuCountries.length} countries`,
      countries: ccEuCountries,
      evTierBadge: 'core',
      deckEvScore: 88,
      continent: 'Europe',
    },
    {
      id: 'world:cc:americas',
      episode: 2,
      title: 'Intl. Dialing · Americas',
      subtitle: `${ccAmericasCountries.length} countries`,
      countries: ccAmericasCountries,
      evTierBadge: 'useful',
      deckEvScore: 78,
      continent: 'Americas',
    },
    {
      id: 'world:cc:apac',
      episode: 2,
      title: 'Intl. Dialing · Asia-Pacific',
      subtitle: `${ccApacCountries.length} countries`,
      countries: ccApacCountries,
      evTierBadge: 'useful',
      deckEvScore: 76,
      continent: 'Asia-Pacific',
    },
    {
      id: 'world:cc:africa',
      episode: 2,
      title: 'Intl. Dialing · Africa',
      subtitle: `${ccAfricaCountries.length} countries`,
      countries: ccAfricaCountries,
      evTierBadge: 'useful',
      deckEvScore: 77,
      continent: 'Africa',
    },
    {
      id: 'world:cc:all',
      episode: 5,
      title: 'Intl. Dialing · All SV',
      subtitle: `All ${callingCountries.length} countries`,
      countries: callingCountries,
      evTierBadge: 'useful',
      deckEvScore: 84,
      continent: 'World',
    },
  ];

  for (const spec of worldCcSpecs) {
    const picked = spec.countries;
    const continents = [...new Set(picked.map((c) => c.continent || getCountryContinent(c.slug)))];
    rawDecks.push({
      id: spec.id,
      episode: spec.episode,
      slug: 'world',
      country: 'International Dialing',
      shortName: '+Dial',
      flag: '🌍',
      callingCode: '+XX',
      title: spec.title,
      subtitle: spec.subtitle,
      kind: 'calling-codes',
      effectiveDigit: 1,
      cardCount: picked.length,
      deckEvScore: spec.deckEvScore,
      evTierBadge: spec.evTierBadge,
      selector: {
        type: 'world-calling-codes',
        slug: 'world',
        level: 'detailed',
        prefixLen: 'custom',
        prefixes: continents,
        featureKeys: picked.map((c) => c.slug),
      },
      metrics: {
        cardCount: picked.length,
        bboxArea: 1000,
        evTier: 1,
        svRating: 'High',
        continent: spec.continent,
        mobileDominated: false,
      },
    });
  }

  // Sort within each episode & assign sequential levelNum 1..N
  const decks = [];
  for (const ep of EPISODES) {
    const epDecks = rawDecks
      .filter((d) => d.episode === ep.id)
      .sort((a, b) => {
        const wa = a.slug === 'world' ? 1 : 0;
        const wb = b.slug === 'world' ? 1 : 0;
        if (wa !== wb) return wa - wb;
        if (ep.id === 2) {
          const td = (a.metrics.evTier || 2) - (b.metrics.evTier || 2);
          if (td !== 0) return td;
          if (a.cardCount !== b.cardCount) return a.cardCount - b.cardCount;
        }
        const scoreMap = ep.id === 3 ? ep3ScoreBySlug : ep.id === 4 ? ep4ScoreBySlug : baseScoreBySlug;
        const saCountry = scoreMap.get(a.slug) ?? 0;
        const sbCountry = scoreMap.get(b.slug) ?? 0;
        if (saCountry !== sbCountry) return sbCountry - saCountry;
        const sa = a.sortOrder ?? 999;
        const sb = b.sortOrder ?? 999;
        if (sa !== sb) return sa - sb;
        return a.id.localeCompare(b.id, undefined, { numeric: true });
      });

    epDecks.forEach((d, idx) => {
      delete d.sortOrder;
      d.levelNum = idx + 1;
      decks.push(d);
    });
  }

  const out = {
    version: 1,
    generatedAt: new Date().toISOString(),
    episodes: EPISODES,
    decks,
  };

  const outPath = path.join(root, 'data', 'decks.json');
  await fs.writeFile(outPath, JSON.stringify(out));

  const tierCounts = { core: 0, useful: 0, completionist: 0 };
  for (const d of decks) tierCounts[d.evTierBadge] = (tierCounts[d.evTierBadge] || 0) + 1;

  const bytes = (await fs.stat(outPath)).size;
  console.log(
    `Built ${outPath}: ${decks.length} total decks (${(bytes / 1024).toFixed(1)} KB) · core=${tierCounts.core}, useful=${tierCounts.useful}, completionist=${tierCounts.completionist}`
  );
  for (const ep of EPISODES) {
    const list = decks.filter((d) => d.episode === ep.id);
    const sample = list
      .slice(0, 5)
      .map((d) => `Lv${d.levelNum} ${d.title} (${d.cardCount})`)
      .join(', ');
    console.log(`  Ep ${ep.id} [${list.length} levels]: ${sample}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
