import { pointInMultiPolygon } from '../lib/map-core.js';
import {
  createStateHelpers,
  escapeHtml,
  getZoneLabelPositions,
} from './app-helpers.js';

export function createPatternOverlay({ state, els, deps }) {
  const {
    renderExploreChrome,
    renderSidebar,
    syncQuizControlsUi,
    isMillionaireActive,
  } = deps;
  const { getScopedFeatures } = createStateHelpers(state);

  const MIN_PATTERN_WAYPOINTS = 3;
  const MAX_PATTERN_WAYPOINTS = 32;

  function isPatternAllowed() {
    return Boolean(
      state.quiz && !(state.countryEntry?.noNumericPattern || state.quiz?.noNumericPattern)
    );
  }

  function collectPatternWaypoints({ isQuizStudy = false } = {}) {
    const waypoints = [];
    if (!state.quiz || !isPatternAllowed()) return waypoints;

    if (isQuizStudy && state.quizState) {
      const qs = state.quizState;
      if (qs.isZones) {
        for (const g of state.groups) {
          if (!qs.selectedPrefixes.has(g.prefix)) continue;
          const mainFeats = g.features.filter((f) => !f.inset);
          if (!mainFeats.length) continue;
          const pos = getZoneLabelPositions(g)[0];
          if (!pos) continue;
          waypoints.push({
            lon: pos.lon,
            lat: pos.lat,
            label: g.label,
            key: g.prefix,
            checkFeatures: mainFeats,
            isJumpToNext: false,
          });
        }
      } else {
        const sorted = [...qs.poolFeatures]
          .filter((f) => !f.inset)
          .sort((a, b) => (a.codeDigits || a.code).localeCompare(b.codeDigits || b.code));
        for (const f of sorted) {
          waypoints.push({
            lon: f.label[0],
            lat: f.label[1],
            label: f.code,
            key: f.key,
            checkFeatures: [f],
            isJumpToNext: false,
          });
        }
      }
      return waypoints;
    }

    const grp =
      state.activePrefix !== 'all'
        ? state.groups.find((g) => g.prefix === state.activePrefix)
        : null;

    if (grp) {
      const sorted = [...grp.features]
        .filter((f) => !f.inset)
        .sort((a, b) => (a.codeDigits || a.code).localeCompare(b.codeDigits || b.code));
      for (const f of sorted) {
        waypoints.push({
          lon: f.label[0],
          lat: f.label[1],
          label: f.code,
          key: f.key,
          checkFeatures: [f],
          isJumpToNext: false,
        });
      }
    } else if (state.activePrefix === 'all' && state.level === 'detailed') {
      const sorted = [...getScopedFeatures()]
        .filter((f) => !f.inset)
        .sort((a, b) => (a.codeDigits || a.code).localeCompare(b.codeDigits || b.code));
      for (const f of sorted) {
        waypoints.push({
          lon: f.label[0],
          lat: f.label[1],
          label: f.code,
          key: f.key,
          checkFeatures: [f],
          isJumpToNext: false,
        });
      }
    } else if (state.activePrefix === 'all' && state.groups.length > 1) {
      for (const g of state.groups) {
        const mainFeats = g.features.filter((f) => !f.inset);
        if (!mainFeats.length) continue;
        const pos = getZoneLabelPositions(g)[0];
        if (!pos) continue;
        waypoints.push({
          lon: pos.lon,
          lat: pos.lat,
          label: g.label,
          key: g.prefix,
          checkFeatures: mainFeats,
          isJumpToNext: false,
        });
      }
    }
    return waypoints;
  }

  function parseWaypointNumeric(label) {
    const s = String(label || '')
      .split('/')[0]
      .replace(/x+$/i, '')
      .replace(/\D/g, '');
    return s ? { len: s.length, val: parseInt(s, 10) } : null;
  }

  function computePatternGaps(waypoints) {
    let gapEvents = 0;
    let missingSum = 0;
    const gapsAhead = new Array(waypoints.length).fill(0);
    for (let i = 0; i < waypoints.length - 1; i++) {
      const a = parseWaypointNumeric(waypoints[i].label);
      const b = parseWaypointNumeric(waypoints[i + 1].label);
      if (a && b && a.len === b.len && b.val > a.val + 1) {
        const skipped = b.val - a.val - 1;
        gapsAhead[i] = skipped;
        gapEvents++;
        missingSum += Math.min(12, skipped);
      }
    }
    return { gapEvents, missingSum, gapsAhead };
  }

  function scorePatternWaypoints(waypoints) {
    const n = waypoints.length;
    if (n < MIN_PATTERN_WAYPOINTS || n > MAX_PATTERN_WAYPOINTS) {
      return { eligible: false, count: n, score: 0, tier: 'messy', label: 'None', tooltip: '' };
    }
    const dist = (a, b) => {
      const cosLat = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
      return Math.hypot((a.lon - b.lon) * cosLat, a.lat - b.lat);
    };
    let codeLen = 0;
    for (let i = 0; i < n - 1; i++) codeLen += dist(waypoints[i], waypoints[i + 1]);
    if (codeLen <= 1e-9) {
      return { eligible: false, count: n, score: 0, tier: 'messy', label: 'None', tooltip: '' };
    }

    // Best greedy nearest-neighbor tour across all start nodes (n <= 32, ~<0.2ms)
    let bestNn = Infinity;
    for (let s = 0; s < n; s++) {
      const used = new Uint8Array(n);
      used[s] = 1;
      let cur = s;
      let tot = 0;
      for (let step = 1; step < n; step++) {
        let best = -1;
        let bestD = Infinity;
        for (let j = 0; j < n; j++) {
          if (used[j]) continue;
          const d = dist(waypoints[cur], waypoints[j]);
          if (d < bestD) {
            bestD = d;
            best = j;
          }
        }
        if (best === -1) break;
        used[best] = 1;
        tot += bestD;
        cur = best;
      }
      if (tot < bestNn) bestNn = tot;
    }
    const eff = Math.min(1, bestNn / codeLen);

    // Count non-adjacent segment self-crossings (spaghetti penalty)
    const ccw = (A, B, C) => (C.lat - A.lat) * (B.lon - A.lon) > (B.lat - A.lat) * (C.lon - A.lon);
    const intersects = (A, B, C, D) => ccw(A, C, D) !== ccw(B, C, D) && ccw(A, B, C) !== ccw(A, B, D);
    let crossings = 0;
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 2; j < n - 1; j++) {
        if (intersects(waypoints[i], waypoints[i + 1], waypoints[j], waypoints[j + 1])) crossings++;
      }
    }
    const crossFree = Math.max(0, 1 - crossings / Math.max(2, n - 2));

    // Numeric gap penalty: distinct gap events hurt more than a single larger gap
    const { gapEvents, missingSum } = computePatternGaps(waypoints);
    const eventPen = Math.min(0.75, gapEvents * (0.14 + 0.18 / Math.max(3, n - 1)));
    const sizePen = Math.min(0.22, 0.045 * Math.log2(1 + missingSum));
    const gapScore = Math.max(0.05, 1 - eventPen - sizePen);

    const geomScore = 0.68 * Math.pow(eff, 0.85) + 0.32 * crossFree;
    const score = Math.max(1, Math.min(100, Math.round(100 * geomScore * (0.68 + 0.32 * gapScore))));
    const tier = score >= 78 ? 'clean' : score >= 56 ? 'partial' : 'messy';
    const label = tier === 'clean' ? 'Clean' : tier === 'partial' ? 'Partial' : 'Messy';
    const gapNote = gapEvents > 0 ? ` · ${gapEvents} gap${gapEvents > 1 ? 's' : ''}` : ' · no gaps';
    const tooltip = `${label} pattern (${score}/100 · ${n} stops${gapNote}) — animate numeric code order (P)`;
    return { eligible: true, count: n, score, tier, label, tooltip, gapEvents };
  }

  function getCurrentPatternInfo({ isQuizStudy = false } = {}) {
    const wps = collectPatternWaypoints({ isQuizStudy });
    return scorePatternWaypoints(wps);
  }

  function renderPatternBtnInner(baseLabel, info) {
    return `${baseLabel} <span class="pattern-score-chip is-${info.tier}"><span class="pattern-score-dot" aria-hidden="true"></span>${info.score}</span>`;
  }

  function updateOrderPathControl() {
    const info = state.tab === 'explore' ? getCurrentPatternInfo({ isQuizStudy: false }) : { eligible: false };
    const canShowPattern = Boolean(state.tab === 'explore' && info.eligible);

    if (els.patternQuickBtn) {
      els.patternQuickBtn.classList.toggle('hidden', !canShowPattern);
      els.patternQuickBtn.classList.toggle('is-active', Boolean(canShowPattern && state.showOrderPath));
      if (canShowPattern) {
        els.patternQuickBtn.innerHTML = renderPatternBtnInner(
          state.showOrderPath ? '⏸ Pattern' : '▶ Pattern',
          info
        );
        els.patternQuickBtn.title = info.tooltip;
      }
    }

    if (!canShowPattern && state.showOrderPath) {
      state.showOrderPath = false;
    }
    updateStudyPathOverlay(false);
  }

  function pointInsideAnyFeature(lon, lat, features) {
    for (const feat of features) {
      if (feat?.geometry?.coordinates && pointInMultiPolygon(lon, lat, feat.geometry.coordinates)) {
        return true;
      }
    }
    return false;
  }

  function segmentFliesOverUnrelated(a, b, allowedFeatures) {
    if (!allowedFeatures || !allowedFeatures.length) return true;
    const samples = 12;
    let outsideCount = 0;
    for (let k = 0; k < samples; k++) {
      const t = 0.08 + (k / (samples - 1)) * 0.84;
      const lon = a.lon + (b.lon - a.lon) * t;
      const lat = a.lat + (b.lat - a.lat) * t;
      if (!pointInsideAnyFeature(lon, lat, allowedFeatures)) {
        outsideCount++;
        if (outsideCount >= 2) return true;
      }
    }
    return false;
  }

  const PATTERN_FIRST_BEAT_MS = 1100;
  const PATTERN_BEAT_MS = 320;
  const PATTERN_GLIDE_MS = 620;
  const PATTERN_HOLD_MS = 1700;

  function easeInOutSine(t) {
    return -(Math.cos(Math.PI * t) - 1) / 2;
  }

  function getGapPauseBonusMs(gapAhead) {
    if (!gapAhead || gapAhead <= 0) return 0;
    return Math.round(220 + 180 * Math.log2(1 + Math.min(20, gapAhead)));
  }

  function buildPatternTimeline(waypoints) {
    const { gapsAhead } = computePatternGaps(waypoints);
    let cursor = 0;
    for (let i = 0; i < waypoints.length; i++) {
      const gapAhead = gapsAhead[i] || 0;
      const baseBeat = i === 0 ? PATTERN_FIRST_BEAT_MS : PATTERN_BEAT_MS;
      const beatMs = baseBeat + (i < waypoints.length - 1 ? getGapPauseBonusMs(gapAhead) : 0);
      const glideMs = i < waypoints.length - 1 ? PATTERN_GLIDE_MS + (gapAhead > 0 ? 120 : 0) : 0;
      waypoints[i].gapAhead = gapAhead;
      waypoints[i].startMs = cursor;
      waypoints[i].beatMs = beatMs;
      waypoints[i].glideMs = glideMs;
      cursor += beatMs + glideMs;
    }
    return cursor;
  }

  function getPadStartMs(idx, waypoints = state.patternWaypoints) {
    if (!waypoints?.length) return 0;
    const clamped = Math.max(0, Math.min(waypoints.length - 1, idx));
    return waypoints[clamped].startMs || 0;
  }

  function getPatternDrawEndMs(nOrWps) {
    const wps = Array.isArray(nOrWps) ? nOrWps : state.patternWaypoints;
    if (!wps || wps.length < 2) return 0;
    const last = wps[wps.length - 1];
    return (last.startMs || 0) + (last.beatMs || PATTERN_BEAT_MS);
  }

  function getPatternTotalMs(nOrWps) {
    const drawEnd = getPatternDrawEndMs(nOrWps);
    return drawEnd > 0 ? drawEnd + PATTERN_HOLD_MS : 0;
  }

  function getPatternTarget() {
    if (state.tab === 'explore' && state.quiz) {
      return {
        map: state.map,
        styleReady: state.mapStyleReady,
        container: els.sharedMapContainer,
        isQuizStudy: false,
      };
    }
    if (state.tab === 'learn' && state.quizPeeking && state.quiz && !isMillionaireActive()) {
      return {
        map: state.map,
        styleReady: state.mapStyleReady,
        container: els.sharedMapContainer,
        isQuizStudy: true,
      };
    }
    return null;
  }

  function ensurePatternFlashLayers(map) {
    if (!map) return;
    const firstSymbol = (map.getStyle()?.layers || []).find((l) => l.type === 'symbol');
    const beforeId = firstSymbol ? firstSymbol.id : undefined;

    if (!map.getSource('regions-pattern-flash')) {
      map.addSource('regions-pattern-flash', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }
    if (!map.getLayer('regions-pattern-flash-fill')) {
      map.addLayer(
        {
          id: 'regions-pattern-flash-fill',
          type: 'fill',
          source: 'regions-pattern-flash',
          paint: {
            'fill-color': state.patternAccent,
            'fill-color-transition': { duration: 0 },
            'fill-opacity': 0,
            'fill-opacity-transition': { duration: 0 },
          },
        },
        beforeId
      );
    }
    if (!map.getLayer('regions-pattern-flash-line')) {
      map.addLayer(
        {
          id: 'regions-pattern-flash-line',
          type: 'line',
          source: 'regions-pattern-flash',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': '#ffffff',
            'line-width': 3.5,
            'line-opacity': 0,
            'line-opacity-transition': { duration: 0 },
          },
        },
        beforeId
      );
    }
  }

  function syncPatternFlashSource() {
    const target = getPatternTarget();
    const map = target?.map;
    if (!map || !target.styleReady) return;
    ensurePatternFlashLayers(map);

    const waypoints = state.patternWaypoints;
    const isActive = Boolean(state.quiz && state.showOrderPath && waypoints.length >= 2);
    const nextKey = isActive
      ? `${target.isQuizStudy ? 'quiz' : 'study'}:${state.quiz?.slug || ''}:${state.activePrefix}:${state.level}:${waypoints.length}`
      : '';
    if (nextKey === state.patternFlashKey) return;
    state.patternFlashKey = nextKey;

    if (!isActive) {
      map.getSource('regions-pattern-flash')?.setData({
        type: 'FeatureCollection',
        features: [],
      });
      return;
    }

    const feats = [];
    waypoints.forEach((wp, wpIdx) => {
      for (const f of wp.checkFeatures || []) {
        if (!f || !f.geometry) continue;
        feats.push({
          type: 'Feature',
          properties: { wpIdx },
          geometry: f.geometry,
        });
      }
    });
    map.getSource('regions-pattern-flash')?.setData({
      type: 'FeatureCollection',
      features: feats,
    });
  }

  function computePadCrossfadeIntensities({
    n,
    isPlaying,
    inHold,
    holdFrac,
    activeIdx,
    segIdx,
    glideFrac,
    elapsed,
  }) {
    const out = new Array(n).fill(0);
    if (!isPlaying) {
      if (activeIdx >= 0 && activeIdx < n) out[activeIdx] = 0.65;
      return out;
    }

    if (inHold) {
      const u = Math.min(1, (holdFrac * PATTERN_HOLD_MS) / 650);
      out[n - 1] = Math.pow(1 - u, 2);
      return out;
    }

    if (glideFrac > 0 && segIdx < n - 1) {
      const angle = glideFrac * Math.PI * 0.5;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      out[segIdx] = cosA * cosA;
      out[segIdx + 1] = sinA * sinA;
      return out;
    }

    if (activeIdx === 0 && elapsed < 180) {
      const u = Math.max(0, Math.min(1, elapsed / 180));
      out[0] = u * u * (3 - 2 * u);
      return out;
    }

    if (activeIdx >= 0 && activeIdx < n) {
      out[activeIdx] = 1;
    }
    return out;
  }

  function updatePatternDrumCrossfade(intensities) {
    if (!intensities || !intensities.length) {
      const m = state.map;
      if (m?.getLayer('regions-pattern-flash-fill')) {
        m.setPaintProperty('regions-pattern-flash-fill', 'fill-opacity', 0);
        m.setPaintProperty('regions-pattern-flash-line', 'line-opacity', 0);
      }
      return;
    }

    const target = getPatternTarget();
    const map = target?.map;
    if (!map || !target.styleReady || !map.getLayer('regions-pattern-flash-fill')) return;

    const fillExpr = ['match', ['get', 'wpIdx']];
    const lineExpr = ['match', ['get', 'wpIdx']];
    for (let i = 0; i < intensities.length; i++) {
      const val = Math.max(0, Math.min(1, intensities[i]));
      fillExpr.push(i, Number((val * 0.52).toFixed(3)));
      lineExpr.push(i, Number((val * 0.9).toFixed(3)));
    }
    fillExpr.push(0);
    lineExpr.push(0);

    map.setPaintProperty('regions-pattern-flash-fill', 'fill-color', state.patternAccent);
    map.setPaintProperty('regions-pattern-flash-fill', 'fill-opacity', fillExpr);
    map.setPaintProperty('regions-pattern-flash-line', 'line-opacity', lineExpr);
  }

  function ensureStudyPatternOverlay(container = els.sharedMapContainer) {
    if (!container) return;
    if (!state.patternSvg) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'pattern-overlay');
      svg.setAttribute('aria-hidden', 'true');
      state.patternSvg = svg;
    }
    if (state.patternSvg.parentElement !== container) {
      container.appendChild(state.patternSvg);
    }
    if (!state.patternHudEl) {
      const hud = document.createElement('div');
      hud.className = 'pattern-hud hidden';
      state.patternHudEl = hud;
    }
    if (state.patternHudEl.parentElement !== container) {
      container.appendChild(state.patternHudEl);
    }
  }

  function clearPatternChipHighlight() {
    els.sidebarContent
      .querySelectorAll('.code-chip.pattern-active, .group-overview-item.pattern-active')
      .forEach((chip) => chip.classList.remove('pattern-active'));
  }

  function syncPatternUiHighlight(activeIdx, reachedIdx) {
    const uiKey = `${activeIdx}:${reachedIdx}`;
    if (uiKey === state.patternUiKey) return;
    state.patternUiKey = uiKey;
    state.patternActiveIdx = activeIdx;

    if (state.patternHudEl) {
      state.patternHudEl.style.setProperty('--pattern-accent', state.patternAccent);
      state.patternHudEl.querySelectorAll('.pattern-hud-step').forEach((btn) => {
        const idx = Number(btn.dataset.stepIdx);
        btn.classList.toggle('is-active', idx === activeIdx);
        btn.classList.toggle('is-visited', idx <= reachedIdx);
      });
    }

    clearPatternChipHighlight();
    const activeWp = state.patternWaypoints[activeIdx];
    if (activeWp) {
      const chip = els.sidebarContent.querySelector(
        `[data-chip-key="${activeWp.key}"], [data-focus-prefix="${activeWp.key}"]`
      );
      if (chip) {
        chip.style.setProperty('--pattern-accent', state.patternAccent);
        chip.classList.add('pattern-active');
      }
    }
  }

  function stopPatternAnimation() {
    if (state.patternRafId !== null) {
      cancelAnimationFrame(state.patternRafId);
      state.patternRafId = null;
    }
    state.patternLastFrameTs = 0;
  }

  function tickPatternAnimation(ts) {
    const target = getPatternTarget();
    if (
      !state.patternPlaying ||
      !state.showOrderPath ||
      !target?.map ||
      !target.styleReady ||
      state.patternWaypoints.length < 2
    ) {
      stopPatternAnimation();
      return;
    }
    const totalMs = getPatternTotalMs(state.patternWaypoints.length);
    if (totalMs <= 0) {
      stopPatternAnimation();
      return;
    }
    const dt = state.patternLastFrameTs
      ? Math.min(64, Math.max(0, ts - state.patternLastFrameTs))
      : 16;
    state.patternLastFrameTs = ts;
    const drawEndMs = getPatternDrawEndMs(state.patternWaypoints.length);
    const rate = state.patternElapsedMs >= drawEndMs ? 1 : state.patternSpeed;
    state.patternElapsedMs = (state.patternElapsedMs + dt * rate) % totalMs;
    renderPatternOverlayFrame();
    state.patternRafId = requestAnimationFrame(tickPatternAnimation);
  }

  function startPatternAnimation() {
    stopPatternAnimation();
    const target = getPatternTarget();
    if (
      !state.patternPlaying ||
      !state.showOrderPath ||
      !target?.map ||
      !target.styleReady ||
      state.patternWaypoints.length < 2
    ) {
      return;
    }
    state.patternLastFrameTs = performance.now();
    state.patternRafId = requestAnimationFrame(tickPatternAnimation);
  }

  function renderPatternOverlayFrame() {
    if (!state.patternSvg) return;
    const target = getPatternTarget();
    const waypoints = state.patternWaypoints;
    const n = waypoints.length;
    if (!target?.map || !target.styleReady || !state.showOrderPath || n < 2) {
      state.patternSvg.innerHTML = '';
      updatePatternDrumCrossfade(null);
      return;
    }

    const pts = waypoints.map((w) => target.map.project([w.lon, w.lat]));
    const accent = state.patternAccent;
    const totalMs = getPatternTotalMs(n);
    const drawEndMs = getPatternDrawEndMs(n);
    const elapsed = Math.max(0, state.patternElapsedMs % totalMs);

    let inHold = false;
    let holdFrac = 0;
    let reachedIdx = 0;
    let activeIdx = 0;
    let segIdx = 0;
    let glideFrac = 0;
    let rippleProgress = 0;
    let head = pts[0];

    if (elapsed >= drawEndMs) {
      inHold = true;
      holdFrac = Math.min(1, (elapsed - drawEndMs) / PATTERN_HOLD_MS);
      reachedIdx = n - 1;
      activeIdx = n - 1;
      segIdx = n - 2;
      glideFrac = 1;
      rippleProgress = 1;
      head = pts[n - 1];
    } else {
      let padIdx = n - 1;
      for (let i = 0; i < n; i++) {
        const wpEnd = (waypoints[i].startMs || 0) + (waypoints[i].beatMs || PATTERN_BEAT_MS) + (waypoints[i].glideMs || 0);
        if (elapsed < wpEnd || i === n - 1) {
          padIdx = i;
          break;
        }
      }
      const wp = waypoints[padIdx];
      const localT = Math.max(0, elapsed - (wp.startMs || 0));
      const beatMs = wp.beatMs || PATTERN_BEAT_MS;
      const glideMs = wp.glideMs || PATTERN_GLIDE_MS;
      reachedIdx = padIdx;
      activeIdx = padIdx;
      segIdx = padIdx;
      if (padIdx >= n - 1 || localT < beatMs) {
        rippleProgress = Math.min(1, localT / Math.max(1, beatMs));
        head = pts[padIdx];
      } else {
        rippleProgress = 1;
        glideFrac = easeInOutSine(Math.min(1, (localT - beatMs) / Math.max(1, glideMs)));
        const p0 = pts[padIdx];
        const p1 = pts[padIdx + 1];
        head = {
          x: p0.x + (p1.x - p0.x) * glideFrac,
          y: p0.y + (p1.y - p0.y) * glideFrac,
        };
      }
    }

    const intensities = computePadCrossfadeIntensities({
      n,
      isPlaying: state.patternPlaying,
      inHold,
      holdFrac,
      activeIdx,
      segIdx,
      glideFrac,
      elapsed,
    });
    updatePatternDrumCrossfade(intensities);

    const parts = [];
    const drawBeam = (x1, y1, x2, y2, isJump, opacity) => {
      const dashAttr = isJump ? ' stroke-dasharray="9 7"' : '';
      const coords = `x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"`;
      parts.push(
        `<g opacity="${opacity.toFixed(2)}">` +
          `<line ${coords} stroke="${accent}" stroke-width="14" stroke-linecap="round" opacity="0.20"${dashAttr}/>` +
          `<line ${coords} stroke="${accent}" stroke-width="7.5" stroke-linecap="round" opacity="0.38"${dashAttr}/>` +
          `<line ${coords} stroke="${accent}" stroke-width="3.8" stroke-linecap="round"${dashAttr}/>` +
          `<line ${coords} stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" opacity="0.92"${dashAttr}/>` +
          `</g>`
      );
    };

    if (inHold) {
      const holdOpacity = 0.55 - holdFrac * 0.4;
      for (let i = 0; i < n - 1; i++) {
        drawBeam(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, waypoints[i].isJumpToNext, holdOpacity);
      }
    } else {
      for (let i = 0; i < segIdx; i++) {
        const age = segIdx - i;
        const trailOpacity = Math.max(0.18, 0.72 * Math.pow(0.58, age - 1));
        drawBeam(
          pts[i].x,
          pts[i].y,
          pts[i + 1].x,
          pts[i + 1].y,
          waypoints[i].isJumpToNext,
          trailOpacity
        );
      }
      if (glideFrac > 0 && segIdx < n - 1) {
        drawBeam(pts[segIdx].x, pts[segIdx].y, head.x, head.y, waypoints[segIdx].isJumpToNext, 1);
      }
    }

    for (let i = 0; i < n; i++) {
      const { x, y } = pts[i];
      const cx = x.toFixed(1);
      const cy = y.toFixed(1);
      const glow = intensities[i] || 0;
      const isApproaching = !inHold && glideFrac > 0 && i === segIdx + 1;

      if (i === activeIdx || isApproaching) {
        const r = (16.5 + glow * 3.5).toFixed(1);
        const sw = (1.8 + glow * 1.4).toFixed(1);
        const fa = (0.14 + glow * 0.14).toFixed(2);
        parts.push(
          `<circle cx="${cx}" cy="${cy}" r="10" fill="${accent}" opacity="${(0.12 + glow * 0.14).toFixed(2)}"/>` +
            `<circle cx="${cx}" cy="${cy}" r="${r}" fill="rgba(255,255,255,${fa})" stroke="${accent}" stroke-width="${sw}" opacity="${(0.55 + glow * 0.45).toFixed(2)}"/>`
        );
        if (i === activeIdx && !inHold && rippleProgress < 1) {
          const rr = (18 + rippleProgress * 28).toFixed(1);
          const ro = (0.88 * (1 - rippleProgress)).toFixed(2);
          parts.push(
            `<circle cx="${cx}" cy="${cy}" r="${rr}" fill="none" stroke="${accent}" stroke-width="2.5" opacity="${ro}"/>`
          );
          if (i === 0) {
            const r2Prog = (rippleProgress * 1.35) % 1;
            const r2 = (16 + r2Prog * 24).toFixed(1);
            const o2 = (0.7 * (1 - r2Prog)).toFixed(2);
            parts.push(
              `<circle cx="${cx}" cy="${cy}" r="${r2}" fill="none" stroke="#ffffff" stroke-width="2" opacity="${o2}"/>`
            );
          }
        }
      } else if (i <= reachedIdx) {
        parts.push(
          `<circle cx="${cx}" cy="${cy}" r="10" fill="${accent}" opacity="0.22"/>` +
            `<circle cx="${cx}" cy="${cy}" r="17" fill="rgba(255,255,255,0.12)" stroke="${accent}" stroke-width="2.2" opacity="0.85"/>`
        );
      } else {
        parts.push(
          `<circle cx="${cx}" cy="${cy}" r="16" fill="rgba(255,255,255,0.16)" stroke="rgba(15,23,42,0.45)" stroke-width="1.6"/>`
        );
      }
    }

    if (!inHold) {
      const hxs = head.x.toFixed(1);
      const hys = head.y.toFixed(1);
      parts.push(
        `<circle cx="${hxs}" cy="${hys}" r="16" fill="${accent}" opacity="0.26"/>` +
          `<circle cx="${hxs}" cy="${hys}" r="10" fill="${accent}" opacity="0.45"/>` +
          `<circle cx="${hxs}" cy="${hys}" r="5.5" fill="#ffffff" stroke="${accent}" stroke-width="2.5"/>`
      );
    }

    // Emphasized pop-scale code pill directly on the map as the zigzag arrives & dwells on each stop
    for (let i = 0; i < n; i++) {
      const glow = intensities[i] || 0;
      if (glow <= 0.08) continue;
      const { x, y } = pts[i];
      const lbl = escapeHtml(waypoints[i].label || '');
      const scale = 0.94 + 0.44 * glow;
      const pillW = Math.max(40, lbl.length * 11 + 18);
      const pillH = 26;
      const opacity = Math.min(1, glow * 1.35);
      const gapAhead = waypoints[i].gapAhead || 0;
      const showGapTag = !inHold && i === activeIdx && gapAhead > 0 && glideFrac < 0.35;
      const nextLbl = showGapTag && waypoints[i + 1] ? escapeHtml(waypoints[i + 1].label || '') : '';
      const gapText = showGapTag ? `skip ${gapAhead} → ${nextLbl}` : '';
      const gapW = showGapTag ? Math.max(70, gapText.length * 6.5 + 14) : 0;
      parts.push(
        `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${scale.toFixed(3)})" opacity="${opacity.toFixed(2)}">` +
          `<rect x="${(-pillW / 2).toFixed(1)}" y="${(-pillH / 2).toFixed(1)}" width="${pillW}" height="${pillH}" rx="5" fill="#181715" stroke="${accent}" stroke-width="2.4"/>` +
          `<text x="0" y="0.5" text-anchor="middle" dominant-baseline="central" fill="#ffffff" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="15.5" font-weight="900">${lbl}</text>` +
          (showGapTag
            ? `<rect x="${(-gapW / 2).toFixed(1)}" y="${(pillH / 2 + 4).toFixed(1)}" width="${gapW.toFixed(1)}" height="17" rx="3" fill="#2b2416" stroke="#d59020" stroke-width="1.1"/>` +
              `<text x="0" y="${(pillH / 2 + 12.8).toFixed(1)}" text-anchor="middle" dominant-baseline="central" fill="#fbbf24" font-family="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace" font-size="10" font-weight="800">${gapText}</text>`
            : '') +
          `</g>`
      );
    }

    state.patternSvg.innerHTML = parts.join('');
    syncPatternUiHighlight(activeIdx, reachedIdx);
  }

  function updatePatternPlaybackButtons() {
    if (els.patternPlayPauseBtn) {
      els.patternPlayPauseBtn.textContent = state.patternPlaying ? '⏸' : '▶';
      els.patternPlayPauseBtn.title = state.patternPlaying ? 'Pause pattern' : 'Resume pattern';
    }
    if (els.patternSpeedSlider) {
      els.patternSpeedSlider.value = String(state.patternSpeed);
    }
    if (els.patternSpeedValue) {
      els.patternSpeedValue.textContent = `${state.patternSpeed.toFixed(1)}×`;
    }
  }

  function updateStudyPathOverlay(resetTimeline = false) {
    const target = getPatternTarget();
    ensureStudyPatternOverlay(target?.container || els.sharedMapContainer);
    if (!target?.map || !target.styleReady) {
      if (state.patternSvg) state.patternSvg.innerHTML = '';
      if (state.patternHudEl) state.patternHudEl.classList.add('hidden');
      stopPatternAnimation();
      return;
    }

    const grp =
      !target.isQuizStudy && state.quiz && state.activePrefix !== 'all'
        ? state.groups.find((g) => g.prefix === state.activePrefix)
        : null;

    const waypoints = state.quiz && state.showOrderPath
      ? collectPatternWaypoints({ isQuizStudy: Boolean(target.isQuizStudy) })
      : [];
    if (waypoints.length < MIN_PATTERN_WAYPOINTS || waypoints.length > MAX_PATTERN_WAYPOINTS) {
      waypoints.length = 0;
    }

    buildPatternTimeline(waypoints);
    for (let i = 0; i < waypoints.length - 1; i++) {
      const a = waypoints[i];
      const b = waypoints[i + 1];
      a.isJumpToNext =
        (a.gapAhead || 0) > 0 ||
        segmentFliesOverUnrelated(a, b, [...a.checkFeatures, ...b.checkFeatures]);
    }

    state.patternWaypoints = waypoints;
    state.patternAccent =
      grp && grp.hsl && grp.hsl.h >= 15 && grp.hsl.h <= 65 ? '#2563eb' : '#f97316';
    state.patternUiKey = '';
    syncPatternFlashSource();

    const isActive = Boolean(state.quiz && state.showOrderPath && waypoints.length >= 2);
    if (els.patternControls) {
      els.patternControls.classList.toggle('hidden', !isActive);
    }

    if (!isActive) {
      stopPatternAnimation();
      if (state.patternSvg) state.patternSvg.innerHTML = '';
      if (state.patternHudEl) {
        state.patternHudEl.classList.add('hidden');
        state.patternHudEl.innerHTML = '';
      }
      updatePatternDrumCrossfade(null);
      clearPatternChipHighlight();
      return;
    }

    if (resetTimeline) {
      state.patternElapsedMs = 0;
      state.patternPlaying = true;
    }

    if (state.patternHudEl) {
      state.patternHudEl.classList.remove('hidden');
      state.patternHudEl.style.setProperty('--pattern-accent', state.patternAccent);
      state.patternHudEl.innerHTML = waypoints
        .map((wp, idx) => {
          const btn = `<button type="button" class="pattern-hud-step" data-step-idx="${idx}">${wp.label}</button>`;
          if (idx >= waypoints.length - 1) return btn;
          const sep =
            wp.gapAhead > 0
              ? `<span class="pattern-hud-sep is-gap" title="Numeric gap: skips ${wp.gapAhead} code${wp.gapAhead > 1 ? 's' : ''}">⋯</span>`
              : `<span class="pattern-hud-sep">→</span>`;
          return `${btn}${sep}`;
        })
        .join('');

      state.patternHudEl.querySelectorAll('.pattern-hud-step').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const idx = Number(btn.dataset.stepIdx);
          state.patternElapsedMs = getPadStartMs(idx) + 20;
          renderPatternOverlayFrame();
          if (state.patternPlaying) startPatternAnimation();
        });
      });
    }

    updatePatternPlaybackButtons();
    renderPatternOverlayFrame();
    if (state.patternPlaying) {
      startPatternAnimation();
    }
  }

  function togglePatternAnimation() {
    const isQuizStudy = Boolean(state.tab === 'learn' && state.quizPeeking);
    const info = getCurrentPatternInfo({ isQuizStudy });
    if (!info.eligible) {
      state.showOrderPath = false;
      return;
    }
    state.showOrderPath = !state.showOrderPath;
    if (state.tab === 'explore') {
      renderExploreChrome();
      updateStudyPathOverlay(true);
      renderSidebar();
    } else if (isQuizStudy) {
      syncQuizControlsUi();
      updateStudyPathOverlay(true);
    }
  }

  function bindEvents() {
    els.patternQuickBtn?.addEventListener('click', togglePatternAnimation);

    els.patternPlayPauseBtn?.addEventListener('click', () => {
      state.patternPlaying = !state.patternPlaying;
      updatePatternPlaybackButtons();
      if (state.patternPlaying) startPatternAnimation();
      else stopPatternAnimation();
    });

    els.patternReplayBtn?.addEventListener('click', () => {
      state.patternElapsedMs = 0;
      state.patternPlaying = true;
      updatePatternPlaybackButtons();
      renderPatternOverlayFrame();
      startPatternAnimation();
    });

    els.patternSpeedSlider?.addEventListener('input', (e) => {
      state.patternSpeed = Number(e.target.value);
      if (els.patternSpeedValue) {
        els.patternSpeedValue.textContent = `${state.patternSpeed.toFixed(1)}×`;
      }
    });
  }

  return {
    getCurrentPatternInfo,
    renderPatternBtnInner,
    updateOrderPathControl,
    ensurePatternFlashLayers,
    updatePatternDrumCrossfade,
    ensureStudyPatternOverlay,
    stopPatternAnimation,
    startPatternAnimation,
    renderPatternOverlayFrame,
    updatePatternPlaybackButtons,
    updateStudyPathOverlay,
    togglePatternAnimation,
    bindEvents,
  };
}
