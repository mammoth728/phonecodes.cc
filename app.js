import {
  buildGroups,
  getSharedLeadingPrefix,
  getTypicalCodeLen,
} from './lib/map-core.js';
import { DEFAULT_RANK_BY_SLUG } from './lib/poll-stats.js';
import { fetchPollStandings } from './src/poll.js';
import { onRouteChange, parseRoute, setRoute } from './src/router.js';
import { createSheetController } from './src/sheet.js';
import { getDueDecks } from './src/srs.js';
import {
  createStateHelpers,
  getDefaultPreset,
  getStudyFitPadding,
  getWorldCamera,
  isMobileViewport,
  loadMyDeckRatings,
  loadProgress,
} from './src/app-helpers.js';
import {
  applyMapTextScale,
  featuresToLngLatBounds,
} from './src/map-helpers.js';
import { createSharedMapController } from './src/shared-map.js';

import { createProgressModalsUI } from './src/progress-modals-ui.js';
import { createMillionaireUI } from './src/millionaire-ui.js';
import { createPatternOverlay } from './src/pattern-overlay.js';
import { createTrainUI } from './src/train-ui.js';
import { createAtlasUI } from './src/atlas-ui.js';

let worldCountriesPromise = null;
async function ensureWorldCountriesLoaded() {
  if (state.worldCountries.length) return state.worldCountries;
  if (!worldCountriesPromise) {
    worldCountriesPromise = fetch('data/world-countries.json')
      .then((res) => (res.ok ? res.json() : []))
      .then((list) => {
        state.worldCountries = Array.isArray(list) ? list : [];
        return state.worldCountries;
      })
      .catch((err) => {
        worldCountriesPromise = null;
        throw err;
      });
  }
  return worldCountriesPromise;
}

let decksLoaded = false;
let decksPromise = null;
async function ensureDecksLoaded() {
  if (decksLoaded) return state.decks;
  if (!decksPromise) {
    decksPromise = fetch('data/decks.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status} loading decks.json`);
        return res.json();
      })
      .then((decksData) => {
        state.episodes = decksData.episodes || [];
        state.decks = decksData.decks || [];
        decksLoaded = true;
        fetchDeckRatings();
        if (els.playDueBadge) {
          const dueCount = getDueDecks(state.decks, state.progress.decks || {}).length;
          els.playDueBadge.textContent = String(dueCount);
          els.playDueBadge.classList.toggle('hidden', dueCount === 0);
        }
        if (state.tab === 'learn') {
          renderCampaignUI();
        } else if (state.tab === 'explore' && state.countryEntry) {
          renderCountrySidebar();
        }
        return state.decks;
      })
      .catch((err) => {
        decksPromise = null;
        throw err;
      });
  }
  return decksPromise;
}

let placeIndexPromise = null;
async function ensurePlaceIndexLoaded() {
  if (state.placeIndex) return state.placeIndex;
  if (!placeIndexPromise) {
    placeIndexPromise = fetch('data/place-index.json')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) state.placeIndex = data;
        return state.placeIndex;
      })
      .catch(() => {
        placeIndexPromise = null;
        return null;
      });
  }
  return placeIndexPromise;
}
const maplibregl = window.maplibregl;

const state = {
  tab: 'explore', // 'explore' | 'learn' | 'millionaire' | 'geo-millionaire' | 'progress'
  countries: [],
  liveCountryRank: new Map(DEFAULT_RANK_BY_SLUG),
  worldCountries: [],
  geoMillionaireData: null,
  episodes: [],
  decks: [],
  placeIndex: null,
  activeEpisode: 1,
  activeDeckId: null,
  learnPanelMode: 'campaign', // 'campaign' | 'custom' | 'millionaire'
  campaignScope: 'core', // 'core' | 'all'
  worldSort: 'ev', // 'ev' | 'alpha'
  campaignSearch: '',
  campaignCountrySlug: null,
  campaignCountryCategory: 'all', // 'all' | 'essentials' | 'd1' | 'd2' | 'd3' | 'exam'
  campaignViewMode: 'default', // 'default' | 'review'
  showMutedDecks: false,
  deckRatings: {}, // { [deckId]: { avg, count } }
  myDeckRatings: loadMyDeckRatings(), // { [deckId]: 1..5 }
  feedbackDraft: { category: 'ev', countrySlug: '', areaCode: '', handle: '' },
  quizDirection: 'code-to-map', // 'code-to-map' | 'map-to-code' | 'mixed'
  quizPeeking: false,
  speedrun: null,
  speedrunAdvanceTimer: null,
  millionaire: null,
  globalPlayStats: { areacodes: null, geography: null },
  millTimerId: null,
  millAutoNextTimer: null,
  quizCache: new Map(),
  worldCallingCodesQuiz: null,
  callingCodeCountries: [],
  countryEntry: null,
  quiz: null,
  continentFilter: 'All',
  progress: loadProgress(),
  prefixLen: 1,
  scopePrefix: null,
  groups: [],
  level: 'zones', // 'zones' | 'detailed'
  activePrefix: 'all',
  hideLabels: false,
  showOrderPath: false,
  fillOpacity: 0.36,
  mapTextScale: 1.4,
  uiTextScale: 'normal', // 'normal' | 'large' | 'xlarge'
  basemap: 'bright',
  theme: 'dark',
  searchIndex: -1,
  worldHoverSlug: null,
  worldCountriesSourceKey: '',
  worldCountryMarkers: [],
  map: null,
  mapStyleReady: false,
  mapStyleKey: '',
  countryLoadSeq: 0,
  mapOrigTextSizes: new Map(),
  studyHoverKey: null,
  studyHoverKeys: [],
  quizHoverKeys: [],
  usHackFilter: null,
  studyMarkers: [],
  studyZoneMarkersByPrefix: new Map(),
  studyCodeMarkersByKey: new Map(),
  patternPlaying: true,
  patternSpeed: 1,
  patternWaypoints: [],
  patternAccent: '#f97316',
  patternElapsedMs: 0,
  patternLastFrameTs: 0,
  patternRafId: null,
  patternActiveIdx: -1,
  patternUiKey: '',
  patternFlashKey: '',
  patternSvg: null,
  patternHudEl: null,
  quizHasRendered: false,
  quizHardMode: (() => {
    try {
      return localStorage.getItem('lpc_quiz_hard') === '1';
    } catch {
      return false;
    }
  })(),
  quizHoverKey: null,
  quizMarkers: [],
  quizFlashIds: new Map(),
  quizState: null,
  quizTimerId: null,
  sheet: null,
};

