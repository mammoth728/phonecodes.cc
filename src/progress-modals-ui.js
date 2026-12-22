import { parseRoute, setRoute } from './router.js';
import { getDueDecks } from './srs.js';
import { createPollWidgetController, loadVotedPairs } from './poll.js';
import {
  GEO_STORAGE_HIGHSCORES_KEY,
  GEO_STORAGE_RECENT_KEYS,
  STORAGE_HIGHSCORES_KEY,
  STORAGE_PLAYER_NAME_KEY,
  STORAGE_RECENT_KEYS,
} from './millionaire-shared.js';
import {
  CREATOR_PROFILE_URL,
  formatDurationMs,
  loadProgress,
  STORAGE_PROGRESS_KEY,
} from './app-helpers.js';

export function createProgressModalsUI({
  state,
  els,
  deps,
}) {
  const {
    setTab,
    applyLivePollOrder,
    renderCampaignUI,
    renderArcadeTable,
    renderSidebar,
    startDeck,
    startEpisodeSpeedrun,
    loadCountry,
  } = deps;

  const pollUiState = {
    skippedKeys: new Set(),
    standingsOpen: true,
    source: 'modal',
    votesThisSession: 0,
  };

  const modalPollController = createPollWidgetController({
    getCountries: () => state.countries,
    skippedKeys: pollUiState.skippedKeys,
    getSource: () => pollUiState.source || 'modal',
    shouldRefreshStandings: () => pollUiState.standingsOpen,
    onVoted: (res) => {
      pollUiState.votesThisSession += 1;
      applyLivePollOrder(res);
    },
    elements: {
      cardA: els.pollCardA,
      cardB: els.pollCardB,
      flagA: els.pollFlagA,
      nameA: els.pollNameA,
      codeA: els.pollCodeA,
      flagB: els.pollFlagB,
      nameB: els.pollNameB,
      codeB: els.pollCodeB,
      tieBtn: els.pollTieBtn,
      skipBtn: els.pollSkipBtn,
      statusEl: els.pollStatusText,
      standingsEl: els.pollStandingsBox,
    },
  });

  function openPollModal(source = 'modal') {
    pollUiState.source = source;
    modalPollController.loadPair();
    const votedCount = loadVotedPairs().size;
    modalPollController.setStatus(
      votedCount
        ? `You've voted on ${votedCount} pair${votedCount === 1 ? '' : 's'} so far — thanks!`
        : 'Pick whichever country is easier to find useful area codes in.'
    );
    els.pollModal?.classList.remove('hidden');
    els.pollStandingsBox?.classList.toggle('hidden', !pollUiState.standingsOpen);
    if (pollUiState.standingsOpen) modalPollController.refreshStandings();
  }

  function closePollModal() {
    els.pollModal?.classList.add('hidden');
  }

  let routeBeforeCredits = null;

  function setCreditsTab(tab = 'credits') {
    const isHood = tab === 'hood';
    els.creditsPaneMain?.classList.toggle('hidden', isHood);
    els.creditsPaneHood?.classList.toggle('hidden', !isHood);
    els.creditsTabBtns?.forEach((btn) => {
      const active = (btn.dataset.creditsTab || 'credits') === (isHood ? 'hood' : 'credits');
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    const card = els.creditsModal?.querySelector('.credits-card');
    if (card) card.scrollTop = 0;
  }

  function openCreditsModal({ tab = 'credits', updateUrl = true } = {}) {
    const isHood = tab === 'hood';
    setCreditsTab(isHood ? 'hood' : 'credits');
    if (updateUrl) {
      const cur = parseRoute();
      if (cur.tab !== 'about' && cur.tab !== 'hood') routeBeforeCredits = cur;
      setRoute({ tab: isHood ? 'hood' : 'about' });
    }
    els.creditsModal?.classList.remove('hidden');
  }

  function closeCreditsModal({ updateUrl = true } = {}) {
    els.creditsModal?.classList.add('hidden');
    const curTab = parseRoute().tab;
    if (updateUrl && (curTab === 'about' || curTab === 'hood')) {
      setRoute(routeBeforeCredits || { tab: 'explore', slug: null, path: [] }, { replace: true });
      routeBeforeCredits = null;
    }
  }

  function getLocalStorageSummary() {
    const deckCount = Object.keys(state.progress.decks || {}).length;
    const speedrunCount = Object.keys(state.progress.speedruns || {}).length;
    const xp = Number(state.progress.xp) || 0;

    let millRunsCount = 0;
    let millRecentCount = 0;
    let noteKeys = [];
    try {
      const scores = JSON.parse(localStorage.getItem(STORAGE_HIGHSCORES_KEY) || '[]');
      if (Array.isArray(scores)) millRunsCount = scores.length;
    } catch {
      millRunsCount = 0;
    }
    try {
      const recent = JSON.parse(localStorage.getItem(STORAGE_RECENT_KEYS) || '[]');
      if (Array.isArray(recent)) millRecentCount = recent.length;
    } catch {
      millRecentCount = 0;
    }
    try {
      noteKeys = Object.keys(localStorage).filter(
        (k) => k.startsWith('lpc_note_') && String(localStorage.getItem(k) || '').trim() !== ''
      );
    } catch {
      noteKeys = [];
    }

    return {
      deckCount,
      speedrunCount,
      xp,
      millRunsCount,
      millRecentCount,
      noteCount: noteKeys.length,
    };
  }

  function resetLocalData({ progress = false, millionaire = false, notes = false }) {
    const cleared = [];
    if (progress) {
      try {
        localStorage.removeItem(STORAGE_PROGRESS_KEY);
      } catch {
        // Ignore storage errors
      }
      state.progress = loadProgress();
      renderCampaignUI();
      cleared.push('Campaign & Quiz Progress');
    }
    if (millionaire) {
      try {
        localStorage.removeItem(STORAGE_HIGHSCORES_KEY);
        localStorage.removeItem(STORAGE_PLAYER_NAME_KEY);
        localStorage.removeItem(STORAGE_RECENT_KEYS);
        localStorage.removeItem(GEO_STORAGE_HIGHSCORES_KEY);
        localStorage.removeItem(GEO_STORAGE_RECENT_KEYS);
      } catch {
        // Ignore storage errors
      }
      if (state.millionaire) {
        state.millionaire.recentKeys = new Set();
      }
      renderArcadeTable();
      cleared.push('Millionaire Highscores & History');
    }
    if (notes) {
      try {
        for (const k of Object.keys(localStorage)) {
          if (k.startsWith('lpc_note_')) localStorage.removeItem(k);
        }
      } catch {
        // Ignore storage errors
      }
      if (state.countryEntry) renderSidebar();
      cleared.push('Study Notes');
    }
    return cleared;
  }

  function openFeedbackFor(slug = '', code = '') {
    state.feedbackDraft = {
      category: code ? 'boundary' : 'idea',
      countrySlug: slug || '',
      areaCode: code || '',
      handle: '',
    };
    setTab('progress', { updateUrl: true }).then(() => {
      requestAnimationFrame(() => {
        document.getElementById('improveFeedbackCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        document.getElementById('feedbackMessageInput')?.focus();
      });
    });
  }

  /* Progress Tab: Mastery FIRST + Help Improve AreaCodes GG (1-box Feedback + Community Poll) + Local Data */
  function renderProgressView({ resetStatus = '', feedbackStatus = '', feedbackOk = true } = {}) {
    if (!els.progressContent) return;
    const storageSummary = getLocalStorageSummary();
    const quizzedEntries = Object.entries(state.progress.countries || {});
    const deckStats = state.progress.decks || {};
    const speedrunStats = state.progress.speedruns || {};
    const levelNum = Math.floor((state.progress.xp || 0) / 250) + 1;

    const totalStarsEarned = state.decks.reduce((acc, d) => acc + (deckStats[d.id]?.stars || 0), 0);
    const totalStarsPossible = state.decks.length * 3;
    const totalCleared = state.decks.filter((d) => (deckStats[d.id]?.clears || 0) > 0).length;
    const dueDecks = getDueDecks(state.decks, deckStats);

    const pollVotedCount = loadVotedPairs().size;
    const draft = state.feedbackDraft || { category: 'idea', countrySlug: '', areaCode: '' };
    const draftCountry = draft.countrySlug
      ? state.countries.find((c) => c.slug === draft.countrySlug)
      : null;
    const contextLabel = [
      draftCountry ? `${draftCountry.flag || ''} ${draftCountry.shortName || draftCountry.country}` : '',
      draft.areaCode || '',
    ]
      .filter(Boolean)
      .join(' · ');

    const episodeCardsHtml = state.episodes
      .map((ep) => {
        const epDecks = state.decks.filter((d) => d.episode === ep.id);
        const epCleared = epDecks.filter((d) => (deckStats[d.id]?.clears || 0) > 0).length;
        const epStars = epDecks.reduce((acc, d) => acc + (deckStats[d.id]?.stars || 0), 0);
        const pct = epDecks.length ? Math.round((epCleared / epDecks.length) * 100) : 0;
        const sr = speedrunStats[`ep:${ep.id}`];
        const srLine = sr?.bestCleared
          ? ` · ⚡ PB ${sr.bestCleared}/${epDecks.length}${sr.bestTimeMs ? ` (${formatDurationMs(sr.bestTimeMs)})` : ''}`
          : '';
        const firstUnfinished = epDecks.find((d) => !(deckStats[d.id]?.clears > 0)) || epDecks[0];
        return `
          <div class="progress-card">
            <div class="progress-card-top">
              <span>${ep.name}</span>
              <span class="calling-badge">★ ${epStars}/${epDecks.length * 3}</span>
            </div>
            <span class="muted small-text">${epCleared} / ${epDecks.length} cleared${srLine}</span>
            <div class="ep-bar-track"><div class="ep-bar-fill" style="width:${pct}%"></div></div>
            <div class="progress-card-actions">
              <button type="button" class="btn btn-primary btn-xs" data-prog-deck="${firstUnfinished?.id || ''}">
                ${epCleared > 0 ? `Continue Lv ${firstUnfinished?.levelNum || 1}` : 'Start Episode'}
              </button>
              <button type="button" class="btn btn-speedrun btn-xs" data-prog-speedrun="${ep.id}">⚡ Speedrun</button>
            </div>
          </div>
        `;
      })
      .join('');

    const cardsHtml =
      quizzedEntries.length > 0
        ? quizzedEntries
            .sort((a, b) => (b[1].bestAcc || 0) - (a[1].bestAcc || 0))
            .map(([slug, stats]) => {
              const c = state.countries.find((x) => x.slug === slug);
              if (!c) return '';
              const timeLabel = stats.bestTimeMs ? ` · Best ${formatDurationMs(stats.bestTimeMs)}` : '';
              return `
                <div class="progress-card">
                  <div class="progress-card-top">
                    <span>${c.flag || ''} ${c.shortName || c.country}</span>
                    <span class="calling-badge">${stats.bestAcc}%</span>
                  </div>
                  <span class="muted small-text">${stats.rounds || 1} round${(stats.rounds || 1) > 1 ? 's' : ''}${timeLabel}</span>
                  <div class="progress-card-actions">
                    <button type="button" class="btn btn-xs" data-prog-explore="${slug}">Atlas</button>
                    <button type="button" class="btn btn-primary btn-xs" data-prog-play="${slug}">Train</button>
                  </div>
                </div>
              `;
            })
            .join('')
        : `<div class="milestone-note-card">
            <strong>No runs recorded yet</strong>
            <p class="muted small-text">Jump into Core Essentials in Train to start earning stars and split times.</p>
            <div style="margin-top:10px;">
              <button type="button" id="progressStartBtn" class="btn btn-primary btn-xs">Start Core Essentials · Lv 1 (🇧🇷 Brazil)</button>
            </div>
          </div>`;

    els.progressContent.innerHTML = `
      <div class="progress-hero">
        <div>
          <h1>📊 Campaign &amp; Mastery Progress</h1>
          <p class="muted small-text" style="margin:0;">${state.decks.length} levels across ${state.episodes.length} episodes · Fading Stars spaced repetition.</p>
        </div>
        <div class="progress-stats-row">
          <div class="progress-stat-pill">
            <strong>★ ${totalStarsEarned}</strong>
            <span class="small-text muted">/ ${totalStarsPossible} Stars</span>
          </div>
          <div class="progress-stat-pill">
            <strong>${totalCleared} / ${state.decks.length}</strong>
            <span class="small-text muted">Cleared</span>
          </div>
          <div class="progress-stat-pill">
            <strong>${dueDecks.length}</strong>
            <span class="small-text muted">Due Refresh</span>
          </div>
          <div class="progress-stat-pill">
            <strong>${state.progress.xp || 0}</strong>
            <span class="small-text muted">XP (Lv ${levelNum})</span>
          </div>
        </div>
      </div>

      <h2 style="margin:0;font-size:15px;">Episodes &amp; Speedruns</h2>
      <div class="episode-progress-grid">${episodeCardsHtml}</div>
      <h2 style="margin:4px 0 0;font-size:15px;">Countries Practiced (${quizzedEntries.length} / ${state.countries.length})</h2>
      <div class="progress-grid">${cardsHtml}</div>

      <h2 class="improve-subhead">🛠️ Help Improve phonecodes.cc</h2>

      <section id="improveFeedbackCard" class="improve-section-card" aria-label="Send feedback">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <p class="muted small-text" style="margin:0;">
            <strong style="color:var(--text);">Send feedback</strong> — wrong boundary, bad ranking, bug, or idea? Drop a quick note:
          </p>
          ${
            contextLabel
              ? `<span id="feedbackContextPill" class="feedback-context-pill">
                   <span>${contextLabel}</span>
                   <button type="button" id="feedbackContextClearBtn" class="feedback-context-clear" aria-label="Clear context">✕</button>
                 </span>`
              : ''
          }
        </div>
        <form id="improveFeedbackForm" style="display:flex;flex-direction:column;gap:8px;">
          <div class="feedback-compact-row">
            <textarea id="feedbackMessageInput" class="feedback-textarea" rows="2" maxlength="600" placeholder="Quick note (5–600 chars)…"></textarea>
            <button type="submit" id="feedbackSubmitBtn" class="btn btn-primary btn-xs" style="height:36px;padding:0 14px;">Send</button>
          </div>
          <span id="feedbackStatusText" class="feedback-status ${feedbackStatus ? (feedbackOk ? 'ok' : 'err') : 'hidden'}" aria-live="polite">${feedbackStatus}</span>
        </form>
      </section>

      <section id="improvePollSection" class="improve-section-card" aria-label="Community Findability Poll">
        <div>
          <h3 style="margin:0 0 3px;font-size:14.5px;">🗳️ Community Poll: Where Are Phone Codes Easier to Find?</h3>
          <p class="muted small-text" style="margin:0;">In a moving GeoGuessr game, where is it easier to spot a useful geographic area code (vs mobile/toll-free noise)? Standings update live.</p>
        </div>
        <div class="improve-poll-grid">
          <div>
            <div class="poll-pair-grid">
              <button type="button" id="improvePollCardA" class="poll-country-card">
                <span id="improvePollFlagA" class="poll-flag">🇦🇷</span>
                <span id="improvePollNameA" class="poll-name">Argentina</span>
                <span id="improvePollCodeA" class="poll-code">+54</span>
              </button>
              <div class="poll-vs" aria-hidden="true">vs</div>
              <button type="button" id="improvePollCardB" class="poll-country-card">
                <span id="improvePollFlagB" class="poll-flag">🇷🇺</span>
                <span id="improvePollNameB" class="poll-name">Russia</span>
                <span id="improvePollCodeB" class="poll-code">+7</span>
              </button>
            </div>
            <div class="poll-secondary-row">
              <button type="button" id="improvePollTieBtn" class="btn btn-xs btn-secondary">≈ Roughly Equal</button>
              <button type="button" id="improvePollSkipBtn" class="btn btn-xs">Skip / Unsure →</button>
            </div>
            <div id="improvePollStatus" class="poll-status-text muted small-text" aria-live="polite">
              ${pollVotedCount ? `You've voted on ${pollVotedCount} pair${pollVotedCount === 1 ? '' : 's'} so far — thanks!` : 'Pick whichever country is easier to find useful area codes in.'}
            </div>
          </div>
          <div id="improvePollStandings" class="improve-standings-panel">
            <span class="muted small-text">Loading live community standings…</span>
          </div>
        </div>
      </section>

      <section class="data-reset-card" aria-label="Manage Local Data">
        <div class="data-reset-head">
          <div>
            <h2>🧹 Manage / Reset Local Data</h2>
            <p class="muted small-text">Stored locally in your browser via <code>localStorage</code>. Choose specific buckets to reset.</p>
          </div>
        </div>
        <div class="data-reset-list">
          <label class="data-reset-item">
            <input type="checkbox" id="resetProgressChk" />
            <div class="data-reset-copy">
              <strong>Campaign &amp; Quiz Progress</strong>
              <span class="muted small-text">${storageSummary.xp} XP · ${storageSummary.deckCount} level records · ${storageSummary.speedrunCount} speedruns</span>
            </div>
          </label>
          <label class="data-reset-item">
            <input type="checkbox" id="resetMillionaireChk" />
            <div class="data-reset-copy">
              <strong>Millionaire Highscores &amp; History</strong>
              <span class="muted small-text">${storageSummary.millRunsCount} saved run${storageSummary.millRunsCount === 1 ? '' : 's'} (CPU seeds kept) · ${storageSummary.millRecentCount} cooldown Qs</span>
            </div>
          </label>
          <label class="data-reset-item">
            <input type="checkbox" id="resetNotesChk" />
            <div class="data-reset-copy">
              <strong>Personal Study Notes</strong>
              <span class="muted small-text">${storageSummary.noteCount} saved note${storageSummary.noteCount === 1 ? '' : 's'} in Atlas</span>
            </div>
          </label>
        </div>
        <div class="data-reset-actions">
          <button type="button" id="resetSelectedBtn" class="btn btn-xs btn-danger" disabled>Reset Selected…</button>
          <button type="button" id="resetAllBtn" class="btn btn-xs btn-secondary">Reset Everything…</button>
          <span id="resetStatusText" class="data-reset-status ${resetStatus ? '' : 'hidden'}">${resetStatus}</span>
        </div>
        <div id="resetConfirmBox" class="data-reset-confirm hidden" role="alert">
          <span id="resetConfirmText" class="data-reset-confirm-text"></span>
          <div class="data-reset-confirm-btns">
            <button type="button" id="resetConfirmBtn" class="btn btn-xs btn-danger">Confirm Delete</button>
            <button type="button" id="resetCancelBtn" class="btn btn-xs btn-secondary">Cancel</button>
          </div>
        </div>
      </section>
      <div class="creator-footer">
        <button type="button" class="credits-open-btn" data-open-credits>Credits &amp; Disclaimer</button>
        <button type="button" class="credits-open-btn" data-open-credits="hood">Under the Hood</button>
        <a href="${CREATOR_PROFILE_URL}" target="_blank" rel="noopener noreferrer" class="creator-link">
          GeoGuessr Creator ↗
        </a>
      </div>
      <div class="credits-note">Data: geo.emily.bz · HelloQuiz · GADM · GeoNames · libphonenumber · OpenFreeMap</div>
    `;

    // Embedded Poll wiring (shared controller)
    const embeddedPoll = createPollWidgetController({
      getCountries: () => state.countries,
      skippedKeys: pollUiState.skippedKeys,
      getSource: () => 'improve',
      shouldRefreshStandings: () => true,
      onVoted: (res) => {
        pollUiState.votesThisSession += 1;
        applyLivePollOrder(res);
      },
      elements: {
        cardA: document.getElementById('improvePollCardA'),
        cardB: document.getElementById('improvePollCardB'),
        flagA: document.getElementById('improvePollFlagA'),
        nameA: document.getElementById('improvePollNameA'),
        codeA: document.getElementById('improvePollCodeA'),
        flagB: document.getElementById('improvePollFlagB'),
        nameB: document.getElementById('improvePollNameB'),
        codeB: document.getElementById('improvePollCodeB'),
        tieBtn: document.getElementById('improvePollTieBtn'),
        skipBtn: document.getElementById('improvePollSkipBtn'),
        statusEl: document.getElementById('improvePollStatus'),
        standingsEl: document.getElementById('improvePollStandings'),
      },
    });
    embeddedPoll.loadPair();
    embeddedPoll.refreshStandings();
    embeddedPoll.bindEvents();

    // Minimal 1-box Feedback form wiring
    const fbMsgEl = document.getElementById('feedbackMessageInput');
    const fbFormEl = document.getElementById('improveFeedbackForm');
    const fbSubmitBtn = document.getElementById('feedbackSubmitBtn');
    const fbStatusEl = document.getElementById('feedbackStatusText');
    const fbCtxPill = document.getElementById('feedbackContextPill');
    const fbCtxClearBtn = document.getElementById('feedbackContextClearBtn');

    fbCtxClearBtn?.addEventListener('click', () => {
      state.feedbackDraft.countrySlug = '';
      state.feedbackDraft.areaCode = '';
      fbCtxPill?.remove();
    });

    fbFormEl?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const message = String(fbMsgEl?.value || '').trim();
      if (message.length < 5) {
        if (fbStatusEl) {
          fbStatusEl.textContent = 'Please enter at least 5 characters.';
          fbStatusEl.className = 'feedback-status err';
        }
        fbMsgEl?.focus();
        return;
      }
      if (fbSubmitBtn) fbSubmitBtn.disabled = true;
      if (fbStatusEl) {
        fbStatusEl.textContent = 'Sending…';
        fbStatusEl.className = 'feedback-status';
      }
      try {
        const hasCtx = Boolean(state.feedbackDraft?.countrySlug || state.feedbackDraft?.areaCode);
        const res = await fetch('/api/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            category: hasCtx ? 'boundary' : 'idea',
            countrySlug: state.feedbackDraft?.countrySlug || '',
            areaCode: state.feedbackDraft?.areaCode || '',
            message,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        if (fbMsgEl) fbMsgEl.value = '';
        state.feedbackDraft.areaCode = '';
        state.feedbackDraft.countrySlug = '';
        fbCtxPill?.remove();
        if (fbStatusEl) {
          fbStatusEl.textContent = '✓ Thanks! Note saved.';
          fbStatusEl.className = 'feedback-status ok';
        }
      } catch (err) {
        if (fbStatusEl) {
          fbStatusEl.textContent = `Could not send: ${err.message}`;
          fbStatusEl.className = 'feedback-status err';
        }
      } finally {
        if (fbSubmitBtn) fbSubmitBtn.disabled = false;
      }
    });

    els.progressContent.querySelectorAll('[data-open-credits]').forEach((btn) => {
      btn.addEventListener('click', () => openCreditsModal({ tab: btn.dataset.openCredits === 'hood' ? 'hood' : 'credits' }));
    });

    document.getElementById('progressStartBtn')?.addEventListener('click', () => {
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
      startDeck(firstCore?.id || 'br:d1', { updateUrl: true });
    });

    els.progressContent.querySelectorAll('[data-prog-deck]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.progDeck) startDeck(btn.dataset.progDeck, { updateUrl: true });
      });
    });

    els.progressContent.querySelectorAll('[data-prog-speedrun]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const epId = Number(btn.dataset.progSpeedrun);
        if (epId) startEpisodeSpeedrun(epId);
      });
    });

    els.progressContent.querySelectorAll('[data-prog-explore]').forEach((btn) => {
      btn.addEventListener('click', () => {
        loadCountry(btn.dataset.progExplore, { targetTab: 'explore', animateFit: true });
      });
    });

    els.progressContent.querySelectorAll('[data-prog-play]').forEach((btn) => {
      btn.addEventListener('click', () => {
        loadCountry(btn.dataset.progPlay, { targetTab: 'learn', animateFit: false });
      });
    });

    const progChk = document.getElementById('resetProgressChk');
    const millChk = document.getElementById('resetMillionaireChk');
    const notesChk = document.getElementById('resetNotesChk');
    const resetSelectedBtn = document.getElementById('resetSelectedBtn');
    const resetAllBtn = document.getElementById('resetAllBtn');
    const confirmBox = document.getElementById('resetConfirmBox');
    const confirmText = document.getElementById('resetConfirmText');
    const confirmBtn = document.getElementById('resetConfirmBtn');
    const cancelBtn = document.getElementById('resetCancelBtn');
    let pendingReset = null;

    const getCheckedOpts = () => ({
      progress: Boolean(progChk?.checked),
      millionaire: Boolean(millChk?.checked),
      notes: Boolean(notesChk?.checked),
    });

    const syncResetButtons = () => {
      const opts = getCheckedOpts();
      const anyChecked = opts.progress || opts.millionaire || opts.notes;
      if (resetSelectedBtn) resetSelectedBtn.disabled = !anyChecked;
      confirmBox?.classList.add('hidden');
      pendingReset = null;
    };

    const askConfirm = (opts) => {
      const labels = [];
      if (opts.progress) labels.push('Campaign & Quiz Progress');
      if (opts.millionaire) labels.push('Millionaire Highscores & History');
      if (opts.notes) labels.push('Personal Study Notes');
      if (!labels.length) return;
      pendingReset = opts;
      if (confirmText) {
        confirmText.textContent = `⚠️ Permanently delete ${labels.join(', ')}? This cannot be undone.`;
      }
      confirmBox?.classList.remove('hidden');
    };

    [progChk, millChk, notesChk].forEach((el) => {
      el?.addEventListener('change', syncResetButtons);
    });

    resetSelectedBtn?.addEventListener('click', () => {
      askConfirm(getCheckedOpts());
    });

    resetAllBtn?.addEventListener('click', () => {
      if (progChk) progChk.checked = true;
      if (millChk) millChk.checked = true;
      if (notesChk) notesChk.checked = true;
      if (resetSelectedBtn) resetSelectedBtn.disabled = false;
      askConfirm({ progress: true, millionaire: true, notes: true });
    });

    cancelBtn?.addEventListener('click', () => {
      pendingReset = null;
      confirmBox?.classList.add('hidden');
    });

    confirmBtn?.addEventListener('click', () => {
      if (!pendingReset) return;
      const cleared = resetLocalData(pendingReset);
      renderProgressView({
        resetStatus: `✓ Cleared: ${cleared.join(', ')}.`,
      });
    });
  }

  function bindEvents() {
    els.topbarFeedbackBtn?.addEventListener('click', () => {
      openFeedbackFor(state.countryEntry?.slug || '', '');
    });

    els.topbarCreditsBtn?.addEventListener('click', () => openCreditsModal());
    els.creditsTabBtns?.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.dataset.creditsTab === 'hood' ? 'hood' : 'credits';
        setCreditsTab(nextTab);
        setRoute({ tab: nextTab === 'hood' ? 'hood' : 'about' }, { replace: true });
      });
    });
    els.creditsModalCloseBtn?.addEventListener('click', () => closeCreditsModal());
    els.creditsModal?.addEventListener('click', (e) => {
      if (e.target === els.creditsModal) closeCreditsModal();
    });

    els.arcadeOpenPollBtn?.addEventListener('click', () => openPollModal('arcade'));
    els.pollModalCloseBtn?.addEventListener('click', closePollModal);
    els.pollModal?.addEventListener('click', (e) => {
      if (e.target === els.pollModal) closePollModal();
    });
    modalPollController.bindEvents();
    els.pollStandingsToggleBtn?.addEventListener('click', () => {
      pollUiState.standingsOpen = !pollUiState.standingsOpen;
      els.pollStandingsBox?.classList.toggle('hidden', !pollUiState.standingsOpen);
      if (pollUiState.standingsOpen) modalPollController.refreshStandings();
    });
  }

  return {
    openPollModal,
    closePollModal,
    setCreditsTab,
    openCreditsModal,
    closeCreditsModal,
    openFeedbackFor,
    renderProgressView,
    bindEvents,
  };
}
