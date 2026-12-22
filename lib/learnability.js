/**
 * Pattern "learnability" metrics.
 *
 * Mirrors what Pattern mode draws: codes sorted by digits and connected in order
 * by their label points. A tidy country sweeps cleanly (few crossings, short path,
 * code order follows one geographic axis); a messy one draws stars and tangles.
 */

const DEG_TO_RAD = Math.PI / 180;
const KM_PER_DEG = 111.32;

export function projectPoints(points) {
  if (!points.length) return [];
  const lon0 = points[0][0];
  const lat0 = points.reduce((s, p) => s + p[1], 0) / points.length;
  const cosLat = Math.max(0.05, Math.cos(lat0 * DEG_TO_RAD));
  return points.map((p) => {
    const dLon = ((p[0] - lon0 + 540) % 360) - 180;
    return [dLon * cosLat * KM_PER_DEG, (p[1] - lat0) * KM_PER_DEG];
  });
}

function orient(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function segmentsCross(p1, p2, p3, p4) {
  const d1 = orient(p3, p4, p1);
  const d2 = orient(p3, p4, p2);
  const d3 = orient(p1, p2, p3);
  const d4 = orient(p1, p2, p4);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

export function countCrossings(pts) {
  let crossings = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    for (let j = i + 2; j < pts.length - 1; j++) {
      if (segmentsCross(pts[i], pts[i + 1], pts[j], pts[j + 1])) crossings += 1;
    }
  }
  return crossings;
}

function dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

export function pathLength(pts) {
  let len = 0;
  for (let i = 0; i < pts.length - 1; i++) len += dist(pts[i], pts[i + 1]);
  return len;
}

export function mstLength(pts) {
  const n = pts.length;
  if (n < 2) return 0;
  const inTree = new Array(n).fill(false);
  const best = new Array(n).fill(Infinity);
  best[0] = 0;
  let total = 0;
  for (let step = 0; step < n; step++) {
    let u = -1;
    for (let i = 0; i < n; i++) {
      if (!inTree[i] && (u === -1 || best[i] < best[u])) u = i;
    }
    inTree[u] = true;
    total += best[u];
    for (let v = 0; v < n; v++) {
      if (!inTree[v]) {
        const d = dist(pts[u], pts[v]);
        if (d < best[v]) best[v] = d;
      }
    }
  }
  return total;
}

function ranks(values) {
  const idx = values.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const out = new Array(values.length);
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const avg = (i + j) / 2;
    for (let k = i; k <= j; k++) out[idx[k][1]] = avg;
    i = j + 1;
  }
  return out;
}

function pearson(a, b) {
  const n = a.length;
  const ma = a.reduce((s, v) => s + v, 0) / n;
  const mb = b.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

/** |Spearman| between code order and position along the principal geographic axis. */
export function axisOrderCorrelation(pts) {
  const n = pts.length;
  if (n < 3) return 1;
  const mx = pts.reduce((s, p) => s + p[0], 0) / n;
  const my = pts.reduce((s, p) => s + p[1], 0) / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    sxx += (p[0] - mx) ** 2;
    syy += (p[1] - my) ** 2;
    sxy += (p[0] - mx) * (p[1] - my);
  }
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ax = Math.cos(theta);
  const ay = Math.sin(theta);
  const proj = pts.map((p) => (p[0] - mx) * ax + (p[1] - my) * ay);
  const order = pts.map((_, i) => i);
  return Math.abs(pearson(ranks(order), ranks(proj)));
}

/**
 * pointsInCodeOrder: [[lon, lat], ...] already sorted the way Pattern mode sorts.
 * Returns metrics + a 0..100 tidiness score (null when there are too few points to judge).
 */
export function pathMetrics(pointsInCodeOrder) {
  const n = pointsInCodeOrder.length;
  if (n < 3) return { n, score: null };
  const pts = projectPoints(pointsInCodeOrder);
  const crossings = countCrossings(pts);
  const len = pathLength(pts);
  const mst = mstLength(pts);
  const ratio = mst > 0 ? len / mst : 1;
  const rho = axisOrderCorrelation(pts);

  const crossRate = crossings / Math.max(1, n - 1);
  const crossFactor = 1 - Math.min(1, crossRate * 2);
  const tightFactor = Math.max(0, Math.min(1, 1 - (ratio - 1) / 3));
  const rawScore = 100 * (0.4 * rho + 0.35 * crossFactor + 0.25 * tightFactor);
  // Few points are trivially "tidy": shrink toward a neutral 55 so n=5 can't top the table.
  const confidence = n / (n + 3);
  const score = Math.round(55 + (rawScore - 55) * confidence);

  return {
    n,
    crossings,
    ratio: Math.round(ratio * 100) / 100,
    rho: Math.round(rho * 100) / 100,
    raw: Math.round(rawScore),
    score,
  };
}