const {
  getScopedFeatures,
  getExploreRoutePath,
} = createStateHelpers(state);

const els = {
  brandLink: document.getElementById('brandLink'),
  navTabs: [...document.querySelectorAll('.nav-tab')],
  topbarFeedbackBtn: document.getElementById('topbarFeedbackBtn'),
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  popoverThemeBtn: document.getElementById('popoverThemeBtn'),
  exploreView: document.getElementById('exploreView'),
  learnView: document.getElementById('learnView'),
  progressView: document.getElementById('progressView'),
  progressContent: document.getElementById('progressContent'),
  exploreMapViewport: document.getElementById('exploreMapViewport'),
  learnMapViewport: document.getElementById('learnMapViewport'),
  sharedMapContainer: document.getElementById('sharedMapContainer'),
  globalSearchInput: document.getElementById('globalSearchInput'),
  globalSearchClear: document.getElementById('globalSearchClear'),
  globalSearchResults: document.getElementById('globalSearchResults'),
  exploreBackBtn: document.getElementById('exploreBackBtn'),
  exploreBreadcrumb: document.getElementById('exploreBreadcrumb'),
  patternQuickBtn: document.getElementById('patternQuickBtn'),
  viewPopoverBtn: document.getElementById('viewPopoverBtn'),
  viewPopover: document.getElementById('viewPopover'),
  viewPopoverCloseBtn: document.getElementById('viewPopoverCloseBtn'),
  basemapSelect: document.getElementById('basemapSelect'),
  opacitySlider: document.getElementById('opacitySlider'),
  opacityValue: document.getElementById('opacityValue'),
  mapTextScaleSelect: document.getElementById('mapTextScaleSelect'),
  uiTextScaleSelect: document.getElementById('uiTextScaleSelect'),
  patternControls: document.getElementById('patternControls'),
  patternPlayPauseBtn: document.getElementById('patternPlayPauseBtn'),
  patternReplayBtn: document.getElementById('patternReplayBtn'),
  patternSpeedSlider: document.getElementById('patternSpeedSlider'),
  patternSpeedValue: document.getElementById('patternSpeedValue'),
  hideLabelsWrap: document.getElementById('hideLabelsWrap'),
  hideLabelsToggle: document.getElementById('hideLabelsToggle'),
  exportPngBtn: document.getElementById('exportPngBtn'),
  hoverPill: document.getElementById('hoverPill'),
  desktopPanelToggle: document.getElementById('desktopPanelToggle'),
  inspectorSheet: document.getElementById('inspectorSheet'),
  sheetHandle: document.getElementById('sheetHandle'),
  learnSheet: document.getElementById('learnSheet'),
  learnSheetHandle: document.getElementById('learnSheetHandle'),
  sidebarContent: document.getElementById('sidebarContent'),
  quizCountryFlag: document.getElementById('quizCountryFlag'),
  quizTargetCode: document.getElementById('quizTargetCode'),
  quizTargetGroup: document.getElementById('quizTargetGroup'),
  quizProgressText: document.getElementById('quizProgressText'),
  quizAccuracyText: document.getElementById('quizAccuracyText'),
  quizStreakText: document.getElementById('quizStreakText'),
  quizTimerText: document.getElementById('quizTimerText'),
  quizProgressFill: document.getElementById('quizProgressFill'),
  quizFeedback: document.getElementById('quizFeedback'),
  quizSummary: document.getElementById('quizSummary'),
  quizHardBtn: document.getElementById('quizHardBtn'),
  quizHintBtn: document.getElementById('quizHintBtn'),
  quizPatternBtn: document.getElementById('quizPatternBtn'),
  quizRestartBtn: document.getElementById('quizRestartBtn'),
  quizPeekBtn: document.getElementById('quizPeekBtn'),
  quizChoiceRow: document.getElementById('quizChoiceRow'),
  quizLevelBanner: document.getElementById('quizLevelBanner'),
  quizFloatHud: document.querySelector('.quiz-float-hud'),
  quizDirectionToggle: document.getElementById('quizDirectionToggle'),
  millionaireHud: document.getElementById('millionaireHud'),
  millRungBadge: document.getElementById('millRungBadge'),
  millStakeBadge: document.getElementById('millStakeBadge'),
  millBankBadge: document.getElementById('millBankBadge'),
  millClockText: document.getElementById('millClockText'),
  millCashOutBtn: document.getElementById('millCashOutBtn'),
  millFlagHero: document.getElementById('millFlagHero'),
  millCountryTag: document.getElementById('millCountryTag'),
  millPromptText: document.getElementById('millPromptText'),
  millHintBanner: document.getElementById('millHintBanner'),
  millAudienceChart: document.getElementById('millAudienceChart'),
  millChoicesGrid: document.getElementById('millChoicesGrid'),
  millFeedback: document.getElementById('millFeedback'),
  millNextBtn: document.getElementById('millNextBtn'),
  millArcadeOverlay: document.getElementById('millArcadeOverlay'),
  arcadeMarquee: document.getElementById('arcadeMarquee'),
  arcadeUnitCol: document.getElementById('arcadeUnitCol'),
  arcadeSubBanner: document.getElementById('arcadeSubBanner'),
  arcadeRunSummary: document.getElementById('arcadeRunSummary'),
  arcadeNameForm: document.getElementById('arcadeNameForm'),
  arcadeNameInput: document.getElementById('arcadeNameInput'),
  arcadeSavedRank: document.getElementById('arcadeSavedRank'),
  arcadeTableBody: document.getElementById('arcadeTableBody'),
  arcadePlayAgainBtn: document.getElementById('arcadePlayAgainBtn'),
  arcadeCloseBtn: document.getElementById('arcadeCloseBtn'),
  speedrunBar: document.getElementById('speedrunBar'),
  speedrunProgressText: document.getElementById('speedrunProgressText'),
  speedrunHearts: document.getElementById('speedrunHearts'),
  speedrunClockText: document.getElementById('speedrunClockText'),
  speedrunStopBtn: document.getElementById('speedrunStopBtn'),
  playDueBadge: document.getElementById('playDueBadge'),
  learnSidebarHeader: document.getElementById('learnSidebarHeader'),
  learnBackToDecksBtn: document.getElementById('learnBackToDecksBtn'),
  learnPanelTitle: document.getElementById('learnPanelTitle'),
  learnBackExploreBtn: document.getElementById('learnBackExploreBtn'),
  learnModeTabs: [...document.querySelectorAll('.learn-mode-tab')],
  campaignScopeBtns: [...document.querySelectorAll('[data-campaign-scope]')],
  quizDirectionBtns: [...document.querySelectorAll('[data-quiz-dir]')],
  startSpeedrunBtn: document.getElementById('startSpeedrunBtn'),
  launchMillionaireBtn: document.getElementById('launchMillionaireBtn'),
  refreshDueBtn: document.getElementById('refreshDueBtn'),
  campaignPanel: document.getElementById('campaignPanel'),
  campaignEpisodeTabs: document.getElementById('campaignEpisodeTabs'),
  campaignCountryClearBtn: document.getElementById('campaignCountryClearBtn'),
  openCustomScopeBtn: document.getElementById('openCustomScopeBtn'),
  openCallingCodesBtn: document.getElementById('openCallingCodesBtn'),
  customScopePanel: document.getElementById('customScopePanel'),
  callingCodesPanel: document.getElementById('callingCodesPanel'),
  callingCodesList: document.getElementById('callingCodesList'),
  countryQuickDecks: document.getElementById('countryQuickDecks'),
  millionairePanel: document.getElementById('millionairePanel'),
  millNewRunBtn: document.getElementById('millNewRunBtn'),
  millHighscoresBtn: document.getElementById('millHighscoresBtn'),
  millLifeFiftyBtn: document.getElementById('millLifeFiftyBtn'),
  millLifeAudienceBtn: document.getElementById('millLifeAudienceBtn'),
  millLifeHintBtn: document.getElementById('millLifeHintBtn'),
  millMobFiftyBtn: document.getElementById('millMobFiftyBtn'),
  millMobAudienceBtn: document.getElementById('millMobAudienceBtn'),
  millMobHintBtn: document.getElementById('millMobHintBtn'),
  millLadderTitle: document.getElementById('millLadderTitle'),
  millLadderList: document.getElementById('millLadderList'),
  campaignCountrySelect: document.getElementById('campaignCountrySelect'),
  campaignSearchInput: document.getElementById('campaignSearchInput'),
  campaignEpisodeSummary: document.getElementById('campaignEpisodeSummary'),
  campaignLevelList: document.getElementById('campaignLevelList'),
  quizCountrySelect: document.getElementById('quizCountrySelect'),
  quizLevelToggle: document.getElementById('quizLevelToggle'),
  quizGroupCheckboxes: document.getElementById('quizGroupCheckboxes'),
  quizSelectAllBtn: document.getElementById('quizSelectAllBtn'),
  quizSelectNoneBtn: document.getElementById('quizSelectNoneBtn'),
  topbarCreditsBtn: document.getElementById('topbarCreditsBtn'),
  creditsModal: document.getElementById('creditsModal'),
  creditsModalCloseBtn: document.getElementById('creditsModalCloseBtn'),
  creditsPaneMain: document.getElementById('creditsPaneMain'),
  creditsPaneHood: document.getElementById('creditsPaneHood'),
  creditsTabBtns: document.querySelectorAll('[data-credits-tab]'),
  arcadePollPrompt: document.getElementById('arcadePollPrompt'),
  arcadeOpenPollBtn: document.getElementById('arcadeOpenPollBtn'),
  pollModal: document.getElementById('pollModal'),
  pollModalCloseBtn: document.getElementById('pollModalCloseBtn'),
  pollCardA: document.getElementById('pollCardA'),
  pollCardB: document.getElementById('pollCardB'),
  pollFlagA: document.getElementById('pollFlagA'),
  pollNameA: document.getElementById('pollNameA'),
  pollCodeA: document.getElementById('pollCodeA'),
  pollFlagB: document.getElementById('pollFlagB'),
  pollNameB: document.getElementById('pollNameB'),
  pollCodeB: document.getElementById('pollCodeB'),
  pollTieBtn: document.getElementById('pollTieBtn'),
  pollSkipBtn: document.getElementById('pollSkipBtn'),
  pollStandingsToggleBtn: document.getElementById('pollStandingsToggleBtn'),
  pollStatusText: document.getElementById('pollStatusText'),
  pollStandingsBox: document.getElementById('pollStandingsBox'),
};

