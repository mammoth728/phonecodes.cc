import { createDeckBrowserUI } from './deck-browser-ui.js';
import { createQuizSessionUI } from './quiz-session-ui.js';

export function createTrainUI({ state, els, maplibregl, deps }) {
  const {
    ensureDecksLoaded,
    renderExploreChrome,
    renderSidebar,
    setTab,
    loadCountry,
    renderProgressView,
    isMillionaireActive,
    stopMillionaireTimers,
    ensureSharedMap,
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
  } = deps;

  let quizSession;
  const deckBrowser = createDeckBrowserUI({
    state,
    els,
    deps: {
      ensureDecksLoaded,
      isMillionaireActive,
      loadCountry,
      renderExploreChrome,
      renderSidebar,
      setTab,
      stopMillionaireTimers,
      stopSpeedrun: (...args) => quizSession.stopSpeedrun(...args),
      setupQuiz: (...args) => quizSession.setupQuiz(...args),
      renderQuizHUD: (...args) => quizSession.renderQuizHUD(...args),
      renderQuizMap: (...args) => quizSession.renderQuizMap(...args),
      startQuizTimer: (...args) => quizSession.startQuizTimer(...args),
      startEpisodeSpeedrun: (...args) => quizSession.startEpisodeSpeedrun(...args),
    },
  });

  quizSession = createQuizSessionUI({
    state,
    els,
    maplibregl,
    deps: {
      loadCountry,
      renderProgressView,
      setTab,
      isMillionaireActive,
      stopMillionaireTimers,
      ensureSharedMap,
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
      startDeck: deckBrowser.startDeck,
      renderQuizLevelBanner: deckBrowser.renderQuizLevelBanner,
      renderCampaignUI: deckBrowser.renderCampaignUI,
      findMatchingDeckForExplore: deckBrowser.findMatchingDeckForExplore,
      renderStarsMarkup: deckBrowser.renderStarsMarkup,
      renderDeckRatingWidget: deckBrowser.renderDeckRatingWidget,
      bindDeckRatingEvents: deckBrowser.bindDeckRatingEvents,
      getNextCampaignDeck: deckBrowser.getNextCampaignDeck,
    },
  });

  return {
    syncQuizCursorTag: quizSession.syncQuizCursorTag,
    toggleQuizHardMode: quizSession.toggleQuizHardMode,
    stopQuizTimer: quizSession.stopQuizTimer,
    startQuizTimer: quizSession.startQuizTimer,
    clearSpeedrunAdvanceTimer: quizSession.clearSpeedrunAdvanceTimer,
    stopSpeedrun: quizSession.stopSpeedrun,
    renderSpeedrunBar: quizSession.renderSpeedrunBar,
    startEpisodeSpeedrun: quizSession.startEpisodeSpeedrun,
    shuffle: quizSession.shuffle,
    fetchDeckRatings: deckBrowser.fetchDeckRatings,
    findMatchingDeckForExplore: deckBrowser.findMatchingDeckForExplore,
    renderCampaignUI: deckBrowser.renderCampaignUI,
    startDeck: deckBrowser.startDeck,
    syncQuizControlsUi: quizSession.syncQuizControlsUi,
    setupQuiz: quizSession.setupQuiz,
    startQuizForPrefixes: quizSession.startQuizForPrefixes,
    renderQuizHUD: quizSession.renderQuizHUD,
    switchLearnMode: deckBrowser.switchLearnMode,
    updateQuizSource: quizSession.updateQuizSource,
    fitQuizMapViewport: quizSession.fitQuizMapViewport,
    cullFlagCodeLabels: quizSession.cullFlagCodeLabels,
    handleQuizRegionHover: quizSession.handleQuizRegionHover,
    handleQuizRegionLeave: quizSession.handleQuizRegionLeave,
    handleQuizRegionClick: quizSession.handleQuizRegionClick,
    renderQuizMap: quizSession.renderQuizMap,
    handleChoiceClick: quizSession.handleChoiceClick,
    bindEvents: () => {
      deckBrowser.bindEvents();
      quizSession.bindEvents();
    },
  };
}
