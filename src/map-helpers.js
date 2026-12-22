import { buildProjectionLayout, findGroupForFeature, getFeatureColor, shadeHex } from '../lib/map-core.js';

export function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function getMapStyle(basemapId, theme) {
  if (basemapId === 'none') {
    return {
      version: 8,
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: {},
      layers: [
        {
          id: 'background',
          type: 'background',
          paint: { 'background-color': theme === 'dark' ? '#0f172a' : '#f8fafc' },
        },
      ],
    };
  }
  const allowed = new Set(['bright', 'liberty', 'positron', 'dark']);
  const styleName = allowed.has(basemapId) ? basemapId : 'bright';
  return `https://tiles.openfreemap.org/styles/${styleName}`;
}

export function scaleTextSizeExpr(val, factor) {
  if (typeof val === 'number') {
    return Math.round(val * factor * 10) / 10;
  }
  if (val && typeof val === 'object' && !Array.isArray(val) && Array.isArray(val.stops)) {
    return {
      ...val,
      stops: val.stops.map(([z, out]) => [z, scaleTextSizeExpr(out, factor)]),
    };
  }
  if (Array.isArray(val) && val.length >= 2) {
    const op = val[0];
    if (op === 'interpolate') {
      const next = [val[0], val[1], val[2]];
      for (let i = 3; i < val.length; i += 2) {
        next.push(val[i]);
        if (i + 1 < val.length) next.push(scaleTextSizeExpr(val[i + 1], factor));
      }
      return next;
    }
    if (op === 'step') {
      const next = [val[0], val[1], scaleTextSizeExpr(val[2], factor)];
      for (let i = 3; i < val.length; i += 2) {
        next.push(val[i]);
        if (i + 1 < val.length) next.push(scaleTextSizeExpr(val[i + 1], factor));
      }
      return next;
    }
    if (op === 'match') {
      const next = [val[0], val[1]];
      for (let i = 2; i < val.length - 1; i += 2) {
        next.push(val[i], scaleTextSizeExpr(val[i + 1], factor));
      }
      next.push(scaleTextSizeExpr(val[val.length - 1], factor));
      return next;
    }
    if (op === 'case') {
      const next = [val[0]];
      for (let i = 1; i < val.length - 1; i += 2) {
        next.push(val[i], scaleTextSizeExpr(val[i + 1], factor));
      }
      next.push(scaleTextSizeExpr(val[val.length - 1], factor));
      return next;
    }
  }
  return val;
}

export function applyMapTextScale(map, cacheMap, factor) {
  const style = map.getStyle();
  if (!style || !Array.isArray(style.layers)) return;

  if (cacheMap.size === 0) {
    for (const layer of style.layers) {
      if (layer.type !== 'symbol') continue;
      if (layer.id.startsWith('region-') || layer.id.startsWith('geo-mill-')) continue;
      if (!layer.layout || !('text-field' in layer.layout)) continue;
      const orig = layer.layout['text-size'] !== undefined ? layer.layout['text-size'] : 14;
      cacheMap.set(layer.id, structuredClone(orig));
    }
  }

  for (const [layerId, orig] of cacheMap.entries()) {
    if (!map.getLayer(layerId)) continue;
    try {
      map.setLayoutProperty(layerId, 'text-size', scaleTextSizeExpr(orig, factor));
    } catch {
      // Ignore symbol layers with non-scalable expressions
    }
  }
}

export function featuresToLngLatBounds(features) {
  const nonInset = features.filter((f) => !f.inset);
  const pool = nonInset.length ? nonInset : features;
  let minLat = Infinity;
  let minLon = Infinity;
  let maxLat = -Infinity;
  let maxLon = -Infinity;
  for (const f of pool) {
    const [w, s, e, n] = f.bbox;
    if (s < minLat) minLat = s;
    if (w < minLon) minLon = w;
    if (n > maxLat) maxLat = n;
    if (e > maxLon) maxLon = e;
  }
  return [
    [minLon, minLat],
    [maxLon, maxLat],
  ];
}

