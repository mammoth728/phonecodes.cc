import {
  buildGroups,
  findGroupForFeature,
  getFeatureColor,
  shadeHex,
} from '../lib/map-core.js';
import { CONTINENT_FILTERS, getCountryContinent } from './regions.js';
import { normalizeSearchText } from './deck-search.js';
import { setRoute } from './router.js';
import {
  clearMarkerList,
  computeLabelFontSize,
  ensureRegionLabelLayer,
  ensureRegionLayers,
  exportCountryPng,
  featuresToLngLatBounds,
  setRegionLabelsVisibility,
  setRegionsHoverKeys,
} from './map-helpers.js';
import {
  CREATOR_PROFILE_URL,
  createStateHelpers,
  escapeHtml,
  getDefaultPreset,
  getStudyFitPadding,
  getWorldCamera,
  getZoneLabelPositions,
  isMobileViewport,
  loadCustomCountryOrder,
  moveCountryInOrder,
  resolveCountryOrder,
  saveCustomCountryOrder,
} from './app-helpers.js';

export function createAtlasUI({ state, els, maplibregl, deps }) {
  const {
    ensureWorldCountriesLoaded,
    ensureDecksLoaded,
    ensurePlaceIndexLoaded,
    ensureSharedMap,
    getLevelOptions,
    renderQuizLevelToggle,
    selectLevelOption,
    setTab,
    openCreditsModal,
    openFeedbackFor,
    isMillionaireActive,
    getCurrentPatternInfo,
    renderPatternBtnInner,
    updateOrderPathControl,
    updatePatternDrumCrossfade,
    ensureStudyPatternOverlay,
    stopPatternAnimation,
    renderPatternOverlayFrame,
    updateStudyPathOverlay,
    togglePatternAnimation,
    findMatchingDeckForExplore,
    startDeck,
    setupQuiz,
    startQuizForPrefixes,
  } = deps;
  const {
    isMapStyleReady,
    fetchQuizForEntry,
    getNumericPrefixLens,
    getScopedFeatures,
    getExploreRoutePath,
    getGroupName,
    getScopeGroupLabel,
  } = createStateHelpers(state);

  function applyGroupingAndRender({
    initialPath = [],
    fitZoom = true,
    animateFit = true,
  } = {}) {
    if (!state.quiz) return;
    state.scopePrefix = null;
    state.activePrefix = 'all';
    state.groups = buildGroups(state.quiz.features, state.prefixLen);

    if (!state.groups.some((g) => g.features.length > 1)) {
      state.level = 'detailed';
    }

    const path = Array.isArray(initialPath) ? initialPath.filter((p) => p && p !== 'all') : [];
    if (path.length >= 1) {
      drillIntoPrefix(path[0], false, { updateUrl: false, render: false });
    }
    if (path.length >= 2 && state.scopePrefix && state.groups.some((g) => g.prefix === path[1])) {
      drillIntoPrefix(path[1], false, { updateUrl: false, render: false });
    }

    state.patternElapsedMs = 0;
    state.patternPlaying = true;

    renderExploreChrome();
    renderStudyMap(fitZoom, animateFit);
    renderSidebar();
    const defaultPrefixes = state.groups.map((g) => g.prefix);
    setupQuiz(defaultPrefixes, findMatchingDeckForExplore(defaultPrefixes));
  }

  async function openExploreWorld({ updateUrl = true, animate = true } = {}) {
    state.countryEntry = null;
    state.quiz = null;
    state.scopePrefix = null;
    state.usHackFilter = null;
    state.groups = [];
    state.activePrefix = 'all';
    state.studyHoverKey = null;
    state.worldHoverSlug = null;
    stopPatternAnimation();
    updatePatternDrumCrossfade(null);

    if (updateUrl) {
      setRoute({ tab: 'explore', slug: null, path: [] });
    }

    await ensureWorldCountriesLoaded().catch(() => []);

    if (state.tab !== 'explore') {
      await setTab('explore', { updateUrl: false });
      if (state.map) {
        requestAnimationFrame(() => {
          if (!state.map) return;
          state.map.resize();
          state.map.jumpTo(getWorldCamera());
          syncWorldCountryMarkers();
        });
      }
      return;
    }

    renderExploreChrome();
    renderSidebar();
    renderStudyMap(false);

    if (state.map) {
      const cam = getWorldCamera();
      state.map.flyTo({
        center: cam.center,
        zoom: cam.zoom,
        duration: animate ? 520 : 0,
      });
    }
  }

  async function loadCountry(
    slug,
    {
      targetTab = 'explore',
      initialPath = [],
      updateUrl = true,
      replaceUrl = false,
      animateFit = true,
    } = {}
  ) {
    const entry = state.countries.find((c) => c.slug === slug);
    if (!entry) return;
    const loadSeq = ++state.countryLoadSeq;

    state.worldHoverSlug = null;
    state.studyHoverKey = null;
    state.usHackFilter = null;
    state.countryEntry = entry;
    if (els.quizCountrySelect) {
      els.quizCountrySelect.value = slug;
    }

    if (targetTab === 'learn') {
      await ensureDecksLoaded().catch(() => []);
    }
    ensureWorldCountriesLoaded()
      .then(() => {
        if (state.tab === 'explore' && state.map && isMapStyleReady(state.map, 'mapStyleReady')) {
          ensureWorldCountryLayers(state.map);
          syncWorldCountryMarkers();
        }
      })
      .catch(() => {});

    const fetchedQuiz = await fetchQuizForEntry(entry);
    if (loadSeq !== state.countryLoadSeq) return;
    state.quiz = fetchedQuiz;

    const preset = getDefaultPreset(entry);
    state.prefixLen = preset.prefixLen;
    state.level = preset.level;
    state.scopePrefix = null;

    applyGroupingAndRender({
      initialPath,
      fitZoom: targetTab === 'explore',
      animateFit,
    });

    if (updateUrl) {
      setRoute(
        {
          tab: targetTab,
          slug,
          path: targetTab === 'explore' ? getExploreRoutePath() : [],
        },
        { replace: replaceUrl }
      );
    }

    if (isMobileViewport() && targetTab === 'explore') {
      state.sheet?.setSnap('peek');
    }

    if (targetTab !== state.tab) {
      setTab(targetTab, { updateUrl: false });
    }
  }

  function drillIntoPrefix(prefix, fitZoom = true, { updateUrl = true, render = true } = {}) {
    if (!state.quiz) return;
    state.usHackFilter = null;
    const numLens = getNumericPrefixLens();

    // Check if Depth 1 -> Depth 2 subdivision drill-down applies (3-level countries)
    if (
      state.level === 'zones' &&
      !state.scopePrefix &&
      numLens.length >= 2 &&
      state.prefixLen === numLens[0]
    ) {
      const topMatches = state.quiz.features.filter(
        (f) => (f.codeDigits || f.code).slice(0, numLens[0]) === prefix
      );
      const childGroups = buildGroups(topMatches, numLens[1]);
      if (childGroups.length >= 2 && topMatches.length > childGroups.length) {
        state.scopePrefix = prefix;
        state.prefixLen = numLens[1];
        state.level = 'zones';
        state.activePrefix = 'all';
        state.groups = childGroups;
        state.patternElapsedMs = 0;
        state.patternPlaying = true;

        if (updateUrl && state.tab === 'explore' && state.countryEntry) {
          setRoute({
            tab: 'explore',
            slug: state.countryEntry.slug,
            path: getExploreRoutePath(),
          });
        }
        if (render) {
          renderExploreChrome();
          renderStudyMap(fitZoom, true);
          renderSidebar();
        }
        return;
      }
    }

    if (!state.groups.some((g) => g.prefix === prefix)) return;
    state.activePrefix = prefix;
    state.level = 'detailed';
    state.patternElapsedMs = 0;
    state.patternPlaying = true;

    if (updateUrl && state.tab === 'explore' && state.countryEntry) {
      setRoute({
        tab: 'explore',
        slug: state.countryEntry.slug,
        path: getExploreRoutePath(),
      });
    }

    if (render) {
      renderExploreChrome();
      renderStudyMap(fitZoom, true);
      renderSidebar();
    }
  }

  function setActivePrefix(prefix, fitZoom = true, { updateUrl = true } = {}) {
    if (!state.quiz) return;
    if (prefix === 'all') {
      state.activePrefix = 'all';
      if (state.scopePrefix) {
        state.level = 'zones';
        state.groups = buildGroups(getScopedFeatures(), state.prefixLen);
      }
      state.patternElapsedMs = 0;
      state.patternPlaying = true;
      if (updateUrl && state.tab === 'explore' && state.countryEntry) {
        setRoute({
          tab: 'explore',
          slug: state.countryEntry.slug,
          path: getExploreRoutePath(),
        });
      }
      renderExploreChrome();
      renderStudyMap(fitZoom, true);
      renderSidebar();
      return;
    }
    drillIntoPrefix(prefix, fitZoom, { updateUrl, render: true });
  }

  function stepBackExplore({ updateUrl = true } = {}) {
    if (!state.countryEntry || !state.quiz) return;

    if (state.activePrefix !== 'all') {
      if (state.scopePrefix) {
        state.activePrefix = 'all';
        state.level = 'zones';
        state.groups = buildGroups(getScopedFeatures(), state.prefixLen);
      } else {
        const hasZones = getLevelOptions().some((o) => o.level === 'zones');
        state.activePrefix = 'all';
        if (hasZones) {
          state.level = 'zones';
        }
      }
    } else if (state.scopePrefix) {
      const numLens = getNumericPrefixLens();
      state.scopePrefix = null;
      state.prefixLen = numLens[0] ?? 1;
      state.level = 'zones';
      state.activePrefix = 'all';
      state.groups = buildGroups(state.quiz.features, state.prefixLen);
    } else {
      openExploreWorld({ updateUrl, animate: true });
      return;
    }

    state.patternElapsedMs = 0;
    state.patternPlaying = true;

    if (updateUrl && state.tab === 'explore') {
      setRoute({
        tab: 'explore',
        slug: state.countryEntry.slug,
        path: getExploreRoutePath(),
      });
    }

    renderExploreChrome();
    renderStudyMap(true, true);
    renderSidebar();
  }

  function renderBreadcrumb() {
    if (!els.exploreBreadcrumb) return;
    if (!state.countryEntry) {
      els.exploreBreadcrumb.classList.add('hidden');
      els.exploreBreadcrumb.innerHTML = '';
      els.exploreBackBtn?.classList.add('hidden');
      return;
    }

    const c = state.countryEntry;
    const scopeLabel = getScopeGroupLabel();
    const grp =
      state.activePrefix !== 'all'
        ? state.groups.find((g) => g.prefix === state.activePrefix)
        : null;

    if (els.exploreBackBtn) {
      let backText = '← World';
      if (grp && state.scopePrefix) backText = `← ${scopeLabel}`;
      else if (grp) backText = `← ${c.shortName || c.country}`;
      else if (state.scopePrefix) backText = `← ${c.shortName || c.country}`;
      els.exploreBackBtn.textContent = backText;
      els.exploreBackBtn.classList.remove('hidden');
    }

    let html = `<button type="button" class="crumb-btn" data-crumb="world">🌍 World</button>`;
    html += `<span class="crumb-sep">›</span>`;

    if (state.scopePrefix && grp) {
      html += `<button type="button" class="crumb-btn" data-crumb="country">${c.flag || ''} ${c.shortName || c.country}</button>`;
      html += `<span class="crumb-sep">›</span>`;
      html += `<button type="button" class="crumb-btn" data-crumb="scope">${scopeLabel}</button>`;
      html += `<span class="crumb-sep">›</span>`;
      html += `<span class="crumb-current">${grp.label}</span>`;
    } else if (state.scopePrefix) {
      html += `<button type="button" class="crumb-btn" data-crumb="country">${c.flag || ''} ${c.shortName || c.country}</button>`;
      html += `<span class="crumb-sep">›</span>`;
      html += `<span class="crumb-current">${scopeLabel}</span>`;
    } else if (grp) {
      html += `<button type="button" class="crumb-btn" data-crumb="country">${c.flag || ''} ${c.shortName || c.country}</button>`;
      html += `<span class="crumb-sep">›</span>`;
      html += `<span class="crumb-current">${grp.label}</span>`;
    } else {
      html += `<span class="crumb-current">${c.flag || ''} ${c.shortName || c.country} (${c.callingCode || ''})</span>`;
    }

    els.exploreBreadcrumb.innerHTML = html;
    els.exploreBreadcrumb.classList.remove('hidden');

    els.exploreBreadcrumb.querySelector('[data-crumb="world"]')?.addEventListener('click', () => {
      openExploreWorld({ updateUrl: true, animate: true });
    });
    els.exploreBreadcrumb.querySelector('[data-crumb="country"]')?.addEventListener('click', () => {
      const numLens = getNumericPrefixLens();
      const firstZone = getLevelOptions().find((o) => o.level === 'zones');
      if (firstZone) {
        selectLevelOption('zones', numLens[0] ?? firstZone.prefixLen);
      } else {
        state.scopePrefix = null;
        setActivePrefix('all', true);
      }
    });
    els.exploreBreadcrumb.querySelector('[data-crumb="scope"]')?.addEventListener('click', () => {
      if (state.scopePrefix) setActivePrefix('all', true);
    });
  }

  function renderExploreChrome() {
    renderBreadcrumb();
    renderQuizLevelToggle();

    const hasCountry = Boolean(state.tab === 'explore' && state.quiz && state.countryEntry);
    if (els.exportPngBtn) {
      els.exportPngBtn.classList.toggle('hidden', !hasCountry);
    }
    if (els.hideLabelsWrap) {
      els.hideLabelsWrap.classList.toggle('hidden', !hasCountry);
    }

    updateOrderPathControl();
    if (!hasCountry) {
      els.hoverPill?.classList.add('hidden');
    }
  }

  function getUsCodesList(feat) {
    return String(feat?.code || '')
      .split('/')
      .map((s) => s.trim())
      .filter((s) => /^\d{3}$/.test(s));
  }

  function getPrimaryUsCode(feat) {
    return String(feat?.code || '').split('/')[0].trim();
  }

  const US_HACK_FILTERS = [
    {
      id: 'ends4',
      pill: 'Ends in 4 (xx4)',
      match: (f) => f.customGroup !== 'Territories' && getUsCodesList(f).some((c) => c[2] === '4'),
      rule: '<strong>Ends in 4 vs. Doesn’t:</strong> If a code ends in <strong>4</strong>, rule out <strong>16 of 19 West &amp; Plains states</strong> (0 in Rockies, Great Plains, Desert SW, OR, AK, HI — West has only TX <code>214/254</code>, SoCal <code>714/424</code> &amp; SW WA <code>564</code>).',
    },
    {
      id: 'doubleStart',
      pill: 'Double-Start (22x–77x)',
      match: (f) => f.customGroup !== 'Territories' && getUsCodesList(f).some((c) => c[0] === c[1]),
      rule: '<strong>Repeated 1st+2nd digit (22x–77x):</strong> Rule out <strong>17 of 19 West &amp; Plains states</strong> (0 in TX, Plains, Rockies, PNW, AK, HI — West has <em>only</em> California &amp; <code>775</code> NV). Bonus: <strong>no US code ever ends in double digits</strong> (<code>xBB</code> = 100% toll-free).',
    },
    {
      id: 'mid5',
      pill: 'Middle 5 (x5x)',
      match: (f) => f.customGroup !== 'Territories' && getUsCodesList(f).some((c) => c[1] === '5'),
      rule: '<strong>Middle digit 5 (x5x):</strong> <strong>0 codes across 15 contiguous Interior West &amp; Great Plains states</strong> (MT/ND all the way down to AZ/NM/OK are 100% blank; West has only coastal <code>WA/OR/CA</code> + <code>TX</code>).',
    },
    {
      id: 'start2',
      pill: 'Starts with 2 (2xx)',
      match: (f) => f.customGroup !== 'Territories' && getUsCodesList(f).some((c) => c[0] === '2'),
      rule: '<strong>Starts with 2 (2xx):</strong> Rule out <strong>15 of 19 West &amp; Plains states</strong> — west of MN/IA/MO/LA, <code>2xx</code> exists <em>only</em> in <code>WA</code>, <code>CA</code>, <code>TX</code>, and <code>208</code> Idaho.',
    },
    {
      id: 'mid1',
      pill: 'Middle 1 (x1x)',
      match: (f) => {
        if (f.customGroup === 'Territories') return false;
        const p = getPrimaryUsCode(f);
        return p.length === 3 && p[1] === '1';
      },
      rule: '<strong>1947 Bell Populous-State Law (primary x1x):</strong> <strong>0 codes in all 24 single/2-code rural states</strong> — 95% sit in 4+ zone populous states (+ <code>410</code> MD, <code>719</code> CO, <code>918</code> OK).',
    },
    {
      id: 'locks',
      pill: 'Pure Locks (15)',
      match: (f) => {
        if (f.customGroup === 'Territories') return false;
        const p = getPrimaryUsCode(f);
        return (
          p.length === 3 &&
          (p === '505' ||
            p === '575' ||
            p === '702' ||
            p === '775' ||
            p === '803' ||
            p === '843' ||
            p === '864' ||
            p.slice(1) === '04' ||
            (p[0] === '8' && p[2] === '3'))
        );
      },
      rule: '<strong>Zero-exception locks:</strong> Every NM = <code>5x5</code> (<code>505/575</code>) · All NV = <code>7xx</code> · All SC = <code>8xx</code> · Every US <code>x04</code> = South (<code>6/6</code>) · Every US <code>8x3</code> = SC or FL (<code>4/4</code>).',
    },
  ];

  function getActiveUsHackFilter() {
    if (state.countryEntry?.slug !== 'us' || state.activePrefix !== 'all' || state.scopePrefix || !state.usHackFilter) {
      return null;
    }
    return US_HACK_FILTERS.find((h) => h.id === state.usHackFilter) || null;
  }

  /**
   * Exports a PNG framed to the currently active country scope, zoom/zone level, or US hack filter.
   */
  function exportCurrentViewPng() {
    if (!state.quiz) return;
    exportCountryPng(state.quiz, state.groups, state.activePrefix, {
      features: getScopedFeatures(),
      level: state.level,
      scopePrefix: state.scopePrefix,
      scopeLabel: getScopeGroupLabel(),
      usHackFilter: getActiveUsHackFilter(),
      hideLabels: state.hideLabels,
    });
  }

  function getStudyFeaturePaint(feat) {
    const grp = findGroupForFeature(feat, state.groups);
    const noMap = state.basemap === 'none';
    const strokeColor = state.theme === 'dark' ? '#0f172a' : '#ffffff';
    const activeUsHack = getActiveUsHackFilter();

    if (activeUsHack) {
      const matched = activeUsHack.match(feat);
      if (!matched) {
        return {
          fillColor: state.theme === 'dark' ? '#1e293b' : '#cbd5e1',
          fillOpacity: noMap ? 0.45 : 0.14,
          lineColor: state.theme === 'dark' ? '#334155' : '#94a3b8',
          lineWidth: 0.75,
          lineOpacity: 0.52,
          hoverFillColor: state.theme === 'dark' ? '#1e293b' : '#cbd5e1',
          hoverFillOpacity: noMap ? 0.65 : 0.3,
          hoverLineColor: '#94a3b8',
          hoverLineWidth: 2.0,
          hoverLineOpacity: 0.9,
        };
      }
      const matchFill = '#f59e0b';
      return {
        fillColor: matchFill,
        fillOpacity: noMap ? 0.92 : Math.max(0.54, state.fillOpacity + 0.18),
        lineColor: strokeColor,
        lineWidth: 1.4,
        lineOpacity: 0.96,
        hoverFillColor: shadeHex(matchFill, 0.14),
        hoverFillOpacity: noMap ? 1 : 0.78,
        hoverLineColor: '#0f172a',
        hoverLineWidth: 2.8,
        hoverLineOpacity: 0.96,
      };
    }

    if (state.level === 'zones' && state.activePrefix === 'all') {
      if (!grp) {
        return {
          fillColor: state.theme === 'dark' ? '#1e293b' : '#e2e8f0',
          fillOpacity: noMap ? 0.45 : 0.1,
          lineColor: state.theme === 'dark' ? '#334155' : '#94a3b8',
          lineWidth: 0.8,
          lineOpacity: 0.55,
        };
      }
      const baseFill = grp.color || '#64748b';
      return {
        fillColor: baseFill,
        fillOpacity: noMap ? 0.92 : state.fillOpacity,
        lineColor: shadeHex(baseFill, -0.25),
        lineWidth: 1.0,
        lineOpacity: noMap ? 0.45 : Math.max(0.4, state.fillOpacity * 0.85),
        hoverFillColor: shadeHex(baseFill, 0.14),
        hoverFillOpacity: noMap ? 0.98 : Math.min(0.85, state.fillOpacity + 0.28),
        hoverLineColor: '#0f172a',
        hoverLineWidth: 2.4,
        hoverLineOpacity: 0.95,
      };
    }

    const fill = getFeatureColor(feat, state.groups, state.activePrefix);
    const isDim = fill === null;

    if (isDim) {
      return {
        fillColor: state.theme === 'dark' ? '#1e293b' : '#e2e8f0',
        fillOpacity: noMap ? 0.55 : 0.12,
        lineColor: state.theme === 'dark' ? '#334155' : '#94a3b8',
        lineWidth: 0.9,
        lineOpacity: 0.65,
      };
    }

    return {
      fillColor: fill,
      fillOpacity: noMap ? 0.92 : state.fillOpacity,
      lineColor: strokeColor,
      lineWidth: 1.5,
      lineOpacity: 1,
      hoverFillColor: shadeHex(fill, 0.16),
      hoverFillOpacity: noMap ? 1 : Math.min(0.88, state.fillOpacity + 0.3),
      hoverLineColor: '#0f172a',
      hoverLineWidth: 2.8,
      hoverLineOpacity: 1,
    };
  }

  function buildStudyGeoJSON() {
    if (!state.quiz) {
      return { type: 'FeatureCollection', features: [] };
    }
    const sortedFeats = [...state.quiz.features].sort(
      (a, b) => (b.areaKm2 || 0) - (a.areaKm2 || 0)
    );

    return {
      type: 'FeatureCollection',
      features: sortedFeats.map((feat) => ({
        type: 'Feature',
        properties: {
          key: feat.key,
          code: feat.code,
          ...getStudyFeaturePaint(feat),
        },
        geometry: feat.geometry,
      })),
    };
  }

  function buildWorldCountriesGeoJSON() {
    const activeSlug = state.countryEntry?.slug;
    return {
      type: 'FeatureCollection',
      features: state.worldCountries
        .filter((c) => c.slug !== activeSlug && c.geometry)
        .map((c) => ({
          type: 'Feature',
          properties: {
            slug: c.slug,
            country: c.country,
            flag: c.flag,
            callingCode: c.callingCode,
            hasInternalSeams: Boolean(c.hasInternalSeams),
          },
          geometry: c.geometry,
        })),
    };
  }

  function ensureWorldCountryLayers(map) {
    if (state.tab !== 'explore') return;
    if (!isMapStyleReady(map, 'mapStyleReady')) return;
    const data = buildWorldCountriesGeoJSON();
    const hoverSlug = state.worldHoverSlug || '';
    const activeSlug = state.countryEntry?.slug;
    const hasRegions = Boolean(map.getLayer('regions-fill'));
    const firstSymbol = (map.getStyle()?.layers || []).find((l) => l.type === 'symbol');
    const beforeId = hasRegions ? 'regions-fill' : firstSymbol ? firstSymbol.id : undefined;

    const nextKey = `${state.worldCountries.length}:${activeSlug || ''}`;
    if (!map.getSource('world-countries')) {
      map.addSource('world-countries', { type: 'geojson', data });
      state.worldCountriesSourceKey = nextKey;
    } else if (state.worldCountriesSourceKey !== nextKey) {
      map.getSource('world-countries').setData(data);
      state.worldCountriesSourceKey = nextKey;
    }

    const baseFillOpacity = state.quiz ? 0.14 : 0.24;
    const hoverFillOpacity = state.quiz ? 0.34 : 0.46;

    if (!map.getLayer('world-countries-fill')) {
      map.addLayer(
        {
          id: 'world-countries-fill',
          type: 'fill',
          source: 'world-countries',
          paint: {
            'fill-color': ['case', ['==', ['get', 'slug'], hoverSlug], '#81b64c', '#629924'],
            'fill-color-transition': { duration: 0 },
            'fill-opacity': ['case', ['==', ['get', 'slug'], hoverSlug], hoverFillOpacity, baseFillOpacity],
            'fill-opacity-transition': { duration: 0 },
          },
        },
        beforeId
      );
    }

    if (!map.getLayer('world-countries-line')) {
      map.addLayer(
        {
          id: 'world-countries-line',
          type: 'line',
          source: 'world-countries',
          filter: ['!=', ['get', 'hasInternalSeams'], true],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': ['case', ['==', ['get', 'slug'], hoverSlug], '#a3d96c', '#629924'],
            'line-width': ['case', ['==', ['get', 'slug'], hoverSlug], 2.4, 1.2],
            'line-opacity': ['case', ['==', ['get', 'slug'], hoverSlug], 0.95, 0.56],
          },
        },
        beforeId
      );
    }
    for (const id of ['world-countries-fill', 'world-countries-line']) {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', 'visible');
      }
    }
  }

  function updateWorldCountryHoverPaint() {
    const map = state.map;
    const hoverSlug = state.worldHoverSlug || '';
    const baseFillOpacity = state.quiz ? 0.14 : 0.24;
    const hoverFillOpacity = state.quiz ? 0.34 : 0.46;

    if (isMapStyleReady(map, 'mapStyleReady') && map.getLayer('world-countries-fill')) {
      map.setPaintProperty('world-countries-fill', 'fill-color', [
        'case',
        ['==', ['get', 'slug'], hoverSlug],
        '#81b64c',
        '#629924',
      ]);
      map.setPaintProperty('world-countries-fill', 'fill-opacity', [
        'case',
        ['==', ['get', 'slug'], hoverSlug],
        hoverFillOpacity,
        baseFillOpacity,
      ]);
    }
    if (isMapStyleReady(map, 'mapStyleReady') && map.getLayer('world-countries-line')) {
      map.setPaintProperty('world-countries-line', 'line-color', [
        'case',
        ['==', ['get', 'slug'], hoverSlug],
        '#a3d96c',
        '#629924',
      ]);
      map.setPaintProperty('world-countries-line', 'line-width', [
        'case',
        ['==', ['get', 'slug'], hoverSlug],
        2.4,
        1.2,
      ]);
      map.setPaintProperty('world-countries-line', 'line-opacity', [
        'case',
        ['==', ['get', 'slug'], hoverSlug],
        0.95,
        0.56,
      ]);
    }

    for (const marker of state.worldCountryMarkers) {
      marker.getElement().classList.toggle('is-hovered', marker._worldSlug === hoverSlug);
    }

    if (state.studyHoverKey === null && els.hoverPill) {
      if (hoverSlug) {
        const c = state.worldCountries.find((x) => x.slug === hoverSlug);
        if (c) {
          els.hoverPill.innerHTML = `<span class="wcb-flag">${c.flag}</span><span>${c.country}</span><span class="muted">(${c.callingCode} · Click to explore)</span>`;
          els.hoverPill.classList.remove('hidden');
        }
      } else {
        els.hoverPill.classList.add('hidden');
      }
    }
  }

  function setWorldHover(slug) {
    if (slug === state.worldHoverSlug) return;
    state.worldHoverSlug = slug;
    updateWorldCountryHoverPaint();
  }

  function updateWorldCountryBadgeVisibility() {
    updateWorldCountryBadgeVisibilityBase();
    cullOverlappingWorldBadges();
  }

  // Hide lower-priority badges that would sit on top of a higher-priority one.
  function cullOverlappingWorldBadges() {
    if (!state.map) return;
    const rank = new Map(state.countries.map((c) => [c.slug, c.evKnapsack ?? c.evValue ?? 0]));
    const markers = state.worldCountryMarkers
      .filter((m) => !m.getElement().classList.contains('hidden'))
      .sort((a, b) => (rank.get(b._worldSlug) || 0) - (rank.get(a._worldSlug) || 0));
    const zoom = state.map.getZoom();
    const w = zoom < 2.6 ? 62 : 74;
    const h = zoom < 2.6 ? 24 : 28;
    const placed = [];
    for (const marker of markers) {
      const el = marker.getElement();
      const p = state.map.project(marker.getLngLat());
      const box = { x1: p.x - w / 2, x2: p.x + w / 2, y1: p.y - h / 2, y2: p.y + h / 2 };
      const clash = placed.some((b) => box.x1 < b.x2 && box.x2 > b.x1 && box.y1 < b.y2 && box.y2 > b.y1);
      el.classList.toggle('is-culled', clash);
      if (!clash) placed.push(box);
    }
  }

  function updateWorldCountryBadgeVisibilityBase() {
    if (!state.map) return;
    const zoom = state.map.getZoom();
    const isWorldZoom = zoom < 2.6;
    const activeSlug = state.countryEntry?.slug;

    for (const marker of state.worldCountryMarkers) {
      const el = marker.getElement();
      const isCurrent = Boolean(activeSlug && marker._worldSlug === activeSlug);
      el.classList.toggle('hidden', isCurrent && !isWorldZoom);
      el.classList.toggle('is-current', isCurrent && isWorldZoom);
      el.classList.toggle('is-compact', isWorldZoom);
    }
  }

  function syncWorldCountryMarkers() {
    if (!state.map || !state.worldCountries.length) return;
    if (state.worldCountryMarkers.length === 0) {
      for (const c of state.worldCountries) {
        const el = document.createElement('div');
        el.className = 'world-country-badge';
        el.title = `Explore ${c.country} (${c.callingCode})`;
        el.innerHTML = `<span class="wcb-flag">${c.flag}</span><span>${c.callingCode}</span>`;
        el.addEventListener('mouseenter', () => setWorldHover(c.slug));
        el.addEventListener('mouseleave', () => setWorldHover(null));
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          if (c.slug !== state.countryEntry?.slug) {
            loadCountry(c.slug, { targetTab: 'explore', animateFit: true });
          }
        });

        const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat(c.center)
          .addTo(state.map);
        marker._worldSlug = c.slug;
        state.worldCountryMarkers.push(marker);
      }
    }
    updateWorldCountryBadgeVisibility();
    updateWorldCountryHoverPaint();
  }

  function getStudyHoverLabelKeys() {
    if (!state.quiz || !state.studyHoverKey) return [];
    const isZonesAll =
      state.level === 'zones' && state.activePrefix === 'all' && !getActiveUsHackFilter();
    if (!isZonesAll) return [state.studyHoverKey];
    const feat = state.quiz.features.find((f) => f.key === state.studyHoverKey);
    const grp = feat && findGroupForFeature(feat, state.groups);
    return grp ? [grp.prefix] : [];
  }

  function applyStudyHoverState() {
    if (!isMapStyleReady(state.map, 'mapStyleReady')) return;
    let nextKeys = [];
    if (state.quiz && state.studyHoverKey) {
      const isZonesAll =
        state.level === 'zones' && state.activePrefix === 'all' && !getActiveUsHackFilter();
      if (isZonesAll) {
        const feat = state.quiz.features.find((f) => f.key === state.studyHoverKey);
        const grp = feat && findGroupForFeature(feat, state.groups);
        nextKeys = grp ? [...grp.featureKeys] : [state.studyHoverKey];
      } else {
        nextKeys = [state.studyHoverKey];
      }
    }
    state.studyHoverKeys = setRegionsHoverKeys(state.map, state.studyHoverKeys, nextKeys);
    if (state.hideLabels) {
      setRegionLabelsVisibility(state.map, {
        hideLabels: true,
        hoverKeys: getStudyHoverLabelKeys(),
      });
    }
  }

  function updateStudySource() {
    if (!isMapStyleReady(state.map, 'mapStyleReady')) return;
    ensureWorldCountryLayers(state.map);
    ensureRegionLayers(state.map, buildStudyGeoJSON());
    applyStudyHoverState();
    updateStudyPathOverlay(false);
  }

  function buildStudyLabelGeoJSON() {
    const empty = { geojson: { type: 'FeatureCollection', features: [] }, allowOverlap: false };
    if (!state.quiz) return empty;

    const features = [];
    const activeUsHack = getActiveUsHackFilter();
    if (activeUsHack) {
      for (const feat of state.quiz.features) {
        if (!activeUsHack.match(feat)) continue;
        features.push({
          type: 'Feature',
          properties: {
            key: feat.key,
            label: feat.code,
            size: computeLabelFontSize(feat, false, 6),
            sortKey: -(feat.areaKm2 || 0),
          },
          geometry: { type: 'Point', coordinates: [feat.label[0], feat.label[1]] },
        });
      }
      return { geojson: { type: 'FeatureCollection', features }, allowOverlap: features.length <= 25 };
    }

    const isZonesAll = state.level === 'zones' && state.activePrefix === 'all';
    const isGroupFocused = state.activePrefix !== 'all';
    const activeGrp = isGroupFocused ? state.groups.find((g) => g.prefix === state.activePrefix) : null;

    if (isZonesAll) {
      for (const grp of state.groups) {
        for (const pos of getZoneLabelPositions(grp)) {
          features.push({
            type: 'Feature',
            properties: {
              key: grp.prefix,
              label: pos.label,
              size: 17,
              sortKey: 0,
            },
            geometry: { type: 'Point', coordinates: [pos.lon, pos.lat] },
          });
        }
      }
      return { geojson: { type: 'FeatureCollection', features }, allowOverlap: true };
    }

    const visiblePool = getScopedFeatures();
    for (const feat of visiblePool) {
      const inActive = !isGroupFocused || activeGrp?.featureKeys.has(feat.key);
      if (!inActive) continue;
      features.push({
        type: 'Feature',
        properties: {
          key: feat.key,
          label: feat.code,
          size: computeLabelFontSize(feat, isGroupFocused, 6),
          sortKey: -(feat.areaKm2 || 0),
        },
        geometry: { type: 'Point', coordinates: [feat.label[0], feat.label[1]] },
      });
    }
    return { geojson: { type: 'FeatureCollection', features }, allowOverlap: features.length <= 25 };
  }

  function syncStudyMarkers() {
    clearMarkerList(state.studyMarkers);
    state.studyZoneMarkersByPrefix.clear();
    state.studyCodeMarkersByKey.clear();
    if (!isMapStyleReady(state.map, 'mapStyleReady')) return;

    const { geojson, allowOverlap } = buildStudyLabelGeoJSON();
    ensureRegionLabelLayer(state.map, geojson, {
      theme: state.theme,
      hideLabels: state.hideLabels,
      hoverKeys: getStudyHoverLabelKeys(),
      allowOverlap,
    });
  }

  function ensureAtlasMap() {
    const cam = getWorldCamera();
    const mapOpts = state.quiz
      ? {
          bounds: featuresToLngLatBounds(state.quiz.features),
          fitBoundsOptions: { padding: getStudyFitPadding(false), maxZoom: 8.5 },
        }
      : { center: cam.center, zoom: cam.zoom };
    const map = ensureSharedMap(mapOpts);
    ensureStudyPatternOverlay();
    return map;
  }

  function handleAtlasRegionHover(map, e) {
    if (!state.quiz) return;
    map.getCanvas().style.cursor = 'pointer';
    const key = e.features?.[0]?.properties?.key;
    if (key && key !== state.studyHoverKey) {
      setStudyHover(key);
    }
  }

  function handleAtlasRegionLeave(map) {
    if (!state.worldHoverSlug) {
      map.getCanvas().style.cursor = '';
    }
    if (state.studyHoverKey !== null) {
      setStudyHover(null);
    }
  }

  function handleAtlasRegionClick(map, e) {
    if (!state.quiz) return;
    const key = e.features?.[0]?.properties?.key;
    const feat = state.quiz.features.find((f) => f.key === key);
    if (!feat) return;
    const grp = findGroupForFeature(feat, state.groups);
    if (grp) {
      if (state.activePrefix !== grp.prefix) {
        drillIntoPrefix(grp.prefix, true);
      }
      return;
    }

    // Clicked a dimmed region outside active scopePrefix -> switch directly to that top-level branch
    if (state.scopePrefix) {
      const numLens = getNumericPrefixLens();
      const l0 = numLens[0] ?? 1;
      const topGroups = buildGroups(state.quiz.features, l0);
      const topGrp = topGroups.find((g) => g.featureKeys.has(feat.key));
      if (topGrp) {
        state.scopePrefix = null;
        state.prefixLen = l0;
        state.level = 'zones';
        state.activePrefix = 'all';
        state.groups = topGroups;
        drillIntoPrefix(topGrp.prefix, true);
      }
    }
  }

  function handleAtlasWorldHover(map, e) {
    if (map.getLayer('regions-fill') && map.queryRenderedFeatures(e.point, { layers: ['regions-fill'] }).length > 0) {
      return;
    }
    map.getCanvas().style.cursor = 'pointer';
    const slug = e.features?.[0]?.properties?.slug;
    if (slug && slug !== state.worldHoverSlug) {
      setWorldHover(slug);
    }
  }

  function handleAtlasWorldLeave(map) {
    if (state.studyHoverKey === null) {
      map.getCanvas().style.cursor = '';
    }
    if (state.worldHoverSlug !== null) {
      setWorldHover(null);
    }
  }

  function handleAtlasWorldClick(map, e) {
    if (map.getLayer('regions-fill') && map.queryRenderedFeatures(e.point, { layers: ['regions-fill'] }).length > 0) {
      return;
    }
    const slug = e.features?.[0]?.properties?.slug;
    if (slug && slug !== state.countryEntry?.slug) {
      loadCountry(slug, { targetTab: 'explore', animateFit: true });
    }
  }

  function setStudyHover(key) {
    if (key !== null && state.worldHoverSlug !== null) {
      setWorldHover(null);
    }
    state.studyHoverKey = key;
    applyStudyHoverState();

    if (!state.quiz) return;

    const isZonesAll =
      state.level === 'zones' && state.activePrefix === 'all' && !getActiveUsHackFilter();

    els.sidebarContent.querySelectorAll('.highlighted').forEach((el) => el.classList.remove('highlighted'));
    els.sidebarContent.querySelectorAll('[data-focus-prefix]').forEach((el) => (el.style.borderColor = ''));

    if (!key) {
      if (!state.worldHoverSlug && els.hoverPill) {
        els.hoverPill.classList.add('hidden');
      }
      return;
    }

    const feat = state.quiz.features.find((f) => f.key === key);
    if (!feat) return;
    const grp = findGroupForFeature(feat, state.groups);

    if (!grp) {
      const numLens = getNumericPrefixLens();
      const topGroups = buildGroups(state.quiz.features, numLens[0] ?? 1);
      const topGrp = topGroups.find((g) => g.featureKeys.has(feat.key));
      const lbl = topGrp ? `Switch to ${topGrp.label}` : `Code ${feat.code}`;
      els.hoverPill.innerHTML = `<span class="pill-dot" style="background:${topGrp?.color || '#64748b'}"></span><span>${lbl}</span><span class="muted">(Code ${feat.code})</span>`;
    } else if (isZonesAll) {
      const card = els.sidebarContent.querySelector(`[data-focus-prefix="${grp.prefix}"]`);
      if (card) card.style.borderColor = 'var(--accent)';
      const gName = getGroupName(grp.prefix);
      const zoneLabel = gName ? `Zone ${grp.label} · ${gName}` : `Zone ${grp.label}`;
      els.hoverPill.innerHTML = `<span class="pill-dot" style="background:${grp.color}"></span><span>${zoneLabel}</span><span class="muted">(${grp.features.length} code${grp.features.length > 1 ? 's' : ''})</span>`;
    } else {
      const chip = els.sidebarContent.querySelector(`[data-chip-key="${key}"]`);
      if (chip) chip.classList.add('highlighted');
      const codeLabel = feat.placeName ? `Code ${feat.code} · ${feat.placeName}` : `Code ${feat.code}`;
      els.hoverPill.innerHTML = `<span class="pill-dot" style="background:${grp.color}"></span><span>${codeLabel}</span><span class="muted">(${grp.label})</span>`;
    }
    els.hoverPill.classList.remove('hidden');
  }

  function renderStudyMap(fitZoom = false, animate = true) {
    if (!state.map) {
      ensureAtlasMap();
    } else {
      ensureStudyPatternOverlay();
      updateStudySource();
    }

    syncStudyMarkers();
    syncWorldCountryMarkers();

    if (fitZoom && state.map && state.quiz) {
      state.map.resize();
      const isGroupFocused = state.activePrefix !== 'all';
      const activeGrp = isGroupFocused ? state.groups.find((g) => g.prefix === state.activePrefix) : null;
      const targetFeats = isGroupFocused && activeGrp ? activeGrp.features : getScopedFeatures();
      state.map.fitBounds(featuresToLngLatBounds(targetFeats), {
        padding: getStudyFitPadding(isGroupFocused || Boolean(state.scopePrefix)),
        maxZoom: 8.5,
        duration: animate ? 480 : 0,
      });
    }
  }

  function renderCountryMetaCard() {
    const c = state.countryEntry;
    if (!c) return '';
    const tierNames = { 1: 'Tier 1 · Top Value', 2: 'Tier 2 · Moving', 3: 'Tier 3 · Niche' };
    const tierClass = `tier-${c.evTier || 2}`;
    return `
      <div class="country-meta-box">
        <div class="meta-badges">
          <span class="meta-pill ${tierClass}">${tierNames[c.evTier || 2]}</span>
          <span class="meta-pill">SV: ${c.svRating || 'Medium'}</span>
          ${c.callingCode ? `<span class="meta-pill">${c.flag || ''} ${c.callingCode}</span>` : ''}
        </div>
        ${c.signNote ? `<div class="meta-sign"><strong>On signs:</strong> ${c.signNote}</div>` : ''}
        ${c.ignoreNote ? `<div class="meta-ignore"><strong>Ignore / Foul:</strong> ${c.ignoreNote}</div>` : ''}
      </div>
    `;
  }

  function renderWorldSidebar({ preserveScroll = false, flashSlug = '' } = {}) {
    const prevScrollTop = preserveScroll && els.sidebarContent ? els.sidebarContent.scrollTop : 0;
    const isCustomSort = state.worldSort === 'custom';
    const fullCustomList = isCustomSort
      ? resolveCountryOrder(state.countries, loadCustomCountryOrder())
      : [];
    const globalRankBySlug = new Map(fullCustomList.map((c, idx) => [c.slug, idx + 1]));

    let baseList;
    if (isCustomSort) {
      baseList =
        state.continentFilter === 'All'
          ? fullCustomList
          : fullCustomList.filter((c) => getCountryContinent(c.slug) === state.continentFilter);
    } else {
      baseList =
        state.continentFilter === 'All'
          ? [...state.countries]
          : state.countries.filter((c) => getCountryContinent(c.slug) === state.continentFilter);
      if (state.worldSort === 'ev') {
        baseList.sort(
          (a, b) =>
            (b.evKnapsack ?? b.evValue ?? 0) - (a.evKnapsack ?? a.evValue ?? 0) ||
            a.country.localeCompare(b.country)
        );
      } else {
        baseList.sort((a, b) => a.country.localeCompare(b.country));
      }
    }

    const customToolbarHtml = isCustomSort
      ? `
      <div class="world-rank-bar">
        <span class="muted small-text">Drag or ▲▼ to sort</span>
        <div class="world-rank-bar-actions">
          <button type="button" id="copyCustomOrderBtn" class="btn btn-xs btn-secondary" title="Copy your ranked slug list as JSON">Copy JSON</button>
          <button type="button" id="resetCustomOrderBtn" class="btn btn-xs" title="Reset back to Top Value order">Reset</button>
        </div>
      </div>`
      : '';

    els.sidebarContent.innerHTML = `
      <div class="panel-head-row">
        <div class="panel-title-wrap">
          <h1>🗺️ World Atlas</h1>
          <span class="calling-badge">${state.countries.length} countries</span>
        </div>
      </div>
      <div class="world-sort-row">
        <span class="muted small-text">Sort:</span>
        <div class="world-sort-pills" role="group" aria-label="Sort countries">
          <button type="button" class="world-sort-pill ${state.worldSort === 'ev' ? 'active' : ''}" data-world-sort="ev">🔥 Top Value</button>
          <button type="button" class="world-sort-pill ${state.worldSort === 'custom' ? 'active' : ''}" data-world-sort="custom">↕ My Rank</button>
          <button type="button" class="world-sort-pill ${state.worldSort === 'alpha' ? 'active' : ''}" data-world-sort="alpha">A–Z</button>
        </div>
      </div>

      <div class="continent-pills" role="group" aria-label="Filter by region">
        ${CONTINENT_FILTERS.map(
          (cont) => `
          <button type="button" class="continent-pill ${state.continentFilter === cont ? 'active' : ''}" data-continent="${cont}">
            ${cont}
          </button>
        `
        ).join('')}
      </div>

      ${customToolbarHtml}

      <div class="world-country-list">
        ${baseList
          .map((c, idx) => {
            const evMeta = c.evTier === 1 ? '🔥 T1' : c.evTier === 2 ? 'T2' : 'T3';
            const rankNum = globalRankBySlug.get(c.slug) || idx + 1;
            const isFlashed = flashSlug && flashSlug === c.slug;
            const rankControlsHtml = isCustomSort
              ? `
            <div class="world-rank-controls">
              <button type="button" class="world-rank-btn" data-rank-up="${c.slug}" ${idx === 0 ? 'disabled' : ''} title="Move ${c.shortName || c.country} up" aria-label="Move ${c.shortName || c.country} up">▲</button>
              <button type="button" class="world-rank-btn" data-rank-down="${c.slug}" ${idx === baseList.length - 1 ? 'disabled' : ''} title="Move ${c.shortName || c.country} down" aria-label="Move ${c.shortName || c.country} down">▼</button>
            </div>`
              : '';
            return `
          <div class="world-list-row${isCustomSort ? ' is-rankable' : ''}${isFlashed ? ' is-rank-moved' : ''}"${isCustomSort ? ` draggable="true" data-rank-slug="${c.slug}"` : ''}>
            ${isCustomSort ? `<span class="world-rank-handle" title="Drag to reorder" aria-hidden="true">⋮⋮</span>` : ''}
            <button type="button" class="world-list-item" data-pick-country="${c.slug}">
              <span class="world-list-left">
                ${isCustomSort ? `<span class="world-rank-num">#${rankNum}</span>` : ''}
                <span class="world-list-flag">${c.flag || ''}</span>
                <span class="world-list-name">${c.country}</span>
              </span>
              <span class="world-list-right">
                <span>${evMeta}</span>
                <span>·</span>
                <span>${c.featureCount}</span>
              </span>
            </button>
            ${rankControlsHtml}
            <button type="button" class="world-quick-train" data-quick-train="${c.slug}" title="Drill ${c.shortName || c.country} in Train" aria-label="Train ${c.shortName || c.country}">▶</button>
          </div>
        `;
          })
          .join('')}
      </div>

      <div class="creator-footer">
        <button type="button" class="credits-open-btn" data-open-credits>Credits &amp; Disclaimer</button>
        <button type="button" class="credits-open-btn" data-open-credits="hood">Under the Hood</button>
        <a href="${CREATOR_PROFILE_URL}" target="_blank" rel="noopener noreferrer" class="creator-link">
          GeoGuessr Creator ↗
        </a>
      </div>
      <div class="credits-note">Data: geo.emily.bz · HelloQuiz · GADM · GeoNames · libphonenumber · OpenFreeMap</div>
    `;

    if (preserveScroll && els.sidebarContent) {
      els.sidebarContent.scrollTop = prevScrollTop;
    }

    if (isCustomSort) {
      const fullSlugs = fullCustomList.map((c) => c.slug);
      const visibleSlugs = baseList.map((c) => c.slug);

      const commitOrder = (nextSlugs, movedSlug) => {
        saveCustomCountryOrder(nextSlugs);
        renderWorldSidebar({ preserveScroll: true, flashSlug: movedSlug });
      };

      els.sidebarContent.querySelectorAll('[data-rank-up]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const slug = btn.dataset.rankUp;
          const vIdx = visibleSlugs.indexOf(slug);
          if (vIdx <= 0) return;
          const prevVisibleSlug = visibleSlugs[vIdx - 1];
          commitOrder(moveCountryInOrder(fullSlugs, slug, prevVisibleSlug, 'before'), slug);
        });
      });

      els.sidebarContent.querySelectorAll('[data-rank-down]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const slug = btn.dataset.rankDown;
          const vIdx = visibleSlugs.indexOf(slug);
          if (vIdx < 0 || vIdx >= visibleSlugs.length - 1) return;
          const nextVisibleSlug = visibleSlugs[vIdx + 1];
          commitOrder(moveCountryInOrder(fullSlugs, slug, nextVisibleSlug, 'after'), slug);
        });
      });

      let dragSlug = null;
      els.sidebarContent.querySelectorAll('.world-list-row[data-rank-slug]').forEach((row) => {
        const rowSlug = row.dataset.rankSlug;
        row.addEventListener('dragstart', (e) => {
          dragSlug = rowSlug;
          row.classList.add('is-dragging');
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', rowSlug);
          }
        });
        row.addEventListener('dragover', (e) => {
          if (!dragSlug || dragSlug === rowSlug) return;
          e.preventDefault();
          row.classList.add('drag-over');
        });
        row.addEventListener('dragleave', () => {
          row.classList.remove('drag-over');
        });
        row.addEventListener('drop', (e) => {
          e.preventDefault();
          row.classList.remove('drag-over');
          if (!dragSlug || dragSlug === rowSlug) return;
          const rect = row.getBoundingClientRect();
          const pos = e.clientY > rect.top + rect.height / 2 ? 'after' : 'before';
          const moved = dragSlug;
          dragSlug = null;
          commitOrder(moveCountryInOrder(fullSlugs, moved, rowSlug, pos), moved);
        });
        row.addEventListener('dragend', () => {
          dragSlug = null;
          row.classList.remove('is-dragging');
          els.sidebarContent.querySelectorAll('.drag-over').forEach((el) => el.classList.remove('drag-over'));
        });
      });

      const copyBtn = document.getElementById('copyCustomOrderBtn');
      copyBtn?.addEventListener('click', async () => {
        const json = JSON.stringify(fullSlugs);
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(json);
          } else {
            window.prompt('Copy your ranked country order (JSON):', json);
          }
          copyBtn.textContent = '✓ Copied!';
          setTimeout(() => {
            copyBtn.textContent = 'Copy JSON';
          }, 1800);
        } catch {
          window.prompt('Copy your ranked country order (JSON):', json);
        }
      });

      document.getElementById('resetCustomOrderBtn')?.addEventListener('click', () => {
        saveCustomCountryOrder([]);
        renderWorldSidebar({ preserveScroll: true });
      });
    }

    els.sidebarContent.querySelectorAll('[data-open-credits]').forEach((btn) => {
      btn.addEventListener('click', () => openCreditsModal({ tab: btn.dataset.openCredits === 'hood' ? 'hood' : 'credits' }));
    });

    els.sidebarContent.querySelectorAll('[data-us-hack]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextId = btn.dataset.usHack || null;
        state.usHackFilter = state.usHackFilter === nextId ? null : nextId;
        updateStudySource();
        syncStudyMarkers();
        renderSidebar();
      });
    });

    els.sidebarContent.querySelectorAll('[data-start-deck]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const deckId = btn.dataset.startDeck;
        if (deckId) startDeck(deckId, { updateUrl: true, panelMode: 'campaign', scopeCountry: true });
      });
    });

    els.sidebarContent.querySelectorAll('[data-world-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.worldSort = btn.dataset.worldSort || 'ev';
        renderWorldSidebar();
      });
    });

    els.sidebarContent.querySelectorAll('[data-continent]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.continentFilter = btn.dataset.continent;
        renderWorldSidebar();
      });
    });

    els.sidebarContent.querySelectorAll('[data-pick-country]').forEach((btn) => {
      btn.addEventListener('click', () => {
        loadCountry(btn.dataset.pickCountry, { targetTab: 'explore', animateFit: true });
      });
    });

    els.sidebarContent.querySelectorAll('[data-quick-train]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const slug = btn.dataset.quickTrain;
        const blitz = state.decks.find((d) => d.id === `${slug}:blitz`);
        const d1 = state.decks.find((d) => d.id === `${slug}:d1`);
        if (blitz) startDeck(blitz.id, { updateUrl: true, panelMode: 'campaign', scopeCountry: true });
        else if (d1) startDeck(d1.id, { updateUrl: true, panelMode: 'campaign', scopeCountry: true });
        else {
          state.learnPanelMode = 'campaign';
          state.campaignCountrySlug = slug;
          state.campaignCountryCategory = 'all';
          loadCountry(slug, { targetTab: 'learn', animateFit: false });
        }
      });
    });
  }

  function renderCountryCheatSheet(c, quiz) {
    if (!c || !quiz || state.activePrefix !== 'all' || state.scopePrefix) return '';
    const features = quiz.features || [];
    const topAnchors = [...features]
      .filter((f) => f.placeName && Number.isFinite(f.evRank))
      .sort((a, b) => (a.evRank ?? 1e9) - (b.evRank ?? 1e9))
      .slice(0, 5);

    const sweepLine = c.noNumericPattern
      ? '<strong>Pattern:</strong> Irregular / no numeric grid — memorize standalone codes.'
      : `<strong>Overall pattern score:</strong> ${c.learnScore ?? '–'}/100${c.learnScore >= 70 ? ' (clean geographic sweep)' : c.learnScore <= 40 ? ' (noisy — focus on anchors)' : ''}`;

    const sufficientPrefixes = Object.entries(quiz.groupEv || {})
      .filter(([, meta]) => meta?.zoneSufficient)
      .map(([p]) => `${p}x`)
      .slice(0, 5);

    let usHacksCardHtml = '';
    if (c.slug === 'us') {
      const activeHack = getActiveUsHackFilter();
      const stateFeats = features.filter((f) => f.customGroup !== 'Territories');
      const matchCount = activeHack ? stateFeats.filter((f) => activeHack.match(f)).length : 0;
      const deadCount = activeHack ? stateFeats.length - matchCount : 0;
      usHacksCardHtml = `
        <div class="cheatsheet-card us-hacks-card">
          <div class="cheatsheet-head">
            <span class="cheatsheet-title">USA Digit Hacks · 2-Color Map</span>
            <button type="button" class="us-hacks-drill-btn" data-start-deck="us:t:hacks">Drill USA Hacks →</button>
          </div>
          <div class="cheatsheet-line">${
            activeHack
              ? `<span class="us-hack-legend"><span class="us-hack-dot is-match"></span><strong>${matchCount}</strong> matching zones · <span class="us-hack-dot is-dead"></span><strong>${deadCount}</strong> Dead-Zone (“can’t be here”)</span>`
              : 'Click a rule to split the US into <strong>2 colors</strong> (Amber = has it · Dark = 0-code Dead Zone):'
          }</div>
          <div class="us-hack-pills">
            ${US_HACK_FILTERS.map(
              (h) =>
                `<button type="button" class="us-hack-pill ${activeHack?.id === h.id ? 'active' : ''}" data-us-hack="${h.id}">${h.pill}</button>`
            ).join('')}
            ${activeHack ? `<button type="button" class="us-hack-pill us-hack-clear" data-us-hack="">✕ Reset</button>` : ''}
          </div>
          ${activeHack ? `<div class="us-hack-rule">${activeHack.rule}</div>` : ''}
        </div>
      `;
    }

    return `
      <div class="cheatsheet-card">
        <div class="cheatsheet-head">
          <span class="cheatsheet-title">Essentials Cheat-Sheet</span>
          <button type="button" class="suggest-fix-btn" data-suggest-fix="${c.slug}">Suggest fix</button>
        </div>
        <div class="cheatsheet-line">${sweepLine}</div>
        ${
          topAnchors.length
            ? `<div class="cheatsheet-line"><strong>Learn first:</strong></div>
               <div class="cheatsheet-anchors">
                 ${topAnchors
                   .map(
                     (f) => `<button type="button" class="cheatsheet-anchor-btn" data-fly-key="${f.key}" title="Value ${f.evScore} (${f.evGrade}) · fly to ${f.placeName}">
                       <span>${f.code}</span>
                       <span class="muted">${f.placeName.split(/[,/(]/)[0].trim()}</span>
                     </button>`
                   )
                   .join('')}
               </div>`
            : ''
        }
        ${
          sufficientPrefixes.length
            ? `<div class="cheatsheet-line"><strong>Prefix-only zones:</strong> ${sufficientPrefixes.join(', ')} (tight clusters — knowing the zone suffices)</div>`
            : ''
        }
      </div>
      ${usHacksCardHtml}
    `;
  }

  function formatCountrySourceHtml(entry) {
    const raw = String(entry?.sourceUrl || '').trim();
    if (!raw) return '';
    const url = raw.split(/\s+/)[0];
    if (!/^https?:\/\//i.test(url)) return '';
    let label = '';
    try {
      const host = new URL(url).hostname.replace(/^www\./, '');
      if (host === 'geo.emily.bz') label = 'Emily (geo.emily.bz)';
      else if (host === 'helloquiz.app') label = 'HelloQuiz community';
      else if (host.endsWith('wikipedia.org')) label = 'Wikipedia + GADM';
      else if (host.includes('aliyun.com')) label = 'Aliyun DataV + libphonenumber';
      else label = host;
    } catch {
      return '';
    }
    return `<div class="credits-note">Boundaries: <a href="${url}" target="_blank" rel="noopener noreferrer">${label} ↗</a> · <button type="button" class="link-btn" data-open-credits>All credits</button></div>`;
  }

  function renderCountrySidebar() {
    const c = state.countryEntry;
    const sourceHtml = formatCountrySourceHtml(c);
    const levelOpts = getLevelOptions();
    const metaCard = renderCountryMetaCard();
    const isZones = state.level === 'zones';
    const scopedFeats = getScopedFeatures();
    const scopeLabel = getScopeGroupLabel();

    const levelToggleHtml =
      levelOpts.length > 0
        ? `<div class="level-toggle" role="group" aria-label="Detail level">
            ${levelOpts
              .map((opt, idx) => {
                const isActive =
                  opt.level === 'detailed'
                    ? state.level === 'detailed'
                    : state.level === 'zones' && state.prefixLen === opt.prefixLen;
                return `<button type="button" class="level-btn ${isActive ? 'active' : ''}" data-opt-idx="${idx}">${opt.label}</button>`;
              })
              .join('')}
          </div>`
        : '';

    const allPill = `
      <button type="button" class="prefix-pill ${state.activePrefix === 'all' ? 'active' : ''}" data-prefix="all">
        <span>All</span>
        <span class="pill-count">${scopedFeats.length}</span>
      </button>
    `;
    const groupPills = state.groups
      .map(
        (g) => `
        <button type="button" class="prefix-pill ${state.activePrefix === g.prefix ? 'active' : ''}" data-prefix="${g.prefix}">
          <span class="pill-dot" style="background:${g.color}"></span>
          <span>${g.label}</span>
          <span class="pill-count">${g.features.length}</span>
        </button>
      `
      )
      .join('');

    if (state.activePrefix === 'all') {
      const titleSuffix = state.scopePrefix ? ` · ${scopeLabel}` : '';
      const backBtnText = state.scopePrefix ? `← ${c.shortName || c.country}` : '← World';
      const quizBtnLabel = state.scopePrefix
        ? `🎮 Quiz ${scopeLabel}`
        : c.noNumericPattern && !c.noZoneView
          ? '🎮 Quiz All Codes'
          : `🎮 Quiz ${isZones ? 'Zones' : 'All'}`;
      const listHeading = state.scopePrefix
        ? `Sub-Zones in ${scopeLabel} (${state.groups.length})`
        : `Prefix Groups (${state.groups.length})`;
      const listHint = state.scopePrefix
        ? 'Click a sub-zone to see its individual area codes:'
        : 'Click a group to drill in or isolate codes on the map:';

      const scopeRegion = state.scopePrefix ? getGroupName(state.scopePrefix) : '';
      const scopeRegionHtml = scopeRegion ? `<div class="group-region-subtitle">${scopeRegion}</div>` : '';
      const cheatSheetHtml = renderCountryCheatSheet(c, state.quiz);
      const d3Deck = state.scopePrefix
        ? state.decks.find((d) => d.id === `${c.slug}:d3:${state.scopePrefix}`)
        : null;
      const blitzDeck = !state.scopePrefix ? state.decks.find((d) => d.id === `${c.slug}:blitz`) : null;
      const drillLabel = state.scopePrefix
        ? `🎯 Drill ${scopeLabel}`
        : blitzDeck
          ? '⚡ Drill Essentials'
          : c.noNumericPattern && !c.noZoneView
            ? '🎯 Drill All Codes'
            : `🎯 Drill ${isZones ? 'Zones' : 'All'}`;

      els.sidebarContent.innerHTML = `
        <div class="panel-head-row">
          <div class="panel-title-wrap">
            ${c.flag ? `<span class="sidebar-flag-hero" title="${c.shortName || c.country}${c.callingCode ? ` (${c.callingCode})` : ''}">${c.flag}</span>` : ''}
            <h1>${c.shortName || c.country}${titleSuffix}</h1>
            ${c.callingCode ? `<span class="calling-badge">${c.callingCode}</span>` : ''}
          </div>
          <button type="button" id="panelStepBackBtn" class="link-btn">${backBtnText}</button>
        </div>
        ${scopeRegionHtml}
        ${metaCard}
        ${cheatSheetHtml}
        ${levelToggleHtml}
        <div class="prefix-pills">${allPill}${groupPills}</div>
        <div class="inspector-actions-row">
          ${(() => {
            const pInfo = getCurrentPatternInfo({ isQuizStudy: false });
            return pInfo.eligible
              ? `<button type="button" id="panelPatternBtn" class="btn" title="${escapeHtml(pInfo.tooltip)}">${renderPatternBtnInner(state.showOrderPath ? '⏸ Pause Pattern' : '▶ Watch Pattern', pInfo)}</button>`
              : '';
          })()}
          <button type="button" id="panelQuizCountryBtn" class="btn btn-primary">${drillLabel}</button>
        </div>
        ${d3Deck ? `<button type="button" id="panelQuizScopeDetailBtn" class="btn btn-secondary btn-scope-detail">🎯 Drill ${scopeLabel} · 3-Digit (${d3Deck.cardCount} codes)</button>` : ''}

        <div class="sidebar-section">
          <div class="sidebar-head-row" style="margin-bottom:2px;">
            <h2 style="margin:0;">${listHeading}</h2>
            <button type="button" class="sidebar-subtle-link" data-export-png title="Download current map view as PNG">Export PNG</button>
          </div>
          <p class="muted small-text">${listHint}</p>
          <div class="group-overview-list">
            ${state.groups
              .map((g) => {
                const gName = getGroupName(g.prefix);
                return `
              <button type="button" class="group-overview-item" data-focus-prefix="${g.prefix}">
                <div class="group-overview-top">
                  <span class="group-overview-left">
                    <span class="pill-dot" style="background:${g.color}"></span>
                    <span>${g.label}</span>
                  </span>
                  <span class="muted small-text">${g.features.length} code${g.features.length > 1 ? 's' : ''}</span>
                </div>
                ${gName ? `<div class="group-overview-region">${gName}</div>` : ''}
                <div class="group-overview-codes">${
                  g.features.some((f) => f.placeName)
                    ? g.features.map((f) => (f.placeName ? `${f.code} ${f.placeName}` : f.code)).join(' · ')
                    : g.codes.join(', ')
                }</div>
              </button>
            `;
              })
              .join('')}
          </div>
          ${sourceHtml}
        </div>
      `;
    } else {
      const grp = state.groups.find((g) => g.prefix === state.activePrefix) || state.groups[0];
      const grpRegion = getGroupName(grp.prefix);
      const grpRegionHtml = grpRegion ? `<div class="group-region-subtitle">${grpRegion}</div>` : '';
      const noteKey = `lpc_note_${state.quiz.slug}_${grp.prefix}`;
      const savedNote = localStorage.getItem(noteKey) || '';
      const backLeafLabel = state.scopePrefix
        ? `← ${scopeLabel}`
        : `← ${c.shortName || c.country}`;

      els.sidebarContent.innerHTML = `
        <div class="panel-head-row">
          <div class="panel-title-wrap">
            ${c.flag ? `<span class="sidebar-flag-hero" title="${c.shortName || c.country}${c.callingCode ? ` (${c.callingCode})` : ''}">${c.flag}</span>` : ''}
            <h1>${c.shortName || c.country} · ${grp.label}</h1>
            ${c.callingCode ? `<span class="calling-badge">${c.callingCode}</span>` : ''}
          </div>
          <button type="button" id="backToAllBtn" class="link-btn">${backLeafLabel}</button>
        </div>
        ${grpRegionHtml}
        ${metaCard}
        ${levelToggleHtml}
        <div class="prefix-pills">${allPill}${groupPills}</div>
        <div class="inspector-actions-row">
          ${(() => {
            const pInfo = getCurrentPatternInfo({ isQuizStudy: false });
            return pInfo.eligible
              ? `<button type="button" id="panelPatternBtn" class="btn" title="${escapeHtml(pInfo.tooltip)}">${renderPatternBtnInner(state.showOrderPath ? '⏸ Pause Pattern' : '▶ Watch Pattern', pInfo)}</button>`
              : '';
          })()}
          <button type="button" id="quizThisGroupBtn" class="btn btn-primary">🎯 Drill ${grp.label}</button>
        </div>

        <div class="sidebar-section">
          <div class="sidebar-head-row" style="margin-bottom:6px;">
            <p class="muted small-text" style="margin:0;">${grp.features.length} area code${grp.features.length > 1 ? 's' : ''} in ${grp.label}:</p>
            <div class="mini-links">
              <button type="button" class="sidebar-subtle-link" data-export-png title="Download current map view as PNG">Export PNG</button>
              <button type="button" class="suggest-fix-btn" data-suggest-fix="${c.slug}" data-suggest-code="${grp.prefix}">💬 Suggest fix</button>
            </div>
          </div>
          <div class="code-chip-grid">
            ${grp.features
              .map((f) => {
                const col = getFeatureColor(f, state.groups, grp.prefix) || grp.color;
                const evPill =
                  f.evGrade === 'S' || f.evGrade === 'A'
                    ? `<span class="ev-pill ev-${f.evGrade.toLowerCase()}" aria-label="GeoGuessr value grade ${f.evGrade}">${f.evGrade}</span>`
                    : '';
                const chipTitle = [
                  f.code + (f.placeName ? ` — ${f.placeName}` : ''),
                  f.evScore
                    ? `Value ${f.evScore} (${f.evGrade}) · #${f.evRank} to learn in this country · ~${f.pop >= 1e6 ? `${(f.pop / 1e6).toFixed(1)}M` : `${Math.round((f.pop || 0) / 1000)}k`} people · pattern tidiness ${f.learnScore ?? '–'}/100 · ${f.distCountryKm} km from center`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                return `
                  <button type="button" class="code-chip" data-chip-key="${f.key}" title="${chipTitle}">
                    <span class="code-chip-main">
                      <span class="code-chip-code">${f.code}</span>
                      ${f.placeName ? `<span class="code-chip-place">${f.placeName}</span>` : ''}
                    </span>
                    ${evPill}
                    <span class="code-swatch" style="background:${col}"></span>
                  </button>
                `;
              })
              .join('')}
          </div>
          <div class="eselsbruecke-box">
            <label for="groupNoteInput">
              <span>Pattern / Eselsbrücke note</span>
              <span id="noteSavedStatus" class="small-text">Saved locally</span>
            </label>
            <textarea id="groupNoteInput" placeholder="e.g. BL → TR → BR → TL, or 9-8-7 west coast..."></textarea>
          </div>
          ${sourceHtml}
        </div>
      `;

      const noteInput = document.getElementById('groupNoteInput');
      const noteStatus = document.getElementById('noteSavedStatus');
      noteInput.value = savedNote;
      noteInput.addEventListener('input', () => {
        localStorage.setItem(noteKey, noteInput.value);
        noteStatus.textContent = 'Saved';
      });

      document.getElementById('backToAllBtn')?.addEventListener('click', () => {
        stepBackExplore({ updateUrl: true });
      });

      const btn = document.getElementById('quizThisGroupBtn');
      btn?.addEventListener('click', () => {
        const matched = findMatchingDeckForExplore([grp.prefix]);
        if (matched) startDeck(matched.id, { updateUrl: true, panelMode: 'campaign', scopeCountry: true });
        else startQuizForPrefixes([grp.prefix]);
      });

      els.sidebarContent.querySelectorAll('[data-chip-key]').forEach((chip) => {
        chip.addEventListener('mouseenter', () => setStudyHover(chip.dataset.chipKey));
        chip.addEventListener('mouseleave', () => setStudyHover(null));
        chip.addEventListener('click', () => {
          const feat = state.quiz.features.find((f) => f.key === chip.dataset.chipKey);
          if (feat && state.map) {
            state.map.flyTo({
              center: [feat.label[0], feat.label[1]],
              zoom: Math.max(state.map.getZoom(), 6.8),
              duration: 450,
            });
          }
        });
      });
    }

    document.getElementById('panelStepBackBtn')?.addEventListener('click', () => {
      stepBackExplore({ updateUrl: true });
    });

    document.getElementById('panelPatternBtn')?.addEventListener('click', () => {
      togglePatternAnimation();
    });

    document.getElementById('panelQuizScopeDetailBtn')?.addEventListener('click', () => {
      if (!state.scopePrefix) return;
      const d3Deck = state.decks.find((d) => d.id === `${c.slug}:d3:${state.scopePrefix}`);
      if (d3Deck) startDeck(d3Deck.id, { updateUrl: true, panelMode: 'campaign', scopeCountry: true });
    });

    document.getElementById('panelQuizCountryBtn')?.addEventListener('click', () => {
      if (!state.scopePrefix && state.activePrefix === 'all') {
        const blitz = state.decks.find((d) => d.id === `${c.slug}:blitz`);
        if (blitz) {
          startDeck(blitz.id, { updateUrl: true, panelMode: 'campaign', scopeCountry: true });
          return;
        }
      }
      const prefixes = state.groups.map((g) => g.prefix);
      if (
        state.countryEntry?.noNumericPattern &&
        !state.countryEntry?.noZoneView &&
        state.level === 'zones' &&
        state.activePrefix === 'all'
      ) {
        state.level = 'detailed';
      }
      const matched = findMatchingDeckForExplore(prefixes);
      if (matched) startDeck(matched.id, { updateUrl: true, panelMode: 'campaign', scopeCountry: true });
      else startQuizForPrefixes(prefixes);
    });

    els.sidebarContent.querySelectorAll('[data-suggest-fix]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openFeedbackFor(btn.dataset.suggestFix || '', btn.dataset.suggestCode || '');
      });
    });

    els.sidebarContent.querySelectorAll('[data-export-png]').forEach((btn) => {
      btn.addEventListener('click', () => {
        exportCurrentViewPng();
      });
    });

    els.sidebarContent.querySelectorAll('[data-fly-key]').forEach((btn) => {
      btn.addEventListener('mouseenter', () => setStudyHover(btn.dataset.flyKey));
      btn.addEventListener('mouseleave', () => setStudyHover(null));
      btn.addEventListener('click', () => {
        const feat = state.quiz?.features.find((f) => f.key === btn.dataset.flyKey);
        if (feat && state.map) {
          setStudyHover(feat.key);
          state.map.flyTo({
            center: [feat.label[0], feat.label[1]],
            zoom: Math.max(state.map.getZoom(), 6.8),
            duration: 450,
          });
        }
      });
    });

    els.sidebarContent.querySelectorAll('.level-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const opt = levelOpts[Number(btn.dataset.optIdx)];
        if (opt) selectLevelOption(opt.level, opt.prefixLen);
      });
    });

    els.sidebarContent.querySelectorAll('.prefix-pill').forEach((btn) => {
      btn.addEventListener('click', () => setActivePrefix(btn.dataset.prefix, true));
    });

    els.sidebarContent.querySelectorAll('[data-focus-prefix]').forEach((btn) => {
      btn.addEventListener('click', () => drillIntoPrefix(btn.dataset.focusPrefix, true));
    });

    els.sidebarContent.querySelectorAll('[data-open-credits]').forEach((btn) => {
      btn.addEventListener('click', () => openCreditsModal({ tab: btn.dataset.openCredits === 'hood' ? 'hood' : 'credits' }));
    });

    els.sidebarContent.querySelectorAll('[data-us-hack]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextId = btn.dataset.usHack || null;
        state.usHackFilter = state.usHackFilter === nextId ? null : nextId;
        updateStudySource();
        syncStudyMarkers();
        renderSidebar();
      });
    });

    els.sidebarContent.querySelectorAll('[data-start-deck]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const deckId = btn.dataset.startDeck;
        if (deckId) startDeck(deckId, { updateUrl: true, panelMode: 'campaign', scopeCountry: true });
      });
    });
  }

  function renderSidebar() {
    if (!state.quiz || !state.countryEntry) {
      renderWorldSidebar();
    } else {
      renderCountrySidebar();
    }
  }

  /* Search Autocomplete */
  function getSearchMatches(rawQuery) {
    const qNorm = normalizeSearchText(rawQuery);
    if (!qNorm) return [];
    const qDigits = qNorm.replace(/^\+/, '');
    const results = [];
    const countryBySlug = new Map(state.countries.map((c) => [c.slug, c]));

    // 1. Countries
    for (const c of state.countries) {
      const name = normalizeSearchText(c.country);
      const short = normalizeSearchText(c.shortName);
      const slug = (c.slug || '').toLowerCase();
      const code = (c.callingCode || '').toLowerCase();
      const cont = normalizeSearchText(getCountryContinent(c.slug));
      const exactCountry = name === qNorm || short === qNorm || code === qNorm || `+${qDigits}` === code;
      if (
        name.includes(qNorm) ||
        short.includes(qNorm) ||
        slug.includes(qNorm) ||
        code.includes(qNorm) ||
        (qDigits && code.replace(/^\+/, '').includes(qDigits)) ||
        cont.includes(qNorm)
      ) {
        results.push({
          type: 'country',
          score: exactCountry ? 100 : name.startsWith(qNorm) || short.startsWith(qNorm) ? 88 : 74,
          slug: c.slug,
          flag: c.flag || '',
          title: c.country,
          subtitle: `${c.callingCode || ''} · ${c.featureCount} codes`,
          badge: 'Country',
        });
      }
    }

    // 2. Prefix Groups (e.g. "urals", "siberia", "34x")
    for (const g of state.placeIndex?.groups || []) {
      const gNorm = normalizeSearchText(g.n);
      const lblNorm = normalizeSearchText(g.lbl);
      if (!gNorm.includes(qNorm) && (qNorm.length < 2 || !lblNorm.startsWith(qNorm))) continue;
      const c = countryBySlug.get(g.s);
      if (!c) continue;
      const exactStart = gNorm.startsWith(qNorm) || lblNorm === qNorm;
      results.push({
        type: 'group',
        score: exactStart ? 70 : 56,
        slug: g.s,
        prefix: g.p,
        prefixLen: g.l,
        flag: c.flag || '',
        title: `${g.lbl} · ${g.n}`,
        subtitle: `${c.shortName || c.country} (${c.callingCode || ''})`,
        badge: 'Zone',
      });
    }

    // 3. Leaf Area Codes & Place Names (e.g. "voronezh", "voronez", "473", "302")
    for (const item of state.placeIndex?.codes || []) {
      const pNorm = normalizeSearchText(item.n);
      const cNorm = normalizeSearchText(item.c);
      const codeMatch = qNorm.length >= 2 && (cNorm === qNorm || cNorm.startsWith(qNorm));
      const placeMatch = qNorm.length >= 2 && pNorm.includes(qNorm);
      if (!codeMatch && !placeMatch) continue;
      const c = countryBySlug.get(item.s);
      if (!c) continue;
      let score = 40;
      if (pNorm === qNorm || cNorm === qNorm) score = 84;
      else if (pNorm.startsWith(qNorm)) score = 68;
      else if (codeMatch) score = 62;
      results.push({
        type: 'code',
        score,
        slug: item.s,
        code: item.c,
        codeKey: item.k,
        p1: item.p1,
        p2: item.p2 || '',
        ll: item.ll || null,
        flag: c.flag || '',
        title: item.n ? `${item.c} · ${item.n}` : `Code ${item.c}`,
        subtitle: `${c.shortName || c.country} (${c.callingCode || ''})`,
        badge: 'Code',
      });
    }

    results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
    return results.slice(0, 12);
  }

  async function activateSearchMatch(item) {
    if (!item) return;
    closeSearchResults();
    if (els.globalSearchInput) els.globalSearchInput.value = '';
    els.globalSearchClear?.classList.add('hidden');

    if (item.type === 'country') {
      await loadCountry(item.slug, { targetTab: 'explore', animateFit: true });
      return;
    }

    const entry = state.countries.find((c) => c.slug === item.slug);
    const numLens = (entry?.availablePrefixLens || []).filter((x) => typeof x === 'number');
    let initialPath = [];
    if (item.type === 'group') {
      if (numLens.length >= 2 && item.prefixLen === numLens[1]) {
        initialPath = [item.prefix.slice(0, numLens[0]), item.prefix];
      } else {
        initialPath = [item.prefix];
      }
    } else if (item.type === 'code') {
      if (item.p1) initialPath.push(item.p1);
      if (item.p2) initialPath.push(item.p2);
    }

    await loadCountry(item.slug, {
      targetTab: 'explore',
      initialPath,
      animateFit: item.type !== 'code',
    });

    if (item.type === 'code') {
      if (item.codeKey) {
        setStudyHover(item.codeKey);
      }
      if (item.ll && state.map) {
        state.map.flyTo({
          center: item.ll,
          zoom: Math.max(state.map.getZoom(), 6.8),
          duration: 500,
        });
      }
    }
  }

  function closeSearchResults() {
    state.searchIndex = -1;
    els.globalSearchResults?.classList.add('hidden');
  }

  function renderSearchResults() {
    const q = els.globalSearchInput?.value || '';
    if (els.globalSearchClear) {
      els.globalSearchClear.classList.toggle('hidden', q.length === 0);
    }
    if (!q.trim()) {
      closeSearchResults();
      return;
    }

    const matches = getSearchMatches(q);
    if (matches.length === 0) {
      els.globalSearchResults.innerHTML = `<div class="search-empty">No matches for "${escapeHtml(q)}"</div>`;
      els.globalSearchResults.classList.remove('hidden');
      return;
    }

    if (state.searchIndex >= matches.length) state.searchIndex = 0;

    els.globalSearchResults.innerHTML = matches
      .map(
        (m, idx) => `
        <button type="button" class="search-result-item ${idx === state.searchIndex ? 'is-highlighted' : ''}" data-search-idx="${idx}" role="option">
          <span class="search-result-left">
            <span>${m.flag || ''}</span>
            <span class="search-result-title">${m.title}</span>
            ${m.type !== 'country' ? `<span class="search-result-sub">· ${m.subtitle}</span>` : ''}
          </span>
          <span class="${m.type === 'country' ? 'search-result-meta' : 'search-result-badge'}">${m.type === 'country' ? m.subtitle : m.badge}</span>
        </button>
      `
      )
      .join('');
    els.globalSearchResults.classList.remove('hidden');

    els.globalSearchResults.querySelectorAll('[data-search-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = matches[Number(btn.dataset.searchIdx)];
        activateSearchMatch(m);
      });
    });
  }

  function bindEvents() {
    els.exploreBackBtn?.addEventListener('click', () => {
      stepBackExplore({ updateUrl: true });
    });

    els.brandLink?.addEventListener('click', (e) => {
      e.preventDefault();
      openExploreWorld({ updateUrl: true, animate: true });
    });

    /* Search Autocomplete */
    const warmPlaceIndexForSearch = () => {
      if (state.placeIndex) return;
      ensurePlaceIndexLoaded().then(() => {
        if (els.globalSearchInput?.value.trim()) renderSearchResults();
      });
    };
    els.globalSearchInput?.addEventListener('input', () => {
      warmPlaceIndexForSearch();
      renderSearchResults();
    });
    els.globalSearchInput?.addEventListener('focus', () => {
      warmPlaceIndexForSearch();
      if (els.globalSearchInput.value.trim()) renderSearchResults();
    });
    els.globalSearchInput?.addEventListener('keydown', (e) => {
      const matches = getSearchMatches(els.globalSearchInput.value);
      if (e.key === 'ArrowDown' && matches.length) {
        e.preventDefault();
        state.searchIndex = (state.searchIndex + 1) % matches.length;
        renderSearchResults();
      } else if (e.key === 'ArrowUp' && matches.length) {
        e.preventDefault();
        state.searchIndex = (state.searchIndex - 1 + matches.length) % matches.length;
        renderSearchResults();
      } else if (e.key === 'Enter' && matches.length) {
        e.preventDefault();
        const chosen = matches[Math.max(0, state.searchIndex)];
        els.globalSearchInput.blur();
        activateSearchMatch(chosen);
      } else if (e.key === 'Escape') {
        closeSearchResults();
        els.globalSearchInput.blur();
      }
    });

    els.globalSearchClear?.addEventListener('click', () => {
      els.globalSearchInput.value = '';
      els.globalSearchClear.classList.add('hidden');
      closeSearchResults();
      els.globalSearchInput.focus();
    });

    els.hideLabelsToggle?.addEventListener('change', (e) => {
      state.hideLabels = e.target.checked;
      syncStudyMarkers();
    });

    els.exportPngBtn?.addEventListener('click', () => {
      exportCurrentViewPng();
    });
  }

  return {
    applyGroupingAndRender,
    openExploreWorld,
    loadCountry,
    drillIntoPrefix,
    setActivePrefix,
    stepBackExplore,
    renderExploreChrome,
    exportCurrentViewPng,
    syncWorldCountryMarkers,
    updateStudySource,
    syncStudyMarkers,
    updateWorldCountryBadgeVisibility,
    handleAtlasRegionHover,
    handleAtlasRegionLeave,
    handleAtlasRegionClick,
    handleAtlasWorldHover,
    handleAtlasWorldLeave,
    handleAtlasWorldClick,
    renderStudyMap,
    renderCountrySidebar,
    renderSidebar,
    getSearchMatches,
    activateSearchMatch,
    closeSearchResults,
    renderSearchResults,
    bindEvents,
  };
}
