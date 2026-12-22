// @ts-check
/**
 * Isomorphic validation for anonymous Millionaire play telemetry (/api/play).
 * Private by design: write-only endpoint, no public read.
 */

const STATUSES = new Set(['MILLIONAIRE', 'CASHED OUT', 'BUSTED']);
// Maximum legitimate prize for clearing `rung` questions (0..15) on the Millionaire ladder.
const LADDER_COWS = [0, 100, 200, 300, 500, 1000, 2000, 4000, 8000, 16000, 32000, 64000, 125000, 250000, 500000, 1000000];

/**
 * @param {any} body
 * @returns {{ ok: false, error: string } | { ok: true, mode: 'geography' | 'areacodes', event: 'start' | 'end', anon_id: string, status: string | null, rung: number, cows: number, time_ms: number, lifelines: number, questions_json: string | null }}
 */
export function normalizePlayPayload(body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Invalid payload' };

  const event = String(body.event || '');
  if (event !== 'start' && event !== 'end') return { ok: false, error: 'Invalid event' };

  const anonId = String(body.anonId || '').trim();
  if (!/^[a-z0-9-]{8,64}$/i.test(anonId)) return { ok: false, error: 'Invalid anonId' };

  const mode = body.mode === 'geography' ? 'geography' : 'areacodes';

  /** @param {unknown} v @param {number} max */
  const clamp = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));
  const rung = clamp(body.rung, 15);
  let status = null;
  let questions_json = null;
  if (event === 'end') {
    status = String(body.status || '').toUpperCase().slice(0, 20);
    if (!STATUSES.has(status)) status = 'LOST';
    if (Array.isArray(body.questions) && body.questions.length > 0) {
      const cleaned = body.questions.slice(0, 15).map((item) => {
        const q = item && typeof item === 'object' ? item : {};
        const r = Math.max(1, Math.min(15, Math.round(Number(q.r) || 1)));
        const okRaw = Math.round(Number(q.ok));
        const ok = okRaw === 1 ? 1 : okRaw === -1 ? -1 : 0;
        /** @type {Record<string, string | number | null>} */
        const entry = {
          r,
          k: String(q.k || '').trim().slice(0, 64),
          kind: String(q.kind || '').trim().slice(0, 24),
          s: q.s == null ? null : String(q.s).trim().slice(0, 20) || null,
          ok,
          ms: clamp(q.ms, 1800000),
          ll: String(q.ll || '').trim().slice(0, 16),
        };
        const pick = String(q.pick || '').trim().toUpperCase();
        const ans = String(q.ans || '').trim().toUpperCase();
        const aud = String(q.aud || '').trim().toUpperCase();
        const fr = String(q.fr || '').trim().toUpperCase();
        if (/^[ABCD]$/.test(pick)) entry.pick = pick;
        if (/^[ABCD]$/.test(ans)) entry.ans = ans;
        if (/^[ABCD]{2,4}$/.test(aud)) entry.aud = aud;
        if (/^[ABCD-]$/.test(fr)) entry.fr = fr;
        return entry;
      });
      const serialized = JSON.stringify(cleaned);
      if (serialized.length <= 4000) questions_json = serialized;
    }
  }

  let maxCows = LADDER_COWS[rung] ?? 0;
  if (event === 'start') {
    maxCows = 0;
  } else if (status === 'BUSTED' || status === 'LOST') {
    maxCows = rung >= 10 ? 32000 : rung >= 5 ? 1000 : 0;
  }

  return {
    ok: true,
    mode,
    event,
    anon_id: anonId,
    status,
    rung,
    cows: clamp(body.cows, maxCows),
    time_ms: clamp(body.timeMs, 2 * 3600 * 1000),
    lifelines: clamp(body.lifelines, 3),
    questions_json,
  };
}