export function computeLabelFontSize(feat, isFocusedGroup, zoom = 5) {
  const zoomBoost = Math.max(0, Math.min(6, (zoom - 5) * 1.5));
  let base;
  if (!isFocusedGroup) {
    if (feat.labelRadius < 0.17) base = 9.5;
    else if (feat.labelRadius < 0.25) base = 10.5;
    else if (feat.labelRadius > 0.55) base = 13;
    else base = 11.5;
  } else {
    if (feat.labelRadius < 0.17) base = 12.5;
    else if (feat.labelRadius < 0.25) base = 13.5;
    else if (feat.labelRadius > 0.55) base = 16;
    else base = 14.5;
  }
  return Math.round((base + zoomBoost) * 2) / 2;
}

export function createLabelElement(text, fontSize, extraClass = '') {
  const el = document.createElement('div');
  el.className = `map-code-label ${extraClass}`.trim();
  el.innerHTML = `<span style="font-size:${fontSize}px">${text}</span>`;
  return el;
}

export function setBasemapLabelsVisible(map, visible) {
  if (!map) return;
  const style = map.getStyle();
  if (!style || !Array.isArray(style.layers)) return;
  const targetVis = visible ? 'visible' : 'none';
  for (const layer of style.layers) {
    if (layer.type !== 'symbol') continue;
    if (layer.id.startsWith('region-') || layer.id.startsWith('geo-mill-')) continue;
    try {
      if (map.getLayoutProperty(layer.id, 'visibility') !== targetVis) {
        map.setLayoutProperty(layer.id, 'visibility', targetVis);
      }
    } catch {
      // Ignore layers disposed mid-style-switch
    }
  }
}

export function ensureGeoOverlayLayers(map, geojson) {
  const empty = { type: 'FeatureCollection', features: [] };
  const data = geojson || empty;
  const styleLayers = map.getStyle()?.layers || [];
  const firstSymbol = styleLayers.find((l) => l.type === 'symbol');
  const beforeId = firstSymbol ? firstSymbol.id : undefined;

  if (!map.getSource('geo-mill-overlay')) {
    map.addSource('geo-mill-overlay', { type: 'geojson', data });
  } else {
    map.getSource('geo-mill-overlay').setData(data);
  }

  if (!map.getLayer('geo-mill-poly-fill')) {
    map.addLayer(
      {
        id: 'geo-mill-poly-fill',
        type: 'fill',
        source: 'geo-mill-overlay',
        filter: ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false],
        paint: {
          'fill-color': ['coalesce', ['get', 'fillColor'], '#f59e0b'],
          'fill-opacity': ['coalesce', ['get', 'fillOpacity'], 0.58],
        },
      },
      beforeId
    );
  }

  if (!map.getLayer('geo-mill-poly-line')) {
    map.addLayer(
      {
        id: 'geo-mill-poly-line',
        type: 'line',
        source: 'geo-mill-overlay',
        filter: ['match', ['geometry-type'], ['Polygon', 'MultiPolygon'], true, false],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['coalesce', ['get', 'lineColor'], '#ffffff'],
          'line-width': ['coalesce', ['get', 'lineWidth'], 2.6],
          'line-opacity': 0.95,
        },
      },
      beforeId
    );
  }

  if (!map.getLayer('geo-mill-river-casing')) {
    map.addLayer(
      {
        id: 'geo-mill-river-casing',
        type: 'line',
        source: 'geo-mill-overlay',
        filter: ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#0f172a',
          'line-width': 7,
          'line-opacity': 0.72,
        },
      },
      beforeId
    );
  }

  if (!map.getLayer('geo-mill-river-line')) {
    map.addLayer(
      {
        id: 'geo-mill-river-line',
        type: 'line',
        source: 'geo-mill-overlay',
        filter: ['match', ['geometry-type'], ['LineString', 'MultiLineString'], true, false],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['coalesce', ['get', 'lineColor'], '#f59e0b'],
          'line-width': 4,
          'line-opacity': 0.98,
        },
      },
      beforeId
    );
  }
}

export function clearMarkerList(list) {
  for (const m of list) m.remove();
  list.length = 0;
}

function detectStyleBoldFont(map) {
  const layers = map?.getStyle?.()?.layers || [];
  let fallback = null;
  for (const layer of layers) {
    if (layer.type !== 'symbol') continue;
    if (layer.id.startsWith('region-') || layer.id.startsWith('geo-mill-')) continue;
    const font = layer.layout?.['text-font'];
    if (!Array.isArray(font) || !font.length) continue;
    const joined = font.join(' ');
    if (/bold|medium|semibold/i.test(joined)) return font;
    if (!fallback) fallback = font;
  }
  return fallback || ['Noto Sans Bold'];
}