const sharedMap = createSharedMapController({
  state,
  els,
  maplibregl,
  deps: {
    isMillionaireActive: (...args) => isMillionaireActive(...args),
    renderPatternOverlayFrame: (...args) => renderPatternOverlayFrame(...args),
    onStyleLoad: () => {
      if (state.tab === 'explore') {
        updateStudySource();
        syncStudyMarkers();
      } else if (state.tab === 'learn' || isMillionaireActive()) {
        updateQuizSource();
      }
    },
    onFitBoundsClick: () => {
      if (state.tab === 'explore') {
        if (state.quiz) renderStudyMap(true, true);
        else openExploreWorld({ updateUrl: false, animate: true });
      } else if (isMillionaireActive()) {
        renderMillionaireMap(true);
      } else {
        renderQuizMap(true);
      }
    },
    onZoomEnd: () => {
      if (state.tab === 'explore') updateWorldCountryBadgeVisibility();
      else if (state.tab === 'learn') cullFlagCodeLabels();
    },
    onAtlasRegionHover: (...args) => handleAtlasRegionHover(...args),
    onAtlasRegionLeave: (...args) => handleAtlasRegionLeave(...args),
    onAtlasRegionClick: (...args) => handleAtlasRegionClick(...args),
    onAtlasWorldHover: (...args) => handleAtlasWorldHover(...args),
    onAtlasWorldLeave: (...args) => handleAtlasWorldLeave(...args),
    onAtlasWorldClick: (...args) => handleAtlasWorldClick(...args),
    onQuizRegionHover: (...args) => handleQuizRegionHover(...args),
    onQuizRegionLeave: (...args) => handleQuizRegionLeave(...args),
    onQuizRegionClick: (...args) => handleQuizRegionClick(...args),
  },
});

