// @ts-check
/**
 * Isomorphic Community Findability Poll validation & regularized Bradley-Terry ranker.
 * Works cleanly in Cloudflare Pages Functions (Workers runtime), Node.js, and browsers.
 */

export const VALID_SLUGS = new Set([
  'ar-3digit', 'au', 'br', 'ca', 'cn', 'fr', 'gr-3digit', 'it-3digit', 'jp', 'kz', 'mx-3digit',
  'nz', 'pt', 'ru-3digit', 'za', 'kr', 'es-3digit', 'tw', 'tr-3digit', 'ua', 'at', 'be', 'bw',
  'bg', 'cl', 'hr', 'cy', 'cz', 'fi', 'de', 'hu', 'ie', 'il', 'jo', 'lt', 'my', 'nl', 'om',
  'py', 'pl', 'ro', 'rs', 'sk', 'si', 'lk', 'se', 'ch', 'th', 'tn', 'ae', 'gb', 'us', 'al',
  'bd', 'bt', 'bo', 'ba', 'kh', 'co', 'ec', 'ge', 'gh', 'in', 'id', 'ke', 'xk', 'kg', 'la',
  'lb', 'mg', 'mn', 'me', 'na', 'np', 'ng', 'mk', 'no', 'pa', 'pe', 'ph', 'ug', 'uy', 'vn',
]);

export const VALID_CHOICES = new Set(['a_easier', 'b_easier', 'tie']);
export const VALID_SOURCES = new Set(['modal', 'arcade', 'nav', 'progress', 'improve']);

/**
 * @param {string} slugA
 * @param {string} slugB
 * @param {string} choice
 * @returns {{ slug_a: string, slug_b: string, outcome: string } | null}
 */
export function canonicalizePair(slugA, slugB, choice) {
  const a = String(slugA || '').trim();
  const b = String(slugB || '').trim();
  if (!VALID_SLUGS.has(a) || !VALID_SLUGS.has(b) || a === b) return null;
  if (!VALID_CHOICES.has(choice)) return null;

  if (a < b) {
    return { slug_a: a, slug_b: b, outcome: choice };
  }
  const flipped =
    choice === 'a_easier' ? 'b_easier' : choice === 'b_easier' ? 'a_easier' : 'tie';
  return { slug_a: b, slug_b: a, outcome: flipped };
}

/**
 * @param {any} body
 * @returns {{ ok: false, error: string } | { ok: true, voterId: string, slug_a: string, slug_b: string, outcome: string, source: string }}
 */
export function normalizeVotePayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid JSON payload' };
  }
  const voterId = String(body.voterId || '').trim();
  if (voterId.length < 8 || voterId.length > 80) {
    return { ok: false, error: 'Invalid voterId' };
  }
  const canon = canonicalizePair(body.slugA, body.slugB, body.choice);
  if (!canon) {
    return { ok: false, error: 'Invalid country pair or choice' };
  }
  const rawSource = String(body.source || 'modal').trim();
  const source = VALID_SOURCES.has(rawSource) ? rawSource : 'modal';
  return {
    ok: true,
    voterId,
    ...canon,
    source,
  };
}

/**
 * Computes regularized Bradley-Terry findability standings from aggregated pair rows.
 * @param {Array<{ slug_a: string, slug_b: string, a_easier?: number, b_easier?: number, ties?: number, total?: number }>} [pairRows]
 * @param {string[]} [slugs]
 */
export function computePollStandings(pairRows = [], slugs = [...VALID_SLUGS]) {
  const idxBySlug = new Map(slugs.map((s, i) => [s, i]));
  const n = slugs.length;
  const wins = new Float64Array(n);
  const losses = new Float64Array(n);
  const ties = new Float64Array(n);
  const appearances = new Float64Array(n);
  const pairEdges = [];

  for (const row of pairRows) {
    const i = idxBySlug.get(row.slug_a);
    const j = idxBySlug.get(row.slug_b);
    if (i === undefined || j === undefined || i === j) continue;
    const aW = Number(row.a_easier) || 0;
    const bW = Number(row.b_easier) || 0;
    const t = Number(row.ties) || 0;
    const tot = aW + bW + t;
    if (tot <= 0) continue;

    wins[i] += aW;
    losses[i] += bW;
    ties[i] += t;
    appearances[i] += tot;

    wins[j] += bW;
    losses[j] += aW;
    ties[j] += t;
    appearances[j] += tot;

    pairEdges.push({
      i,
      j,
      wij: aW + 0.5 * t,
      wji: bW + 0.5 * t,
      total: tot,
    });
  }

  // MM algorithm with small virtual tie against baseline=1.0 to keep sparse nodes bounded
  let strengths = new Float64Array(n).fill(1.0);
  /** @type {Array<Array<{ opp: number, wSelf: number, tot: number }>>} */
  const adj = Array.from({ length: n }, () => []);
  for (const e of pairEdges) {
    adj[e.i].push({ opp: e.j, wSelf: e.wij, tot: e.total });
    adj[e.j].push({ opp: e.i, wSelf: e.wji, tot: e.total });
  }

  for (let iter = 0; iter < 30; iter++) {
    const next = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let num = 0.5; // half virtual win against anchor=1.0
      let den = 1.0 / (strengths[i] + 1.0); // 1 virtual game against anchor=1.0
      for (const edge of adj[i]) {
        num += edge.wSelf;
        den += edge.tot / (strengths[i] + strengths[edge.opp]);
      }
      next[i] = den > 0 ? num / den : 1.0;
    }
    let logSum = 0;
    for (let i = 0; i < n; i++) logSum += Math.log(Math.max(1e-6, next[i]));
    const geoMean = Math.exp(logSum / n);
    for (let i = 0; i < n; i++) {
      strengths[i] = next[i] / geoMean;
    }
  }

  const countries = slugs.map((slug, i) => {
    const s = strengths[i];
    const btScore = Math.max(1, Math.min(99, Math.round(100 * (s / (s + 1)))));
    const app = appearances[i];
    const winRate = app > 0 ? Number(((wins[i] + 0.5 * ties[i]) / app).toFixed(3)) : null;
    return {
      slug,
      btScore,
      strength: Number(s.toFixed(4)),
      wins: wins[i],
      losses: losses[i],
      ties: ties[i],
      appearances: app,
      winRate,
    };
  });

  countries.sort((a, b) => b.btScore - a.btScore || b.appearances - a.appearances || a.slug.localeCompare(b.slug));
  return countries;
}