export function setRegionsHoverKeys(map, prevKeys = [], nextKeys = []) {
  if (!map || !map.getSource('regions')) return [];
  const cleanNext = Array.isArray(nextKeys) ? nextKeys.filter(Boolean) : [];
  const prevSet = new Set(prevKeys);
  const nextSet = new Set(cleanNext);

  for (const k of prevSet) {
    if (nextSet.has(k)) continue;
    try {
      map.setFeatureState({ source: 'regions', id: k }, { hover: false });
    } catch {
      // ignore if source reset mid-style-switch
    }
  }
  for (const k of nextSet) {
    if (prevSet.has(k)) continue;
    try {
      map.setFeatureState({ source: 'regions', id: k }, { hover: true });
    } catch {
      // ignore if source reset mid-style-switch
    }
  }

  if (map.getLayer('regions-hover-line')) {
    map.setFilter(
      'regions-hover-line',
      cleanNext.length ? ['in', ['get', 'key'], ['literal', cleanNext]] : ['==', ['get', 'key'], '']
    );
  }
  return cleanNext;
}

export function setRegionLabelsVisibility(map, { hideLabels = false, hoverKeys = [] } = {}) {
  if (!map || !map.getLayer('region-labels-text')) return;
  if (!hideLabels) {
    map.setFilter('region-labels-text', null);
    return;
  }
  const cleanKeys = Array.isArray(hoverKeys) ? hoverKeys.filter(Boolean) : [];
  map.setFilter(
    'region-labels-text',
    cleanKeys.length ? ['in', ['get', 'key'], ['literal', cleanKeys]] : ['==', ['get', 'key'], '']
  );
}

export function ensureRegionLabelLayer(
  map,
  labelGeojson,
  { theme = 'dark', hideLabels = false, hoverKeys = [], allowOverlap = false } = {}
) {
  if (!map) return;
  const empty = { type: 'FeatureCollection', features: [] };
  const data = labelGeojson || empty;

  if (!map.getSource('region-labels')) {
    map.addSource('region-labels', { type: 'geojson', data });
  } else {
    map.getSource('region-labels').setData(data);
  }

  const textColor = theme === 'dark' ? '#f8fafc' : '#0f172a';
  const haloColor = theme === 'dark' ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.94)';

  if (!map.getLayer('region-labels-text')) {
    map.addLayer({
      id: 'region-labels-text',
      type: 'symbol',
      source: 'region-labels',
      layout: {
        'text-field': ['get', 'label'],
        'text-font': detectStyleBoldFont(map),
        'text-size': [
          'interpolate',
          ['linear'],
          ['zoom'],
          3,
          ['*', ['get', 'size'], 0.85],
          6,
          ['get', 'size'],
          9,
          ['*', ['get', 'size'], 1.25],
        ],
        'text-anchor': 'center',
        'text-allow-overlap': Boolean(allowOverlap),
        'text-ignore-placement': Boolean(allowOverlap),
        'text-padding': 2,
        'symbol-sort-key': ['coalesce', ['get', 'sortKey'], 0],
      },
      paint: {
        'text-color': textColor,
        'text-halo-color': haloColor,
        'text-halo-width': 1.8,
        'text-halo-blur': 0.4,
      },
    });
  } else {
    map.setLayoutProperty('region-labels-text', 'text-allow-overlap', Boolean(allowOverlap));
    map.setLayoutProperty('region-labels-text', 'text-ignore-placement', Boolean(allowOverlap));
    map.setPaintProperty('region-labels-text', 'text-color', textColor);
    map.setPaintProperty('region-labels-text', 'text-halo-color', haloColor);
  }

  setRegionLabelsVisibility(map, { hideLabels, hoverKeys });
}

