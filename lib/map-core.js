/**
 * Shared projection, deterministic rainbow digit colors, light-to-dark shading,
 * point-in-polygon tests, and SVG geometry helpers for learnphonecodes.com.
 */

// Sequential high-contrast non-red group colors (red is reserved for mobile / foul / ignore warnings)
export const ORDERED_GROUP_HSL = [
  { h: 217, s: 88, l: 52 }, // 0: Vivid Blue
  { h: 28,  s: 92, l: 50 }, // 1: Vivid Orange
  { h: 152, s: 72, l: 38 }, // 2: Emerald Green
  { h: 278, s: 72, l: 54 }, // 3: Royal Purple
  { h: 188, s: 84, l: 40 }, // 4: Deep Cyan / Teal
  { h: 45,  s: 95, l: 48 }, // 5: Golden Amber
  { h: 328, s: 72, l: 52 }, // 6: Magenta / Berry
  { h: 86,  s: 68, l: 40 }, // 7: Olive / Chartreuse
  { h: 244, s: 74, l: 58 }, // 8: Indigo
  { h: 22,  s: 52, l: 38 }, // 9: Warm Brown
];

// Kept for backward compatibility if any external script imports it
export const DISTINCT_PALETTE = [
  '#2563eb', '#ea580c', '#16a34a', '#9333ea', '#e11d48',
  '#0891b2', '#d97706', '#4f46e5', '#65a30d', '#db2777',
];

