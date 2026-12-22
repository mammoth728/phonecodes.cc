import {
  buildGroups,
  findGroupForFeature,
  getFeatureColor,
  getSharedLeadingPrefix,
} from '../lib/map-core.js';
import {
  clearMarkerList,
  computeLabelFontSize,
  createLabelElement,
  ensureGeoOverlayLayers,
  ensureRegionLayers,
  featuresToLngLatBounds,
  setBasemapLabelsVisible,
  setRegionsHoverKeys,
} from './map-helpers.js';
import {
  applySpeedrunHit,
  applySpeedrunMiss,
  completeSpeedrunLevel,
  createSpeedrun,
  renderHeartsMarkup,
} from './speedrun.js';
import { computeNextSrs } from './srs.js';
import {
  createStateHelpers,
  escapeHtml,
  formatDurationMs,
  getOrCreateAnonId,
  getQuizFitPadding,
  getWorldCamera,
  getZoneLabelPositions,
  isMobileViewport,
  saveProgress,
} from './app-helpers.js';

export function createQuizSessionUI({ state, els, maplibregl, deps }) {
  const {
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
    startDeck,
    renderQuizLevelBanner,
    renderCampaignUI,
    findMatchingDeckForExplore,
    renderStarsMarkup,
    renderDeckRatingWidget,
    bindDeckRatingEvents,
    getNextCampaignDeck,
  } = deps;
  const {
    isMapStyleReady,
    getNumericPrefixLens,
    getScopedFeatures,
    getGroupName,
    formatItemWithPlace,
    formatItemShortPlace,
  } = createStateHelpers(state);

  let quizPointerInside = false;
  let quizPointerX = 0;
  let quizPointerY = 0;

  function syncQuizCursorTag() {
    const tag = els.quizCursorTag;
    if (!tag) return;
    const qs = state.quizState;
    const current = qs?.queue?.[qs.index] || null;
    const show =
      quizPointerInside &&
      state.tab === 'learn' &&
      !isMillionaireActive() &&
      !state.quizPeeking &&
      current &&
      current.direction !== 'map-to-code' &&
      !state.speedrun?.ended &&
      qs?.finishedMs === null;

    if (!show) {
      tag.classList.add('hidden');
      return;
    }

    tag.textContent = current.label;
    tag.classList.remove('hidden');

    const host = els.learnMapViewport;
    const maxW = host ? host.clientWidth - tag.offsetWidth - 8 : 9999;
    const maxH = host ? host.clientHeight - tag.offsetHeight - 8 : 9999;
    const x = Math.max(8, Math.min(maxW, quizPointerX + 16));
    const y = Math.max(8, Math.min(maxH, quizPointerY + 18));
    tag.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  }

  function toggleQuizHardMode() {
    state.quizHardMode = !state.quizHardMode;
    try {
      localStorage.setItem('lpc_quiz_hard', state.quizHardMode ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    state.quizHoverKey = null;
    syncQuizControlsUi();
    updateQuizSource();
  }

  /* Quiz / Play Mode + Timer */
  function stopQuizTimer() {
    if (state.quizTimerId !== null) {
      clearInterval(state.quizTimerId);
      state.quizTimerId = null;
    }
  }

  function updateQuizTimerDisplay() {
    const qs = state.quizState;
    if (els.quizTimerText) {
      if (!qs || qs.queue.length === 0) {
        els.quizTimerText.textContent = '0.0s';
      } else {
        const ms = qs.finishedMs !== null ? qs.finishedMs : performance.now() - qs.startedAt;
        els.quizTimerText.textContent = formatDurationMs(ms);
      }
    }
    if (els.speedrunClockText && state.speedrun?.active) {
      const run = state.speedrun;
      const sms = run.finishedMs !== null ? run.finishedMs : performance.now() - run.startedAt;
      els.speedrunClockText.textContent = formatDurationMs(sms);
    }
  }

  function startQuizTimer() {
    stopQuizTimer();
    const qs = state.quizState;
    const runActive = Boolean(state.speedrun?.active && !state.speedrun.ended);
    if ((!qs || qs.queue.length === 0 || qs.finishedMs !== null) && !runActive) {
      updateQuizTimerDisplay();
      return;
    }
    updateQuizTimerDisplay();
    state.quizTimerId = setInterval(updateQuizTimerDisplay, 100);
  }

  function clearSpeedrunAdvanceTimer() {
    if (state.speedrunAdvanceTimer !== null) {
      clearTimeout(state.speedrunAdvanceTimer);
      state.speedrunAdvanceTimer = null;
    }
  }

  function stopSpeedrun({ rerender = true } = {}) {
    clearSpeedrunAdvanceTimer();
    state.speedrun = null;
    renderSpeedrunBar();
    if (rerender && state.quizState) {
      renderQuizHUD();
    }
  }

  function renderSpeedrunBar() {
    const run = state.speedrun;
    const active = Boolean(run && run.active);
    if (els.speedrunBar) {
      els.speedrunBar.classList.toggle('hidden', !active);
    }
    if (els.quizPeekBtn) {
      els.quizPeekBtn.classList.toggle('hidden', active);
    }
    if (els.quizRestartBtn) {
      els.quizRestartBtn.classList.toggle('hidden', active);
    }
    if (!active) return;

    const lvNum = Math.min(run.queue.length, run.index + 1);
    if (els.speedrunProgressText) {
      els.speedrunProgressText.textContent = `Ep ${run.episodeId} · Lv ${lvNum}/${run.queue.length}`;
    }
    if (els.speedrunHearts) {
      els.speedrunHearts.textContent = renderHeartsMarkup(run.hearts, run.maxHearts);
    }
    updateQuizTimerDisplay();
  }

  function saveSpeedrunRecord(run) {
    if (!run || run.savedRecord) return false;
    run.savedRecord = true;
    if (!state.progress.speedruns) state.progress.speedruns = {};
    const key = `ep:${run.episodeId}`;
    const prev = state.progress.speedruns[key] || {
      bestCleared: 0,
      bestTimeMs: null,
      won: false,
      runs: 0,
    };
    const isNewPb =
      run.clearedCount > (prev.bestCleared || 0) ||
      (run.won && (!prev.bestTimeMs || run.finishedMs < prev.bestTimeMs));

    state.progress.speedruns[key] = {
      bestCleared: Math.max(prev.bestCleared || 0, run.clearedCount),
      bestTimeMs: run.won
        ? prev.bestTimeMs && prev.bestTimeMs < run.finishedMs
          ? prev.bestTimeMs
          : run.finishedMs
        : prev.bestTimeMs || null,
      won: Boolean(prev.won || run.won),
      runs: (prev.runs || 0) + 1,
    };
    saveProgress(state.progress);
    return isNewPb;
  }

  function renderSpeedrunSummary(run, isNewPb) {
    stopQuizTimer();
    updateQuizTimerDisplay();
    renderSpeedrunBar();

    const totalTime = formatDurationMs(run.finishedMs || performance.now() - run.startedAt);
    const overallAcc = run.totalAttempts
      ? Math.round((run.totalCorrect / run.totalAttempts) * 100)
      : 100;
    const heading = run.won
      ? `🏆 Episode ${run.episodeId} Speedrun Cleared!`
      : `💥 Out of Hearts — Cleared ${run.clearedCount} / ${run.queue.length}`;

    const splitsHtml = run.splits.length
      ? `<div class="speedrun-splits">
          ${run.splits
            .map(
              (s) => `
            <div class="speedrun-split-row">
              <span>Lv ${s.levelNum} ${s.flag} ${s.title}</span>
              <span>${s.acc}% · <strong>${formatDurationMs(s.ms)}</strong></span>
            </div>
          `
            )
            .join('')}
        </div>`
      : `<p class="muted small-text" style="margin:4px 0 8px;">No full levels cleared on this attempt.</p>`;

    els.quizTargetCode.className = 'quiz-target-code';
    els.quizTargetCode.textContent = run.won ? 'PB' : `${run.clearedCount}/${run.queue.length}`;
    els.quizTargetGroup.textContent = `${overallAcc}% · ${totalTime}`;
    els.quizChoiceRow?.classList.add('hidden');
    els.quizSummary.classList.remove('hidden');
    els.quizSummary.innerHTML = `
      <strong>${heading} ${isNewPb ? '<span class="due-pill">NEW PB!</span>' : ''}</strong>
      <div class="muted small-text" style="margin-top:2px;">Total Time: <strong>${totalTime}</strong> · Accuracy: <strong>${overallAcc}%</strong></div>
      ${splitsHtml}
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button id="speedrunAgainBtn" type="button" class="btn btn-speedrun btn-xs">⚡ Run Ep ${run.episodeId} Again</button>
        <button id="speedrunExitBtn" type="button" class="btn btn-xs">Exit Speedrun</button>
      </div>
    `;

    document.getElementById('speedrunAgainBtn')?.addEventListener('click', () => {
      startEpisodeSpeedrun(run.episodeId);
    });
    document.getElementById('speedrunExitBtn')?.addEventListener('click', () => {
      stopSpeedrun({ rerender: false });
      const firstEpDeck = state.decks.find((d) => d.episode === run.episodeId);
      if (firstEpDeck) startDeck(firstEpDeck.id, { updateUrl: true });
    });
  }

  async function startEpisodeSpeedrun(episodeId, { coreOnly = false } = {}) {
    const epDecks = coreOnly
      ? state.decks
          .filter((d) => d.evTierBadge === 'core' && (d.episode === 1 || d.episode === 6))
          .slice(0, 15)
      : state.decks
          .filter((d) => d.episode === episodeId)
          .sort((a, b) => a.levelNum - b.levelNum);
    if (!epDecks.length) return;

    clearSpeedrunAdvanceTimer();
    state.learnPanelMode = 'campaign';
    state.activeEpisode = episodeId;
    state.speedrun = createSpeedrun({ episodeId: coreOnly ? 'core' : episodeId, decks: epDecks });
    await startDeck(epDecks[0].id, { updateUrl: true, keepSpeedrun: true });
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }


  function buildChoicesForItem(item, poolItems) {
    const seenLabels = new Set([item.label]);
    const others = [];
    for (const x of shuffle(poolItems)) {
      if (x.id === item.id || seenLabels.has(x.label)) continue;
      seenLabels.add(x.label);
      others.push(x);
      if (others.length >= 5) break;
    }
    return [item, ...others].sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { numeric: true })
    );
  }

  function canShowQuizStudyPattern() {
    return getCurrentPatternInfo({ isQuizStudy: true }).eligible;
  }

  function syncQuizControlsUi() {
    const peeking = Boolean(state.quizPeeking);
    const inSpeedrun = Boolean(state.speedrun?.active);

    if (els.quizHardBtn) {
      els.quizHardBtn.classList.toggle('hidden', peeking);
      els.quizHardBtn.classList.toggle('is-hard', Boolean(state.quizHardMode));
      els.quizHardBtn.setAttribute('aria-pressed', state.quizHardMode ? 'true' : 'false');
      els.quizHardBtn.textContent = state.quizHardMode ? '● Hard' : 'Hard';
    }
    els.quizHintBtn?.classList.toggle('hidden', peeking);
    els.quizRestartBtn?.classList.toggle('hidden', peeking);

    if (els.quizPeekBtn) {
      els.quizPeekBtn.classList.toggle('hidden', inSpeedrun && !peeking);
      els.quizPeekBtn.textContent = peeking ? '▶ Back to Quiz' : '📖 Study';
      els.quizPeekBtn.classList.toggle('btn-primary', peeking);
      els.quizPeekBtn.classList.toggle('btn-secondary', !peeking);
    }

    if (els.quizPatternBtn) {
      const pInfo = peeking ? getCurrentPatternInfo({ isQuizStudy: true }) : { eligible: false };
      const showPat = peeking && pInfo.eligible;
      els.quizPatternBtn.classList.toggle('hidden', !showPat);
      if (showPat) {
        els.quizPatternBtn.innerHTML = renderPatternBtnInner(
          state.showOrderPath ? '⏸ Pause' : '▶ Pattern',
          pInfo
        );
        els.quizPatternBtn.title = pInfo.tooltip;
      }
      els.quizPatternBtn.classList.toggle('is-active', Boolean(showPat && state.showOrderPath));
    }
  }

  function setupQuiz(selectedPrefixes, activeDeck = null) {
    stopQuizTimer();
    if (!state.quiz) return;
    if (state.quizPeeking) {
      state.showOrderPath = false;
    }
    state.quizPeeking = false;
    stopPatternAnimation();
    updatePatternDrumCrossfade(null);
    state.patternFlashKey = '';
    state.map?.getSource('regions-pattern-flash')?.setData({
      type: 'FeatureCollection',
      features: [],
    });
    if (state.tab === 'learn') {
      if (state.patternSvg) state.patternSvg.innerHTML = '';
      if (state.patternHudEl) state.patternHudEl.classList.add('hidden');
    }
    syncQuizControlsUi();

    const resolvedDeck = activeDeck || null;
    state.activeDeckId = resolvedDeck ? resolvedDeck.id : null;

    const activeSet = new Set(selectedPrefixes);
    const featureKeySet =
      Array.isArray(resolvedDeck?.selector?.featureKeys) && resolvedDeck.selector.featureKeys.length
        ? new Set(resolvedDeck.selector.featureKeys)
        : null;
    const isZones = state.level === 'zones';
    const poolFeatures = state.quiz.features.filter((f) => {
      const grp = findGroupForFeature(f, state.groups);
      return grp && activeSet.has(grp.prefix) && (!featureKeySet || featureKeySet.has(f.key));
    });

    const poolItems = isZones
      ? state.groups
          .filter((g) => activeSet.has(g.prefix))
          .map((g) => ({ id: g.prefix, label: g.label, group: g }))
      : poolFeatures.map((f) => ({
          id: f.key,
          label: f.code,
          feature: f,
          group: findGroupForFeature(f, state.groups),
        }));

    const queue = shuffle([...poolItems]).map((item, idx) => {
      const direction =
        state.quizDirection === 'map-to-code'
          ? 'map-to-code'
          : state.quizDirection === 'mixed' && idx % 2 === 1
            ? 'map-to-code'
            : 'code-to-map';
      return {
        ...item,
        direction,
        choices: direction === 'map-to-code' ? buildChoicesForItem(item, poolItems) : [],
      };
    });

    state.quizFlashIds.clear();
    state.quizHoverKey = null;
    state.quizState = {
      deckId: resolvedDeck ? resolvedDeck.id : null,
      isZones,
      selectedPrefixes: activeSet,
      featureKeySet,
      poolFeatures,
      poolItems,
      queue,
      index: 0,
      solvedIds: new Set(),
      mistakeIds: new Set(),
      attempts: 0,
      correctClicks: 0,
      currentMisses: 0,
      streak: 0,
      revealedId: null,
      awardedXp: false,
      playTracked: false,
      startedAt: performance.now(),
      finishedMs: null,
    };

    renderQuizLevelBanner(resolvedDeck);

    els.quizFeedback.textContent = '';
    els.quizFeedback.className = 'quiz-feedback';
    renderSpeedrunBar();
    renderQuizCheckboxes();
    renderQuizHUD();
    renderCampaignUI();
    if (state.tab === 'learn') {
      if (queue.length > 0) startQuizTimer();
      renderQuizMap(true);
    }
  }

  function startQuizForPrefixes(prefixes) {
    if (state.learnPanelMode === 'millionaire') {
      stopMillionaireTimers();
    }
    state.learnPanelMode = 'custom';
    setupQuiz(prefixes, null);
    setTab('learn', { updateUrl: true });
  }

  function renderQuizCheckboxes() {
    const qs = state.quizState;
    if (!qs || !els.quizGroupCheckboxes) return;
    const numLens = getNumericPrefixLens();
    const sharedLen = getSharedLeadingPrefix(state.quiz?.features || []).length;
    const groupToggleHtml =
      state.level === 'detailed' && numLens.length >= 2
        ? `
          <div class="quiz-scope-group-toggle" role="group" aria-label="Group checkboxes by prefix length">
            <span class="muted small-text">Group by</span>
            <div class="quiz-scope-group-btns">
              ${numLens
                .map((len, idx) => {
                  const eff = Math.max(1, len - sharedLen);
                  const active = state.prefixLen === len ? 'active' : '';
                  return `<button type="button" class="level-btn ${active}" data-scope-len="${len}">${idx === 0 ? `${eff}-Digit` : `${eff}-Digit`}</button>`;
                })
                .join('')}
            </div>
          </div>
        `
        : '';

    els.quizGroupCheckboxes.innerHTML =
      groupToggleHtml +
      state.groups
        .map((g) => {
          const checked = qs.selectedPrefixes.has(g.prefix) ? 'checked' : '';
          return `
            <label class="quiz-group-row">
              <span class="quiz-group-row-left">
                <input type="checkbox" value="${g.prefix}" ${checked} />
                <span class="pill-dot" style="background:${g.color}"></span>
                <span>${g.label}</span>
              </span>
              <span class="muted small-text">${g.features.length}</span>
            </label>
          `;
        })
        .join('');

    els.quizGroupCheckboxes.querySelectorAll('[data-scope-len]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetLen = Number(btn.dataset.scopeLen);
        if (!Number.isFinite(targetLen) || targetLen === state.prefixLen) return;
        const oldKeys = new Set(qs.poolFeatures.map((f) => f.key));
        state.scopePrefix = null;
        state.prefixLen = targetLen;
        state.groups = buildGroups(state.quiz.features, targetLen);
        const mappedPrefixes = state.groups
          .filter((g) => g.features.some((f) => oldKeys.has(f.key)))
          .map((g) => g.prefix);
        setupQuiz(mappedPrefixes, findMatchingDeckForExplore(mappedPrefixes));
        if (state.tab === 'learn') renderQuizMap(true);
      });
    });

    els.quizGroupCheckboxes.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const next = [...els.quizGroupCheckboxes.querySelectorAll('input:checked')].map((i) => i.value);
        setupQuiz(next, findMatchingDeckForExplore(next));
        if (state.tab === 'learn') renderQuizMap(true);
      });
    });
  }

  function renderQuizHUD() {
    const qs = state.quizState;
    if (!qs) {
      syncQuizCursorTag();
      return;
    }
    renderSpeedrunBar();
    syncQuizControlsUi();
    syncQuizCursorTag();

    const total = qs.queue.length;
    const done = qs.solvedIds.size;
    const current = qs.queue[qs.index] || null;
    const promptLabel = document.querySelector('.quiz-prompt-label');
    if (els.quizCountryFlag) {
      const entry = state.countryEntry;
      if (entry?.slug === 'world') {
        if (current?.direction === 'map-to-code' && current.feature?.flag) {
          els.quizCountryFlag.textContent = current.feature.flag;
          els.quizCountryFlag.title = current.feature.placeName || '';
        } else {
          els.quizCountryFlag.textContent = '🌍';
          els.quizCountryFlag.title = 'World Calling Codes';
        }
        els.quizCountryFlag.classList.remove('hidden');
      } else if (entry?.flag) {
        els.quizCountryFlag.textContent = entry.flag;
        els.quizCountryFlag.title = `${entry.shortName || entry.country}${entry.callingCode ? ` (${entry.callingCode})` : ''}`;
        els.quizCountryFlag.classList.remove('hidden');
      } else {
        els.quizCountryFlag.textContent = '';
        els.quizCountryFlag.title = '';
        els.quizCountryFlag.classList.add('hidden');
      }
    }

    if (state.speedrun?.active && state.speedrun.ended) {
      const isNewPb = saveSpeedrunRecord(state.speedrun);
      renderSpeedrunSummary(state.speedrun, isNewPb);
      renderCampaignUI();
      return;
    }

    if (promptLabel) {
      if (current?.direction === 'map-to-code') {
        promptLabel.textContent = qs.isZones ? 'NAME ZONE' : 'NAME CODE';
      } else {
        promptLabel.textContent = qs.isZones ? 'FIND ZONE' : 'FIND CODE';
      }
    }

    els.quizProgressText.textContent = `${done} / ${total}`;
    els.quizProgressFill.style.width = total ? `${(done / total) * 100}%` : '0%';
    const acc = qs.attempts ? Math.round((qs.correctClicks / qs.attempts) * 100) : 100;
    els.quizAccuracyText.textContent = `${acc}%`;
    els.quizStreakText.textContent = String(qs.streak);

    if (total === 0) {
      stopQuizTimer();
      updateQuizTimerDisplay();
      els.quizTargetCode.className = 'quiz-target-code';
      els.quizTargetCode.textContent = '—';
      els.quizTargetGroup.textContent = 'Select at least 1 group';
      els.quizChoiceRow?.classList.add('hidden');
      els.quizSummary.classList.add('hidden');
      return;
    }

    if (!current) {
      if (qs.finishedMs === null) {
        qs.finishedMs = Math.max(100, performance.now() - qs.startedAt);
      }
      stopQuizTimer();
      updateQuizTimerDisplay();
      els.quizChoiceRow?.classList.add('hidden');

      let gainedXp = 0;
      const activeDeck = qs.deckId ? state.decks.find((d) => d.id === qs.deckId) : null;
      const earnedStars = acc === 100 ? 3 : acc >= 90 ? 2 : acc >= 75 ? 1 : 0;

      if (!qs.awardedXp && state.countryEntry) {
        qs.awardedXp = true;
        gainedXp = Math.max(15, Math.round(done * (acc / 100) * 10) + 15);
        state.progress.xp += gainedXp;
        const slug = state.countryEntry.slug;
        const prev = state.progress.countries[slug] || { bestAcc: 0, rounds: 0, bestTimeMs: null };
        const nextBestTime =
          prev.bestTimeMs && prev.bestTimeMs < qs.finishedMs ? prev.bestTimeMs : qs.finishedMs;
        state.progress.countries[slug] = {
          bestAcc: Math.max(prev.bestAcc, acc),
          rounds: prev.rounds + 1,
          bestTimeMs: nextBestTime,
        };

        if (activeDeck) {
          if (!state.progress.decks) state.progress.decks = {};
          const prevDeck = state.progress.decks[activeDeck.id] || {
            stars: 0,
            bestAcc: 0,
            bestTimeMs: null,
            clears: 0,
            box: 0,
            dueAt: 0,
          };
          const srs = computeNextSrs(prevDeck, { stars: earnedStars });
          state.progress.decks[activeDeck.id] = {
            stars: Math.max(prevDeck.stars, earnedStars),
            bestAcc: Math.max(prevDeck.bestAcc, acc),
            bestTimeMs:
              prevDeck.bestTimeMs && prevDeck.bestTimeMs < qs.finishedMs
                ? prevDeck.bestTimeMs
                : qs.finishedMs,
            clears: (prevDeck.clears || 0) + (earnedStars > 0 ? 1 : 0),
            ...srs,
          };
        }

        saveProgress(state.progress);
        if (!qs.playTracked) {
          qs.playTracked = true;
          trackDeckPlay('start', qs);
        }
        trackDeckPlay('complete', qs, {
          acc,
          timeMs: Math.round(qs.finishedMs || 0),
          stars: earnedStars,
        });
        renderCampaignUI();
        if (state.tab === 'progress') renderProgressView();
      }

      if (state.speedrun?.active && !state.speedrun.ended && activeDeck) {
        const { healed, run } = completeSpeedrunLevel(state.speedrun, {
          deck: activeDeck,
          levelMs: qs.finishedMs,
          levelAcc: acc,
          cleanSweep: qs.mistakeIds.size === 0,
        });
        renderSpeedrunBar();

        if (run.ended) {
          const isNewPb = saveSpeedrunRecord(run);
          renderSpeedrunSummary(run, isNewPb);
          renderCampaignUI();
          return;
        }

        const nextRunDeck = run.queue[run.index];
        els.quizTargetCode.className = 'quiz-target-code';
        els.quizTargetCode.textContent = '✓';
        els.quizTargetGroup.textContent = healed ? '+1 ❤️ Clean!' : 'Cleared!';
        els.quizFeedback.textContent = `✓ Cleared Lv ${activeDeck.levelNum}! Advancing to Lv ${nextRunDeck.levelNum} (${nextRunDeck.shortName})…`;
        els.quizFeedback.className = 'quiz-feedback ok';
        clearSpeedrunAdvanceTimer();
        state.speedrunAdvanceTimer = setTimeout(() => {
          state.speedrunAdvanceTimer = null;
          if (state.speedrun?.active && !state.speedrun.ended && state.tab === 'learn') {
            startDeck(nextRunDeck.id, { updateUrl: true, keepSpeedrun: true });
          }
        }, 650);
        return;
      }

      const nextDeck = getNextCampaignDeck(activeDeck);
      els.quizTargetCode.className = 'quiz-target-code';
      els.quizTargetCode.textContent = 'Done!';
      els.quizTargetGroup.textContent = `${done}/${total}`;
      els.quizSummary.classList.remove('hidden');
      const missedList = [...qs.mistakeIds]
        .map((id) => qs.poolItems.find((item) => item.id === id)?.label)
        .filter(Boolean);
      els.quizSummary.innerHTML = `
        <strong>${activeDeck ? `${renderStarsMarkup(earnedStars)} ` : ''}Round Complete — ${acc}% in ${formatDurationMs(qs.finishedMs)}${gainedXp ? ` (+${gainedXp} XP)` : ''}</strong>
        <p class="muted small-text" style="margin:4px 0 8px;">${
          missedList.length
            ? `Missed on first try: <strong>${missedList.join(', ')}</strong>`
            : 'Clean sweep! Zero mistakes.'
        }</p>
        ${
          activeDeck
            ? `<div class="quiz-summary-rate"><span class="muted small-text">Useful deck?</span><span class="quiz-summary-rate-slot" data-slot-deck="${escapeHtml(activeDeck.id)}">${renderDeckRatingWidget(activeDeck.id)}</span></div>`
            : ''
        }
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${nextDeck ? `<button id="nextLevelBtn" type="button" class="btn btn-primary btn-xs">Next: Lv ${nextDeck.levelNum} ${nextDeck.shortName} →</button>` : ''}
          ${missedList.length ? `<button id="retryMistakesBtn" type="button" class="btn btn-xs">Retry Mistakes (${missedList.length})</button>` : ''}
          <button id="playAgainBtn" type="button" class="btn btn-xs">Play Again</button>
        </div>
      `;
      bindDeckRatingEvents(els.quizSummary);
      document.getElementById('nextLevelBtn')?.addEventListener('click', () => {
        if (nextDeck) startDeck(nextDeck.id, { updateUrl: true });
      });
      document.getElementById('playAgainBtn')?.addEventListener('click', () => setupQuiz([...qs.selectedPrefixes], activeDeck));
      document.getElementById('retryMistakesBtn')?.addEventListener('click', () => {
        const retryPool = qs.poolItems.filter((item) => qs.mistakeIds.has(item.id));
        state.quizState = {
          ...qs,
          queue: shuffle([...retryPool]).map((item, idx) => {
            const dir =
              state.quizDirection === 'map-to-code'
                ? 'map-to-code'
                : state.quizDirection === 'mixed' && idx % 2 === 1
                  ? 'map-to-code'
                  : 'code-to-map';
            return {
              ...item,
              direction: dir,
              choices: dir === 'map-to-code' ? buildChoicesForItem(item, qs.poolItems) : [],
            };
          }),
          index: 0,
          solvedIds: new Set(),
          mistakeIds: new Set(),
          attempts: 0,
          correctClicks: 0,
          currentMisses: 0,
          streak: 0,
          revealedId: null,
          awardedXp: false,
          playTracked: false,
          startedAt: performance.now(),
          finishedMs: null,
        };
        els.quizSummary.classList.add('hidden');
        renderQuizHUD();
        startQuizTimer();
        renderQuizMap(true);
      });
      return;
    }

    els.quizSummary.classList.add('hidden');
    if (current.direction === 'map-to-code') {
      els.quizTargetCode.className = 'quiz-target-code';
      els.quizTargetCode.textContent = '?';
      const worldPromptTag =
        state.countryEntry?.slug === 'world' && current.feature?.placeName
          ? `${current.feature.flag ? `${current.feature.flag} ` : ''}${current.feature.placeName} · `
          : '';
      els.quizTargetGroup.textContent = `${worldPromptTag}Pick or press 1–${current.choices.length}`;
      if (els.quizChoiceRow) {
        els.quizChoiceRow.classList.remove('hidden');
        els.quizChoiceRow.innerHTML = current.choices
          .map(
            (ch, idx) => `
            <button type="button" class="quiz-choice-btn${qs.revealedId === ch.id ? ' is-revealed' : ''}" data-choice-id="${ch.id}">
              <kbd>${idx + 1}</kbd>
              <span>${ch.label}</span>
            </button>
          `
          )
          .join('');
        els.quizChoiceRow.querySelectorAll('[data-choice-id]').forEach((btn) => {
          btn.addEventListener('click', () => handleChoiceClick(btn.dataset.choiceId));
        });
      }
    } else {
      els.quizChoiceRow?.classList.add('hidden');
      const slug = state.countryEntry?.slug || '';
      const isWorld = slug === 'world';
      const parenSlugs = new Set(['br', 'us', 'ca', 'mx-3digit', 'ar-3digit', 'ru-3digit', 'de', 'cl', 'co', 'pe', 'ec', 'uy', 'bo']);
      const realEstateSlugs = new Set(['mx-3digit', 'ar-3digit', 'us', 'ca', 'es-3digit', 'cl']);
      const utilitySlugs = new Set(['jp', 'kr', 'tw', 'de', 'at', 'ch', 'ru-3digit', 'ua', 'pl', 'cz', 'sk', 'no', 'se', 'fi', 'nl', 'be']);
      const rawLbl = String(current.label || '');
      const displayCode =
        !isWorld && !qs.isZones && parenSlugs.has(slug) && /^\d{2,4}$/.test(rawLbl)
          ? `(${rawLbl})`
          : rawLbl;
      const plateVariant = realEstateSlugs.has(slug)
        ? 'sign-plate-realestate'
        : utilitySlugs.has(slug)
          ? 'sign-plate-utility'
          : 'sign-plate-shop';
      els.quizTargetCode.className = isWorld ? 'quiz-target-code' : `quiz-target-code is-sign-plate ${plateVariant}`;
      els.quizTargetCode.textContent = displayCode;
      if (qs.isZones) {
        els.quizTargetGroup.textContent = `${current.group.features.length} code${current.group.features.length > 1 ? 's' : ''}`;
      } else if (state.countryEntry?.slug === 'world') {
        const sameCodeUnsolved = qs.poolItems.filter(
          (x) => x.label === current.label && !qs.solvedIds.has(x.id)
        );
        const uniqueGroups = [...new Set(sameCodeUnsolved.map((x) => x.group?.label).filter(Boolean))];
        if (sameCodeUnsolved.length > 1) {
          els.quizTargetGroup.textContent =
            uniqueGroups.length === 1
              ? `${uniqueGroups[0]} · ${sameCodeUnsolved.length} countries`
              : `Shared code · ${sameCodeUnsolved.length} countries`;
        } else {
          els.quizTargetGroup.textContent = current.group?.label || 'World';
        }
      } else {
        const activeDeck = qs.deckId ? state.decks.find((d) => d.id === qs.deckId) : null;
        if (activeDeck?.kind === 'themed') {
          const shortTheme = activeDeck.title.split(' · ').slice(1).join(' · ');
          els.quizTargetGroup.textContent = shortTheme || state.countryEntry?.shortName || '';
        } else {
          els.quizTargetGroup.textContent = current.group
            ? `Group ${current.group.label}`
            : state.countryEntry?.shortName || '';
        }
      }
    }
  }

  function getQuizFeaturePaint(feat) {
    const qs = state.quizState;
    const grp = findGroupForFeature(feat, state.groups);
    const inScope =
      grp && qs.selectedPrefixes.has(grp.prefix) && (!qs.featureKeySet || qs.featureKeySet.has(feat.key));
    const noMap = state.basemap === 'none';
    const strokeColor = state.theme === 'dark' ? '#0f172a' : '#ffffff';

    const hardActive = Boolean(state.quizHardMode && !state.quizPeeking);

    if (!inScope) {
      return {
        fillColor: state.theme === 'dark' ? '#1e293b' : '#cbd5e1',
        fillOpacity: noMap ? 0.4 : 0.12,
        lineColor: state.theme === 'dark' ? '#334155' : '#94a3b8',
        lineWidth: hardActive ? 0.8 : 1,
        lineOpacity: hardActive ? 0.25 : 0.7,
      };
    }

    if (state.quizPeeking) {
      const studyFill =
        state.level === 'zones'
          ? grp?.color || '#566b7d'
          : getFeatureColor(feat, state.groups, 'all') || grp?.color || '#566b7d';
      return {
        fillColor: studyFill,
        fillOpacity: noMap ? 0.9 : Math.max(0.36, state.fillOpacity),
        lineColor: strokeColor,
        lineWidth: state.level === 'zones' ? 1 : 1.5,
        lineOpacity: 0.9,
      };
    }

    const itemId = qs.isZones ? grp.prefix : feat.key;
    const current = qs.queue[qs.index];
    const isPromptRegion = current?.direction === 'map-to-code' && itemId === current.id;

    if (state.quizFlashIds.has(itemId)) {
      return {
        fillColor: '#dc2626',
        fillOpacity: 0.65,
        lineColor: '#991b1b',
        lineWidth: 2.5,
        lineOpacity: 1,
      };
    }

    if (isPromptRegion) {
      return {
        fillColor: '#f59e0b',
        fillOpacity: noMap ? 0.92 : 0.66,
        lineColor: '#ffffff',
        lineWidth: 3.2,
        lineOpacity: 1,
      };
    }

    if (qs.solvedIds.has(itemId)) {
      return {
        fillColor: qs.mistakeIds.has(itemId) ? '#f59e0b' : '#16a34a',
        fillOpacity: noMap ? 0.85 : Math.max(0.35, state.fillOpacity + 0.12),
        lineColor: strokeColor,
        lineWidth: qs.isZones ? 1 : 1.8,
        lineOpacity: 1,
      };
    }

    if (qs.revealedId === itemId) {
      return {
        fillColor: '#f59e0b',
        fillOpacity: noMap ? 0.9 : 0.58,
        lineColor: '#b45309',
        lineWidth: 3,
        lineOpacity: 1,
      };
    }

    if (hardActive && current?.direction !== 'map-to-code') {
      return {
        fillColor: '#566b7d',
        fillOpacity: noMap ? 0.44 : Math.max(0.15, state.fillOpacity * 0.55),
        lineColor: '#566b7d',
        lineWidth: 0,
        lineOpacity: 0,
      };
    }

    const canHover = current?.direction !== 'map-to-code';
    return {
      fillColor: '#566b7d',
      fillOpacity: noMap ? 0.48 : Math.max(0.18, state.fillOpacity * 0.78),
      lineColor: '#384857',
      lineWidth: qs.isZones ? 1.1 : 1.5,
      lineOpacity: 1,
      ...(canHover
        ? {
            hoverFillColor: '#566b7d',
            hoverFillOpacity: noMap ? 0.72 : 0.48,
            hoverLineColor: '#161512',
            hoverLineWidth: 2.5,
            hoverLineOpacity: 1,
          }
        : {}),
    };
  }

  function getQuizDrawRank(feat, grp, qs, current) {
    const inScope =
      grp && qs?.selectedPrefixes.has(grp.prefix) && (!qs.featureKeySet || qs.featureKeySet.has(feat.key));
    if (!inScope) return 0;
    const itemId = qs.isZones ? grp.prefix : feat.key;
    const isPromptRegion = current?.direction === 'map-to-code' && itemId === current.id;
    if (isPromptRegion || state.quizFlashIds.has(itemId) || qs.revealedId === itemId) return 3;
    if (qs.solvedIds.has(itemId)) return 1;
    return 2;
  }

  function buildQuizGeoJSON() {
    const qs = state.quizState;
    const current = qs?.queue?.[qs.index];

    const sortedFeats = [...state.quiz.features].sort((a, b) => {
      const grpA = findGroupForFeature(a, state.groups);
      const grpB = findGroupForFeature(b, state.groups);
      const rankA = getQuizDrawRank(a, grpA, qs, current);
      const rankB = getQuizDrawRank(b, grpB, qs, current);
      if (rankA !== rankB) return rankA - rankB;
      return (b.areaKm2 || 0) - (a.areaKm2 || 0);
    });

    return {
      type: 'FeatureCollection',
      features: sortedFeats.map((feat) => ({
        type: 'Feature',
        properties: {
          key: feat.key,
          code: feat.code,
          ...getQuizFeaturePaint(feat),
        },
        geometry: feat.geometry,
      })),
    };
  }

  /** Silent anonymous Train deck telemetry (/api/deck-play). */
  function trackDeckPlay(event, qs, extra = {}) {
    try {
      const anonId = getOrCreateAnonId();
      fetch('/api/deck-play', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event,
          anonId,
          deckId: qs?.deckId || `custom:${state.countryEntry?.slug || 'unknown'}`,
          slug: state.countryEntry?.slug || 'unknown',
          direction: state.quizDirection || 'code-to-map',
          cards: qs?.queue?.length || 0,
          ...extra,
        }),
      }).catch(() => {});
    } catch {
      /* ignore */
    }
  }

  function maybeTrackDeckStart(qs) {
    if (!qs || qs.playTracked || !qs.queue?.length) return;
    if (qs.solvedIds.size >= Math.min(2, qs.queue.length)) {
      qs.playTracked = true;
      trackDeckPlay('start', qs);
    }
  }


  function applyQuizHoverState() {
    if (!isMapStyleReady(state.map, 'mapStyleReady')) return;
    const qs = state.quizState;
    const current = qs?.queue?.[qs.index];
    let nextKeys = [];
    if (
      state.quiz &&
      qs &&
      state.quizHoverKey &&
      !state.quizPeeking &&
      !state.quizHardMode &&
      current?.direction !== 'map-to-code'
    ) {
      if (qs.isZones) {
        const feat = state.quiz.features.find((f) => f.key === state.quizHoverKey);
        const grp = feat && findGroupForFeature(feat, state.groups);
        nextKeys = grp ? [...grp.featureKeys] : [state.quizHoverKey];
      } else {
        nextKeys = [state.quizHoverKey];
      }
    }
    state.quizHoverKeys = setRegionsHoverKeys(state.map, state.quizHoverKeys, nextKeys);
  }

  function updateQuizSource() {
    if (isMillionaireActive() && state.millionaire?.currentQuestion) {
      updateMillionaireSource();
      return;
    }
    if (!isMapStyleReady(state.map, 'mapStyleReady')) return;
    const hideBasemapLabels = state.tab === 'learn' && state.quizHardMode && !state.quizPeeking;
    setBasemapLabelsVisible(state.map, !hideBasemapLabels);
    ensureGeoOverlayLayers(state.map, { type: 'FeatureCollection', features: [] });
    if (!state.quiz) return;
    ensureRegionLayers(state.map, buildQuizGeoJSON());
    applyQuizHoverState();
    if (state.quizPeeking) {
      ensurePatternFlashLayers(state.map);
    }
  }

  function cullFlagCodeLabels() {
    const map = state.map;
    if (!map) return;
    const placed = [];
    for (const marker of state.quizMarkers) {
      const el = marker.getElement();
      if (!el.classList.contains('map-flag-code-label')) continue;
      const p = map.project(marker.getLngLat());
      const box = { x1: p.x - 38, x2: p.x + 38, y1: p.y - 15, y2: p.y + 15 };
      const clash = placed.some((b) => box.x1 < b.x2 && box.x2 > b.x1 && box.y1 < b.y2 && box.y2 > b.y1);
      el.style.visibility = clash ? 'hidden' : '';
      el.classList.toggle('is-culled', clash);
      if (!clash) placed.push(box);
    }
  }

  function createFlagCodeLabel(feat, extraClass = '') {
    requestAnimationFrame(cullFlagCodeLabels);
    const el = document.createElement('div');
    el.className = `map-code-label map-flag-code-label ${extraClass}`.trim();
    el.innerHTML = `<span class="fc-flag">${feat.flag}</span><span class="fc-code">${feat.code}</span>`;
    return el;
  }

  function syncQuizMarkers() {
    clearMarkerList(state.quizMarkers);
    if (isMillionaireActive()) {
      syncMillionaireMarkers();
      return;
    }
    if (!state.map || !state.quizState || !state.quiz) return;
    const qs = state.quizState;
    const current = qs.queue[qs.index];

    if (state.quizPeeking) {
      const showZoneLabels =
        qs.isZones &&
        state.groups.some((g) => qs.selectedPrefixes.has(g.prefix) && /\d/.test(g.label));
      if (showZoneLabels) {
        for (const grp of state.groups) {
          if (!qs.selectedPrefixes.has(grp.prefix)) continue;
          for (const pos of getZoneLabelPositions(grp)) {
            const el = createLabelElement(pos.label, 15, 'map-zone-label');
            const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
              .setLngLat([pos.lon, pos.lat])
              .addTo(state.map);
            state.quizMarkers.push(marker);
          }
        }
      } else {
        for (const feat of qs.poolFeatures) {
          const el = feat.flag
            ? createFlagCodeLabel(feat)
            : createLabelElement(feat.code, computeLabelFontSize(feat, false, state.map.getZoom()));
          const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
            .setLngLat([feat.label[0], feat.label[1]])
            .addTo(state.map);
          state.quizMarkers.push(marker);
        }
      }
      return;
    }

    if (qs.isZones) {
      for (const grp of state.groups) {
        if (!qs.solvedIds.has(grp.prefix)) continue;
        for (const pos of getZoneLabelPositions(grp)) {
          const el = createLabelElement(pos.label, 15, 'quiz-correct map-zone-label');
          const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
            .setLngLat([pos.lon, pos.lat])
            .addTo(state.map);
          state.quizMarkers.push(marker);
        }
      }
    } else {
      for (const feat of state.quiz.features) {
        if (!qs.solvedIds.has(feat.key)) continue;
        const el = feat.flag
          ? createFlagCodeLabel(feat, 'quiz-correct')
          : createLabelElement(feat.code, 12, 'quiz-correct');
        const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([feat.label[0], feat.label[1]])
          .addTo(state.map);
        state.quizMarkers.push(marker);
      }
    }

    if (current?.direction === 'map-to-code') {
      const qPositions = qs.isZones
        ? getZoneLabelPositions(current.group).map((pos) => [pos.lon, pos.lat])
        : current.feature
          ? [[current.feature.label[0], current.feature.label[1]]]
          : [];
      for (const lngLat of qPositions) {
        const qEl = document.createElement('div');
        qEl.className = 'map-question-marker';
        qEl.textContent = '?';
        const marker = new maplibregl.Marker({ element: qEl, anchor: 'center' })
          .setLngLat(lngLat)
          .addTo(state.map);
        state.quizMarkers.push(marker);
      }
    }
  }

  function pickQuizFeatureAtEvent(e, { preferTarget = false } = {}) {
    const qs = state.quizState;
    if (!state.quiz || !qs || !e?.features?.length) return null;

    const seenKeys = new Set();
    const inScopeFeats = [];
    for (const raw of e.features) {
      const k = raw?.properties?.key;
      if (!k || seenKeys.has(k)) continue;
      seenKeys.add(k);
      const feat = state.quiz.features.find((f) => f.key === k);
      if (!feat) continue;
      const grp = findGroupForFeature(feat, state.groups);
      if (grp && qs.selectedPrefixes.has(grp.prefix) && (!qs.featureKeySet || qs.featureKeySet.has(feat.key))) {
        inScopeFeats.push({ feat, grp });
      }
    }
    if (!inScopeFeats.length) return null;

    if (state.quizPeeking) {
      inScopeFeats.sort((a, b) => (a.feat.areaKm2 || Infinity) - (b.feat.areaKm2 || Infinity));
      return inScopeFeats[0].feat;
    }

    const getItemId = ({ feat, grp }) => (qs.isZones ? grp.prefix : feat.key);
    const unsolved = inScopeFeats.filter((item) => !qs.solvedIds.has(getItemId(item)));
    const pool = unsolved.length ? unsolved : inScopeFeats;

    if (preferTarget) {
      const current = qs.queue?.[qs.index];
      if (current) {
        const targetMatch =
          pool.find((item) => getItemId(item) === current.id) ||
          (!qs.isZones ? pool.find((item) => item.feat.code === current.label) : null);
        if (targetMatch) return targetMatch.feat;
      }
    }

    pool.sort((a, b) => (a.feat.areaKm2 || Infinity) - (b.feat.areaKm2 || Infinity));
    return pool[0].feat;
  }

  function isWorldWideScope(feats) {
    if (!feats?.length) return false;
    const [[w], [e]] = featuresToLngLatBounds(feats);
    return e - w > 150;
  }

  function fitQuizMapViewport(scopeFeats, duration = 450) {
    if (!state.map || !scopeFeats?.length) return;
    const isWorld = state.countryEntry?.slug === 'world';
    if (isWorld && isWorldWideScope(scopeFeats)) {
      state.map.fitBounds(
        [
          [-170, -48],
          [175, 72],
        ],
        { padding: getQuizFitPadding(), maxZoom: 3, duration }
      );
      return;
    }
    state.map.fitBounds(featuresToLngLatBounds(scopeFeats), {
      padding: getQuizFitPadding(),
      maxZoom: isWorld ? 5.5 : 8.5,
      duration,
    });
  }

  function ensureQuizMap(scopeFeats = []) {
    const isWorld = state.countryEntry?.slug === 'world';
    const mapOpts = {};
    if (Array.isArray(scopeFeats) && scopeFeats.length) {
      if (isWorld && isWorldWideScope(scopeFeats)) {
        mapOpts.bounds = [
          [-170, -48],
          [175, 72],
        ];
        mapOpts.fitBoundsOptions = { padding: getQuizFitPadding(), maxZoom: 3 };
      } else {
        mapOpts.bounds = featuresToLngLatBounds(scopeFeats);
        mapOpts.fitBoundsOptions = { padding: getQuizFitPadding(), maxZoom: isWorld ? 5.5 : 8.5 };
      }
    } else {
      const cam = getWorldCamera();
      mapOpts.center = cam.center;
      mapOpts.zoom = cam.zoom;
    }
    return ensureSharedMap(mapOpts);
  }

  function handleQuizRegionHover(map, e) {
    if (!state.quiz || !state.quizState) return;
    const current = state.quizState.queue[state.quizState.index];
    const feat = pickQuizFeatureAtEvent(e, { preferTarget: false });
    const grp = feat && findGroupForFeature(feat, state.groups);
    const inScope = Boolean(feat && grp);
    const key = feat?.key || null;

    if (state.quizPeeking) {
      map.getCanvas().style.cursor = inScope ? 'help' : '';
      if (inScope && feat) {
        if (state.quizState.isZones) {
          const gName = getGroupName(grp.prefix);
          els.quizFeedback.textContent = gName ? `Peek: ${grp.label} — ${gName}` : `Peek: ${grp.label}`;
        } else {
          els.quizFeedback.textContent = feat.placeName
            ? `Peek: ${feat.code} — ${feat.placeName}`
            : `Peek: ${feat.code}`;
        }
        els.quizFeedback.className = 'quiz-feedback ok';
      }
      if (state.quizHoverKey !== null) {
        state.quizHoverKey = null;
        applyQuizHoverState();
      }
      return;
    }

    if (current?.direction === 'map-to-code') {
      map.getCanvas().style.cursor = '';
      if (state.quizHoverKey !== null) {
        state.quizHoverKey = null;
        applyQuizHoverState();
      }
      return;
    }

    if (state.quizHardMode && !state.quizPeeking) {
      map.getCanvas().style.cursor = inScope ? 'crosshair' : '';
      if (state.quizHoverKey !== null) {
        state.quizHoverKey = null;
        applyQuizHoverState();
      }
      return;
    }

    map.getCanvas().style.cursor = inScope ? 'pointer' : '';
    const nextHover = inScope ? key : null;
    if (nextHover !== state.quizHoverKey) {
      state.quizHoverKey = nextHover;
      applyQuizHoverState();
    }
  }

  function handleQuizRegionLeave(map) {
    map.getCanvas().style.cursor = '';
    if (state.quizHoverKey !== null) {
      state.quizHoverKey = null;
      applyQuizHoverState();
    }
  }

  function handleQuizRegionClick(map, e) {
    if (!state.quiz) return;
    const feat = pickQuizFeatureAtEvent(e, { preferTarget: true });
    if (feat) handleQuizClick(feat);
  }

  function renderQuizMap(fitZoom = false) {
    if (!state.quiz || !state.quizState) return;
    const scopeFeats = state.quizState.poolFeatures.length
      ? state.quizState.poolFeatures
      : state.quiz.features;

    if (!state.map) {
      ensureQuizMap(scopeFeats);
    } else {
      updateQuizSource();
    }

    syncQuizMarkers();

    if (fitZoom && state.map) {
      state.map.resize();
      const isFirstRender = !state.quizHasRendered;
      fitQuizMapViewport(scopeFeats, isFirstRender ? 0 : 350);
      if (isFirstRender) {
        requestAnimationFrame(() => {
          if (state.tab === 'learn' && state.map) {
            state.map.resize();
            fitQuizMapViewport(scopeFeats, 0);
          }
        });
      }
    }
    state.quizHasRendered = true;
  }

  function handleQuizClick(feat) {
    const qs = state.quizState;
    const current = qs?.queue[qs.index];
    if (!current || state.quizPeeking || current.direction === 'map-to-code' || state.speedrun?.ended) return;
    const grp = findGroupForFeature(feat, state.groups);
    if (!grp || !qs.selectedPrefixes.has(grp.prefix) || (qs.featureKeySet && !qs.featureKeySet.has(feat.key))) {
      return;
    }

    const clickedId = qs.isZones ? grp.prefix : feat.key;
    if (qs.solvedIds.has(clickedId)) return;

    qs.attempts += 1;

    let isMatch = clickedId === current.id;
    if (!isMatch && !qs.isZones && feat.code === current.label) {
      const altIdx = qs.queue.findIndex((item, i) => i > qs.index && item.id === clickedId);
      if (altIdx !== -1) {
        const altItem = qs.queue[altIdx];
        const curDir = current.direction;
        const altDir = altItem.direction;
        const solvedNow = { ...altItem, direction: curDir, choices: [] };
        const deferred = {
          ...current,
          direction: altDir,
          choices: altDir === 'map-to-code' ? buildChoicesForItem(current, qs.poolItems) : [],
        };
        qs.queue[qs.index] = solvedNow;
        qs.queue[altIdx] = deferred;
        isMatch = true;
      }
    }

    if (isMatch) {
      const matchedItem = qs.queue[qs.index];
      qs.correctClicks += 1;
      qs.streak += 1;
      qs.solvedIds.add(clickedId);
      qs.revealedId = null;
      qs.currentMisses = 0;
      qs.index += 1;
      applySpeedrunHit(state.speedrun);
      maybeTrackDeckStart(qs);

      els.quizFeedback.textContent = `✓ Correct! ${formatItemWithPlace(matchedItem)}`;
      els.quizFeedback.className = 'quiz-feedback ok';
      renderQuizHUD();
      renderQuizMap(false);
    } else {
      qs.streak = 0;
      qs.currentMisses += 1;
      qs.mistakeIds.add(current.id);
      applySpeedrunMiss(state.speedrun);

      const clickedPlace = qs.isZones ? getGroupName(grp.prefix) : feat.placeName;
      const clickedFlag = !qs.isZones && feat.flag ? `${feat.flag} ` : '';
      const clickedBase = qs.isZones ? grp.label : feat.code;
      const clickedLabel = clickedPlace ? `${clickedFlag}${clickedBase} (${clickedPlace})` : `${clickedFlag}${clickedBase}`;
      els.quizFeedback.textContent = `✗ That is ${clickedLabel} — keep looking for ${current.label}`;
      els.quizFeedback.className = 'quiz-feedback err';

      state.quizFlashIds.set(clickedId, true);
      updateQuizSource();

      const tempMarkers = qs.isZones
        ? getZoneLabelPositions(grp).map((pos) =>
            new maplibregl.Marker({
              element: createLabelElement(pos.label, 15, 'quiz-flash-wrong map-zone-label'),
              anchor: 'center',
            })
              .setLngLat([pos.lon, pos.lat])
              .addTo(state.map)
          )
        : [
            new maplibregl.Marker({
              element: createLabelElement(feat.code, 12, 'quiz-flash-wrong'),
              anchor: 'center',
            })
              .setLngLat([feat.label[0], feat.label[1]])
              .addTo(state.map),
          ];

      setTimeout(() => {
        for (const m of tempMarkers) m.remove();
        state.quizFlashIds.delete(clickedId);
        updateQuizSource();
      }, 1400);

      if (qs.currentMisses >= 3 && !state.speedrun?.ended) {
        qs.revealedId = current.id;
        updateQuizSource();
        els.quizFeedback.textContent = `Hint: ${formatItemShortPlace(current)} is highlighted in amber.`;
      }
      renderQuizHUD();
    }
  }

  function handleChoiceClick(choiceId) {
    const qs = state.quizState;
    const current = qs?.queue[qs.index];
    if (!current || state.quizPeeking || current.direction !== 'map-to-code' || state.speedrun?.ended) return;

    qs.attempts += 1;
    const clickedBtn = els.quizChoiceRow?.querySelector(`[data-choice-id="${choiceId}"]`);

    if (choiceId === current.id) {
      qs.correctClicks += 1;
      qs.streak += 1;
      qs.solvedIds.add(current.id);
      qs.revealedId = null;
      qs.currentMisses = 0;
      qs.index += 1;
      applySpeedrunHit(state.speedrun);
      maybeTrackDeckStart(qs);

      clickedBtn?.classList.add('is-correct');
      els.quizFeedback.textContent = `✓ Correct! That region is ${formatItemWithPlace(current)}`;
      els.quizFeedback.className = 'quiz-feedback ok';
      renderQuizHUD();
      renderQuizMap(false);
    } else {
      qs.streak = 0;
      qs.currentMisses += 1;
      qs.mistakeIds.add(current.id);
      applySpeedrunMiss(state.speedrun);

      const chosenItem = current.choices.find((c) => c.id === choiceId);
      const chosenLabel = chosenItem ? formatItemShortPlace(chosenItem) : choiceId;
      els.quizFeedback.textContent = `✗ Not ${chosenLabel} — try another code`;
      els.quizFeedback.className = 'quiz-feedback err';

      if (clickedBtn) {
        clickedBtn.classList.add('is-wrong');
        setTimeout(() => clickedBtn.classList.remove('is-wrong'), 750);
      }

      if (qs.currentMisses >= 3 && !state.speedrun?.ended) {
        qs.revealedId = current.id;
        els.quizFeedback.textContent = `Hint: the highlighted region is ${formatItemWithPlace(current)}.`;
      }
      renderQuizHUD();
    }
  }


  function bindEvents() {
    els.speedrunStopBtn?.addEventListener('click', () => {
      const run = state.speedrun;
      stopSpeedrun({ rerender: false });
      if (run && state.decks.length) {
        const target = run.queue[Math.min(run.index, run.queue.length - 1)] || run.queue[0];
        if (target) startDeck(target.id, { updateUrl: true });
      } else if (state.quizState) {
        renderQuizHUD();
      }
    });

    els.quizHardBtn?.addEventListener('click', toggleQuizHardMode);
    els.learnMapViewport?.addEventListener('mousemove', (e) => {
      const host = els.learnMapViewport;
      if (!host) return;
      const rect = host.getBoundingClientRect();
      quizPointerInside = true;
      quizPointerX = e.clientX - rect.left;
      quizPointerY = e.clientY - rect.top;
      syncQuizCursorTag();
    });
    els.learnMapViewport?.addEventListener('mouseleave', () => {
      quizPointerInside = false;
      syncQuizCursorTag();
    });

    els.quizPeekBtn?.addEventListener('click', () => {
      const qs = state.quizState;
      if (!qs || state.speedrun?.active) return;
      if (!state.quizPeeking) {
        state.quizPeeking = true;
        state.showOrderPath = false;
        stopQuizTimer();
        syncQuizControlsUi();
        els.quizChoiceRow?.classList.add('hidden');
        els.quizFeedback.textContent = 'Study Mode — hover or toggle Pattern, then click Back to Quiz to restart.';
        els.quizFeedback.className = 'quiz-feedback ok';
        renderQuizMap(false);
        updateStudyPathOverlay(false);
      } else {
        const deck = qs.deckId ? state.decks.find((d) => d.id === qs.deckId) : null;
        setupQuiz([...qs.selectedPrefixes], deck);
      }
    });

    els.quizPatternBtn?.addEventListener('click', () => {
      if (state.quizPeeking) togglePatternAnimation();
    });


    els.quizCountrySelect?.addEventListener('change', (e) => {
      stopSpeedrun({ rerender: false });
      loadCountry(e.target.value, { targetTab: 'learn', animateFit: false });
    });


    els.quizHintBtn?.addEventListener('click', () => {
      const qs = state.quizState;
      const current = qs?.queue[qs.index];
      if (!current || state.quizPeeking || state.speedrun?.ended) return;
      qs.revealedId = current.id;
      qs.mistakeIds.add(current.id);
      applySpeedrunMiss(state.speedrun);

      if (state.speedrun?.ended) {
        renderQuizHUD();
        return;
      }

      if (current.direction === 'map-to-code') {
        els.quizFeedback.textContent = `Revealed: ${formatItemWithPlace(current)}.`;
        els.quizFeedback.className = 'quiz-feedback err';
        renderQuizHUD();
      } else {
        updateQuizSource();
        renderSpeedrunBar();
        els.quizFeedback.textContent = `Revealed: ${formatItemShortPlace(current)} is highlighted in amber.`;
        els.quizFeedback.className = 'quiz-feedback err';
      }
    });

    els.quizRestartBtn?.addEventListener('click', () => {
      const qs = state.quizState;
      if (!qs) return;
      const deck = qs.deckId ? state.decks.find((d) => d.id === qs.deckId) : null;
      setupQuiz([...qs.selectedPrefixes], deck);
    });

    els.quizSelectAllBtn?.addEventListener('click', () => {
      stopSpeedrun({ rerender: false });
      setupQuiz(state.groups.map((g) => g.prefix));
    });

    els.quizSelectNoneBtn?.addEventListener('click', () => {
      stopSpeedrun({ rerender: false });
      setupQuiz([]);
    });
  }

  return {
    syncQuizCursorTag,
    toggleQuizHardMode,
    stopQuizTimer,
    startQuizTimer,
    clearSpeedrunAdvanceTimer,
    stopSpeedrun,
    renderSpeedrunBar,
    startEpisodeSpeedrun,
    shuffle,
    syncQuizControlsUi,
    setupQuiz,
    startQuizForPrefixes,
    renderQuizHUD,
    updateQuizSource,
    fitQuizMapViewport,
    cullFlagCodeLabels,
    handleQuizRegionHover,
    handleQuizRegionLeave,
    handleQuizRegionClick,
    renderQuizMap,
    handleChoiceClick,
    bindEvents,
  };
}
