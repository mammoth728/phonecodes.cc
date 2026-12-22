// @ts-check
/**
 * Isomorphic Community Findability Poll validation & regularized Bradley-Terry ranker.
 * Works cleanly in Cloudflare Pages Functions (Workers runtime), Node.js, and browsers.
 */

export const DEFAULT_COUNTRY_ORDER = [
  'br', 'jp', 'za', 'ru-3digit', 'fr', 'ca', 'es-3digit', 'de', 'mx-3digit', 'it-3digit',
  'ua', 'ar-3digit', 'pt', 'pl', 'gb', 'tr-3digit', 'gr-3digit', 'tw', 'kr', 'th',
  'kz', 'nz', 'sk', 'ie', 'au', 'nl', 'ro', 'bg', 'cn', 'us',
  'be', 'rs', 'cl', 'se', 'cz', 'at', 'hr', 'fi', 'hu', 'lk',
  'cy', 'py', 'il', 'ba', 'no', 'lt', 'ch', 'my', 'tn', 'na',
  'bw', 'in', 'ge', 'vn', 'jo', 'om', 'ae', 'pa', 'ke', 'gh',
  'mn', 'si', 'me', 'mk', 'ng', 'al', 'xk', 'kg', 'pe', 'ph',
  'co', 'ec', 'np', 'bd', 'id', 'uy', 'bt', 'la', 'bo', 'kh',
  'ug', 'mg', 'lb',
];

export const DEFAULT_COUNTRY_TIERS = {
  t1: [
    'br', 'jp', 'za', 'ru-3digit', 'fr', 'es-3digit', 'de', 'mx-3digit', 'it-3digit', 'ua',
    'ar-3digit', 'pt', 'pl', 'tr-3digit', 'gr-3digit', 'tw', 'kr', 'kz', 'nz', 'au',
  ],
  t2: [
    'ca', 'gb', 'th', 'sk', 'ie', 'nl', 'ro', 'bg', 'cn', 'us',
    'be', 'rs', 'cl', 'se', 'cz', 'at', 'hr', 'fi', 'hu', 'lk',
    'cy', 'py', 'il', 'lt', 'ch', 'my', 'tn', 'bw', 'jo', 'om',
    'ae', 'si',
  ],
  t3: [
    'ba', 'no', 'na', 'in', 'ge', 'vn', 'pa', 'ke', 'gh', 'mn',
    'me', 'mk', 'ng', 'al', 'xk', 'kg', 'pe', 'ph', 'co', 'ec',
    'np', 'bd', 'id', 'uy', 'bt', 'la', 'bo', 'kh', 'ug', 'mg',
    'lb',
  ],
};

const T1_SET = new Set(DEFAULT_COUNTRY_TIERS.t1);
const T2_SET = new Set(DEFAULT_COUNTRY_TIERS.t2);

/**
 * Returns the curated default value tier (1, 2, or 3) for a country slug.
 * @param {string} slug
 * @returns {1 | 2 | 3}
 */
export function getDefaultCountryTier(slug) {
  if (T1_SET.has(slug)) return 1;
  if (T2_SET.has(slug)) return 2;
  return 3;
}

export const DEFAULT_RANK_BY_SLUG = new Map(DEFAULT_COUNTRY_ORDER.map((s, i) => [s, i + 1]));
export const VALID_SLUGS = new Set(DEFAULT_COUNTRY_ORDER);
export const PRIOR_VIRTUAL_VOTES = 300;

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
export function computePollStandings(pairRows = [], slugs = DEFAULT_COUNTRY_ORDER) {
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

  // Self-anchored Bayesian Bradley-Terry prior equivalent to PRIOR_VIRTUAL_VOTES (300) virtual pairwise votes.
  // Each country plays `priorGames` virtual 50/50 ties against its own curated prior strength so 0 live votes
  // reproduce DEFAULT_COUNTRY_ORDER exactly while strong community consensus cleanly overrides it.
  const priorGames = n > 0 ? (2 * PRIOR_VIRTUAL_VOTES) / n : 0;
  const priorS = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const rank0 = (DEFAULT_RANK_BY_SLUG.get(slugs[i]) ?? (n + 1) / 2) - 1;
    const logit = 2.4 * (1 - (2 * rank0) / Math.max(1, n - 1));
    priorS[i] = Math.exp(logit);
  }

  const strengths = new Float64Array(priorS);
  /** @type {Array<Array<{ opp: number, wSelf: number, tot: number }>>} */
  const adj = Array.from({ length: n }, () => []);
  for (const e of pairEdges) {
    adj[e.i].push({ opp: e.j, wSelf: e.wij, tot: e.total });
    adj[e.j].push({ opp: e.i, wSelf: e.wji, tot: e.total });
  }

  for (let iter = 0; iter < 50; iter++) {
    const next = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let num = 0.5 * priorGames;
      let den = priorGames / (strengths[i] + priorS[i]);
      for (const edge of adj[i]) {
        num += edge.wSelf;
        den += edge.tot / (strengths[i] + strengths[edge.opp]);
      }
      next[i] = den > 0 ? num / den : priorS[i];
    }
    let logSum = 0;
    for (let i = 0; i < n; i++) logSum += Math.log(Math.max(1e-6, next[i]));
    const geoMean = Math.exp(logSum / Math.max(1, n));
    for (let i = 0; i < n; i++) {
      strengths[i] = next[i] / geoMean;
    }
  }

  const countries = slugs.map((slug, i) => {
    const s = strengths[i];
    const btScore = Math.max(1, Math.min(99, Math.round(100 * (s / (s + 1)))));
    const app = appearances[i];
    const winRate = app > 0 ? Number(((wins[i] + 0.5 * ties[i]) / app).toFixed(3)) : null;
    const priorRank = DEFAULT_RANK_BY_SLUG.get(slug) ?? i + 1;
    return {
      slug,
      btScore,
      strength: Number(s.toFixed(4)),
      priorRank,
      wins: wins[i],
      losses: losses[i],
      ties: ties[i],
      appearances: app,
      winRate,
    };
  });

  countries.sort((a, b) => b.strength - a.strength || a.priorRank - b.priorRank || a.slug.localeCompare(b.slug));
  return countries;
}
