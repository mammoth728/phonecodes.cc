import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, 'data');

export function ringSignedArea2(ring) {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    sum += x1 * y2 - x2 * y1;
  }
  return sum;
}

export function ringBBox(ring) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

function pointSegDistSq(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (dx === 0 && dy === 0) {
    return (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2;
  }
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  const px = a[0] + t * dx;
  const py = a[1] + t * dy;
  return (p[0] - px) ** 2 + (p[1] - py) ** 2;
}

function douglasPeucker(pts, tolSq) {
  if (pts.length <= 2) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];

  while (stack.length) {
    const [start, end] = stack.pop();
    if (end - start <= 1) continue;
    let maxDistSq = -1;
    let maxIdx = -1;
    const a = pts[start];
    const b = pts[end];
    for (let i = start + 1; i < end; i++) {
      const d = pointSegDistSq(pts[i], a, b);
      if (d > maxDistSq) {
        maxDistSq = d;
        maxIdx = i;
      }
    }
    if (maxDistSq > tolSq && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

export function simplifyClosedRing(ring, tol) {
  if (ring.length < 4) return null;
  const open = ring.slice(0, ring.length - 1);
  if (open.length <= 4) {
    return finishRoundedRing(ring);
  }
  // Split at two antipodal points so closing seam is preserved cleanly
  const half = Math.floor(open.length / 2);
  const tolSq = tol * tol;
  const part1 = douglasPeucker(open.slice(0, half + 1), tolSq);
  const part2 = douglasPeucker([...open.slice(half), open[0]], tolSq);
  const combined = [...part1.slice(0, -1), ...part2];
  return finishRoundedRing(combined);
}

function finishRoundedRing(ring) {
  const rounded = [];
  for (const pt of ring) {
    const x = Math.round(pt[0] * 100) / 100;
    const y = Math.round(pt[1] * 100) / 100;
    const prev = rounded[rounded.length - 1];
    if (!prev || prev[0] !== x || prev[1] !== y) {
      rounded.push([x, y]);
    }
  }
  if (rounded.length < 3) return null;
  const first = rounded[0];
  const last = rounded[rounded.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) {
    rounded.push([first[0], first[1]]);
  }
  if (rounded.length < 4) return null;
  return rounded;
}

function pickCentralFeature(candidates) {
  let sumLat = 0;
  let sumLon = 0;
  for (const f of candidates) {
    sumLat += f.label[1];
    sumLon += f.label[0];
  }
  const avgLat = sumLat / candidates.length;
  const avgLon = sumLon / candidates.length;

  let best = candidates[0];
  let bestScore = Infinity;
  for (const f of candidates) {
    const dSq = (f.label[1] - avgLat) ** 2 + (f.label[0] - avgLon) ** 2;
    const score = dSq / (1 + Math.min(1, f.labelRadius || 0.2) * 0.45);
    if (score < bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

export function stitchOuterRings(exteriorRings) {
  const QUANT = 1000;
  const quantPt = (pt) => [Math.round(pt[0] * QUANT), Math.round(pt[1] * QUANT)];
  const keyOf = (qp) => `${qp[0]},${qp[1]}`;

  const edgeCounts = new Map();
  const ptLookup = new Map();

  for (const ring of exteriorRings) {
    const area2 = ringSignedArea2(ring);
    const ccwRing = area2 < 0 ? [...ring].reverse() : ring;
    const qPts = [];
    for (const pt of ccwRing) {
      const qp = quantPt(pt);
      const k = keyOf(qp);
      if (!ptLookup.has(k)) ptLookup.set(k, [qp[0] / QUANT, qp[1] / QUANT]);
      if (qPts.length === 0 || qPts[qPts.length - 1] !== k) {
        qPts.push(k);
      }
    }
    if (qPts.length > 1 && qPts[0] !== qPts[qPts.length - 1]) {
      qPts.push(qPts[0]);
    }
    if (qPts.length < 4) continue;

    for (let i = 0; i < qPts.length - 1; i++) {
      const u = qPts[i];
      const v = qPts[i + 1];
      if (u === v) continue;
      const rev = `${v}|${u}`;
      const revCnt = edgeCounts.get(rev) || 0;
      if (revCnt > 0) {
        if (revCnt === 1) edgeCounts.delete(rev);
        else edgeCounts.set(rev, revCnt - 1);
      } else {
        const fwd = `${u}|${v}`;
        edgeCounts.set(fwd, (edgeCounts.get(fwd) || 0) + 1);
      }
    }
  }

  const adj = new Map();
  for (const [edgeKey, count] of edgeCounts.entries()) {
    const [u, v] = edgeKey.split('|');
    if (!adj.has(u)) adj.set(u, []);
    const list = adj.get(u);
    for (let c = 0; c < count; c++) list.push(v);
  }

  const loops = [];
  for (const [start, neighbors] of adj.entries()) {
    while (neighbors.length > 0) {
      const next = neighbors.pop();
      const loopKeys = [start, next];
      let cur = next;
      let steps = 0;
      while (cur !== start && steps < 500000) {
        const out = adj.get(cur);
        if (!out || out.length === 0) {
          return null; // Unclosed boundary due to topology gap
        }
        cur = out.pop();
        loopKeys.push(cur);
        steps++;
      }
      if (cur !== start || loopKeys.length < 4) return null;
      loops.push(loopKeys.map((k) => ptLookup.get(k)));
    }
  }

  return loops;
}

function buildWorldEntry(countryEntry) {
  const filePath = path.join(rootDir, countryEntry.file);
  const quiz = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const mainFeats = quiz.features.filter((f) => !f.inset);
  const activeFeats = mainFeats.length ? mainFeats : quiz.features;

  const hasWorldOutline = Array.isArray(quiz.worldOutline) && quiz.worldOutline.length > 0;
  const centerFeat = pickCentralFeature(activeFeats);
  const center =
    Array.isArray(quiz.worldCenter) && quiz.worldCenter.length === 2
      ? quiz.worldCenter
      : [
          Math.round(centerFeat.label[0] * 1000) / 1000,
          Math.round(centerFeat.label[1] * 1000) / 1000,
        ];

  const allExterior = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  if (hasWorldOutline) {
    for (const ring of quiz.worldOutline) {
      if (!Array.isArray(ring) || ring.length < 4) continue;
      allExterior.push(ring);
      const [bx0, by0, bx1, by1] = ringBBox(ring);
      if (bx0 < minX) minX = bx0;
      if (by0 < minY) minY = by0;
      if (bx1 > maxX) maxX = bx1;
      if (by1 > maxY) maxY = by1;
    }
  } else {
    for (const f of activeFeats) {
      for (const poly of f.geometry?.coordinates || []) {
        if (!poly || !poly[0] || poly[0].length < 4) continue;
        const ring = poly[0];
        allExterior.push(ring);
        const [bx0, by0, bx1, by1] = ringBBox(ring);
        if (bx0 < minX) minX = bx0;
        if (by0 < minY) minY = by0;
        if (bx1 > maxX) maxX = bx1;
        if (by1 > maxY) maxY = by1;
      }
    }
  }

  const countrySpan = Math.max(maxX - minX, maxY - minY);
  const minDiag = Math.max(0.12, countrySpan * 0.012);
  let filteredExterior = allExterior.filter((ring) => {
    const [bx0, by0, bx1, by1] = ringBBox(ring);
    return Math.hypot(bx1 - bx0, by1 - by0) >= minDiag;
  });
  if (filteredExterior.length === 0) {
    filteredExterior = [...allExterior]
      .sort((a, b) => Math.abs(ringSignedArea2(b)) - Math.abs(ringSignedArea2(a)))
      .slice(0, 1);
  }

  const inputArea = filteredExterior.reduce((acc, r) => acc + Math.abs(ringSignedArea2(r)), 0);
  const stitched = stitchOuterRings(filteredExterior);

  let hasInternalSeams = false;
  let outerRings = null;

  if (stitched && stitched.length > 0) {
    const stitchedArea = stitched.reduce((acc, r) => acc + Math.abs(ringSignedArea2(r)), 0);
    if (inputArea > 0 && stitchedArea >= inputArea * 0.75) {
      outerRings = stitched;
    }
  }

  if (!outerRings) {
    hasInternalSeams = true;
    outerRings = filteredExterior;
  }

  const tol = Math.max(0.025, Math.min(0.22, countrySpan * 0.006));
  const simplified = [];
  for (const ring of outerRings) {
    const res = simplifyClosedRing(ring, tol);
    if (res) simplified.push(res);
  }
  // Ensure at least one valid polygon if heavy simplification dropped tiny territory
  if (simplified.length === 0 && filteredExterior.length > 0) {
    const fallback = finishRoundedRing(filteredExterior[0]);
    if (fallback) simplified.push(fallback);
  }

  return {
    slug: countryEntry.slug,
    country: countryEntry.country,
    shortName: countryEntry.shortName || countryEntry.country,
    flag: countryEntry.flag || '',
    callingCode: countryEntry.callingCode || '',
    evTier: countryEntry.evTier || 2,
    featureCount: countryEntry.featureCount,
    center,
    bbox: [
      Math.round(minX * 100) / 100,
      Math.round(minY * 100) / 100,
      Math.round(maxX * 100) / 100,
      Math.round(maxY * 100) / 100,
    ],
    hasInternalSeams,
    geometry: {
      type: 'MultiPolygon',
      coordinates: simplified.map((ring) => [ring]),
    },
  };
}

export function runBuildWorldIndex() {
  const countries = JSON.parse(fs.readFileSync(path.join(dataDir, 'countries.json'), 'utf8'));
  const worldEntries = countries.map(buildWorldEntry);
  const outPath = path.join(dataDir, 'world-countries.json');
  fs.writeFileSync(outPath, JSON.stringify(worldEntries));

  const bytes = fs.statSync(outPath).size;
  const fallbackCount = worldEntries.filter((e) => e.hasInternalSeams).length;
  console.log(
    `Built ${outPath}: ${worldEntries.length} countries, ${(bytes / 1024).toFixed(1)} KB, internal-seams fallback: ${fallbackCount}`
  );
  for (const e of worldEntries) {
    if (e.hasInternalSeams) {
      console.log(`  fallback: ${e.slug} (${e.country})`);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runBuildWorldIndex();
}
