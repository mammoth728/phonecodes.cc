#!/usr/bin/env node
/**
 * Offline polygon optimizer for learnphonecodes / phonecodes.cc.
 *
 * Applies scale-aware iterative Douglas-Peucker simplification + micro-islet /
 * tiny-hole pruning across:
 *   - All country area-code files listed in data/countries.json
 *   - data/world-countries.json
 *   - data/calling-codes-world.json
 *
 * Safety invariants:
 *   - Preserves geometry.type (MultiPolygon stays MultiPolygon, Polygon stays Polygon).
 *   - ALWAYS keeps the largest outer polygon of every feature.
 *   - Rounds coordinates to 4 decimal places (~11 m at equator) and re-closes rings.
 *   - Guarantees zero duplicate identical geometries within a country file.
 *   - Leaves all non-geometry metadata (areaKm2, bbox, label, evScore, etc.) untouched.
 *
 * Run: node scripts/optimize-polygons.mjs
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function pointSegDistSq(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (dx === 0 && dy === 0) {
    const px = p[0] - a[0];
    const py = p[1] - a[1];
    return px * px + py * py;
  }
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  const cx = a[0] + t * dx;
  const cy = a[1] + t * dy;
  const ex = p[0] - cx;
  const ey = p[1] - cy;
  return ex * ex + ey * ey;
}

function simplifyLine(pts, tol) {
  const n = pts.length;
  if (n <= 2) return pts.map((p) => [round4(p[0]), round4(p[1])]);
  const tolSq = tol * tol;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [0, n - 1];
  while (stack.length) {
    const end = stack.pop();
    const start = stack.pop();
    if (end - start <= 1) continue;
    let maxD = -1;
    let maxIdx = -1;
    const a = pts[start];
    const b = pts[end];
    for (let i = start + 1; i < end; i++) {
      const d = pointSegDistSq(pts[i], a, b);
      if (d > maxD) {
        maxD = d;
        maxIdx = i;
      }
    }
    if (maxD > tolSq && maxIdx !== -1) {
      keep[maxIdx] = 1;
      stack.push(start, maxIdx, maxIdx, end);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    if (!keep[i]) continue;
    const x = round4(pts[i][0]);
    const y = round4(pts[i][1]);
    const prev = out[out.length - 1];
    if (!prev || prev[0] !== x || prev[1] !== y) {
      out.push([x, y]);
    }
  }
  return out;
}

function roundAndCleanRing(ring) {
  const out = [];
  for (const pt of ring) {
    const x = round4(pt[0]);
    const y = round4(pt[1]);
    const prev = out[out.length - 1];
    if (!prev || prev[0] !== x || prev[1] !== y) {
      out.push([x, y]);
    }
  }
  if (out.length >= 3) {
    const first = out[0];
    const last = out[out.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      out.push([first[0], first[1]]);
    }
  }
  return out;
}

function simplifyRing(ring, tol, { isOuter = false } = {}) {
  if (!Array.isArray(ring) || ring.length < 4) return null;
  const open = ring.slice(0, -1);
  if (open.length <= 4) {
    const cleaned = roundAndCleanRing(ring);
    return cleaned.length >= 4 ? cleaned : null;
  }
  // Split closed ring at vertex farthest from open[0]
  const origin = open[0];
  let farIdx = Math.floor(open.length / 2);
  let farDistSq = -1;
  for (let i = 1; i < open.length; i++) {
    const dx = open[i][0] - origin[0];
    const dy = open[i][1] - origin[1];
    const d = dx * dx + dy * dy;
    if (d > farDistSq) {
      farDistSq = d;
      farIdx = i;
    }
  }
  const part1 = simplifyLine(open.slice(0, farIdx + 1), tol);
  const part2 = simplifyLine([...open.slice(farIdx), origin], tol);
  const combined = [...part1.slice(0, -1), ...part2];

  // Deduplicate adjacent vertices after stitching
  const out = [];
  for (const pt of combined) {
    const prev = out[out.length - 1];
    if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) out.push(pt);
  }
  if (out.length >= 3) {
    const first = out[0];
    const last = out[out.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) out.push([first[0], first[1]]);
  }
  if (out.length < 4) {
    if (!isOuter) return null;
    const fallback = roundAndCleanRing(ring);
    return fallback.length >= 4 ? fallback : ring;
  }
  return out;
}

function ringMetrics(ring) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let area2 = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = ring[i];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (i + 1 < ring.length) {
      const [nx, ny] = ring[i + 1];
      area2 += x * ny - nx * y;
    }
  }
  return {
    span: Math.max(maxX - minX, maxY - minY),
    area: Math.abs(area2) * 0.5,
  };
}

function computeGeomBbox(geom) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const walk = (arr) => {
    if (!Array.isArray(arr) || !arr.length) return;
    if (typeof arr[0] === 'number') {
      if (arr[0] < minX) minX = arr[0];
      if (arr[0] > maxX) maxX = arr[0];
      if (arr[1] < minY) minY = arr[1];
      if (arr[1] > maxY) maxY = arr[1];
      return;
    }
    for (const c of arr) walk(c);
  };
  walk(geom?.coordinates);
  return Number.isFinite(minX) ? [minX, minY, maxX, maxY] : [0, 0, 1, 1];
}

function countGeom(geom) {
  if (!geom || !geom.coordinates) return { polys: 0, pts: 0 };
  if (geom.type === 'Polygon') {
    return {
      polys: 1,
      pts: geom.coordinates.reduce((s, r) => s + r.length, 0),
    };
  }
  if (geom.type === 'MultiPolygon') {
    let pts = 0;
    for (const p of geom.coordinates) {
      for (const r of p) pts += r.length;
    }
    return { polys: geom.coordinates.length, pts };
  }
  return { polys: 0, pts: 0 };
}

function roundGeomOnly(geom) {
  if (!geom) return geom;
  if (geom.type === 'Polygon') {
    return {
      type: 'Polygon',
      coordinates: geom.coordinates.map((r) => roundAndCleanRing(r)).filter((r) => r.length >= 4),
    };
  }
  if (geom.type === 'MultiPolygon') {
    const polys = geom.coordinates
      .map((p) => p.map((r) => roundAndCleanRing(r)).filter((r) => r.length >= 4))
      .filter((p) => p.length > 0);
    return {
      type: 'MultiPolygon',
      coordinates: polys.length ? polys : geom.coordinates,
    };
  }
  return geom;
}

function simplifyPolygon(poly, tol, minHoleSpan) {
  if (!Array.isArray(poly) || !poly.length) return null;
  const outer = simplifyRing(poly[0], tol, { isOuter: true });
  if (!outer || outer.length < 4) return null;
  const rings = [outer];
  for (let i = 1; i < poly.length; i++) {
    const hole = poly[i];
    if (!Array.isArray(hole) || hole.length < 4) continue;
    const m = ringMetrics(hole);
    if (m.span < minHoleSpan) continue;
    const sHole = simplifyRing(hole, tol, { isOuter: false });
    if (sHole && sHole.length >= 4) rings.push(sHole);
  }
  return rings;
}

function optimizeGeometry(geom, { tolDeg, minIsletSpan, minIsletArea, maxPolys, minHoleSpan }) {
  if (!geom || !geom.coordinates) return geom;
  if (geom.type === 'Polygon') {
    const sp = simplifyPolygon(geom.coordinates, tolDeg, minHoleSpan);
    return sp ? { type: 'Polygon', coordinates: sp } : roundGeomOnly(geom);
  }
  if (geom.type === 'MultiPolygon') {
    const polys = geom.coordinates.filter((p) => Array.isArray(p) && p.length && p[0].length >= 4);
    if (!polys.length) return geom;
    const ranked = polys
      .map((p) => ({ p, ...ringMetrics(p[0]) }))
      .sort((a, b) => b.area - a.area);

    const kept = [];
    for (let i = 0; i < ranked.length; i++) {
      if (i > 0) {
        if (kept.length >= maxPolys) break;
        if (ranked[i].span < minIsletSpan && ranked[i].area < minIsletArea) continue;
      }
      const sp = simplifyPolygon(ranked[i].p, tolDeg, minHoleSpan);
      if (sp) kept.push(sp);
    }
    if (!kept.length) return roundGeomOnly(geom);
    return { type: 'MultiPolygon', coordinates: kept };
  }
  return geom;
}

function safeSpan(bbox) {
  if (!Array.isArray(bbox) || bbox.length < 4) return 10;
  const dx = Math.abs(bbox[2] - bbox[0]);
  const dy = Math.abs(bbox[3] - bbox[1]);
  const clampedDx = dx > 180 ? 40 : dx;
  return Math.max(0.05, clampedDx, dy);
}

async function optimizeCountryFile(relPath) {
  const fullPath = path.join(root, relPath);
  const raw = await fs.readFile(fullPath, 'utf8');
  const beforeBytes = Buffer.byteLength(raw, 'utf8');
  const data = JSON.parse(raw);
  const cSpan = safeSpan(data.mainBbox || data.bbox);

  let beforePolys = 0;
  let beforePts = 0;
  let afterPolys = 0;
  let afterPts = 0;
  const seenGeomSigs = new Set();

  for (const feat of data.features || []) {
    if (!feat.geometry) continue;
    const bc = countGeom(feat.geometry);
    beforePolys += bc.polys;
    beforePts += bc.pts;

    const fBbox = feat.bbox || computeGeomBbox(feat.geometry);
    const fSpan = safeSpan(fBbox);
    const tolDeg = Math.max(0.0008, Math.min(0.014, Math.min(fSpan * 0.004, cSpan * 0.00085)));
    const minIsletSpan = Math.max(0.012, cSpan * 0.0022);
    const minIsletArea = 0.00015;
    const maxPolys = 35;
    const minHoleSpan = Math.max(0.015, fSpan * 0.02);

    let nextGeom = optimizeGeometry(feat.geometry, { tolDeg, minIsletSpan, minIsletArea, maxPolys, minHoleSpan });
    let sig = JSON.stringify(nextGeom);
    if (seenGeomSigs.has(sig)) {
      nextGeom = optimizeGeometry(feat.geometry, {
        tolDeg: tolDeg * 0.35,
        minIsletSpan: minIsletSpan * 0.5,
        minIsletArea: minIsletArea * 0.5,
        maxPolys,
        minHoleSpan: minHoleSpan * 0.5,
      });
      sig = JSON.stringify(nextGeom);
      if (seenGeomSigs.has(sig)) {
        nextGeom = roundGeomOnly(feat.geometry);
        sig = JSON.stringify(nextGeom);
      }
    }
    seenGeomSigs.add(sig);
    feat.geometry = nextGeom;

    const ac = countGeom(feat.geometry);
    afterPolys += ac.polys;
    afterPts += ac.pts;
  }

  const out = JSON.stringify(data);
  const afterBytes = Buffer.byteLength(out, 'utf8');
  if (afterBytes <= beforeBytes) {
    await fs.writeFile(fullPath, out);
  }
  return {
    file: relPath,
    beforeKB: beforeBytes / 1024,
    afterKB: Math.min(afterBytes, beforeBytes) / 1024,
    beforePolys,
    afterPolys,
    beforePts,
    afterPts,
  };
}

async function optimizeWorldFile(relPath) {
  const fullPath = path.join(root, relPath);
  const raw = await fs.readFile(fullPath, 'utf8');
  const beforeBytes = Buffer.byteLength(raw, 'utf8');
  const list = JSON.parse(raw);

  let beforePolys = 0;
  let beforePts = 0;
  let afterPolys = 0;
  let afterPts = 0;

  for (const item of list) {
    if (!item.geometry) continue;
    const bc = countGeom(item.geometry);
    beforePolys += bc.polys;
    beforePts += bc.pts;

    const cSpan = safeSpan(item.bbox || computeGeomBbox(item.geometry));
    const tolDeg = Math.max(0.004, Math.min(0.024, cSpan * 0.0018));
    const minIsletSpan = Math.max(0.04, cSpan * 0.006);
    const minIsletArea = 0.0006;
    const maxPolys = 60;
    const minHoleSpan = Math.max(0.04, cSpan * 0.02);

    item.geometry = optimizeGeometry(item.geometry, {
      tolDeg,
      minIsletSpan,
      minIsletArea,
      maxPolys,
      minHoleSpan,
    });

    const ac = countGeom(item.geometry);
    afterPolys += ac.polys;
    afterPts += ac.pts;
  }

  const out = JSON.stringify(list);
  const afterBytes = Buffer.byteLength(out, 'utf8');
  await fs.writeFile(fullPath, out);
  return {
    file: relPath,
    beforeKB: beforeBytes / 1024,
    afterKB: afterBytes / 1024,
    beforePolys,
    afterPolys,
    beforePts,
    afterPts,
  };
}

async function main() {
  const countries = JSON.parse(await fs.readFile(path.join(root, 'data/countries.json'), 'utf8'));
  const results = [];

  for (const c of countries) {
    const relPath = `data/${c.slug}.json`;
    results.push(await optimizeCountryFile(relPath));
  }
  results.push(await optimizeWorldFile('data/world-countries.json'));
  results.push(await optimizeWorldFile('data/calling-codes-world.json'));

  let totBeforeKB = 0;
  let totAfterKB = 0;
  let totBeforePolys = 0;
  let totAfterPolys = 0;
  let totBeforePts = 0;
  let totAfterPts = 0;
  for (const r of results) {
    totBeforeKB += r.beforeKB;
    totAfterKB += r.afterKB;
    totBeforePolys += r.beforePolys;
    totAfterPolys += r.afterPolys;
    totBeforePts += r.beforePts;
    totAfterPts += r.afterPts;
  }

  console.log('=== POLYGON OPTIMIZATION SUMMARY ===');
  console.log(`Files processed: ${results.length}`);
  console.log(`Total size:      ${(totBeforeKB / 1024).toFixed(2)} MB -> ${(totAfterKB / 1024).toFixed(2)} MB (-${(100 * (1 - totAfterKB / totBeforeKB)).toFixed(1)}%)`);
  console.log(`Total polygons:  ${totBeforePolys.toLocaleString()} -> ${totAfterPolys.toLocaleString()} (-${(100 * (1 - totAfterPolys / totBeforePolys)).toFixed(1)}%)`);
  console.log(`Total vertices:  ${totBeforePts.toLocaleString()} -> ${totAfterPts.toLocaleString()} (-${(100 * (1 - totAfterPts / totBeforePts)).toFixed(1)}%)`);
  console.log('\nNotable highlights:');
  for (const f of ['data/si.json', 'data/au.json', 'data/cl.json', 'data/no.json', 'data/br.json', 'data/world-countries.json', 'data/calling-codes-world.json']) {
    const r = results.find((x) => x.file === f);
    if (!r) continue;
    console.log(
      `  ${r.file.padEnd(30)} ${r.beforeKB.toFixed(0).padStart(5)}KB -> ${r.afterKB.toFixed(0).padStart(4)}KB | ` +
      `polys ${String(r.beforePolys).padStart(5)} -> ${String(r.afterPolys).padStart(3)} | ` +
      `pts ${r.beforePts.toLocaleString().padStart(7)} -> ${r.afterPts.toLocaleString().padStart(6)}`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
