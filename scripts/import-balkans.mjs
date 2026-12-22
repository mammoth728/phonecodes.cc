#!/usr/bin/env node
/**
 * Synthesizes 5 Western Balkans countries using vertex-aligned GADM 4.1 boundaries:
 *   - Bosnia & Herzegovina (ba, +387): 21 codes (FBiH cantons + Brčko + RS subregions)
 *   - Montenegro (me, +382): 10 codes
 *   - North Macedonia (mk, +389): 12 codes
 *   - Kosovo (xk, +383): 7 codes
 *   - Albania (al, +355): 36 codes
 *
 * Reads /tmp/gadm41_*.json (downloaded beforehand) and updates data/countries.json
 * with evTier: 3 (low-priority completionist entries).
 *
 * Run: node scripts/import-balkans.mjs
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  computeBbox,
  findLabelPoint,
  normalizeMultiPolygon,
  round4,
  roundCoords,
} from './import-emily.mjs';
import { simplifyClosedRing } from './build-world-index.mjs';

function normKey(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/[\s\-_.'’\/]/g, '');
}

function simplifyMulti(multiCoords, tol = 0.002) {
  const out = [];
  for (const poly of multiCoords) {
    const rings = [];
    for (let r = 0; r < poly.length; r++) {
      const ring = poly[r];
      if (!Array.isArray(ring) || ring.length < 4) continue;
      if (ring.length > 250) {
        const s = simplifyClosedRing(ring, tol);
        if (s && s.length >= 4) rings.push(s);
        else if (r === 0) rings.push(ring);
      } else {
        rings.push(ring);
      }
    }
    if (rings.length > 0) out.push(rings);
  }
  return roundCoords(out, false);
}

function buildFeature(slug, code, rawFeatures, prefixLen = 2) {
  const merged = [];
  for (const rf of rawFeatures) {
    if (!rf?.geometry) continue;
    merged.push(...normalizeMultiPolygon(rf.geometry));
  }
  const coords = simplifyMulti(merged);
  const bbox = computeBbox(coords);
  const { label, labelRadius } = findLabelPoint(coords);
  return {
    key: `${slug}-${code}`,
    code,
    codeDigits: code,
    prefix: code.slice(0, prefixLen),
    inset: null,
    bbox,
    label,
    labelRadius,
    geometry: {
      type: 'MultiPolygon',
      coordinates: coords,
    },
  };
}

function buildCountryDataset({
  slug,
  country,
  shortName,
  flag,
  callingCode,
  sourceUrl,
  availablePrefixLens,
  defaultPrefixLen,
  noZoneView,
  svRating,
  ignoreNote,
  signNote,
  byCode,
  expectedCodes,
}) {
  for (const code of expectedCodes) {
    if (!byCode.has(code) || !byCode.get(code).length) {
      throw new Error(`Missing source polygons for ${slug} code ${code}`);
    }
  }
  const features = [...byCode.entries()]
    .map(([code, list]) => buildFeature(slug, code, list, defaultPrefixLen))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));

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

  const quizDoc = {
    slug,
    sourceUrl,
    title: `${country} phone codes`,
    prefixLen: defaultPrefixLen,
    availablePrefixLens,
    noZoneView: Boolean(noZoneView),
    antimeridianShifted: false,
    bbox: mainBbox,
    mainBbox,
    features,
  };

  const entry = {
    slug,
    country,
    name: `${country} — Phone Codes`,
    shortName,
    file: `data/${slug}.json`,
    featureCount: features.length,
    defaultPrefixLen,
    availablePrefixLens,
    ...(noZoneView ? { noZoneView: true } : {}),
    sourceUrl,
    flag,
    callingCode,
    evTier: 3,
    svRating,
    ignoreNote,
    signNote,
    starterRank: 99,
  };

  return { quizDoc, entry };
}

async function readGadm(filename) {
  return JSON.parse(await fs.readFile(`/tmp/${filename}`, 'utf8'));
}

async function buildBosnia() {
  const bih2 = await readGadm('gadm41_BIH_2.json');
  const bih3 = await readGadm('gadm41_BIH_3.json');

  const FED_MAP = new Map([
    ['centralbosnia', '030'],
    ['posavina', '031'],
    ['zenicadoboj', '032'],
    ['sarajevo', '033'],
    ['canton10', '034'],
    ['tuzla', '035'],
    ['herzegovinaneretva', '036'],
    ['unasana', '037'],
    ['bosnianpodrinje', '038'],
    ['westherzegovina', '039'],
    ['brcko', '049'],
  ]);

  const RS_MAP = new Map([
    // 050 Mrkonjić Grad
    ['mrkonjicgrad', '050'], ['sipovo', '050'], ['ribnik', '050'], ['jezero', '050'],
    ['kupres', '050'], ['istocnidrvar', '050'], ['petrovac', '050'],
    // 051 Banja Luka
    ['banjaluka', '051'], ['laktasi', '051'], ['bosanskagradiska', '051'], ['prnjavor', '051'],
    ['kotorvaros', '051'], ['celinac', '051'], ['skendervakufknezevo', '051'], ['srbac', '051'],
    // 052 Prijedor
    ['prijedor', '052'], ['novigrad', '052'], ['dubica', '052'], ['bosanskakostajnica', '052'],
    ['krupanauni', '052'], ['ostraluka', '052'],
    // 053 Doboj
    ['doboj', '053'], ['teslic', '053'], ['derventa', '053'], ['bosanskibrod', '053'],
    ['modrica', '053'], ['vukosavlje', '053'], ['petrovo', '053'],
    // 054 Šamac
    ['samac', '054'], ['pelagicevo', '054'], ['donjizabar', '054'],
    // 055 Bijeljina
    ['bijeljina', '055'], ['ugljevik', '055'], ['lopare', '055'],
    // 056 Zvornik
    ['zvornik', '056'], ['bratunac', '056'], ['srebrenica', '056'], ['vlasenica', '056'],
    ['milici', '056'], ['sekovici', '056'], ['osmaci', '056'],
    // 057 East Sarajevo
    ['eastnewsarajevo', '057'], ['pale', '057'], ['sokolac', '057'], ['rogatica', '057'],
    ['hanpijesak', '057'], ['trnovo', '057'], ['istocnailidza', '057'], ['istocnistarigrad', '057'],
    // 058 Foča
    ['foca', '058'], ['visegrad', '058'], ['cajnice', '058'], ['rudo', '058'],
    ['novogorazde', '058'], ['kalinovik', '058'],
    // 059 Trebinje
    ['trebinje', '059'], ['bileca', '059'], ['gacko', '059'], ['nevesinje', '059'],
    ['ljubinje', '059'], ['berkovici', '059'], ['mostar', '059'],
  ]);

  const byCode = new Map();
  const unmapped = [];
  for (const f of bih2.features || []) {
    if (f.properties?.NAME_1 !== 'FederacijaBosnaiHercegovina' && f.properties?.NAME_1 !== 'Brčko') continue;
    const code = FED_MAP.get(normKey(f.properties?.NAME_2));
    if (!code) { unmapped.push(f.properties?.NAME_2); continue; }
    (byCode.get(code) || byCode.set(code, []).get(code)).push(f);
  }
  for (const f of bih3.features || []) {
    if (f.properties?.NAME_1 === 'FederacijaBosnaiHercegovina' || f.properties?.NAME_1 === 'Brčko') continue;
    const code = RS_MAP.get(normKey(f.properties?.NAME_3));
    if (!code) { unmapped.push(f.properties?.NAME_3); continue; }
    (byCode.get(code) || byCode.set(code, []).get(code)).push(f);
  }
  if (unmapped.length) throw new Error(`Unmapped BIH features: ${unmapped.join(', ')}`);

  return buildCountryDataset({
    slug: 'ba',
    country: 'Bosnia & Herzegovina',
    shortName: 'Bosnia',
    flag: '🇧🇦',
    callingCode: '+387',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Bosnia_and_Herzegovina',
    availablePrefixLens: [2],
    defaultPrefixLen: 2,
    noZoneView: false,
    svRating: 'Medium',
    ignoreNote: '06x (mobile — common on signs), 0800 (toll-free) — 03x = Federation of BiH, 049 = Brčko, 05x = Republika Srpska',
    signNote: 'Signs show 033 (Sarajevo), 036 (Mostar), 051 (Banja Luka) — 03x vs 05x cleanly splits Federation vs Republika Srpska.',
    byCode,
    expectedCodes: new Set([...FED_MAP.values(), ...RS_MAP.values()]),
  });
}

async function buildMontenegro() {
  const mne1 = await readGadm('gadm41_MNE_1.json');
  const MAP = new Map([
    ['podgorica', '020'], ['danilovgrad', '020'], ['kolasin', '020'],
    ['bar', '030'], ['ulcinj', '030'],
    ['hercegnovi', '031'],
    ['kotor', '032'], ['tivat', '032'],
    ['budva', '033'],
    ['niksic', '040'], ['pluzine', '040'], ['savnik', '040'],
    ['cetinje', '041'],
    ['bijelopolje', '050'], ['mojkovac', '050'],
    ['berane', '051'], ['plav', '051'], ['rozaje', '051'], ['andrijevica', '051'],
    ['pljevlja', '052'], ['zabljak', '052'],
  ]);
  const byCode = new Map();
  const unmapped = [];
  for (const f of mne1.features || []) {
    const code = MAP.get(normKey(f.properties?.NAME_1));
    if (!code) { unmapped.push(f.properties?.NAME_1); continue; }
    (byCode.get(code) || byCode.set(code, []).get(code)).push(f);
  }
  if (unmapped.length) throw new Error(`Unmapped MNE features: ${unmapped.join(', ')}`);

  return buildCountryDataset({
    slug: 'me',
    country: 'Montenegro',
    shortName: 'Montenegro',
    flag: '🇲🇪',
    callingCode: '+382',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Montenegro',
    availablePrefixLens: [2],
    defaultPrefixLen: 2,
    noZoneView: true,
    svRating: 'Medium',
    ignoreNote: '06x (mobile — 067/068/069 dominate street signs), 0800 (toll-free) — landlines are 020 (Podgorica), 03x (Coast), 04x (Central), 05x (North)',
    signNote: 'Signs usually show 067/068/069 mobile numbers; rare landlines use 020 (Podgorica) or 030–033 along the coast.',
    byCode,
    expectedCodes: new Set(MAP.values()),
  });
}

async function buildNorthMacedonia() {
  const mkd1 = await readGadm('gadm41_MKD_1.json');
  const MAP = new Map([
    // 02 Skopje
    ['aerodrom', '02'], ['aracinovo', '02'], ['butel', '02'], ['cair', '02'], ['centar', '02'],
    ['cucersandevo', '02'], ['gazibaba', '02'], ['gjorcepetrov', '02'], ['ilinden', '02'],
    ['karpos', '02'], ['kiselavoda', '02'], ['petrovec', '02'], ['saraj', '02'],
    ['sopiste', '02'], ['studenicani', '02'], ['sutoorizari', '02'], ['zelenikovo', '02'],
    // 031 Kumanovo
    ['kumanovo', '031'], ['kratovo', '031'], ['krivapalanka', '031'], ['lipkovo', '031'],
    ['rankovce', '031'], ['staronagoricane', '031'],
    // 032 Štip
    ['stip', '032'], ['probistip', '032'], ['radovis', '032'], ['svetinikole', '032'],
    ['karbinci', '032'], ['konce', '032'], ['lozovo', '032'],
    // 033 Kočani
    ['kocani', '033'], ['berovo', '033'], ['delcevo', '033'], ['vinitsa', '033'],
    ['makedonskakamenica', '033'], ['pehcevo', '033'], ['cesinovooblesevo', '033'], ['zrnovci', '033'],
    // 034 Strumica
    ['strumitsa', '034'], ['gevgelija', '034'], ['valandovo', '034'], ['bogdanci', '034'],
    ['bosilovo', '034'], ['stardojran', '034'], ['novoselo', '034'], ['vasilevo', '034'],
    // 042 Gostivar
    ['gostivar', '042'], ['mavrovoandrostusa', '042'], ['vrapciste', '042'],
    // 043 Veles
    ['veles', '043'], ['kavadartsi', '043'], ['negotino', '043'], ['caska', '043'],
    ['demirkapija', '043'], ['gradsko', '043'], ['rosoman', '043'],
    // 044 Tetovo
    ['tetovo', '044'], ['bogovinje', '044'], ['brvenica', '044'], ['jegunovtse', '044'],
    ['tearce', '044'], ['zelino', '044'],
    // 045 Kičevo
    ['kicevo', '045'], ['makedonskibrod', '045'], ['plasnica', '045'],
    // 046 Ohrid
    ['ohrid', '046'], ['struga', '046'], ['debar', '046'], ['centarzupa', '046'],
    ['debarca', '046'], ['vevcani', '046'],
    // 047 Bitola
    ['bitola', '047'], ['resen', '047'], ['demirhisar', '047'], ['mogila', '047'], ['novatsi', '047'],
    // 048 Prilep
    ['prilep', '048'], ['krusevo', '048'], ['dolneni', '048'], ['krivogastani', '048'],
  ]);

  const byCode = new Map();
  const unmapped = [];
  for (const f of mkd1.features || []) {
    if (f.properties?.TYPE_1 === 'Waterbody') continue;
    const code = MAP.get(normKey(f.properties?.NAME_1));
    if (!code) { unmapped.push(f.properties?.NAME_1); continue; }
    (byCode.get(code) || byCode.set(code, []).get(code)).push(f);
  }
  if (unmapped.length) throw new Error(`Unmapped MKD features: ${unmapped.join(', ')}`);

  return buildCountryDataset({
    slug: 'mk',
    country: 'North Macedonia',
    shortName: 'N. Macedonia',
    flag: '🇲🇰',
    callingCode: '+389',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_North_Macedonia',
    availablePrefixLens: [2],
    defaultPrefixLen: 2,
    noZoneView: true,
    svRating: 'Medium',
    ignoreNote: '07x (mobile — common on signs), 0800 (toll-free) — landlines are 02 (Skopje), 03x (East), 04x (West/South)',
    signNote: 'Signs show 02 (Skopje), 03x (East), 04x (West/South), or +389 2/3x/4x. Watch out for 07x mobiles.',
    byCode,
    expectedCodes: new Set(MAP.values()),
  });
}

async function buildKosovo() {
  const xko1 = await readGadm('gadm41_XKO_1.json');
  const MAP = new Map([
    ['kosovskamitrovica', '028'],
    ['gnjilane', '0280'],
    ['prizren', '029'],
    ['urosevac', '0290'],
    ['pristina', '038'],
    ['pecki', '039'],
    ['dakovica', '0390'],
  ]);
  const byCode = new Map();
  const unmapped = [];
  for (const f of xko1.features || []) {
    const code = MAP.get(normKey(f.properties?.NAME_1));
    if (!code) { unmapped.push(f.properties?.NAME_1); continue; }
    (byCode.get(code) || byCode.set(code, []).get(code)).push(f);
  }
  if (unmapped.length) throw new Error(`Unmapped XKO features: ${unmapped.join(', ')}`);

  return buildCountryDataset({
    slug: 'xk',
    country: 'Kosovo',
    shortName: 'Kosovo',
    flag: '🇽🇰',
    callingCode: '+383',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Kosovo',
    availablePrefixLens: [2],
    defaultPrefixLen: 2,
    noZoneView: true,
    svRating: 'Low–Medium',
    ignoreNote: '04x (mobile — 044/045/049 dominate signs) — landlines are 038 (Pristina), 028 (Mitrovica), 029 (Prizren), 039 (Peja)',
    signNote: 'Almost always 04x mobile on Street View signs; older signs may still show +377/+386/+381 before the +383 switchover.',
    byCode,
    expectedCodes: new Set(MAP.values()),
  });
}

async function buildAlbania() {
  const alb2 = await readGadm('gadm41_ALB_2.json');
  const MAP = new Map([
    // 02x North
    ['shkodres', '022'],
    ['malesiemadhe', '0211'],
    ['pukes', '0212'],
    ['tropojes', '0213'],
    ['has', '0214'],
    ['lezhes', '0215'],
    ['mirdites', '0216'],
    ['matit', '0217'],
    ['dibres', '0218'],
    ['bulqizes', '0219'],
    ['kukesit', '024'],
    // 03x South-West
    ['beratit', '032'],
    ['kucoves', '0311'],
    ['skraparit', '0312'],
    ['mallakastres', '0313'],
    ['vlores', '033'],
    ['fierit', '034'],
    ['lushnjes', '035'],
    // 04 Tirana
    ['tiranes', '04'],
    // 05x Central-West
    ['krujes', '0511'],
    ['peqinit', '0512'],
    ['gramshit', '0513'],
    ['librazhdit', '0514'],
    ['durresit', '052'],
    ['kurbinit', '053'],
    ['elbasanit', '054'],
    ['kavajes', '055'],
    // 08x South-East
    ['devollit', '0811'],
    ['kolonjes', '0812'],
    ['permetit', '0813'],
    ['tepelenes', '0814'],
    ['delvines', '0815'],
    ['korces', '082'],
    ['pogradecit', '083'],
    ['gjirokastres', '084'],
    ['sarandes', '085'],
  ]);

  const byCode = new Map();
  const unmapped = [];
  for (const f of alb2.features || []) {
    const code = MAP.get(normKey(f.properties?.NAME_2));
    if (!code) { unmapped.push(f.properties?.NAME_2); continue; }
    (byCode.get(code) || byCode.set(code, []).get(code)).push(f);
  }
  if (unmapped.length) throw new Error(`Unmapped ALB features: ${unmapped.join(', ')}`);

  return buildCountryDataset({
    slug: 'al',
    country: 'Albania',
    shortName: 'Albania',
    flag: '🇦🇱',
    callingCode: '+355',
    sourceUrl: 'https://en.wikipedia.org/wiki/Telephone_numbers_in_Albania',
    availablePrefixLens: [2],
    defaultPrefixLen: 2,
    noZoneView: false,
    svRating: 'Medium',
    ignoreNote: '06x (mobile — 067/068/069 dominate Street View signs), 0800 (toll-free) — landlines are 04 (Tirana), 02x (North), 03x (SW), 05x (Central), 08x (SE)',
    signNote: 'Street View signs are overwhelmingly 067/068/069 mobiles; regional landlines start 04 (Tirana), 02x (N), 03x (SW), 05x (Central), 08x (SE).',
    byCode,
    expectedCodes: new Set(MAP.values()),
  });
}

async function main() {
  const results = await Promise.all([
    buildBosnia(),
    buildMontenegro(),
    buildNorthMacedonia(),
    buildKosovo(),
    buildAlbania(),
  ]);

  const root = process.cwd();
  const catalogPath = path.join(root, 'data', 'countries.json');
  const existing = JSON.parse(await fs.readFile(catalogPath, 'utf8'));
  const addedSlugs = new Set(results.map((r) => r.entry.slug));
  const filtered = existing.filter((c) => !addedSlugs.has(c.slug));

  for (const { quizDoc, entry } of results) {
    const outPath = path.join(root, entry.file);
    await fs.writeFile(outPath, JSON.stringify(quizDoc));
    const bytes = (await fs.stat(outPath)).size;
    console.log(`Wrote ${entry.slug}: ${entry.featureCount} features (${(bytes / 1024).toFixed(1)} KB) -> ${outPath}`);
    filtered.push(entry);
  }

  const spain = filtered.find((c) => c.slug === 'es-3digit');
  const rest = filtered
    .filter((c) => c.slug !== 'es-3digit')
    .sort((a, b) => a.country.localeCompare(b.country));
  const ordered = spain ? [spain, ...rest] : rest;

  await fs.writeFile(catalogPath, JSON.stringify(ordered, null, 2) + '\n');
  console.log(`Updated ${catalogPath}: ${ordered.length} countries total.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
