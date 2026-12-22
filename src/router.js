// @ts-check
/**
 * Minimal hash router for Atlas (explore), Train (learn), Millionaire, and Progress views.
 * Supported routes:
 *   #/
 *   #/explore/:slug
 *   #/explore/:slug/:p1
 *   #/explore/:slug/:p1/:p2
 *   #/learn
 *   #/learn/:slug
 *   #/learn/:deckSeg1/:deckSeg2/...  (e.g. #/learn/us/t/single-states -> deck us:t:single-states)
 *   #/millionaire
 *   #/progress (and alias #/improve)
 *   #/about (and alias #/credits)
 *   #/how-it-works (and aliases #/under-the-hood, #/spec)
 */

/**
 * @param {{ hash?: string, search?: string }} [locationObj]
 * @returns {RouteState}
 */
export function parseRoute(locationObj = window.location) {
  const rawHash = locationObj.hash || '';
  if (rawHash && rawHash.startsWith('#/')) {
    const parts = rawHash
      .slice(2)
      .split('/')
      .filter(Boolean)
      .map((s) => decodeURIComponent(s));

    if (parts.length === 0) {
      return { tab: 'explore', slug: null, path: [] };
    }
    const [head, slug = null, ...rest] = parts;
    if (head === 'explore') {
      const path = rest.filter((seg) => seg && seg !== 'all').slice(0, 2);
      return { tab: 'explore', slug: slug || null, path };
    }
    if (head === 'learn') {
      if (rest.length > 0) {
        const deckId = [slug, ...rest.flatMap((seg) => seg.split(':'))].filter(Boolean).join(':');
        return { tab: 'learn', slug: slug || null, deckId, path: [] };
      }
      if (slug && slug.includes(':')) {
        return { tab: 'learn', slug: slug.split(':')[0] || null, deckId: slug, path: [] };
      }
      return { tab: 'learn', slug: slug || null, deckId: null, path: [] };
    }
    if (head === 'millionaire') {
      if (slug === 'geo') return { tab: 'geo-millionaire', slug: null, path: [] };
      return { tab: 'millionaire', slug: null, path: [] };
    }
    if (head === 'geo-millionaire') {
      return { tab: 'geo-millionaire', slug: null, path: [] };
    }
    if (head === 'progress' || head === 'improve') {
      return { tab: 'progress', slug: null, path: [] };
    }
    if (head === 'about' || head === 'credits') {
      return { tab: 'about', slug: null, path: [] };
    }
    if (head === 'how-it-works' || head === 'under-the-hood' || head === 'spec') {
      return { tab: 'hood', slug: null, path: [] };
    }
  }

  // Legacy query-param fallback (?country=xx)
  const params = new URLSearchParams(locationObj.search || '');
  const legacySlug = params.get('country');
  if (legacySlug) {
    return { tab: 'explore', slug: legacySlug, path: [], fromLegacyQuery: true };
  }

  return { tab: 'explore', slug: null, path: [] };
}

/**
 * @param {Partial<RouteState> | null | undefined} route
 * @returns {string}
 */
export function formatRouteHash(route) {
  const tab = route?.tab || 'explore';
  if (tab === 'progress' || tab === 'improve') return '#/progress';
  if (tab === 'about' || tab === 'credits') return '#/about';
  if (tab === 'hood' || tab === 'how-it-works') return '#/how-it-works';
  if (tab === 'millionaire') return '#/millionaire';
  if (tab === 'geo-millionaire') return '#/geo-millionaire';
  if (tab === 'learn') {
    if (route.deckId) {
      const segs = String(route.deckId)
        .split(':')
        .filter(Boolean)
        .map((p) => encodeURIComponent(p));
      if (segs.length > 0) return `#/learn/${segs.join('/')}`;
    }
    return route.slug ? `#/learn/${encodeURIComponent(route.slug)}` : '#/learn';
  }
  if (route.slug) {
    const pathSegs = Array.isArray(route.path)
      ? route.path.filter((p) => p && p !== 'all')
      : route.prefix && route.prefix !== 'all'
        ? [route.prefix]
        : [];
    if (pathSegs.length > 0) {
      return `#/explore/${encodeURIComponent(route.slug)}/${pathSegs
        .map((p) => encodeURIComponent(p))
        .join('/')}`;
    }
    return `#/explore/${encodeURIComponent(route.slug)}`;
  }
  return '#/';
}

let currentRouteKey = '';

/**
 * @param {Partial<RouteState>} route
 * @param {{ replace?: boolean }} [opts]
 */
export function setRoute(route, { replace = false } = {}) {
  const nextHash = formatRouteHash(route);
  currentRouteKey = nextHash;
  const url = new URL(window.location.href);
  if (url.searchParams.has('country')) {
    url.searchParams.delete('country');
  }
  url.hash = nextHash;
  const targetUrl = url.pathname + url.search + url.hash;

  if (window.location.pathname + window.location.search + window.location.hash === targetUrl) {
    return;
  }

  if (replace) {
    window.history.replaceState(null, '', targetUrl);
  } else {
    window.history.pushState(null, '', targetUrl);
  }
}

/**
 * @param {(route: RouteState) => void} callback
 * @returns {() => void}
 */
export function onRouteChange(callback) {
  currentRouteKey = formatRouteHash(parseRoute());
  const handler = () => {
    const parsed = parseRoute();
    const key = formatRouteHash(parsed);
    if (key === currentRouteKey) return;
    currentRouteKey = key;
    callback(parsed);
  };
  window.addEventListener('hashchange', handler);
  window.addEventListener('popstate', handler);
  return () => {
    window.removeEventListener('hashchange', handler);
    window.removeEventListener('popstate', handler);
  };
}
