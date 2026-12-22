// @ts-check
/**
 * Isomorphic validation for 1-3 star Millionaire question ratings (/api/question-rating).
 */

const VALID_MODES = new Set(['geography', 'areacodes']);
const KEY_RE = /^[A-Za-z0-9:._-]{2,100}$/;
const KIND_RE = /^[a-z0-9-]{2,40}$/;
const SLUG_RE = /^[a-z0-9-]{2,20}$/;
const VOTER_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;

/**
 * @param {any} body
 * @returns {{ ok: false, error: string } | { ok: true, mode: 'geography' | 'areacodes', questionKey: string, kind: string, slug: string | null, rung: number, rating: number, voterId: string, promptPreview: string | null }}
 */
export function normalizeQuestionRatingPayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid payload' };
  }

  const mode = String(body.mode || '').trim();
  if (!VALID_MODES.has(mode)) {
    return { ok: false, error: 'Invalid mode' };
  }

  const questionKey = String(body.questionKey || '').trim();
  if (!KEY_RE.test(questionKey)) {
    return { ok: false, error: 'Invalid questionKey' };
  }

  const kind = String(body.kind || '').trim();
  if (!KIND_RE.test(kind)) {
    return { ok: false, error: 'Invalid kind' };
  }

  const rawSlug = body.slug == null ? '' : String(body.slug).trim();
  const slug = rawSlug && SLUG_RE.test(rawSlug) ? rawSlug : null;

  const rung = Number(body.rung);
  if (!Number.isInteger(rung) || rung < 1 || rung > 15) {
    return { ok: false, error: 'Rung must be an integer 1..15' };
  }

  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 3) {
    return { ok: false, error: 'Rating must be an integer 1..3' };
  }

  const voterId = String(body.voterId || '').trim();
  if (!VOTER_ID_RE.test(voterId)) {
    return { ok: false, error: 'Invalid voterId' };
  }

  const rawPrompt = typeof body.promptPreview === 'string' ? body.promptPreview.replace(/\s+/g, ' ').trim() : '';
  const promptPreview = rawPrompt ? rawPrompt.slice(0, 160) : null;

  return {
    ok: true,
    mode: /** @type {'geography' | 'areacodes'} */ (mode),
    questionKey,
    kind,
    slug,
    rung,
    rating,
    voterId,
    promptPreview,
  };
}