export function ensureRegionLayers(map, geojson) {
  const styleLayers = map.getStyle()?.layers || [];
  const firstSymbol = styleLayers.find((l) => l.type === 'symbol');
  const beforeId = firstSymbol ? firstSymbol.id : undefined;

  if (!map.getSource('regions')) {
    map.addSource('regions', { type: 'geojson', promoteId: 'key', data: geojson });
  } else {
    map.getSource('regions').setData(geojson);
  }

  if (!map.getLayer('regions-fill')) {
    map.addLayer(
      {
        id: 'regions-fill',
        type: 'fill',
        source: 'regions',
        paint: {
          'fill-color': [
            'case',
            ['boolean', ['feature-state', 'hover'], false],
            ['coalesce', ['get', 'hoverFillColor'], ['get', 'fillColor']],
            ['get', 'fillColor'],
          ],
          'fill-opacity': [
            'case',
            ['boolean', ['feature-state', 'hover'], false],
            ['coalesce', ['get', 'hoverFillOpacity'], ['get', 'fillOpacity']],
            ['get', 'fillOpacity'],
          ],
        },
      },
      beforeId
    );
  }

  if (!map.getLayer('regions-line')) {
    map.addLayer(
      {
        id: 'regions-line',
        type: 'line',
        source: 'regions',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': [
            'case',
            ['boolean', ['feature-state', 'hover'], false],
            ['coalesce', ['get', 'hoverLineColor'], ['get', 'lineColor']],
            ['get', 'lineColor'],
          ],
          'line-width': [
            'case',
            ['boolean', ['feature-state', 'hover'], false],
            ['coalesce', ['get', 'hoverLineWidth'], ['get', 'lineWidth']],
            ['get', 'lineWidth'],
          ],
          'line-opacity': [
            'case',
            ['boolean', ['feature-state', 'hover'], false],
            ['coalesce', ['get', 'hoverLineOpacity'], ['get', 'lineOpacity']],
            ['get', 'lineOpacity'],
          ],
        },
      },
      beforeId
    );
  }

  if (!map.getLayer('regions-hover-line')) {
    map.addLayer(
      {
        id: 'regions-hover-line',
        type: 'line',
        source: 'regions',
        filter: ['==', ['get', 'key'], ''],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['coalesce', ['get', 'hoverLineColor'], ['get', 'lineColor']],
          'line-width': ['coalesce', ['get', 'hoverLineWidth'], ['get', 'lineWidth']],
          'line-opacity': ['coalesce', ['get', 'hoverLineOpacity'], ['get', 'lineOpacity']],
        },
      },
      beforeId
    );
  }
}

/**
 * Picks a label anchor near the centroid of a group's largest contiguous polygon cluster
 * so zone labels land inside the main mass instead of an outlier fragment.
 */
function pickClusterCenterFeature(candidates) {
  if (!candidates || !candidates.length) return null;
  if (candidates.length === 1) return candidates[0];

  const n = candidates.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (i, j) => {
    const a = find(i);
    const b = find(j);
    if (a !== b) parent[a] = b;
  };
  const bboxesNear = (a, b, pad = 0.08) =>
    a &&
    b &&
    !(a[2] + pad < b[0] || b[2] + pad < a[0] || a[3] + pad < b[1] || b[3] + pad < a[1]);

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (bboxesNear(candidates[i].bbox, candidates[j].bbox, 0.08)) union(i, j);
    }
  }

  const clusters = new Map();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!clusters.has(r)) clusters.set(r, []);
    clusters.get(r).push(candidates[i]);
  }

  let bestCluster = candidates;
  let bestArea = -1;
  for (const cl of clusters.values()) {
    const area = cl.reduce((s, f) => s + (f.areaKm2 || (f.labelRadius || 0.1) ** 2 * 10000), 0);
    if (area > bestArea) {
      bestArea = area;
      bestCluster = cl;
    }
  }

  let wSum = 0;
  let sumLon = 0;
  let sumLat = 0;
  for (const f of bestCluster) {
    if (!f.label) continue;
    const w = Math.sqrt(Math.max(1, f.areaKm2 || (f.labelRadius || 0.1) ** 2 * 10000));
    wSum += w;
    sumLon += f.label[0] * w;
    sumLat += f.label[1] * w;
  }
  if (!wSum) return bestCluster[0];

  const avgLon = sumLon / wSum;
  const avgLat = sumLat / wSum;
  let best = bestCluster[0];
  let bestScore = Infinity;
  for (const f of bestCluster) {
    if (!f.label) continue;
    const dSq = (f.label[0] - avgLon) ** 2 + (f.label[1] - avgLat) ** 2;
    const score = dSq / (1 + Math.min(1, f.labelRadius || 0.2) * 0.45);
    if (score < bestScore) {
      bestScore = score;
      best = f;
    }
  }
  return best;
}