const progressModalsUi = createProgressModalsUI({
  state,
  els,
  deps: {
    setTab,
    applyLivePollOrder,
    renderCampaignUI: (...args) => renderCampaignUI(...args),
    renderArcadeTable: (...args) => renderArcadeTable(...args),
    renderSidebar: (...args) => renderSidebar(...args),
    startDeck: (...args) => startDeck(...args),
    startEpisodeSpeedrun: (...args) => startEpisodeSpeedrun(...args),
    loadCountry: (...args) => loadCountry(...args),
  },
});
const {
  openPollModal,
  closePollModal,
  setCreditsTab,
  openCreditsModal,
  closeCreditsModal,
  openFeedbackFor,
  renderProgressView,
} = progressModalsUi;

const millionaireUi = createMillionaireUI({
  state,
  els,
  maplibregl,
  deps: {
    ensurePlaceIndexLoaded,
    openFeedbackFor,
    stopQuizTimer: (...args) => stopQuizTimer(...args),
    stopSpeedrun: (...args) => stopSpeedrun(...args),
    shuffle: (...args) => shuffle(...args),
    renderCampaignUI: (...args) => renderCampaignUI(...args),
    ensureSharedMap: sharedMap.ensureMap,
  },
});
const {
  isMillionaireActive,
  stopMillionaireTimers,
  updateMillionaireClock,
  canAdvanceMillionaireRung,
  renderMillionaireHUD,
  updateMillionaireSource,
  syncMillionaireMarkers,
  renderMillionaireMap,
  loadMillionaireRung,
  renderArcadeTable,
  openMillionaireArcade,
  loadGlobalPlayStats,
  handleMillionaireAnswer,
  useLifelineFifty,
  useLifelineHint,
  useLifelineAudience,
  handleMillionaireCashOut,
  startMillionaireRun,
} = millionaireUi;

const patternOverlay = createPatternOverlay({
  state,
  els,
  deps: {
    renderExploreChrome: (...args) => renderExploreChrome(...args),
    renderSidebar: (...args) => renderSidebar(...args),
    syncQuizControlsUi: (...args) => syncQuizControlsUi(...args),
    isMillionaireActive,
  },
});
const {
  getCurrentPatternInfo,
  renderPatternBtnInner,
  updateOrderPathControl,
  ensurePatternFlashLayers,
  updatePatternDrumCrossfade,
  ensureStudyPatternOverlay,
  stopPatternAnimation,
  renderPatternOverlayFrame,
  updateStudyPathOverlay,
  togglePatternAnimation,
} = patternOverlay;

const trainUi = createTrainUI({
  state,
  els,
  maplibregl,
  deps: {
    ensureDecksLoaded,
    renderExploreChrome: (...args) => renderExploreChrome(...args),
    renderSidebar: (...args) => renderSidebar(...args),
    setTab,
    loadCountry: (...args) => loadCountry(...args),
    renderProgressView,
    isMillionaireActive,
    stopMillionaireTimers,
    ensureSharedMap: sharedMap.ensureMap,
    updateMillionaireSource,
    syncMillionaireMarkers,
    renderMillionaireMap,
    getCurrentPatternInfo,
    renderPatternBtnInner,
    ensurePatternFlashLayers,
    updatePatternDrumCrossfade,
    stopPatternAnimation,
    renderPatternOverlayFrame,
    updateStudyPathOverlay,
    togglePatternAnimation,
  },
});
const {
  toggleQuizHardMode,
  stopQuizTimer,
  startQuizTimer,
  clearSpeedrunAdvanceTimer,
  stopSpeedrun,
  renderSpeedrunBar,
  startEpisodeSpeedrun,
  shuffle,
  fetchDeckRatings,
  findMatchingDeckForExplore,
  renderCampaignUI,
  startDeck,
  syncQuizControlsUi,
  setupQuiz,
  startQuizForPrefixes,
  renderQuizHUD,
  switchLearnMode,
  updateQuizSource,
  fitQuizMapViewport,
  cullFlagCodeLabels,
  handleQuizRegionHover,
  handleQuizRegionLeave,
  handleQuizRegionClick,
  renderQuizMap,
  handleChoiceClick,
} = trainUi;

const atlasUi = createAtlasUI({
  state,
  els,
  maplibregl,
  deps: {
    ensureWorldCountriesLoaded,
    ensureDecksLoaded,
    ensurePlaceIndexLoaded,
    ensureSharedMap: sharedMap.ensureMap,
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
  },
});
const {
  applyGroupingAndRender,
  openExploreWorld,
  loadCountry,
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
} = atlasUi;

function applyLivePollOrder(pollData) {
  const list = pollData?.countries;
  if (!Array.isArray(list) || !list.length) return;
  const nextRank = new Map(DEFAULT_RANK_BY_SLUG);
  list.forEach((c, idx) => {
    if (c?.slug) nextRank.set(c.slug, idx + 1);
  });
  state.liveCountryRank = nextRank;
  if (state.tab === 'explore' && !state.countryEntry) {
    renderSidebar();
    updateWorldCountryBadgeVisibility();
  } else if (state.tab === 'learn' && state.learnPanelMode === 'campaign') {
    renderCampaignUI();
  }
}

function populateCountrySelect(selectEl, { includeAllOption = false } = {}) {
  if (!selectEl) return;
  const allOpt = includeAllOption ? '<option value="">All countries</option>' : '';
  selectEl.innerHTML =
    allOpt +
    state.countries
      .map((c) => {
        const label = `${c.flag || ''} ${c.shortName || c.country}${c.callingCode ? ` (${c.callingCode})` : ''} · ${c.featureCount}`;
        return `<option value="${c.slug}">${label}</option>`;
      })
      .join('');
}

function getLevelOptions() {
  if (!state.quiz || state.quiz.noZoneView || state.countryEntry?.noZoneView) {
    return [];
  }
  const lens = state.quiz.availablePrefixLens || [state.prefixLen];
  const opts = [];
  let sampleDetailCode = state.quiz.features[0]?.code || '';
  const sharedLen = getSharedLeadingPrefix(state.quiz.features).length;

  for (const len of lens) {
    const preview = buildGroups(state.quiz.features, len);
    const sampleMulti = preview.find((g) => g.features.length > 1);
    if (sampleMulti) {
      sampleDetailCode = sampleMulti.features[0].code;
      const isCustom = typeof len !== 'number';
      const effectiveLen = isCustom ? null : Math.max(1, len - sharedLen);
      opts.push({
        level: 'zones',
        prefixLen: len,
        label: isCustom ? `Regions (${preview.length})` : `${effectiveLen}-Digit (${sampleMulti.label})`,
      });
    }
  }

  if (opts.length > 0) {
    const typicalLen = getTypicalCodeLen(state.quiz.features);
    const effectiveDetailLen = Math.max(1, typicalLen - sharedLen);
    opts.push({
      level: 'detailed',
      prefixLen: null,
      label: `${effectiveDetailLen}-Digit (${sampleDetailCode})`,
    });
  }
  return opts;
}

