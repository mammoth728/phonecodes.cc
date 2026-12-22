// @ts-check
/**
 * Shared Cloudflare Pages Functions response, JSON-body, and hashing utilities.
 * Lives in lib/ (outside functions/) so Pages Functions never mounts it as a route.
 */

/** @type {Readonly<Record<string, string>>} */
export const JSON_HEADERS = Object.freeze({
  'Content-Type': 'application/json; charset=utf-8',
});

/**
 * @param {unknown} payload
 * @param {number} [status]
 * @param {Record<string, string> | null} [extraHeaders]
 * @returns {Response}
 */
export function jsonResponse(payload, status = 200, extraHeaders = null) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: extraHeaders ? { ...JSON_HEADERS, ...extraHeaders } : JSON_HEADERS,
  });
}

/**
 * @param {Request} request
 * @returns {Promise<{ ok: boolean, body: any }>}
 */
export async function readJsonBody(request) {
  try {
    return { ok: true, body: await request.json() };
  } catch {
    return { ok: false, body: null };
  }
}

/**
 * @param {string} text
 * @returns {Promise<string>}
 */
export async function sha256Short(text) {
  const buf = new TextEncoder().encode(String(text || ''));
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)]
    .slice(0, 8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * @param {Request} request
 * @param {string} salt
 * @returns {Promise<string>}
 */
export function getClientIpHash(request, salt) {
  const rawIp = request.headers.get('CF-Connecting-IP') || '0.0.0.0';
  return sha256Short(`ip:${rawIp}:${salt}`);
}