export function hslToHex(h, s, l) {
  const sNorm = Math.max(0, Math.min(100, s)) / 100;
  const lNorm = Math.max(0, Math.min(100, l)) / 100;
  const k = (n) => (n + h / 30) % 12;
  const a = sNorm * Math.min(lNorm, 1 - lNorm);
  const f = (n) => lNorm - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  const toHex = (x) => Math.round(255 * x).toString(16).padStart(2, '0');
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

export function toMercator(lon, lat) {
  const clampedLat = Math.max(-85, Math.min(85, lat));
  const rad = (clampedLat * Math.PI) / 180;
  const y = (-Math.log(Math.tan(Math.PI / 4 + rad / 2)) * 180) / Math.PI;
  return [lon, y];
}

export function fromMercator(mx, my) {
  const lat = (2 * Math.atan(Math.exp((-my * Math.PI) / 180)) - Math.PI / 2) * (180 / Math.PI);
  return [mx, lat];
}

export function getSharedLeadingPrefix(features) {
  if (!features || !features.length) return '';
  const codes = features.map((f) => f.codeDigits || f.code || '').filter(Boolean);
  if (!codes.length) return '';
  const minLen = Math.min(...codes.map((c) => c.length));
  let prefix = '';
  for (let i = 0; i < minLen - 1; i++) {
    const ch = codes[0][i];
    if (codes.every((c) => c[i] === ch)) {
      prefix += ch;
    } else {
      break;
    }
  }
  return prefix;
}

export function getTypicalCodeLen(features) {
  if (!features || !features.length) return 2;
  const lens = features
    .map((f) => (f.codeDigits || f.code || '').length)
    .sort((a, b) => a - b);
  return lens[Math.min(lens.length - 1, Math.floor(lens.length * 0.8))];
}

export function formatGroupLabel(prefix, items, prefixLen) {
  if (items.some((f) => f.customGroup === prefix)) return prefix;
  if (items.every((f) => f.code === prefix)) return prefix;
  if (items.length === 1 && /^01\s/.test(items[0].code || '')) return items[0].code;
  const typLen = getTypicalCodeLen(items);
  const base = typLen - prefixLen >= 2 ? `${prefix}xx` : `${prefix}x`;
  // Show real 01–05 phone region prefixes on French 2x–9x groups (e.g., "02 3x", "02/04 9x")
  const frZones = [
    ...new Set(
      items
        .map((f) => {
          const m = String(f.code || '').match(/^(0[1-5])\s+\d/);
          return m ? m[1] : null;
        })
        .filter(Boolean)
    ),
  ].sort();
  if (frZones.length === 1) return `${frZones[0]} ${base}`;
  if (frZones.length === 2) return `${frZones[0]}/${frZones[1]} ${base}`;
  if (frZones.length >= 3) return `${frZones[0]}–${frZones[frZones.length - 1]} ${base}`;
  return base;
}

/**
 * Adjusts hex color lightness by factor (-0.35 to +0.35) for borders or subtle variation.
 */
export function shadeHex(hex, amount) {
  const num = parseInt(hex.replace('#', ''), 16);
  const r = Math.min(
    255,
    Math.max(0, Math.round(((num >> 16) & 255) * (1 + amount) + (amount > 0 ? 255 * amount * 0.25 : 0)))
  );
  const g = Math.min(
    255,
    Math.max(0, Math.round(((num >> 8) & 255) * (1 + amount) + (amount > 0 ? 255 * amount * 0.25 : 0)))
  );
  const b = Math.min(
    255,
    Math.max(0, Math.round((num & 255) * (1 + amount) + (amount > 0 ? 255 * amount * 0.25 : 0)))
  );
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/**
 * Computes a light-to-dark shade of a group's hue from index 0 (lightest, lowest code)
 * to index total - 1 (darkest, highest code).
 */
export function getMonochromeShade(hsl, index, total) {
  if (total <= 1) return hslToHex(hsl.h, hsl.s, hsl.l);
  const t = index / (total - 1); // 0 -> lightest, 1 -> darkest
  // Scale lightness span by how many codes exist so smaller groups stay in the middle of the scale,
  // only reaching the lightest/darkest ends when ~9+ codes are present.
  const maxSpan = 42;
  const span = Math.min(maxSpan, 6 + (total - 1) * 4.5);
  const isYellow = hsl.h >= 40 && hsl.h <= 62;
  const midL = isYellow ? 56 : 53;
  const lightL = Math.min(75, midL + span / 2);
  const darkL = Math.max(isYellow ? 38 : 32, midL - span / 2);
  const l = Math.round(lightL - t * (lightL - darkL));
  const s = Math.min(94, Math.max(52, Math.round(hsl.s + (t - 0.5) * 8)));
  return hslToHex(hsl.h, s, l);
}

export function buildGroups(features, prefixLen = null) {
  const useCustom =
    prefixLen === 'custom' || (prefixLen == null && features.some((f) => f.customGroup));

  if (useCustom) {
    const map = new Map();
    for (const f of features) {
      const p = f.customGroup || f.prefix;
      if (!map.has(p)) map.set(p, []);
      map.get(p).push(f);
    }

    const prefixes = [...map.keys()].sort((a, b) => {
      const minA = Math.min(...map.get(a).map((f) => f.customGroupOrder ?? 999));
      const minB = Math.min(...map.get(b).map((f) => f.customGroupOrder ?? 999));
      if (minA !== minB) return minA - minB;
      return a.localeCompare(b, undefined, { numeric: true });
    });

    return prefixes.map((prefix, idx) => {
      const items = [...map.get(prefix)].sort((a, b) =>
        (a.codeDigits || a.code).localeCompare(b.codeDigits || b.code)
      );
      const codes = items.map((f) => f.code);
      const hsl = { ...ORDERED_GROUP_HSL[idx % ORDERED_GROUP_HSL.length] };
      return {
        prefix,
        hueDigit: prefix,
        hsl,
        label: prefix,
        color: hslToHex(hsl.h, hsl.s, hsl.l),
        features: items,
        featureKeys: new Set(items.map((f) => f.key)),
        codes,
      };
    });
  }

  const map = new Map();
  for (const f of features) {
    const p = prefixLen ? (f.codeDigits || f.code).slice(0, prefixLen) : f.prefix;
    if (!map.has(p)) map.set(p, []);
    map.get(p).push(f);
  }
  const resolvedLen = prefixLen || 2;
  const sharedLen = getSharedLeadingPrefix(features).length;
  const prefixes = [...map.keys()].sort((a, b) =>
    sharedLen > 0 ? a.localeCompare(b) : a.localeCompare(b, undefined, { numeric: true })
  );

  // Group prefixes by their hue digit (first non-shared digit) so sub-groups keep their parent color family
  const hueBucketMap = new Map();
  for (const p of prefixes) {
    const hueDigit = p[Math.min(sharedLen, p.length - 1)];
    if (!hueBucketMap.has(hueDigit)) hueBucketMap.set(hueDigit, []);
    hueBucketMap.get(hueDigit).push(p);
  }

  const bucketKeys = [...hueBucketMap.keys()].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true })
  );

  return prefixes.map((prefix) => {
    const items = [...map.get(prefix)].sort((a, b) =>
      (a.codeDigits || a.code).localeCompare(b.codeDigits || b.code)
    );
    const codes = items.map((f) => f.code);
    const hueDigit = prefix[Math.min(sharedLen, prefix.length - 1)];
    const bucketIdx = Math.max(0, bucketKeys.indexOf(hueDigit));
    const baseHsl = ORDERED_GROUP_HSL[bucketIdx % ORDERED_GROUP_HSL.length];

    const siblings = hueBucketMap.get(hueDigit) || [prefix];
    let hsl = { ...baseHsl };
    if (siblings.length > 1) {
      const sIdx = siblings.indexOf(prefix);
      const t = sIdx / (siblings.length - 1);
      hsl = { h: baseHsl.h, s: baseHsl.s, l: Math.round(68 - t * 32) };
    }

    return {
      prefix,
      hueDigit,
      hsl,
      label: formatGroupLabel(prefix, items, resolvedLen),
      color: hslToHex(hsl.h, hsl.s, hsl.l),
      features: items,
      featureKeys: new Set(items.map((f) => f.key)),
      codes,
    };
  });
}