function renderQuizLevelToggle() {
  if (!els.quizLevelToggle) return;
  const opts = getLevelOptions();
  if (opts.length <= 1) {
    els.quizLevelToggle.classList.add('hidden');
    els.quizLevelToggle.innerHTML = '';
    return;
  }
  els.quizLevelToggle.classList.remove('hidden');
  els.quizLevelToggle.innerHTML = opts
    .map((opt, idx) => {
      const isActive =
        opt.level === 'detailed'
          ? state.level === 'detailed'
          : state.level === 'zones' && state.prefixLen === opt.prefixLen;
      return `<button type="button" class="level-btn ${isActive ? 'active' : ''}" data-opt-idx="${idx}">${opt.label}</button>`;
    })
    .join('');

  els.quizLevelToggle.querySelectorAll('.level-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const opt = opts[Number(btn.dataset.optIdx)];
      if (opt) selectLevelOption(opt.level, opt.prefixLen);
    });
  });
}

function selectLevelOption(level, prefixLen = null, { updateUrl = true } = {}) {
  if (!state.quiz) return;
  state.usHackFilter = null;
  state.scopePrefix = null;
  if (level === 'zones' && prefixLen !== null) {
    state.prefixLen = prefixLen;
    state.groups = buildGroups(state.quiz.features, state.prefixLen);
  } else if (level === 'detailed') {
    state.groups = buildGroups(state.quiz.features, state.prefixLen);
  }
  if (level === 'zones' && !state.groups.some((g) => g.features.length > 1)) return;

  state.level = level;
  if (level === 'zones') {
    state.activePrefix = 'all';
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
  renderStudyMap(true);
  renderSidebar();
  const prefixes = state.groups.map((g) => g.prefix);
  setupQuiz(prefixes, findMatchingDeckForExplore(prefixes));
}

/* View Popover */
function setViewPopoverOpen(open) {
  if (!els.viewPopover || !els.viewPopoverBtn) return;
  els.viewPopover.classList.toggle('hidden', !open);
  els.viewPopoverBtn.setAttribute('aria-expanded', String(open));
}

/* Tab Switching */
async function setTab(tab, { updateUrl = true } = {}) {
  const targetTab = tab === 'improve' ? 'progress' : tab;
  if (targetTab === 'learn' || targetTab === 'progress') {
    await ensureDecksLoaded().catch(() => []);
  }
  if (targetTab === 'explore' && !state.countryEntry) {
    await ensureWorldCountriesLoaded().catch(() => []);
  }
  if (targetTab === 'learn' && (!state.countryEntry || !state.quizState) && state.decks.length) {
    const hasScopedCountry = Boolean(state.countryEntry && state.countryEntry.slug !== 'world');
    const topCoreDeck = state.decks
      .filter((d) => d.evTierBadge === 'core' && d.selector?.type !== 'world-calling-codes')
      .sort(
        (a, b) =>
          (a.episode === 6 ? 1.5 : a.episode) - (b.episode === 6 ? 1.5 : b.episode) ||
          (state.liveCountryRank?.get(a.slug) ?? 999) - (state.liveCountryRank?.get(b.slug) ?? 999) ||
          (b.deckEvScore || 0) - (a.deckEvScore || 0) ||
          a.levelNum - b.levelNum
      )[0];
    const preferredDeck =
      (state.countryEntry &&
        (state.decks.find((d) => d.id === `${state.countryEntry.slug}:blitz`) ||
          state.decks.find((d) => d.id === `${state.countryEntry.slug}:d1`))) ||
      topCoreDeck ||
      state.decks.find((d) => d.selector?.type !== 'world-calling-codes') ||
      state.decks[0];
    await startDeck(preferredDeck.id, {
      updateUrl,
      panelMode: 'campaign',
      scopeCountry: hasScopedCountry,
    });
    return;
  }
  if (targetTab === 'learn' && state.tab === 'explore' && state.countryEntry && state.countryEntry.slug !== 'world') {
    state.learnPanelMode = 'campaign';
    state.campaignCountrySlug = state.countryEntry.slug;
    state.campaignCountryCategory = 'all';
    state.campaignViewMode = 'default';
    state.campaignSearch = '';
    if (els.campaignSearchInput) els.campaignSearchInput.value = '';
  }
  if (targetTab === 'learn' && !state.countryEntry && state.countries.length) {
    await loadCountry(state.countries[0].slug, { targetTab: 'learn', updateUrl });
    return;
  }

  if (targetTab === 'explore' && state.countryEntry?.slug === 'world') {
    await openExploreWorld({ updateUrl, animate: false });
    return;
  }
  const prevTab = state.tab;
  state.tab = targetTab;
  if (targetTab === 'learn' && state.learnPanelMode === 'millionaire') {
    state.learnPanelMode = 'campaign';
  }

  els.navTabs.forEach((btn) => {
    const active = btn.dataset.tab === targetTab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  const isMillTab = targetTab === 'millionaire' || targetTab === 'geo-millionaire';
  const showLearnShell = targetTab === 'learn' || isMillTab;
  els.exploreView.classList.toggle('hidden', targetTab !== 'explore');
  els.learnView.classList.toggle('hidden', !showLearnShell);
  els.progressView.classList.toggle('hidden', targetTab !== 'progress');
  document.body.classList.toggle('millionaire-active', isMillTab);

  setViewPopoverOpen(false);
  closeSearchResults();

  if (targetTab === 'progress' || (targetTab === 'explore' && state.quizPeeking)) {
    stopPatternAnimation();
    updatePatternDrumCrossfade(null);
  }

  if (targetTab === 'explore' && state.showOrderPath && state.quiz) {
    updateStudyPathOverlay(false);
  } else if (targetTab === 'learn' && state.quizPeeking && state.showOrderPath && state.quiz) {
    updateStudyPathOverlay(false);
  } else if (targetTab !== 'explore') {
    stopPatternAnimation();
    updatePatternDrumCrossfade(null);
    if (state.patternSvg) state.patternSvg.innerHTML = '';
    if (state.patternHudEl) state.patternHudEl.classList.add('hidden');
  }

  if (targetTab !== 'learn') {
    stopQuizTimer();
    clearSpeedrunAdvanceTimer();
  }
  if (!isMillTab) {
    stopMillionaireTimers();
  }

  if (updateUrl) {
    setRoute({
      tab: targetTab,
      slug: state.countryEntry?.slug || null,
      deckId: targetTab === 'learn' ? state.activeDeckId || null : null,
      path: targetTab === 'explore' ? getExploreRoutePath() : [],
    });
  }

  if (targetTab === 'explore') {
    const wasInitialized = Boolean(state.map);
    sharedMap.attachTo('explore');
    renderExploreChrome();
    renderSidebar();
    sharedMap.syncStyleIfNeeded();
    renderStudyMap(false);
    requestAnimationFrame(() => {
      if (!state.map) return;
      state.map.resize();
      if (state.quiz) {
        const isGroupFocused = state.activePrefix !== 'all';
        const activeGrp = isGroupFocused ? state.groups.find((g) => g.prefix === state.activePrefix) : null;
        const targetFeats = isGroupFocused && activeGrp ? activeGrp.features : getScopedFeatures();
        state.map.fitBounds(featuresToLngLatBounds(targetFeats), {
          padding: getStudyFitPadding(isGroupFocused || Boolean(state.scopePrefix)),
          maxZoom: 8.5,
          duration: 0,
        });
      } else {
        if (!wasInitialized || prevTab !== 'explore') {
          state.map.jumpTo(getWorldCamera());
        }
        syncWorldCountryMarkers();
      }
    });
  }

  if (isMillTab) {
    const desiredMode = targetTab === 'geo-millionaire' ? 'geography' : 'areacodes';
    stopSpeedrun({ rerender: false });
    state.quizPeeking = false;
    state.showOrderPath = false;
    sharedMap.attachTo('learn');
    renderExploreChrome();
    renderCampaignUI();
    if (isMobileViewport()) {
      state.learnSheet?.setSnap('peek');
    }
    if (!state.millionaire || state.millionaire.ended || state.millionaire.mode !== desiredMode) {
      await startMillionaireRun(desiredMode);
    } else {
      sharedMap.syncStyleIfNeeded();
      renderMillionaireHUD();
      renderMillionaireMap(true);
      if (!state.millTimerId && !state.millionaire.ended && state.millionaire.status === 'PLAYING') {
        state.millTimerId = setInterval(updateMillionaireClock, 100);
      }
    }
    return;
  }

  if (targetTab === 'learn') {
    sharedMap.attachTo('learn');
    renderExploreChrome();
    renderCampaignUI();
    if (!state.quizPeeking && state.quizState?.queue.length && state.quizState.finishedMs === null) {
      startQuizTimer();
    }
    if (state.quiz && state.quizState) {
      sharedMap.syncStyleIfNeeded();
      renderQuizMap(false);
      requestAnimationFrame(() => {
        if (!state.map) return;
        state.map.resize();
        const scopeFeats = state.quizState.poolFeatures.length
          ? state.quizState.poolFeatures
          : state.quiz.features;
        fitQuizMapViewport(scopeFeats, 0);
      });
    }
  }

  if (targetTab === 'progress') {
    renderExploreChrome();
    renderProgressView();
  }
}

function syncThemeUi() {
  document.documentElement.setAttribute('data-theme', state.theme);
  if (els.themeToggleBtn) {
    els.themeToggleBtn.textContent = state.theme === 'light' ? '◑ Charcoal' : '◐ Paper';
  }
  if (els.popoverThemeBtn) {
    els.popoverThemeBtn.textContent = state.theme === 'light' ? '◑ Charcoal Theme' : '◐ Paper Theme';
  }
}

function reloadMapStyles() {
  sharedMap.reloadStyle(() => {
    if (state.tab === 'explore') updateStudySource();
    else updateQuizSource();
  });
}

function bindGlobalEvents() {
  atlasUi.bindEvents();

  els.navTabs.forEach((btn) => {
    btn.addEventListener('click', () => setTab(btn.dataset.tab, { updateUrl: true }));
  });

  progressModalsUi.bindEvents();

  const handleThemeToggle = () => {
    state.theme = state.theme === 'light' ? 'dark' : 'light';
    syncThemeUi();
    reloadMapStyles();
  };
  els.themeToggleBtn?.addEventListener('click', handleThemeToggle);
  els.popoverThemeBtn?.addEventListener('click', handleThemeToggle);


  /* View Popover */
  els.viewPopoverBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isClosed = els.viewPopover?.classList.contains('hidden');
    setViewPopoverOpen(Boolean(isClosed));
  });
  els.viewPopoverCloseBtn?.addEventListener('click', () => setViewPopoverOpen(false));

  document.addEventListener('click', (e) => {
    if (
      els.viewPopover &&
      !els.viewPopover.classList.contains('hidden') &&
      !els.viewPopover.contains(e.target) &&
      !els.viewPopoverBtn?.contains(e.target)
    ) {
      setViewPopoverOpen(false);
    }
    if (
      els.globalSearchResults &&
      !els.globalSearchResults.classList.contains('hidden') &&
      !e.target.closest('.search-box-wrap')
    ) {
      closeSearchResults();
    }
  });

  /* View Settings */
  els.basemapSelect?.addEventListener('change', (e) => {
    state.basemap = e.target.value;
    reloadMapStyles();
  });

  els.opacitySlider?.addEventListener('input', (e) => {
    const pct = Number(e.target.value);
    state.fillOpacity = pct / 100;
    els.opacityValue.textContent = `${pct}%`;
    if (state.tab === 'explore') updateStudySource();
    else if (state.tab === 'learn' || isMillionaireActive()) updateQuizSource();
  });

  els.mapTextScaleSelect?.addEventListener('change', (e) => {
    state.mapTextScale = Number(e.target.value);
    if (state.map && state.mapStyleReady) {
      applyMapTextScale(state.map, state.mapOrigTextSizes, state.mapTextScale);
    }
  });

  const applyUiTextScale = (scale) => {
    const valid = scale === 'large' || scale === 'xlarge' ? scale : 'normal';
    state.uiTextScale = valid;
    if (valid === 'normal') {
      document.documentElement.removeAttribute('data-ui-scale');
    } else {
      document.documentElement.setAttribute('data-ui-scale', valid);
    }
    if (els.uiTextScaleSelect) els.uiTextScaleSelect.value = valid;
    try {
      localStorage.setItem('lpc_ui_scale', valid);
    } catch {
      // ignore
    }
  };
  try {
    const savedScale = localStorage.getItem('lpc_ui_scale');
    if (savedScale) applyUiTextScale(savedScale);
  } catch {
    // ignore
  }
  els.uiTextScaleSelect?.addEventListener('change', (e) => {
    applyUiTextScale(e.target.value);
  });

  trainUi.bindEvents();

  // Desktop drag-resizable right sidebar (persisted in localStorage, double-click resets)
  const SIDEBAR_WIDTH_KEY = 'lpc_sidebar_width';
  const clampSidebarWidth = (px) => {
    const maxW = Math.max(420, Math.min(780, Math.round(window.innerWidth * 0.56)));
    return Math.max(320, Math.min(maxW, Math.round(px)));
  };
  const applySidebarWidth = (px, { persist = false } = {}) => {
    if (px === null) {
      document.documentElement.style.removeProperty('--sheet-width');
      if (persist) {
        try {
          localStorage.removeItem(SIDEBAR_WIDTH_KEY);
        } catch {
          // ignore
        }
      }
    } else {
      const clamped = clampSidebarWidth(px);
      document.documentElement.style.setProperty('--sheet-width', `${clamped}px`);
      if (persist) {
        try {
          localStorage.setItem(SIDEBAR_WIDTH_KEY, String(clamped));
        } catch {
          // ignore
        }
      }
    }
    state.map?.resize();
  };
  try {
    const savedW = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    if (Number.isFinite(savedW) && savedW >= 320) {
      applySidebarWidth(savedW, { persist: false });
    }
  } catch {
    // ignore
  }
  document.querySelectorAll('[data-sidebar-resizer]').forEach((handle) => {
    handle.addEventListener('dblclick', () => {
      applySidebarWidth(null, { persist: true });
    });
    handle.addEventListener('pointerdown', (e) => {
      if (isMobileViewport() || e.button !== 0) return;
      e.preventDefault();
      handle.setPointerCapture?.(e.pointerId);
      document.body.classList.add('is-resizing-sidebar');
      let rafId = 0;
      let lastWidth = null;
      const onMove = (ev) => {
        const nextW = clampSidebarWidth(window.innerWidth - ev.clientX);
        if (nextW === lastWidth) return;
        lastWidth = nextW;
        document.documentElement.style.setProperty('--sheet-width', `${nextW}px`);
        if (!rafId) {
          rafId = requestAnimationFrame(() => {
            rafId = 0;
            state.map?.resize();
          });
        }
      };
      const onUp = () => {
        document.body.classList.remove('is-resizing-sidebar');
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (lastWidth !== null) {
          applySidebarWidth(lastWidth, { persist: true });
        }
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    });
  });

  patternOverlay.bindEvents();


  /* Learn / Quiz Controls */

  millionaireUi.bindEvents();


  /* Global Keyboard Shortcuts */
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (els.pollModal && !els.pollModal.classList.contains('hidden')) {
        closePollModal();
        return;
      }
      if (els.millArcadeOverlay && !els.millArcadeOverlay.classList.contains('hidden')) {
        els.millArcadeOverlay.classList.add('hidden');
        return;
      }
      if (els.creditsModal && !els.creditsModal.classList.contains('hidden')) {
        closeCreditsModal();
        return;
      }
      if (els.viewPopover && !els.viewPopover.classList.contains('hidden')) {
        setViewPopoverOpen(false);
        return;
      }
      if (els.globalSearchResults && !els.globalSearchResults.classList.contains('hidden')) {
        closeSearchResults();
        return;
      }
      if (state.tab === 'explore' && state.countryEntry) {
        stepBackExplore({ updateUrl: true });
      }
      return;
    }

    if (
      e.target.tagName === 'INPUT' ||
      e.target.tagName === 'SELECT' ||
      e.target.tagName === 'TEXTAREA'
    ) {
      return;
    }

    if (e.key === 'Backspace' && state.tab === 'explore' && state.countryEntry) {
      e.preventDefault();
      stepBackExplore({ updateUrl: true });
      return;
    }

    if (e.key === '/') {
      e.preventDefault();
      els.globalSearchInput?.focus();
      return;
    }

    const k = e.key.toLowerCase();
    if (
      k === 'p' &&
      ((state.tab === 'explore' && state.quiz && !els.patternQuickBtn?.classList.contains('hidden')) ||
        (state.tab === 'learn' && state.quizPeeking && !els.quizPatternBtn?.classList.contains('hidden')))
    ) {
      togglePatternAnimation();
    } else if (k === 'z' && state.tab !== 'progress' && state.quiz) {
      const opts = getLevelOptions();
      if (opts.length > 1) {
        const curIdx = opts.findIndex((o) =>
          o.level === 'detailed'
            ? state.level === 'detailed'
            : state.level === 'zones' && state.prefixLen === o.prefixLen
        );
        const next = opts[(curIdx + 1) % opts.length];
        selectLevelOption(next.level, next.prefixLen);
      }
    } else if (k === 'h' && state.tab === 'explore' && state.quiz) {
      els.hideLabelsToggle.checked = !els.hideLabelsToggle.checked;
      state.hideLabels = els.hideLabelsToggle.checked;
      syncStudyMarkers();
    } else if (k === 'h' && state.tab === 'learn' && !isMillionaireActive() && !state.quizPeeking) {
      toggleQuizHardMode();
    } else if (k === '0' && state.tab === 'explore' && state.quiz) {
      setActivePrefix('all', true);
    } else if (/^[1-9]$/.test(k) && state.tab === 'explore' && state.quiz) {
      const idx = Number(k) - 1;
      if (state.groups[idx]) setActivePrefix(state.groups[idx].prefix, true);
    } else if (isMillionaireActive() && state.millionaire) {
      const m = state.millionaire;
      if ((e.key === 'Enter' || e.key === ' ') && m.phase === 'reveal' && !m.ended) {
        e.preventDefault();
        if (canAdvanceMillionaireRung(m)) {
          loadMillionaireRung(m.rungIndex + 1);
        }
        return;
      }
      if (k === '5' && m.phase === 'question' && !m.ended) {
        useLifelineFifty();
        return;
      }
      const idxMap = { '1': 0, a: 0, '2': 1, b: 1, '3': 2, c: 2, '4': 3, d: 3 };
      if (Object.hasOwn(idxMap, k) && m.phase === 'question' && !m.ended && m.currentQuestion) {
        const ch = m.currentQuestion.choices[idxMap[k]];
        if (ch && !m.eliminatedIds.has(ch.id)) {
          handleMillionaireAnswer(ch.id);
        }
      }
    } else if (/^[1-6]$/.test(k) && state.tab === 'learn' && state.quizState) {
      const current = state.quizState.queue[state.quizState.index];
      if (current?.direction === 'map-to-code' && !state.quizPeeking) {
        const chosen = current.choices[Number(k) - 1];
        if (chosen) handleChoiceClick(chosen.id);
      }
    }
  });
}