export function buildSvgMarkup(
  quiz,
  groups,
  {
    width,
    height,
    activePrefix = 'all',
    includeInset = true,
    insetBox = null,
    title = null,
    features = null,
    level = 'detailed',
    usHackFilter = null,
    hideLabels = false,
  }
) {
  const activeGrp = activePrefix === 'all' ? null : groups.find((g) => g.prefix === activePrefix);
  const scopedFeatures = Array.isArray(features) && features.length ? features : quiz.features;
  const viewFeatures =
    activePrefix !== 'all' && activeGrp
      ? scopedFeatures.filter((f) => activeGrp.featureKeys.has(f.key))
      : scopedFeatures;
  const renderFeatures = viewFeatures.length ? viewFeatures : scopedFeatures;

  const layout = buildProjectionLayout(renderFeatures, {
    width,
    height,
    padding: { top: title ? 44 : 18, right: 18, bottom: 18, left: 18 },
    includeInset,
    insetBox,
  });

  const strokeColor = '#ffffff';
  const dimFill = '#cbd5e1';
  const dimStroke = '#94a3b8';
  const labelFill = '#0f172a';
  const labelHalo = '#ffffff';
  const isZonesAll = level === 'zones' && activePrefix === 'all' && !usHackFilter;

  const paths = [];
  const labels = [];

  const ordered = [...renderFeatures].sort((a, b) => (b.areaKm2 || 0) - (a.areaKm2 || 0));

  for (const feat of ordered) {
    const d = layout.featurePaths.get(feat.key);
    if (!d) continue;

    if (usHackFilter) {
      const matched = Boolean(usHackFilter.match?.(feat));
      paths.push(
        `<path d="${d}" fill="${matched ? '#f59e0b' : dimFill}" fill-opacity="${matched ? 0.94 : 0.72}" stroke="${
          matched ? strokeColor : dimStroke
        }" stroke-width="${matched ? 1.5 : 0.9}" stroke-linejoin="round" />`
      );
      if (!hideLabels && matched) {
        const pos = layout.labelPositions.get(feat.key);
        if (pos) {
          const fontSize = pos.radiusPx < 13 ? 11.5 : pos.radiusPx > 32 ? 15.5 : 13.5;
          labels.push(
            `<text x="${pos.x.toFixed(1)}" y="${pos.y.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-weight="800" font-size="${fontSize}" fill="${labelFill}" paint-order="stroke" stroke="${labelHalo}" stroke-width="3.6" stroke-linejoin="round">${feat.code}</text>`
          );
        }
      }
      continue;
    }

    if (isZonesAll) {
      const grp = findGroupForFeature(feat, groups);
      const fill = grp?.color || '#64748b';
      const stroke = shadeHex(fill, -0.25);
      paths.push(
        `<path d="${d}" fill="${fill}" fill-opacity="0.88" stroke="${stroke}" stroke-width="1.0" stroke-linejoin="round" />`
      );
      continue;
    }

    const fill = getFeatureColor(feat, groups, activePrefix) || '#64748b';
    paths.push(
      `<path d="${d}" fill="${fill}" fill-opacity="0.92" stroke="${strokeColor}" stroke-width="1.5" stroke-linejoin="round" />`
    );

    if (!hideLabels) {
      const pos = layout.labelPositions.get(feat.key);
      if (pos) {
        const baseFont = activePrefix === 'all' ? 11.5 : 13.5;
        const fontSize = pos.radiusPx < 13 ? baseFont - 2 : pos.radiusPx > 32 ? baseFont + 2 : baseFont;
        labels.push(
          `<text x="${pos.x.toFixed(1)}" y="${pos.y.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-weight="800" font-size="${fontSize}" fill="${labelFill}" paint-order="stroke" stroke="${labelHalo}" stroke-width="3.6" stroke-linejoin="round">${feat.code}</text>`
        );
      }
    }
  }

  if (isZonesAll && !hideLabels) {
    const visibleKeys = new Set(renderFeatures.map((f) => f.key));
    const addZoneLabel = (pos, labelText) => {
      if (!pos) return;
      labels.push(
        `<text x="${pos.x.toFixed(1)}" y="${pos.y.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-weight="800" font-size="18" fill="${labelFill}" paint-order="stroke" stroke="${labelHalo}" stroke-width="4.2" stroke-linejoin="round">${labelText}</text>`
      );
    };
    for (const grp of groups) {
      const inView = grp.features.filter((f) => visibleKeys.has(f.key));
      if (!inView.length) continue;
      const mainInView = inView.filter((f) => !f.inset);
      const insetInView = inView.filter((f) => f.inset);
      const bestFeat = pickClusterCenterFeature(mainInView.length ? mainInView : inView);
      addZoneLabel(bestFeat ? layout.labelPositions.get(bestFeat.key) : null, grp.label);
      if (insetInView.length && mainInView.length && includeInset) {
        const bestInset = [...insetInView].sort((a, b) => (b.labelRadius || 0) - (a.labelRadius || 0))[0];
        addZoneLabel(bestInset ? layout.labelPositions.get(bestInset.key) : null, grp.label);
      }
    }
  }

  let insetMarkup = '';
  if (layout.insetRect) {
    const { x, y, w, h } = layout.insetRect;
    insetMarkup = `
      <rect class="inset-box" x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="rgba(255,255,255,0.9)" stroke="#94a3b8" stroke-width="1.3" stroke-dasharray="4 3" />
      <text class="inset-title" x="${x + 7}" y="${y + 13}" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="8.5" font-weight="700" fill="#64748b">CANARY ISLANDS</text>
    `;
  }

  const titleMarkup = title
    ? `<text x="${width / 2}" y="24" text-anchor="middle" font-family="-apple-system,BlinkMacSystemFont,Inter,sans-serif" font-size="18" font-weight="800" fill="${labelFill}">${title}</text>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${titleMarkup}${insetMarkup}<g>${paths.join('')}</g><g>${labels.join('')}</g></svg>`;
}

