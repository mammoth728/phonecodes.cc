import { buildGroups } from '../lib/map-core.js';
import { DEFAULT_RANK_BY_SLUG } from '../lib/poll-stats.js';
import { normalizeSearchText, searchDecks } from './deck-search.js';
import { setRoute } from './router.js';
import {
  formatNextDueLabel,
  getDeckFreshness,
  getDueDecks,
  getMutedDecks,
  getSuggestedDecks,
  muteDeck,
  snoozeDeck,
  unmuteDeck,
} from './srs.js';
import { getOrCreateVoterId } from './poll.js';
import {
  createStateHelpers,
  escapeHtml,
  formatDurationMs,
  isMobileViewport,
  saveMyDeckRatings,
  saveProgress,
  WORLD_CALLING_CODES_ENTRY,
} from './app-helpers.js';

export function createDeckBrowserUI({ state, els, deps }) {
  const {
    ensureDecksLoaded,
    isMillionaireActive,
    loadCountry,
    renderExploreChrome,
    renderSidebar,
    setTab,
    stopMillionaireTimers,
    stopSpeedrun,
    setupQuiz,
    renderQuizHUD,
    renderQuizMap,
    startQuizTimer,
    startEpisodeSpeedrun,
  } = deps;
  const { fetchQuizForEntry, getScopedFeatures } = createStateHelpers(state);

  function renderStarsMarkup(stars = 0) {
    let out = '';
    for (let i = 1; i <= 3; i++) {
      out += i <= stars ? '<span class="star-on">★</span>' : '<span>☆</span>';
    }
    return out;
  }

  function renderDeckRatingWidget(deckId) {
    if (!deckId) return '';
    const agg = state.deckRatings?.[deckId];
    const count = Number(agg?.count) || 0;
    const avg = Number(agg?.avg) || 0;
    const mine = Number(state.myDeckRatings?.[deckId]) || 0;
    const litUpTo = mine > 0 ? mine : count > 0 ? Math.round(avg) : 0;
    const safeId = escapeHtml(deckId);
    let starsHtml = '';
    for (let v = 1; v <= 5; v++) {
      const isLit = v <= litUpTo;
      const isMine = mine > 0 && v <= mine;
      starsHtml += `<button type="button" class="deck-rate-star${isLit ? ' is-lit' : ''}${isMine ? ' is-mine' : ''}" data-rate-deck="${safeId}" data-rate-val="${v}" aria-label="Rate ${v} of 5 stars" title="Rate deck usefulness: ${v}/5">${isLit ? '★' : '☆'}</button>`;
    }
    const metaLabel = count > 0 ? `${avg.toFixed(1)} (${count})` : 'Rate';
    const tip =
      count > 0
        ? `Community usefulness: ${avg.toFixed(1)} / 5 (${count} ${count === 1 ? 'vote' : 'votes'})${mine ? ` · Your vote: ${mine}★` : ' · Click to rate'}`
        : 'Rate how useful this deck is (1–5 stars)';
    return `<span class="deck-rate-widget" data-rate-widget="${safeId}" title="${escapeHtml(tip)}"><span class="deck-rate-stars" role="group" aria-label="Community deck rating">${starsHtml}</span><span class="deck-rate-meta">${metaLabel}</span></span>`;
  }

  function bindDeckRatingEvents(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll('.deck-rate-widget').forEach((widget) => {
      const starBtns = [...widget.querySelectorAll('.deck-rate-star')];
      starBtns.forEach((btn) => {
        const val = Number(btn.dataset.rateVal) || 0;
        btn.addEventListener('mouseenter', () => {
          starBtns.forEach((s) => {
            const sv = Number(s.dataset.rateVal) || 0;
            s.classList.toggle('is-hover', sv <= val);
            s.classList.toggle('is-hover-dim', sv > val);
          });
        });
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const deckId = btn.dataset.rateDeck;
          if (deckId && val >= 1 && val <= 5) {
            submitDeckRating(deckId, val);
          }
        });
      });
      widget.addEventListener('mouseleave', () => {
        starBtns.forEach((s) => {
          s.classList.remove('is-hover', 'is-hover-dim');
        });
      });
    });
  }

  function renderQuizLevelBanner(deck) {
    if (!els.quizLevelBanner) return;
    if (!deck) {
      els.quizLevelBanner.classList.add('hidden');
      els.quizLevelBanner.innerHTML = '';
      return;
    }
    const prog = (state.progress.decks || {})[deck.id];
    const isMuted = Boolean(prog?.muted);
    const muteBtnHtml = `<button type="button" class="quiz-banner-mute-btn ${isMuted ? 'is-muted' : ''}" data-banner-mute="${escapeHtml(deck.id)}" title="${isMuted ? 'Hidden from Review/Suggestions — click to restore' : 'Mark as done — hide from reminders & suggestions forever'}">${isMuted ? 'Hidden' : '✓ Done forever'}</button>`;
    const leftText = escapeHtml(`Episode ${deck.episode} · Lv ${deck.levelNum} · ${deck.flag || ''} ${deck.title}`);
    els.quizLevelBanner.innerHTML = `<span class="quiz-banner-title">${leftText}</span><span class="quiz-banner-sep" aria-hidden="true">·</span>${renderDeckRatingWidget(deck.id)}${muteBtnHtml}`;
    els.quizLevelBanner.classList.remove('hidden');
    bindDeckRatingEvents(els.quizLevelBanner);
    els.quizLevelBanner.querySelector('[data-banner-mute]')?.addEventListener('click', (e) => {
      const id = e.currentTarget.dataset.bannerMute;
      if (!id) return;
      if (!state.progress.decks) state.progress.decks = {};
      const prev = state.progress.decks[id] || {};
      state.progress.decks[id] = prev.muted ? unmuteDeck(prev) : muteDeck(prev);
      saveProgress(state.progress);
      renderQuizLevelBanner(deck);
      renderCampaignUI();
    });
  }

  async function fetchDeckRatings() {
    try {
      const res = await fetch('/api/deck-rating');
      if (!res.ok) return;
      const data = await res.json();
      if (!data?.ok || !data.ratings || typeof data.ratings !== 'object') return;
      state.deckRatings = data.ratings;
      const activeDeck = state.activeDeckId ? state.decks.find((d) => d.id === state.activeDeckId) : null;
      if (activeDeck && els.quizLevelBanner && !els.quizLevelBanner.classList.contains('hidden')) {
        renderQuizLevelBanner(activeDeck);
      }
      renderCampaignUI();
    } catch {
      // non-critical background fetch
    }
  }

  async function submitDeckRating(deckId, rating) {
    const prevMine = Number(state.myDeckRatings[deckId]) || 0;
    const prevAgg = state.deckRatings[deckId];
    if (prevAgg && prevAgg.count > 0) {
      if (prevMine > 0) {
        const nextSum = prevAgg.avg * prevAgg.count - prevMine + rating;
        state.deckRatings[deckId] = { avg: Math.max(1, Math.min(5, nextSum / prevAgg.count)), count: prevAgg.count };
      } else {
        const nextCount = prevAgg.count + 1;
        const nextSum = prevAgg.avg * prevAgg.count + rating;
        state.deckRatings[deckId] = { avg: Math.max(1, Math.min(5, nextSum / nextCount)), count: nextCount };
      }
    } else {
      state.deckRatings[deckId] = { avg: rating, count: 1 };
    }
    state.myDeckRatings[deckId] = rating;
    saveMyDeckRatings(state.myDeckRatings);

    const refreshRatingUis = () => {
      const activeDeck = state.activeDeckId ? state.decks.find((d) => d.id === state.activeDeckId) : null;
      if (activeDeck && activeDeck.id === deckId) {
        renderQuizLevelBanner(activeDeck);
      }
      if (els.quizSummary && !els.quizSummary.classList.contains('hidden')) {
        const sumSlot = els.quizSummary.querySelector('.quiz-summary-rate-slot');
        if (sumSlot && sumSlot.dataset.slotDeck === deckId) {
          sumSlot.innerHTML = renderDeckRatingWidget(deckId);
          bindDeckRatingEvents(sumSlot);
        }
      }
      renderCampaignUI();
    };
    refreshRatingUis();

    try {
      const res = await fetch('/api/deck-rating', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deckId,
          voterId: getOrCreateVoterId(),
          rating,
        }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.ok && Number.isFinite(data.avg) && data.count > 0) {
        state.deckRatings[deckId] = { avg: data.avg, count: data.count };
        refreshRatingUis();
      }
    } catch {
      // optimistic local update remains saved
    }
  }

  function findMatchingDeckForExplore(selectedPrefixes) {
    if (!state.countryEntry || !state.decks.length) return null;
    const selSet = new Set(selectedPrefixes);
    return (
      state.decks.find(
        (d) =>
          !(d.selector.featureKeys && d.selector.featureKeys.length) &&
          d.selector.slug === state.countryEntry.slug &&
          d.selector.level === state.level &&
          d.selector.prefixLen === state.prefixLen &&
          d.selector.prefixes.length === selSet.size &&
          d.selector.prefixes.every((p) => selSet.has(p))
      ) || null
    );
  }

  function getNextCampaignDeck(deck) {
    if (!deck || !state.decks.length) return null;
    const nextSameEp = state.decks.find(
      (d) => d.episode === deck.episode && d.levelNum === deck.levelNum + 1
    );
    if (nextSameEp) return nextSameEp;
    return state.decks.find((d) => d.episode === deck.episode + 1 && d.levelNum === 1) || null;
  }

  function renderCountryQuickDecks() {
    if (!els.countryQuickDecks || !state.countryEntry) return;
    const slug = state.countryEntry.slug;
    const quickDecks = ['blitz2d', 'blitz2d2', 'blitz2d3', 'blitz', 'blitz2', 'blitz3', 'blitz4']
      .map((suffix) => state.decks.find((d) => d.id === `${slug}:${suffix}`))
      .filter(Boolean);
    const themedDecks = state.decks.filter((d) => d.slug === slug && d.kind === 'themed');
    const tailDecks = ['d1', 'exam2d', 'exam']
      .map((suffix) => state.decks.find((d) => d.id === `${slug}:${suffix}`))
      .filter(Boolean);
    const quickList = [...quickDecks, ...themedDecks, ...tailDecks];
    const allCountryDecks = state.decks.filter((d) => d.slug === slug);

    if (!quickList.length && !allCountryDecks.length) {
      els.countryQuickDecks.classList.add('hidden');
      els.countryQuickDecks.innerHTML = '';
      return;
    }

    const labelFor = (d) =>
      d.kind === 'blitz'
        ? `${d.title.split(' · ')[1] || 'Essentials'}`
        : d.kind === 'themed'
          ? `${d.title.split(' · ').slice(1).join(' · ') || d.title}`
          : d.id.endsWith(':exam2d')
            ? `2-Digit Exam (${d.cardCount})`
            : d.kind === 'exam'
              ? `Full Exam (${d.cardCount})`
              : `${d.subtitle}`;

    const showAllBtn =
      allCountryDecks.length > quickList.length
        ? `<button type="button" class="quick-deck-btn quick-deck-all-btn" data-show-country-decks="${slug}">All ${allCountryDecks.length} decks →</button>`
        : '';

    els.countryQuickDecks.classList.remove('hidden');
    els.countryQuickDecks.innerHTML =
      quickList
        .map(
          (d) => `<button type="button" class="quick-deck-btn ${state.activeDeckId === d.id ? 'is-active' : ''}" data-quick-deck="${d.id}">${labelFor(d)}</button>`
        )
        .join('') + showAllBtn;

    els.countryQuickDecks.querySelectorAll('[data-quick-deck]').forEach((btn) => {
      btn.addEventListener('click', () => startDeck(btn.dataset.quickDeck, { updateUrl: true }));
    });

    els.countryQuickDecks.querySelector('[data-show-country-decks]')?.addEventListener('click', (e) => {
      state.campaignCountrySlug = e.currentTarget.dataset.showCountryDecks;
      state.campaignViewMode = 'default';
      state.campaignSearch = '';
      if (els.campaignSearchInput) els.campaignSearchInput.value = '';
      switchLearnMode('campaign');
    });
  }

  const CALLING_DECK_BUTTONS = [
    { id: 'world:cc:core', icon: '🌍', label: 'Core' },
    { id: 'world:cc:eu', icon: '🇪🇺', label: 'Europe' },
    { id: 'world:cc:americas', icon: '🌎', label: 'Americas' },
    { id: 'world:cc:apac', icon: '🌏', label: 'Asia-Pacific' },
    { id: 'world:cc:africa', icon: '🌍', label: 'Africa' },
    { id: 'world:cc:all', icon: '🗺️', label: 'All Street View' },
  ];

  function renderCallingCodesPanel() {
    if (!els.callingCodesList) return;
    const deckStats = state.progress.decks || {};
    const deckById = new Map(state.decks.map((d) => [d.id, d]));
    els.callingCodesList.innerHTML = CALLING_DECK_BUTTONS.filter((b) => deckById.has(b.id))
      .map((b) => {
        const deck = deckById.get(b.id);
        const prog = deckStats[b.id];
        const stars = prog?.stars || 0;
        const active = state.activeDeckId === b.id ? 'is-active' : '';
        const countText = `${b.label} · ${deck.cardCount}`;
        return `<button type="button" class="calling-deck-btn ${active}" data-calling-deck="${b.id}">
          <span class="calling-deck-icon">${b.icon}</span>
          <span class="calling-deck-label">${countText}</span>
          <span class="level-stars">${renderStarsMarkup(stars)}</span>
        </button>`;
      })
      .join('');
    els.callingCodesList.querySelectorAll('[data-calling-deck]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stopSpeedrun({ rerender: false });
        startDeck(btn.dataset.callingDeck, { updateUrl: true });
        if (isMobileViewport()) state.learnSheet?.setSnap('peek');
      });
    });
  }

  function renderCampaignUI() {
    if (!els.campaignPanel || !els.customScopePanel) return;

    const isMillionaire = isMillionaireActive();
    els.learnSidebarHeader?.classList.toggle('hidden', isMillionaire);
    els.learnModeTabs.forEach((btn) => {
      const active = btn.dataset.learnMode === state.learnPanelMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    if (els.learnPanelTitle) {
      els.learnPanelTitle.textContent =
        state.learnPanelMode === 'custom'
          ? 'Custom Prefix Mix'
          : state.learnPanelMode === 'calling'
            ? '+Dial Codes'
            : 'Decks';
    }
    els.learnBackToDecksBtn?.classList.toggle('hidden', isMillionaire || state.learnPanelMode === 'campaign');

    els.campaignPanel.classList.toggle('hidden', isMillionaire || state.learnPanelMode !== 'campaign');
    els.customScopePanel.classList.toggle('hidden', isMillionaire || state.learnPanelMode !== 'custom');
    els.callingCodesPanel?.classList.toggle('hidden', isMillionaire || state.learnPanelMode !== 'calling');
    if (state.learnPanelMode === 'calling' && !isMillionaire) renderCallingCodesPanel();
    els.millionairePanel?.classList.toggle('hidden', !isMillionaire);
    els.quizDirectionToggle?.classList.toggle('hidden', isMillionaire);
    els.quizFloatHud?.classList.toggle('hidden', isMillionaire);
    els.millionaireHud?.classList.toggle('hidden', !isMillionaire);
    document.body.classList.toggle('millionaire-active', isMillionaire);
    if (!isMillionaire) {
      els.millArcadeOverlay?.classList.add('hidden');
    }

    renderCountryQuickDecks();

    els.quizDirectionBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.quizDir === state.quizDirection);
    });

    els.campaignScopeBtns?.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.campaignScope === state.campaignScope);
      if (btn.dataset.campaignScope === 'all' && state.decks.length > 0) {
        btn.textContent = `📚 All ${state.decks.length}`;
      }
    });

    const dueDecks = getDueDecks(state.decks, state.progress.decks || {});
    if (els.playDueBadge) {
      els.playDueBadge.textContent = String(dueDecks.length);
      els.playDueBadge.classList.toggle('hidden', dueDecks.length === 0);
    }

    const q = normalizeSearchText(state.campaignSearch);
    const countryFilterEntry =
      !q && state.campaignCountrySlug
        ? state.countries.find((c) => c.slug === state.campaignCountrySlug) || null
        : null;
    const isReviewMode = !q && !countryFilterEntry && state.campaignViewMode === 'review';

    if (els.campaignCountrySelect) {
      els.campaignCountrySelect.value = countryFilterEntry ? countryFilterEntry.slug : '';
    }
    els.campaignCountryClearBtn?.classList.toggle('hidden', !countryFilterEntry);
    if (els.openCustomScopeBtn) {
      const cLabel = countryFilterEntry
        ? countryFilterEntry.shortName || countryFilterEntry.country
        : state.countryEntry && state.countryEntry.slug !== 'world'
          ? state.countryEntry.shortName || state.countryEntry.country
          : null;
      els.openCustomScopeBtn.textContent = cLabel ? `⚙ Custom mix (${cLabel})…` : '⚙ Custom prefix mix…';
    }

    const isCoreOnly = state.campaignScope === 'core';
    const countryAllDecks = countryFilterEntry
      ? state.decks
          .filter((d) => d.slug === countryFilterEntry.slug)
          .sort(
            (a, b) =>
              (a.episode === 6 ? 0.5 : a.episode) - (b.episode === 6 ? 0.5 : b.episode) ||
              a.levelNum - b.levelNum
          )
      : [];

    const COUNTRY_CATS = [
      { id: 'all', label: 'All', match: () => true },
      { id: 'essentials', label: 'Essentials', match: (d) => d.episode === 6 || d.kind === 'blitz' || d.kind === 'themed' },
      { id: 'd1', label: '1-Digit', match: (d) => d.episode === 1 || d.episode === 2 },
      { id: 'd2', label: '2-Digit', match: (d) => d.episode === 3 },
      { id: 'd3', label: '3-Digit', match: (d) => d.episode === 4 },
      { id: 'exam', label: 'Exams', match: (d) => d.episode === 5 },
    ];

    let activeCountryCat = 'all';
    if (countryFilterEntry) {
      const nonEmptyCats = COUNTRY_CATS.filter((cat) => cat.id === 'all' || countryAllDecks.some(cat.match));
      if (nonEmptyCats.some((c) => c.id === state.campaignCountryCategory)) {
        activeCountryCat = state.campaignCountryCategory;
      } else {
        state.campaignCountryCategory = 'all';
        activeCountryCat = 'all';
      }
      if (els.campaignEpisodeTabs) {
        if (nonEmptyCats.length <= 2) {
          els.campaignEpisodeTabs.innerHTML = '';
          els.campaignEpisodeTabs.classList.add('hidden');
        } else {
          els.campaignEpisodeTabs.classList.remove('hidden');
          els.campaignEpisodeTabs.innerHTML = nonEmptyCats
            .map((cat) => {
              const cnt = cat.id === 'all' ? countryAllDecks.length : countryAllDecks.filter(cat.match).length;
              return `<button type="button" class="episode-tab ${activeCountryCat === cat.id ? 'active' : ''}" data-country-cat="${cat.id}">${cat.label} <span class="tab-cnt">${cnt}</span></button>`;
            })
            .join('');
          els.campaignEpisodeTabs.querySelectorAll('[data-country-cat]').forEach((btn) => {
            btn.addEventListener('click', () => {
              state.campaignCountryCategory = btn.dataset.countryCat || 'all';
              renderCampaignUI();
            });
          });
        }
      }
    } else if (els.campaignEpisodeTabs && state.episodes.length) {
      els.campaignEpisodeTabs.classList.remove('hidden');
      const EP_LABELS = { 1: 'Basics', 2: 'Overviews', 3: '2-Digit', 4: '3-Digit', 5: 'Exams', 6: 'Essentials' };
      const EP_ORDER = [6, 1, 2, 3, 4, 5];
      const orderedEps = EP_ORDER.map((id) => state.episodes.find((ep) => ep.id === id)).filter(Boolean);
      const reviewLabel = dueDecks.length > 0 ? `↻ Review (${dueDecks.length})` : '↻ Review';
      els.campaignEpisodeTabs.innerHTML =
        `<button type="button" class="episode-tab ${!isReviewMode && isCoreOnly ? 'active' : ''}" data-ep-id="core" title="The most useful decks to start with">Start here</button>` +
        orderedEps
          .map(
            (ep) =>
              `<button type="button" class="episode-tab ${!isReviewMode && !isCoreOnly && state.activeEpisode === ep.id ? 'active' : ''}" data-ep-id="${ep.id}" title="${ep.name}">${EP_LABELS[ep.id] || ep.shortLabel || `Ep ${ep.id}`}</button>`
          )
          .join('') +
        `<button type="button" class="episode-tab episode-tab-review ${isReviewMode ? 'active' : ''} ${dueDecks.length > 0 ? 'has-due' : ''}" data-ep-id="review" title="Spaced-repetition refresh &amp; suggested next decks">${reviewLabel}</button>`;
      els.campaignEpisodeTabs.querySelectorAll('[data-ep-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.campaignCountrySlug = null;
          state.campaignCountryCategory = 'all';
          if (btn.dataset.epId === 'review') {
            state.campaignViewMode = state.campaignViewMode === 'review' ? 'default' : 'review';
          } else {
            state.campaignViewMode = 'default';
            if (btn.dataset.epId === 'core') {
              state.campaignScope = 'core';
            } else {
              state.campaignScope = 'all';
              state.activeEpisode = Number(btn.dataset.epId);
            }
          }
          renderCampaignUI();
        });
      });
    }

    const deckStats = state.progress.decks || {};
    const renderDeckCardMarkup = (d, { showBadgeEpi = false, showTierTags = false, wrapReview = '' } = {}) => {
      const prog = deckStats[d.id];
      const stars = prog?.stars || 0;
      const cleared = (prog?.clears || 0) > 0;
      const freshness = getDeckFreshness(prog);
      const isFading = freshness === 'fading';
      const isActive = state.activeDeckId === d.id;
      const badgeLabel = showBadgeEpi ? `E${d.episode}·${d.levelNum}` : `Lv ${d.levelNum}`;
      const timeText = prog?.bestTimeMs ? formatDurationMs(prog.bestTimeMs) : `${prog?.bestAcc || 0}%`;
      const tierTag = showTierTags && d.evTierBadge === 'core'
        ? '<span class="deck-tier-pill tier-core">Core</span>'
        : showTierTags && d.evTierBadge === 'useful'
          ? '<span class="deck-tier-pill tier-useful">Useful</span>'
          : '';
      const subParts = [];
      if (d.regionLabel) subParts.push(escapeHtml(d.regionLabel));
      subParts.push(escapeHtml(d.subtitle));
      if (prog && (cleared || prog.muted)) subParts.push(escapeHtml(formatNextDueLabel(prog)));
      const commRating = state.deckRatings?.[d.id];
      if (commRating && commRating.count > 0) {
        const rAvg = Number(commRating.avg).toFixed(1);
        const rCnt = commRating.count;
        subParts.push(
          `<span class="deck-comm-rating" title="Community usefulness rating: ${rAvg} / 5 (${rCnt} ${rCnt === 1 ? 'vote' : 'votes'})">★ ${rAvg} (${rCnt})</span>`
        );
      }
      const cardHtml = `
        <button type="button" class="level-card ${isActive ? 'is-active' : ''} ${cleared ? 'is-cleared' : ''} ${isFading ? 'is-fading' : ''}" data-deck-id="${d.id}">
          <span class="level-card-left">
            <span class="level-num-badge">${badgeLabel}</span>
            <span>${d.flag || ''}</span>
            <span class="level-card-titles">
              <span class="level-card-name"><span class="level-card-name-text">${d.title}</span>${tierTag}</span>
              <span class="level-card-sub">${subParts.join(' · ')}</span>
            </span>
          </span>
          <span class="level-card-right">
            <span class="level-stars">${renderStarsMarkup(stars)}</span>
            ${isFading ? '<span class="due-pill">↻ Due</span>' : prog ? `<span class="level-time">${timeText}</span>` : ''}
          </span>
        </button>
      `;
      if (!wrapReview) return cardHtml;
      return `<div class="review-card-wrap">${cardHtml}${wrapReview}</div>`;
    };

    let visibleDecks = [];

    const getCountryRank = (slug) =>
      slug === 'world' ? 1000 : state.liveCountryRank?.get(slug) ?? DEFAULT_RANK_BY_SLUG.get(slug) ?? 999;

    if (q) {
      visibleDecks = searchDecks(state.decks, state.campaignSearch);
      if (els.startSpeedrunBtn) {
        els.startSpeedrunBtn.classList.remove('hidden');
        els.startSpeedrunBtn.textContent = '⚡ Speedrun this set';
      }
      if (els.campaignEpisodeSummary) {
        els.campaignEpisodeSummary.innerHTML = `
          <strong>🔍 Search results</strong>
          <span class="muted">${visibleDecks.length} ${visibleDecks.length === 1 ? 'deck' : 'decks'} across all episodes</span>
        `;
      }
    } else if (countryFilterEntry) {
      const catDef = COUNTRY_CATS.find((c) => c.id === activeCountryCat) || COUNTRY_CATS[0];
      visibleDecks = activeCountryCat === 'all' ? countryAllDecks : countryAllDecks.filter(catDef.match);
      const cleared = visibleDecks.filter((d) => (deckStats[d.id]?.clears || 0) > 0).length;
      const stars = visibleDecks.reduce((acc, d) => acc + (deckStats[d.id]?.stars || 0), 0);
      if (els.startSpeedrunBtn) {
        els.startSpeedrunBtn.classList.add('hidden');
      }
      if (els.campaignEpisodeSummary) {
        const catSuffix = activeCountryCat === 'all' ? '' : ` · ${catDef.label}`;
        els.campaignEpisodeSummary.innerHTML = `
          <div class="campaign-filter-bar">
            <div>
              <strong>${countryFilterEntry.flag || ''} ${countryFilterEntry.shortName || countryFilterEntry.country}${catSuffix}</strong>
              <span class="muted">${cleared}/${visibleDecks.length} cleared · ★ ${stars}/${visibleDecks.length * 3}</span>
            </div>
            <button type="button" class="link-btn" id="clearCountryDeckFilterBtn">← All countries</button>
          </div>
        `;
        document.getElementById('clearCountryDeckFilterBtn')?.addEventListener('click', () => {
          state.campaignCountrySlug = null;
          state.campaignCountryCategory = 'all';
          renderCampaignUI();
        });
      }
    } else if (isReviewMode) {
      const suggested = getSuggestedDecks(state.decks, deckStats);
      const mutedDecks = getMutedDecks(state.decks, deckStats);
      if (els.startSpeedrunBtn) {
        els.startSpeedrunBtn.classList.add('hidden');
      }
      if (els.campaignEpisodeSummary) {
        const mutedNote = mutedDecks.length ? ` · ${mutedDecks.length} hidden` : '';
        els.campaignEpisodeSummary.innerHTML = `
          <div class="campaign-filter-bar">
            <div>
              <strong>↻ Review &amp; Suggested Next</strong>
              <span class="muted">${dueDecks.length} due · ${suggested.length} suggested${mutedNote}</span>
            </div>
            <button type="button" class="link-btn" id="clearReviewFilterBtn">← Back</button>
          </div>
        `;
        document.getElementById('clearReviewFilterBtn')?.addEventListener('click', () => {
          state.campaignViewMode = 'default';
          renderCampaignUI();
        });
      }

      if (!els.campaignLevelList) return;
      const dueSectionHtml = dueDecks.length
        ? dueDecks
            .map((d) =>
              renderDeckCardMarkup(d, {
                showBadgeEpi: true,
                showTierTags: true,
                wrapReview: `
                  <div class="review-action-row">
                    <button type="button" class="review-action-btn" data-srs-action="snooze7" data-srs-deck="${d.id}" title="Snooze reminder for 7 days">Later (+7d)</button>
                    <button type="button" class="review-action-btn" data-srs-action="snooze30" data-srs-deck="${d.id}" title="Snooze reminder for 30 days">+30d</button>
                    <button type="button" class="review-action-btn is-mute" data-srs-action="mute" data-srs-deck="${d.id}" title="Mark as known — hide from reminders forever">✓ Done forever</button>
                  </div>
                `,
              })
            )
            .join('')
        : `<div class="search-empty">All caught up — no decks overdue!</div>`;

      const suggestedSectionHtml = suggested.length
        ? suggested
            .map(({ deck: d, reason }) =>
              renderDeckCardMarkup(d, {
                showBadgeEpi: true,
                showTierTags: true,
                wrapReview: `
                  <div class="review-action-row">
                    <span class="review-reason-pill">${reason}</span>
                    <div class="mini-links">
                      <button type="button" class="review-action-btn" data-srs-action="snooze14" data-srs-deck="${d.id}" title="Ask again in 14 days">Later (+14d)</button>
                      <button type="button" class="review-action-btn is-mute" data-srs-action="mute" data-srs-deck="${d.id}" title="Skip and never suggest this deck">✕ Skip forever</button>
                    </div>
                  </div>
                `,
              })
            )
            .join('')
        : `<div class="search-empty">No suggestions right now — browse episodes to pick any deck.</div>`;

      const mutedSectionHtml = mutedDecks.length
        ? `
          <button type="button" id="toggleMutedDecksBtn" class="review-muted-toggle">
            ${mutedDecks.length} hidden / done forever · ${state.showMutedDecks ? 'Hide' : 'Show'}
          </button>
          ${
            state.showMutedDecks
              ? mutedDecks
                  .map((d) =>
                    renderDeckCardMarkup(d, {
                      showBadgeEpi: true,
                      showTierTags: false,
                      wrapReview: `
                        <div class="review-action-row">
                          <span class="review-reason-pill">Hidden from reminders</span>
                          <button type="button" class="review-action-btn" data-srs-action="unmute" data-srs-deck="${d.id}">↺ Restore</button>
                        </div>
                      `,
                    })
                  )
                  .join('')
              : ''
          }
        `
        : '';

      els.campaignLevelList.innerHTML = `
        <div class="review-section-head">↻ Due for Refresh (${dueDecks.length})</div>
        ${dueSectionHtml}
        <div class="review-section-head">✨ Suggested Next (${suggested.length})</div>
        ${suggestedSectionHtml}
        ${mutedSectionHtml}
      `;

      els.campaignLevelList.querySelectorAll('[data-deck-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          stopSpeedrun({ rerender: false });
          startDeck(btn.dataset.deckId, { updateUrl: true });
          if (isMobileViewport()) {
            state.learnSheet?.setSnap('peek');
          }
        });
      });

      els.campaignLevelList.querySelectorAll('[data-srs-action]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const deckId = btn.dataset.srsDeck;
          const action = btn.dataset.srsAction;
          if (!deckId || !action) return;
          if (!state.progress.decks) state.progress.decks = {};
          const prev = state.progress.decks[deckId] || {};
          if (action === 'snooze7') state.progress.decks[deckId] = snoozeDeck(prev, 7);
          else if (action === 'snooze14') state.progress.decks[deckId] = snoozeDeck(prev, 14);
          else if (action === 'snooze30') state.progress.decks[deckId] = snoozeDeck(prev, 30);
          else if (action === 'mute') state.progress.decks[deckId] = muteDeck(prev);
          else if (action === 'unmute') state.progress.decks[deckId] = unmuteDeck(prev);
          saveProgress(state.progress);
          renderCampaignUI();
        });
      });

      document.getElementById('toggleMutedDecksBtn')?.addEventListener('click', () => {
        state.showMutedDecks = !state.showMutedDecks;
        renderCampaignUI();
      });
      return;
    } else if (isCoreOnly) {
      const coreDecks = state.decks
        .filter((d) => d.evTierBadge === 'core')
        .sort(
          (a, b) =>
            (a.episode === 6 ? 1.5 : a.episode) - (b.episode === 6 ? 1.5 : b.episode) ||
            getCountryRank(a.slug) - getCountryRank(b.slug) ||
            a.levelNum - b.levelNum
        );
      const coreCleared = coreDecks.filter((d) => (deckStats[d.id]?.clears || 0) > 0).length;
      const coreStars = coreDecks.reduce((acc, d) => acc + (deckStats[d.id]?.stars || 0), 0);
      if (els.startSpeedrunBtn) {
        els.startSpeedrunBtn.classList.remove('hidden');
        els.startSpeedrunBtn.textContent = '⚡ Speedrun this set';
      }
      if (els.campaignEpisodeSummary) {
        els.campaignEpisodeSummary.innerHTML = `
          <strong>🔥 Core Essentials</strong>
          <span class="muted">${coreCleared}/${coreDecks.length} cleared · ★ ${coreStars}/${coreDecks.length * 3} · Most useful GeoGuessr decks</span>
        `;
      }
      visibleDecks = coreDecks;
    } else {
      if (!state.episodes.length || !els.campaignEpisodeTabs) return;
      const activeEp = state.episodes.find((ep) => ep.id === state.activeEpisode) || state.episodes[0];
      if (els.startSpeedrunBtn) {
        els.startSpeedrunBtn.classList.remove('hidden');
        els.startSpeedrunBtn.textContent = '⚡ Speedrun this set';
      }
      const rawEpDecks = state.decks.filter((d) => d.episode === activeEp.id);
      const epDecks =
        activeEp.id === 1 || activeEp.id === 2 || activeEp.id === 5
          ? [...rawEpDecks].sort((a, b) => getCountryRank(a.slug) - getCountryRank(b.slug) || a.levelNum - b.levelNum)
          : rawEpDecks;
      const clearedCount = epDecks.filter((d) => (deckStats[d.id]?.clears || 0) > 0).length;
      const earnedStars = epDecks.reduce((acc, d) => acc + (deckStats[d.id]?.stars || 0), 0);

      if (els.campaignEpisodeSummary) {
        const sr = state.progress.speedruns?.[`ep:${activeEp.id}`];
        const srText = sr?.bestCleared
          ? ` · ⚡ ${sr.bestCleared}/${epDecks.length}${sr.bestTimeMs ? ` (${formatDurationMs(sr.bestTimeMs)})` : ''}`
          : '';
        els.campaignEpisodeSummary.innerHTML = `
          <strong>${activeEp.name}</strong>
          <span class="muted">${clearedCount}/${epDecks.length} cleared · ★ ${earnedStars}/${epDecks.length * 3}${srText}</span>
        `;
      }

      visibleDecks = epDecks;
    }

    if (!els.campaignLevelList) return;
    if (visibleDecks.length === 0) {
      els.campaignLevelList.innerHTML = `<div class="search-empty">No levels match "${state.campaignSearch}"</div>`;
      return;
    }

    const showTierTags = !isCoreOnly || Boolean(q) || Boolean(countryFilterEntry);
    const showBadgeEpi = isCoreOnly || Boolean(q) || Boolean(countryFilterEntry);
    els.campaignLevelList.innerHTML = visibleDecks
      .map((d) => renderDeckCardMarkup(d, { showBadgeEpi, showTierTags }))
      .join('');

    els.campaignLevelList.querySelectorAll('[data-deck-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stopSpeedrun({ rerender: false });
        startDeck(btn.dataset.deckId, { updateUrl: true });
        if (isMobileViewport()) {
          state.learnSheet?.setSnap('peek');
        }
      });
    });
  }

  async function startDeck(deckId, { updateUrl = true, keepSpeedrun = false, panelMode = null, scopeCountry = false } = {}) {
    await ensureDecksLoaded();
    if (!keepSpeedrun) {
      stopSpeedrun({ rerender: false });
    }
    const deck = state.decks.find((d) => d.id === deckId);
    if (!deck) return;
    const isWorldCc = deck.selector.type === 'world-calling-codes';
    const entry = isWorldCc
      ? WORLD_CALLING_CODES_ENTRY
      : state.countries.find((c) => c.slug === deck.selector.slug);
    if (!entry) return;
    const loadSeq = ++state.countryLoadSeq;

    if (panelMode === 'custom' || panelMode === 'campaign' || panelMode === 'calling') {
      if (state.learnPanelMode === 'millionaire') stopMillionaireTimers();
      state.learnPanelMode = panelMode;
    } else if (state.learnPanelMode === 'millionaire') {
      state.learnPanelMode = 'campaign';
      stopMillionaireTimers();
    }
    if (scopeCountry && !isWorldCc) {
      state.campaignCountrySlug = entry.slug;
      state.campaignCountryCategory = 'all';
      state.campaignViewMode = 'default';
      state.campaignSearch = '';
      if (els.campaignSearchInput) els.campaignSearchInput.value = '';
    }
    const fetchedQuiz = await fetchQuizForEntry(entry);
    if (loadSeq !== state.countryLoadSeq) return;
    state.activeDeckId = deck.id;
    state.activeEpisode = deck.episode;
    state.countryEntry = entry;
    state.quiz = fetchedQuiz;
    state.prefixLen = deck.selector.prefixLen;
    state.level = deck.selector.level;
    state.scopePrefix = deck.kind === 'subzones' ? deck.id.split(':')[2] || null : null;
    state.groups = buildGroups(getScopedFeatures(), state.prefixLen);
    state.activePrefix = 'all';

    if (els.quizCountrySelect) {
      els.quizCountrySelect.value = isWorldCc ? '' : entry.slug;
    }

    renderExploreChrome();
    renderSidebar();
    setupQuiz(deck.selector.prefixes, deck);
    renderCampaignUI();

    if (state.tab !== 'learn') {
      await setTab('learn', { updateUrl });
    } else {
      if (updateUrl) {
        setRoute({ tab: 'learn', slug: isWorldCc ? 'world' : entry.slug, deckId: deck.id });
      }
      renderQuizMap(true);
      startQuizTimer();
    }
  }


  async function switchLearnMode(mode) {
    const prevMode = state.learnPanelMode;
    state.learnPanelMode = mode === 'custom' ? 'custom' : mode === 'calling' ? 'calling' : 'campaign';
    if (state.learnPanelMode === 'campaign' && prevMode === 'custom' && state.countryEntry?.slug && !state.campaignCountrySlug && !state.campaignSearch) {
      state.campaignCountrySlug = state.countryEntry.slug;
      state.campaignViewMode = 'default';
    }
    if (state.learnPanelMode === 'custom' || state.learnPanelMode === 'calling') {
      stopSpeedrun({ rerender: false });
    }
    stopMillionaireTimers();

    renderCampaignUI();

    if (isMobileViewport() && els.learnSheet?.dataset.snap === 'peek') {
      state.learnSheet?.setSnap('half');
    }

    if (state.tab === 'learn') {
      renderQuizHUD();
      renderQuizMap(true);
      if (!state.quizPeeking && state.quizState?.queue.length && state.quizState.finishedMs === null) {
        startQuizTimer();
      }
    }
  }


  function bindEvents() {
    els.learnBackToDecksBtn?.addEventListener('click', () => {
      switchLearnMode('campaign');
    });

    els.campaignCountryClearBtn?.addEventListener('click', () => {
      state.campaignCountrySlug = null;
      state.campaignCountryCategory = 'all';
      state.campaignViewMode = 'default';
      renderCampaignUI();
    });

    els.openCustomScopeBtn?.addEventListener('click', async () => {
      const targetSlug = state.campaignCountrySlug || (state.countryEntry?.slug !== 'world' ? state.countryEntry?.slug : null);
      if (targetSlug && state.countryEntry?.slug !== targetSlug) {
        await loadCountry(targetSlug, { targetTab: 'learn', animateFit: false });
      }
      switchLearnMode('custom');
    });

    els.openCallingCodesBtn?.addEventListener('click', () => {
      switchLearnMode('calling');
    });

    els.learnModeTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        switchLearnMode(btn.dataset.learnMode || 'campaign');
      });
    });

    els.launchMillionaireBtn?.addEventListener('click', () => {
      switchLearnMode('millionaire');
    });

    els.quizDirectionBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextDir = btn.dataset.quizDir || 'code-to-map';
        if (nextDir === state.quizDirection) return;
        state.quizDirection = nextDir;
        renderCampaignUI();
        const qs = state.quizState;
        if (qs) {
          const deck = qs.deckId ? state.decks.find((d) => d.id === qs.deckId) : null;
          setupQuiz([...qs.selectedPrefixes], deck);
        }
      });
    });

    els.campaignScopeBtns?.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextScope = btn.dataset.campaignScope === 'all' ? 'all' : 'core';
        if (nextScope === state.campaignScope) return;
        state.campaignScope = nextScope;
        renderCampaignUI();
      });
    });

    els.startSpeedrunBtn?.addEventListener('click', () => {
      startEpisodeSpeedrun(state.activeEpisode || 1, { coreOnly: state.campaignScope === 'core' });
    });

    els.refreshDueBtn?.addEventListener('click', () => {
      state.campaignViewMode = state.campaignViewMode === 'review' ? 'default' : 'review';
      if (state.campaignViewMode === 'review') {
        state.campaignCountrySlug = null;
        state.campaignSearch = '';
        if (els.campaignSearchInput) els.campaignSearchInput.value = '';
      }
      renderCampaignUI();
    });


    els.campaignCountrySelect?.addEventListener('change', (e) => {
      state.campaignCountrySlug = e.target.value || null;
      state.campaignCountryCategory = 'all';
      state.campaignSearch = '';
      if (els.campaignSearchInput) els.campaignSearchInput.value = '';
      state.campaignViewMode = 'default';
      renderCampaignUI();
    });

    els.campaignSearchInput?.addEventListener('input', (e) => {
      state.campaignCountrySlug = null;
      state.campaignCountryCategory = 'all';
      state.campaignViewMode = 'default';
      state.campaignSearch = e.target.value;
      renderCampaignUI();
    });


    els.learnBackExploreBtn?.addEventListener('click', () => {
      setTab('explore', { updateUrl: true });
    });

  }

  return {
    renderStarsMarkup,
    renderDeckRatingWidget,
    bindDeckRatingEvents,
    renderQuizLevelBanner,
    fetchDeckRatings,
    findMatchingDeckForExplore,
    getNextCampaignDeck,
    renderCampaignUI,
    startDeck,
    switchLearnMode,
    bindEvents,
  };
}