async function applyRoute(route, { initial = false } = {}) {
  if (route.tab === 'about' || route.tab === 'hood') {
    if (initial) {
      await openExploreWorld({ updateUrl: false, animate: false });
    }
    openCreditsModal({ tab: route.tab === 'hood' ? 'hood' : 'credits', updateUrl: false });
    return;
  }
  if (els.creditsModal && !els.creditsModal.classList.contains('hidden')) {
    closeCreditsModal({ updateUrl: false });
  }

  if (route.tab === 'progress' || route.tab === 'improve') {
    await setTab('progress', { updateUrl: false });
    return;
  }

  if (route.tab === 'millionaire' || route.tab === 'geo-millionaire') {
    await setTab(route.tab, { updateUrl: false });
    return;
  }

  if (route.tab === 'learn') {
    await ensureDecksLoaded().catch(() => []);
    if (route.deckId && state.decks.length) {
      const exactDeck = state.decks.find((d) => d.id === route.deckId);
      if (exactDeck) {
        const isWorldCc = exactDeck.selector.type === 'world-calling-codes';
        const panelMode = isWorldCc ? 'calling' : 'campaign';
        const scopeCountry = !isWorldCc && state.countries.some((c) => c.slug === exactDeck.slug);
        await startDeck(exactDeck.id, { updateUrl: false, panelMode, scopeCountry });
        return;
      }
    }
    if (!route.slug && !state.countryEntry && state.decks.length) {
      const firstCore =
        state.decks
          .filter((d) => d.evTierBadge === 'core' && d.selector?.type !== 'world-calling-codes')
          .sort(
            (a, b) =>
              (a.episode === 6 ? 1.5 : a.episode) - (b.episode === 6 ? 1.5 : b.episode) ||
              (state.liveCountryRank?.get(a.slug) ?? 999) - (state.liveCountryRank?.get(b.slug) ?? 999) ||
              a.levelNum - b.levelNum
          )[0] ||
        state.decks.find((d) => d.selector?.type !== 'world-calling-codes') ||
        state.decks[0];
      await startDeck(firstCore.id, { updateUrl: false });
      return;
    }
    const hasCountrySlug = Boolean(route.slug && state.countries.some((c) => c.slug === route.slug));
    if (hasCountrySlug) {
      state.learnPanelMode = 'campaign';
      state.campaignCountrySlug = route.slug;
      state.campaignCountryCategory = 'all';
      state.campaignViewMode = 'default';
    }
    const slug = route.slug || state.countryEntry?.slug || state.countries[0]?.slug;
    if (slug && state.countryEntry?.slug !== slug) {
      const blitz = state.decks.find((d) => d.id === `${slug}:blitz`);
      const d1 = state.decks.find((d) => d.id === `${slug}:d1`);
      const targetDeck = blitz || d1;
      if (targetDeck) {
        await startDeck(targetDeck.id, {
          updateUrl: false,
          panelMode: 'campaign',
          scopeCountry: hasCountrySlug,
        });
      } else {
        await loadCountry(slug, {
          targetTab: 'learn',
          updateUrl: Boolean(route.fromLegacyQuery),
          replaceUrl: true,
          animateFit: !initial,
        });
      }
    } else {
      await setTab('learn', { updateUrl: false });
      if (hasCountrySlug) renderCampaignUI();
    }
    return;
  }

  // Explore tab
  if (!route.slug) {
    await openExploreWorld({ updateUrl: false, animate: !initial });
    return;
  }

  const targetPath = Array.isArray(route.path) ? route.path : [];
  if (state.countryEntry?.slug === route.slug && state.quiz) {
    if (state.tab !== 'explore') await setTab('explore', { updateUrl: false });
    if (JSON.stringify(getExploreRoutePath()) !== JSON.stringify(targetPath)) {
      const preset = getDefaultPreset(state.countryEntry);
      state.prefixLen = preset.prefixLen;
      state.level = preset.level;
      applyGroupingAndRender({
        initialPath: targetPath,
        fitZoom: true,
        animateFit: true,
      });
    }
    return;
  }

  await loadCountry(route.slug, {
    targetTab: 'explore',
    initialPath: targetPath,
    updateUrl: Boolean(route.fromLegacyQuery),
    replaceUrl: Boolean(route.fromLegacyQuery),
    animateFit: !initial,
  });
}

