import {
  applyMapTextScale,
  clearMarkerList,
  ensureGeoOverlayLayers,
  FitBoundsControl,
  getMapStyle,
  setBasemapLabelsVisible,
  setRegionLabelsVisibility,
  setRegionsHoverKeys,
} from './map-helpers.js';
import { createStateHelpers, getWorldCamera } from './app-helpers.js';

export function createSharedMapController({ state, els, maplibregl, deps }) {
  const {
    isMillionaireActive,
    renderPatternOverlayFrame,
    onStyleLoad,
    onFitBoundsClick,
    onZoomEnd,
    onAtlasRegionHover,
    onAtlasRegionLeave,
    onAtlasRegionClick,
    onAtlasWorldHover,
    onAtlasWorldLeave,
    onAtlasWorldClick,
    onQuizRegionHover,
    onQuizRegionLeave,
    onQuizRegionClick,
  } = deps;
  const { getCurrentStyleKey, isMapStyleReady } = createStateHelpers(state);

  function setAtlasWorldLayersVisible(map, visible) {
    const vis = visible ? 'visible' : 'none';
    for (const id of ['world-countries-fill', 'world-countries-line']) {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', vis);
      }
    }
  }

  function attachTo(target) {
    const host = target === 'explore' ? els.exploreMapViewport : els.learnMapViewport;
    if (els.sharedMapContainer && host && els.sharedMapContainer.parentElement !== host) {
      host.prepend(els.sharedMapContainer);
    }

    if (target === 'explore') {
      clearMarkerList(state.quizMarkers);
      state.quizHoverKey = null;
      if (state.map && state.quizHoverKeys.length) {
        state.quizHoverKeys = setRegionsHoverKeys(state.map, state.quizHoverKeys, []);
      }
      if (state.map && isMapStyleReady(state.map, 'mapStyleReady')) {
        setBasemapLabelsVisible(state.map, true);
        ensureGeoOverlayLayers(state.map, { type: 'FeatureCollection', features: [] });
        setAtlasWorldLayersVisible(state.map, true);
      }
    } else {
      clearMarkerList(state.worldCountryMarkers);
      clearMarkerList(state.studyMarkers);
      state.studyZoneMarkersByPrefix.clear();
      state.studyCodeMarkersByKey.clear();
      state.studyHoverKey = null;
      state.worldHoverSlug = null;
      els.hoverPill?.classList.add('hidden');
      if (state.map && state.studyHoverKeys.length) {
        state.studyHoverKeys = setRegionsHoverKeys(state.map, state.studyHoverKeys, []);
      }
      if (state.map && isMapStyleReady(state.map, 'mapStyleReady')) {
        setAtlasWorldLayersVisible(state.map, false);
        setRegionLabelsVisibility(state.map, { hideLabels: true, hoverKeys: [] });
      }
    }
    state.map?.resize();
  }

  function ensureMap(initialOpts = null) {
    if (state.map) return state.map;
    attachTo(state.tab === 'explore' ? 'explore' : 'learn');

    const mapOpts = {
      container: els.sharedMapContainer,
      style: getMapStyle(state.basemap, state.theme),
      attributionControl: false,
      minZoom: -1,
      ...(initialOpts || {}),
    };
    if (!mapOpts.bounds && !mapOpts.center) {
      const cam = getWorldCamera();
      mapOpts.center = cam.center;
      mapOpts.zoom = cam.zoom;
    }

    const map = new maplibregl.Map(mapOpts);
    state.map = map;
    state.mapStyleKey = getCurrentStyleKey();

    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-left');
    map.addControl(
      new FitBoundsControl({
        title: 'Fit / re-center map',
        onClick: () => onFitBoundsClick(),
      }),
      'bottom-left'
    );
    els.sharedMapContainer?.classList.toggle('no-basemap', state.basemap === 'none');

    map.on('move', renderPatternOverlayFrame);
    map.on('resize', renderPatternOverlayFrame);

    map.on('style.load', () => {
      state.mapStyleReady = true;
      state.studyHoverKeys = [];
      state.quizHoverKeys = [];
      state.worldCountriesSourceKey = '';
      state.patternFlashKey = '';
      state.mapOrigTextSizes.clear();
      applyMapTextScale(map, state.mapOrigTextSizes, state.mapTextScale);
      onStyleLoad(map);
    });

    map.on('zoomend', () => onZoomEnd(map));

    map.on('mousemove', 'regions-fill', (e) => {
      if (state.tab === 'explore') onAtlasRegionHover(map, e);
      else if (state.tab === 'learn' && !isMillionaireActive()) onQuizRegionHover(map, e);
      else map.getCanvas().style.cursor = '';
    });

    map.on('mouseleave', 'regions-fill', () => {
      if (state.tab === 'explore') onAtlasRegionLeave(map);
      else if (state.tab === 'learn') onQuizRegionLeave(map);
      else map.getCanvas().style.cursor = '';
    });

    map.on('click', 'regions-fill', (e) => {
      if (isMillionaireActive()) return;
      if (state.tab === 'explore') onAtlasRegionClick(map, e);
      else if (state.tab === 'learn') onQuizRegionClick(map, e);
    });

    map.on('mousemove', 'world-countries-fill', (e) => {
      if (state.tab === 'explore') onAtlasWorldHover(map, e);
    });

    map.on('mouseleave', 'world-countries-fill', () => {
      if (state.tab === 'explore') onAtlasWorldLeave(map);
    });

    map.on('click', 'world-countries-fill', (e) => {
      if (state.tab === 'explore') onAtlasWorldClick(map, e);
    });

    return map;
  }

  function syncStyleIfNeeded() {
    if (!state.map) return;
    const nextKey = getCurrentStyleKey();
    const isSolid = state.basemap === 'none';
    els.sharedMapContainer?.classList.toggle('no-basemap', isSolid);
    if (state.mapStyleKey !== nextKey) {
      state.mapStyleKey = nextKey;
      state.mapStyleReady = false;
      state.map.setStyle(getMapStyle(state.basemap, state.theme), { diff: false });
    }
  }

  function reloadStyle(onUpdateActiveSource) {
    if (!state.map || state.tab === 'progress') return;
    if (state.mapStyleKey !== getCurrentStyleKey()) {
      syncStyleIfNeeded();
    } else {
      onUpdateActiveSource();
    }
  }

  return {
    ensureMap,
    attachTo,
    syncStyleIfNeeded,
    reloadStyle,
  };
}