export function exportCountryPng(quiz, groups, activePrefix = 'all', opts = {}) {
  if (!quiz) return;
  const {
    features = null,
    level = 'detailed',
    scopePrefix = null,
    scopeLabel = '',
    usHackFilter = null,
    hideLabels = false,
  } = opts;

  const baseTitle = scopePrefix && scopeLabel ? `${quiz.title} — ${scopeLabel}` : quiz.title;
  let title;
  if (usHackFilter) {
    title = `${baseTitle} — ${usHackFilter.label}`;
  } else if (activePrefix !== 'all') {
    const grpLabel = groups.find((g) => g.prefix === activePrefix)?.label || activePrefix;
    title = `${baseTitle} — Group ${grpLabel}`;
  } else if (level === 'zones') {
    title = `${baseTitle} — Zones`;
  } else {
    title = `${baseTitle} — All Codes`;
  }

  const scopedFeatures = Array.isArray(features) && features.length ? features : quiz.features;
  const activeGrp = activePrefix === 'all' ? null : groups.find((g) => g.prefix === activePrefix);
  const viewFeatures =
    activePrefix !== 'all' && activeGrp
      ? scopedFeatures.filter((f) => activeGrp.featureKeys.has(f.key))
      : scopedFeatures;
  const includeInset = viewFeatures.some((f) => f.inset);

  const svgStr = buildSvgMarkup(quiz, groups, {
    width: 1600,
    height: 1120,
    activePrefix,
    includeInset,
    title,
    features: scopedFeatures,
    level,
    usHackFilter,
    hideLabels,
  });

  const slugParts = [quiz.slug, scopePrefix || null, usHackFilter ? usHackFilter.id : activePrefix !== 'all' ? activePrefix : level]
    .filter(Boolean)
    .join('-')
    .replace(/[^a-z0-9_-]+/gi, '-');

  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 1120;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    URL.revokeObjectURL(url);

    const a = document.createElement('a');
    a.download = `phonecodes-${slugParts}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
  };
  img.src = url;
}

export class FitBoundsControl {
  constructor({ onClick, title = 'Fit / re-center map' } = {}) {
    this.onClick = onClick;
    this.title = title;
    this.container = null;
  }

  onAdd() {
    const wrap = document.createElement('div');
    wrap.className = 'maplibregl-ctrl maplibregl-ctrl-group';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'maplibregl-ctrl-fit';
    btn.title = this.title;
    btn.setAttribute('aria-label', this.title);
    btn.innerHTML =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/></svg>';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      this.onClick?.();
    });
    wrap.appendChild(btn);
    this.container = wrap;
    return wrap;
  }

  onRemove() {
    this.container?.remove();
    this.container = null;
  }
}