async function init() {
  syncThemeUi();

  state.sheet = createSheetController({
    sheetEl: els.inspectorSheet,
    handleEl: els.sheetHandle,
    desktopToggleEl: els.desktopPanelToggle,
    onLayoutChange: () => {
      state.map?.resize();
    },
  });

  state.learnSheet = createSheetController({
    sheetEl: els.learnSheet,
    handleEl: els.learnSheetHandle,
    onLayoutChange: () => {
      state.map?.resize();
    },
  });

  const countriesRes = await fetch('data/countries.json');
  state.countries = await countriesRes.json();

  populateCountrySelect(els.quizCountrySelect);
  populateCountrySelect(els.campaignCountrySelect, { includeAllOption: true });
  bindGlobalEvents();

  const initialRoute = parseRoute();
  await applyRoute(initialRoute, { initial: true });

  // Warm decks metadata & live community poll ordering after first paint without blocking startup
  setTimeout(() => {
    ensureDecksLoaded().catch(() => {});
    fetchPollStandings().then(applyLivePollOrder).catch(() => {});
  }, 700);

  onRouteChange((nextRoute) => {
    applyRoute(nextRoute, { initial: false });
  });
}

init().catch((err) => {
  console.error(err);
  if (els.sidebarContent) {
    els.sidebarContent.innerHTML = `<p style="padding:16px;color:#f87171">Failed to initialize app: ${err.message}</p>`;
  }
});