function getMercatorBounds(features) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const feat of features) {
    for (const poly of feat.geometry.coordinates) {
      for (const ring of poly) {
        for (const [lon, lat] of ring) {
          const [x, y] = toMercator(lon, lat);
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/**
 * Computes a complete SVG projection layout for a quiz dataset:
 * - Main features fitted to the frame (with padding)
 * - Optional Canary Islands inset box placed in bottom-left when includeInset is true
 */
export function buildProjectionLayout(features, options = {}) {
  const {
    width = 1200,
    height = 860,
    padding = { top: 28, right: 28, bottom: 28, left: 28 },
    includeInset = true,
    insetBox = null,
  } = options;

  const mainFeatures = features.filter((f) => !f.inset);
  const insetFeatures = features.filter((f) => f.inset);
  const hasInset = includeInset && insetFeatures.length > 0;

  const mainBounds = getMercatorBounds(mainFeatures.length ? mainFeatures : features);
  const availW = width - padding.left - padding.right;
  const availH = height - padding.top - padding.bottom;
  const mainScale = Math.min(availW / mainBounds.width, availH / mainBounds.height);
  const renderedW = mainBounds.width * mainScale;
  const renderedH = mainBounds.height * mainScale;
  const offsetX = padding.left + (availW - renderedW) / 2;
  const offsetY = padding.top + (availH - renderedH) / 2;

  const projectMain = (lon, lat) => {
    const [mx, my] = toMercator(lon, lat);
    return [
      offsetX + (mx - mainBounds.minX) * mainScale,
      offsetY + (my - mainBounds.minY) * mainScale,
    ];
  };

  let projectInset = projectMain;
  let resolvedInsetRect = null;

  if (hasInset) {
    const insetBounds = getMercatorBounds(insetFeatures);
    const boxW = insetBox?.w ?? Math.round(width * 0.25);
    const boxH = insetBox?.h ?? Math.round(height * 0.19);
    const boxX = insetBox?.x ?? padding.left + 8;
    const boxY = insetBox?.y ?? height - padding.bottom - boxH - 8;
    const innerPadX = 14;
    const innerPadTop = 22;
    const innerPadBottom = 10;

    const inScale = Math.min(
      (boxW - innerPadX * 2) / insetBounds.width,
      (boxH - innerPadTop - innerPadBottom) / insetBounds.height
    );
    const inW = insetBounds.width * inScale;
    const inH = insetBounds.height * inScale;
    const inOffX = boxX + (boxW - inW) / 2;
    const inOffY = boxY + innerPadTop + (boxH - innerPadTop - innerPadBottom - inH) / 2;

    projectInset = (lon, lat) => {
      const [mx, my] = toMercator(lon, lat);
      return [
        inOffX + (mx - insetBounds.minX) * inScale,
        inOffY + (my - insetBounds.minY) * inScale,
      ];
    };
    resolvedInsetRect = { x: boxX, y: boxY, w: boxW, h: boxH, scale: inScale };
  }

  const featurePaths = new Map();
  const labelPositions = new Map();

  for (const feat of features) {
    const isInset = Boolean(feat.inset);
    if (isInset && !hasInset) continue;
    const proj = isInset ? projectInset : projectMain;
    const scale = isInset ? resolvedInsetRect.scale : mainScale;

    const parts = [];
    for (const poly of feat.geometry.coordinates) {
      for (const ring of poly) {
        if (ring.length === 0) continue;
        let cmd = 'M';
        for (let i = 0; i < ring.length; i++) {
          const [px, py] = proj(ring[i][0], ring[i][1]);
          parts.push(`${cmd}${px.toFixed(1)},${py.toFixed(1)}`);
          cmd = 'L';
        }
        parts.push('Z');
      }
    }

    const [lx, ly] = proj(feat.label[0], feat.label[1]);
    featurePaths.set(feat.key, parts.join(''));
    labelPositions.set(feat.key, {
      x: lx,
      y: ly,
      radiusPx: feat.labelRadius * scale,
    });
  }

  return {
    width,
    height,
    mainScale,
    insetRect: resolvedInsetRect,
    featurePaths,
    labelPositions,
  };
}

export function findGroupForFeature(feat, groups) {
  return groups.find((g) => g.featureKeys.has(feat.key));
}

export function getFeatureColor(feat, groups, activePrefix = 'all') {
  const grp = findGroupForFeature(feat, groups);
  if (!grp) return activePrefix === 'all' ? '#64748b' : null;

  if (activePrefix === 'all') {
    const idx = grp.features.findIndex((f) => f.key === feat.key);
    const total = grp.features.length;
    if (total <= 1) return grp.color;
    // Gentle light-to-dark spread within each group while keeping its rainbow identity
    const t = idx / (total - 1);
    const l = Math.round(Math.min(72, grp.hsl.l + 10) - t * 20);
    return hslToHex(grp.hsl.h, grp.hsl.s, l);
  }

  if (grp.prefix !== activePrefix) {
    return null; // dimmed background province
  }

  const idx = grp.features.findIndex((f) => f.key === feat.key);
  return getMonochromeShade(grp.hsl, idx, grp.features.length);
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInMultiPolygon(lon, lat, multiPolyCoords) {
  for (const poly of multiPolyCoords) {
    if (!poly.length || !pointInRing(lon, lat, poly[0])) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h++) {
      if (pointInRing(lon, lat, poly[h])) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}
