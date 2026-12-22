#!/usr/bin/env node
/**
 * Batch-discovers and imports requested phone-code maps from geo.emily.bz and helloquiz.app:
 * Ukraine, Kazakhstan, Australia, New Zealand, UK, Ireland, Chile, Belgium, Czechia, Slovakia.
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
    slug: 'ua',
    country: 'Ukraine',
    aliases: ['ukraine', 'ukrainian'],
    searchQueries: ['ukraine phone', 'ukraine area code'],
    emilyPaths: ['ukraine/phone-codes', 'ukraine/phone-codes/3-digits'],
    flag: '🇺🇦',
    callingCode: '+380',
    evTier: 1,
    svRating: 'High',
    ignoreNote: '050/063/066/067/068/073/09x (mobile), 0800 (toll-free) — oblast landlines are 03x/04x/051-057/061-065',
    starterRank: 11,
  },
  {
    slug: 'kz',
    country: 'Kazakhstan',
    aliases: ['kazakhstan', 'kazak'],
    searchQueries: ['kazakhstan phone', 'kazakhstan area'],
    emilyPaths: ['kazakhstan/phone-codes'],
    flag: '🇰🇿',
    callingCode: '+7',
    evTier: 1,
    svRating: 'High',
    ignoreNote: '700/701/702/705/707/708/747/771/775-778 (mobile), 800 (toll-free) — regional landlines are 71x/72x',
    starterRank: 12,
  },
  {
    slug: 'au',
    country: 'Australia',
    aliases: ['australia', 'australian'],
    searchQueries: ['australia phone', 'australia area code'],
    emilyPaths: ['australia/phone-codes'],
    flag: '🇦🇺',
    callingCode: '+61',
    evTier: 1,
    svRating: 'Very High',
    ignoreNote: '04x (mobile), 13/1300/1800 (national/toll-free) — geo landlines are 02/03/07/08',
    starterRank: 13,
  },
  {
    slug: 'nz',
    country: 'New Zealand',
    aliases: ['new zealand'],
    searchQueries: ['new zealand phone', 'new zealand area code'],
    emilyPaths: ['new-zealand/phone-codes'],
    flag: '🇳🇿',
    callingCode: '+64',
    evTier: 1,
    svRating: 'Very High',
    ignoreNote: '02x (mobile), 0800/0508 (toll-free) — geo landlines are 03/04/06/07/09',
    starterRank: 14,
  },
  {
    slug: 'gb',
    country: 'United Kingdom',
    aliases: ['united kingdom', 'uk', 'great britain', 'britain', 'england'],
    searchQueries: ['uk phone', 'united kingdom phone', 'great britain phone', 'uk area code', 'england phone'],
    emilyPaths: ['united-kingdom/phone-codes', 'uk/phone-codes'],
    flag: '🇬🇧',
    callingCode: '+44',
    evTier: 2,
    svRating: 'Very High',
    ignoreNote: '07x (mobile), 0800/0808/084x/087x/03x (non-geo) — geo landlines are 01x/02x',
    starterRank: 99,
  },
  {
    slug: 'ie',
    country: 'Ireland',
    aliases: ['ireland', 'irish'],
    searchQueries: ['ireland phone', 'ireland area code'],
    emilyPaths: ['ireland/phone-codes'],
    flag: '🇮🇪',
    callingCode: '+353',
    evTier: 2,
    svRating: 'High',
    ignoreNote: '083/085/086/087/089 (mobile), 1800/0818 (non-geo) — geo landlines are 01/02x/04x/05x/06x/07x/09x',
    starterRank: 99,
  },
  {
    slug: 'cl',
    country: 'Chile',
    aliases: ['chile', 'chilean'],
    searchQueries: ['chile phone', 'chile area code'],
    emilyPaths: ['chile/phone-codes'],
    flag: '🇨🇱',
    callingCode: '+56',
    evTier: 2,
    svRating: 'High',
    ignoreNote: '9 xxxx xxxx (mobile), 600/800 (toll-free) — landlines are 2 (Santiago) + 3x/4x/5x/6x/7x',
    starterRank: 99,
  },
  {
    slug: 'be',
    country: 'Belgium',
    aliases: ['belgium', 'belgian'],
    searchQueries: ['belgium phone', 'belgium area code'],
    emilyPaths: ['belgium/phone-codes'],
    flag: '🇧🇪',
    callingCode: '+32',
    evTier: 2,
    svRating: 'High',
    ignoreNote: '045x–049x (mobile — watch 04 Liège!), 0800/070/090x (non-geo)',
    starterRank: 99,
  },
  {
    slug: 'cz',
    country: 'Czechia',
    aliases: ['czechia', 'czech'],
    searchQueries: ['czechia phone', 'czech republic phone', 'czech phone'],
    emilyPaths: ['czechia/phone-codes', 'czech-republic/phone-codes'],
    flag: '🇨🇿',
    callingCode: '+420',
    evTier: 2,
    svRating: 'High',
    ignoreNote: '60x, 70x–79x (mobile), 800 (toll-free) — regional landlines are 2 (Prague) + 3x/4x/5x',
    starterRank: 99,
  },
  {
    slug: 'sk',
    country: 'Slovakia',
    aliases: ['slovakia', 'slovak'],
    searchQueries: ['slovakia phone', 'slovakia area code'],
    emilyPaths: ['slovakia/phone-codes'],
    flag: '🇸🇰',
    callingCode: '+421',
    evTier: 2,
    svRating: 'High',
    ignoreNote: '09xx (mobile), 0800/0850 (non-geo) — regional landlines are 02 (Bratislava) + 03x/04x/05x',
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
  if (/(postal|post ?code|zip|license|plate|highway|motorway|road|route|flag|capital)/i.test(t)) {
    return true;
  }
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
  const hasPhone = /(phone|area ?code|prefix|dial|telecom|calling)/i.test(t);
  return hasCountry && hasPhone;
}

function validateDigitQuestions(codes) {
  if (!codes || codes.length < 3) return false;
  const withDigits = codes.filter((c) => /\d/.test(c));
  if (withDigits.length / codes.length < 0.85) return false;
  const lens = withDigits.map((c) => c.match(/\d+/)[0].length).sort((a, b) => a - b);
  const medianLen = lens[Math.floor(lens.length / 2)];
  return medianLen >= 1 && medianLen <= 5;
}

function scoreCandidate(title, count, target) {
  let s = 100;
  const t = String(title || '').toLowerCase();
  if (t.includes('2 digit') || t.includes('3 digit')) s += 40;
  if (count >= 4 && count <= 200) s += 50 + Math.min(40, count);
  else if (count > 200) s += 25;
  if (t.startsWith(target.country.toLowerCase())) s += 20;
  return s;
}

function computePrefixPlan(features) {
  const sharedLen = getSharedLeadingPrefix(features).length;
  const typLen = getTypicalCodeLen(features);
  let { defaultPrefixLen, availablePrefixLens } = choosePrefixOptions(features);

  // Filter out redundant prefix lengths that produce only 1 group due to shared leading digits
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
      g2.size <= 2 &&
      g3.size >= 3 &&
      g3.size <= 35 &&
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

  features.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  const { defaultPrefixLen, availablePrefixLens } = computePrefixPlan(features);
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

  // Refine Greece title cleanly (keeps gr-3digit slug compatible)
  const greece = bySlug.get('gr-3digit');
  if (greece) {
    greece.name = 'Greece — Phone Codes (2xx)';
    greece.shortName = 'Greece';
  }

  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const onlySlug = onlyArg ? onlyArg.slice('--only='.length) : null;
  const activeTargets = onlySlug ? TARGETS.filter((t) => t.slug === onlySlug) : TARGETS;

  const imported = [];
  const notFound = [];

  for (const target of activeTargets) {
    console.log(`\n=== ${target.country} (${target.slug}) ===`);
    const candidates = [];

    // 1. Check geo.emily.bz index + explicit paths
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
          const codes = geoJSONs.map((f) => String(f.properties?.display?.value ?? '').trim());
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

    // 2. Check helloquiz.app search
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
        const codes = questions.map((q) => String(q.question ?? '').trim());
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
          const { defaultPrefixLen, availablePrefixLens } = computePrefixPlan(out.features);
          if (
            out.prefixLen !== defaultPrefixLen ||
            JSON.stringify(out.availablePrefixLens) !== JSON.stringify(availablePrefixLens)
          ) {
            out.prefixLen = defaultPrefixLen;
            out.availablePrefixLens = availablePrefixLens;
            for (const f of out.features) f.prefix = f.codeDigits.slice(0, defaultPrefixLen);
            await fs.writeFile(
              path.resolve(process.cwd(), 'data', `${target.slug}.json`),
              JSON.stringify(out)
            );
          }
          saved = out;
        } else {
          saved = await importHelloQuizCandidate(best, target);
        }
        break;
      } catch (err) {
        console.log(`  failed candidate ${best.url}: ${err.message}`);
      }
    }

    if (!saved) {
      console.log(`  -> NOT FOUND / NO VALID DATASET`);
      notFound.push(target.country);
      bySlug.delete(target.slug);
      await fs.unlink(path.resolve(process.cwd(), 'data', `${target.slug}.json`)).catch(() => {});
      continue;
    }

    const typLen = getTypicalCodeLen(saved.features);
    const sharedLen = getSharedLeadingPrefix(saved.features).length;
    const effDigits = Math.max(1, typLen - sharedLen);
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
      `  -> IMPORTED ${target.slug}: ${saved.features.length} features (effDigits=${effDigits}, prefixLen=${saved.prefixLen}, lens=[${saved.availablePrefixLens.join(',')}], sample=[${sample}])`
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
  console.log('\n=== BATCH SUMMARY ===');
  console.log(`Total countries in catalog: ${updated.length}`);
  console.log(`Imported (${imported.length}): ${imported.join(', ') || 'none'}`);
  console.log(`Not found (${notFound.length}): ${notFound.join(', ') || 'none'}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
