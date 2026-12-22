#!/usr/bin/env node
/**
 * Fetches quiz GeoJSON data from geo.emily.bz (__NEXT_DATA__) and normalizes it
 * for learnphonecodes.com with precomputed interior label points and antimeridian support.
 *
 * CLI usage:
 *   node scripts/import-emily.mjs [url] [slug] [prefixLen]
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_URL = 'https://geo.emily.bz/map-quiz/spain/phone-codes/3-digits';
const DEFAULT_SLUG = 'es-3digit';
const DEFAULT_PREFIX_LEN = 2;

export function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function toMercator(lon, lat) {
  const clampedLat = Math.max(-85, Math.min(85, lat));
  const rad = (clampedLat * Math.PI) / 180;
  const y = (-Math.log(Math.tan(Math.PI / 4 + rad / 2)) * 180) / Math.PI;
  return [lon, y];
}

function fromMercator(x, y) {
  const lat = ((2 * Math.atan(Math.exp((-y * Math.PI) / 180)) - Math.PI / 2) * 180) / Math.PI;
  return [round4(x), round4(lat)];
}

function ringArea(ring) {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x0, y0] = ring[j];
    const [x1, y1] = ring[i];
    area += x0 * y1 - x1 * y0;
  }
  return Math.abs(area) / 2;
}

function pointInRing(px, py, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygon(px, py, rings) {
  if (!pointInRing(px, py, rings[0])) return false;
  for (let h = 1; h < rings.length; h++) {
    if (pointInRing(px, py, rings[h])) return false;
  }
  return true;
}

function distToSegmentSq(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

function minDistToRings(px, py, rings) {
  let minSq = Infinity;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[j];
      const [bx, by] = ring[i];
      const d = distToSegmentSq(px, py, ax, ay, bx, by);
      if (d < minSq) minSq = d;
    }
  }
  return Math.sqrt(minSq);
}

export function findLabelPoint(multiPolygonCoords) {
  let bestPoly = null;
  let bestArea = -1;

  for (const poly of multiPolygonCoords) {
    const mercRings = poly.map((ring) => ring.map(([lon, lat]) => toMercator(lon, lat)));
    const area = ringArea(mercRings[0]);
    if (area > bestArea) {
      bestArea = area;
      bestPoly = mercRings;
    }
  }

  if (!bestPoly || bestPoly[0].length === 0) {
    return { label: [0, 0], labelRadius: 0.1 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of bestPoly[0]) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  const w = maxX - minX;
  const h = maxY - minY;
  const steps = 28;
  let bestPt = [(minX + maxX) / 2, (minY + maxY) / 2];
  let bestDist = -1;

  for (let ix = 0; ix <= steps; ix++) {
    const px = minX + (w * (ix + 0.5)) / (steps + 1);
    for (let iy = 0; iy <= steps; iy++) {
      const py = minY + (h * (iy + 0.5)) / (steps + 1);
      if (!pointInPolygon(px, py, bestPoly)) continue;
      const d = minDistToRings(px, py, bestPoly);
      if (d > bestDist) {
        bestDist = d;
        bestPt = [px, py];
      }
    }
  }

  const cellW = w / (steps + 1);
  const cellH = h / (steps + 1);
  const fineSteps = 8;
  const centerX = bestPt[0];
  const centerY = bestPt[1];
  for (let ix = -fineSteps; ix <= fineSteps; ix++) {
    const px = centerX + (cellW * ix) / fineSteps;
    for (let iy = -fineSteps; iy <= fineSteps; iy++) {
      const py = centerY + (cellH * iy) / fineSteps;
      if (!pointInPolygon(px, py, bestPoly)) continue;
      const d = minDistToRings(px, py, bestPoly);
      if (d > bestDist) {
        bestDist = d;
        bestPt = [px, py];
      }
    }
  }

  return {
    label: fromMercator(bestPt[0], bestPt[1]),
    labelRadius: round4(Math.max(0, bestDist)),
  };
}

export function normalizeMultiPolygon(geometry) {
  if (geometry.type === 'Polygon') {
    return [geometry.coordinates];
  }
  return geometry.coordinates;
}

export function needsAntimeridianShift(rawGeoJSONs) {
  let hasFarEast = false;
  let hasFarWest = false;
  let posCount = 0;
  let negCount = 0;

  for (const f of rawGeoJSONs) {
    const mp = normalizeMultiPolygon(f.geometry);
    for (const poly of mp) {
      for (const ring of poly) {
        for (const [lon] of ring) {
          if (lon > 150) hasFarEast = true;
          if (lon < -150) hasFarWest = true;
          if (lon >= 0) posCount++;
          else negCount++;
        }
      }
    }
  }

  return hasFarEast && hasFarWest && posCount > negCount;
}

export function roundCoords(coords, shiftAntimeridian = false) {
  return coords.map((poly) =>
    poly.map((ring) =>
      ring.map(([lon, lat]) => {
        const adjLon = shiftAntimeridian && lon < 0 ? lon + 360 : lon;
        return [round4(adjLon), round4(lat)];
      })
    )
  );
}

export function computeBbox(coords) {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const poly of coords) {
    for (const ring of poly) {
      for (const [lon, lat] of ring) {
        if (lon < minLon) minLon = lon;
        if (lat < minLat) minLat = lat;
        if (lon > maxLon) maxLon = lon;
        if (lat > maxLat) maxLat = lat;
      }
    }
  }
  return [round4(minLon), round4(minLat), round4(maxLon), round4(maxLat)];
}

export function choosePrefixOptions(features, explicitPrefixLen = null) {
  const maxTwoDigitGroups = features.length > 150 ? 85 : 28;
  const candidates = [];
  for (const len of [1, 2]) {
    const groups = new Set(features.map((f) => f.codeDigits.slice(0, len)));
    if (groups.size >= 2 && (groups.size < features.length || len === 2)) {
      if (len === 1 || groups.size <= maxTwoDigitGroups || candidates.length === 0) {
        candidates.push({ len, groupCount: groups.size });
      }
    }
  }

  if (candidates.length === 0) {
    return { defaultPrefixLen: 1, availablePrefixLens: [1] };
  }

  let defaultPrefixLen = explicitPrefixLen;
  if (!defaultPrefixLen) {
    const oneDigit = candidates.find((c) => c.len === 1);
    const twoDigit = candidates.find((c) => c.len === 2);
    if (oneDigit && oneDigit.groupCount >= 2 && oneDigit.groupCount <= 12 && oneDigit.groupCount < features.length) {
      defaultPrefixLen = 1;
    } else if (twoDigit) {
      defaultPrefixLen = 2;
    } else {
      defaultPrefixLen = candidates[0].len;
    }
  }

  return {
    defaultPrefixLen,
    availablePrefixLens: candidates.map((c) => c.len),
  };
}

export async function importQuiz({
  url = DEFAULT_URL,
  slug = DEFAULT_SLUG,
  prefixLen = null,
}) {
  const res = await fetch(url, {
    headers: {
      'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText} fetching ${url}`);
  }

  const html = await res.text();
  const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!match) {
    throw new Error(`Could not locate __NEXT_DATA__ script tag in ${url}`);
  }

  const nextData = JSON.parse(match[1]);
  const pageProps = nextData?.props?.pageProps;
  if (!pageProps || !Array.isArray(pageProps.geoJSONs)) {
    throw new Error(`Unexpected __NEXT_DATA__ shape for ${url}: missing props.pageProps.geoJSONs`);
  }

  const shiftAntimeridian = needsAntimeridianShift(pageProps.geoJSONs);

  const features = pageProps.geoJSONs.map((f) => {
    const rawCode = String(f.properties?.display?.value ?? '').trim();
    const code = rawCode.replace(/\s*\n+\s*/g, '/');
    const digitMatch = code.match(/\d+/);
    const codeDigits = digitMatch ? digitMatch[0] : code;
    const rawMulti = normalizeMultiPolygon(f.geometry);
    const coords = roundCoords(rawMulti, shiftAntimeridian);
    const bbox = computeBbox(coords);
    const inset = slug === 'es-3digit' && bbox[3] < 33 && bbox[2] < -11 ? 'canary' : null;
    const { label, labelRadius } = findLabelPoint(coords);

    return {
      key: f.properties?.key || code,
      code,
      codeDigits,
      prefix: codeDigits.slice(0, prefixLen || DEFAULT_PREFIX_LEN),
      inset,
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

  const { defaultPrefixLen, availablePrefixLens } = choosePrefixOptions(features, prefixLen);
  for (const feat of features) {
    feat.prefix = feat.codeDigits.slice(0, defaultPrefixLen);
  }

  let mainMinLon = Infinity;
  let mainMinLat = Infinity;
  let mainMaxLon = -Infinity;
  let mainMaxLat = -Infinity;
  for (const feat of features) {
    if (feat.inset) continue;
    mainMinLon = Math.min(mainMinLon, feat.bbox[0]);
    mainMinLat = Math.min(mainMinLat, feat.bbox[1]);
    mainMaxLon = Math.max(mainMaxLon, feat.bbox[2]);
    mainMaxLat = Math.max(mainMaxLat, feat.bbox[3]);
  }

  const out = {
    slug,
    sourceUrl: url,
    quizId: pageProps.quizId ?? null,
    title: pageProps.title ?? slug,
    prefixLen: defaultPrefixLen,
    availablePrefixLens,
    antimeridianShifted: shiftAntimeridian,
    bbox: pageProps.bbox ?? null,
    mainBbox: [round4(mainMinLon), round4(mainMinLat), round4(mainMaxLon), round4(mainMaxLat)],
    features,
  };

  const outPath = path.resolve(process.cwd(), 'data', `${slug}.json`);
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, JSON.stringify(out));

  return { out, outPath };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const url = process.argv[2] || DEFAULT_URL;
  const slug = process.argv[3] || DEFAULT_SLUG;
  const prefixLen = process.argv[4] ? Number(process.argv[4]) : null;
  importQuiz({ url, slug, prefixLen })
    .then(({ out, outPath }) => {
      console.log(
        `Wrote ${out.features.length} features (prefixLen=${out.prefixLen}, antimeridian=${out.antimeridianShifted}) to ${outPath}`
      );
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
