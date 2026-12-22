// @ts-check
/**
 * Isomorphic validation for Community Feedback submissions (/api/feedback).
 * Works cleanly in Cloudflare Pages Functions (Workers runtime), Node.js, and browsers.
 */

import { VALID_SLUGS } from './poll-stats.js';

export const VALID_FEEDBACK_CATEGORIES = new Set([
  'ev',
  'boundary',
  'mobile_trap',
  'bug',
  'idea',
]);

/**
 * @param {any} body
 * @returns {{ ok: false, error: string } | { ok: true, category: string, country_slug: string | null, area_code: string | null, handle: string | null, message: string }}
 */
export function normalizeFeedbackPayload(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid JSON payload' };
  }

  const category = String(body.category || '').trim();
  if (!VALID_FEEDBACK_CATEGORIES.has(category)) {
    return { ok: false, error: 'Invalid feedback category' };
  }

  const rawSlug = body.countrySlug == null ? '' : String(body.countrySlug).trim();
  if (rawSlug && !VALID_SLUGS.has(rawSlug)) {
    return { ok: false, error: 'Invalid country slug' };
  }

  const areaCode = String(body.areaCode || '')
    .trim()
    .slice(0, 24);
  const handle = String(body.handle || '')
    .trim()
    .slice(0, 40);
  const message = String(body.message || '')
    .trim()
    .replace(/\r\n/g, '\n');

  if (message.length < 5) {
    return { ok: false, error: 'Please enter at least 5 characters' };
  }
  if (message.length > 600) {
    return { ok: false, error: 'Feedback must be 600 characters or fewer' };
  }

  return {
    ok: true,
    category,
    country_slug: rawSlug || null,
    area_code: areaCode || null,
    handle: handle || null,
    message,
  };
}
