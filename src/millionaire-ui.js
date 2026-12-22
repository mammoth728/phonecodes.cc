import { buildGroups, findGroupForFeature } from '../lib/map-core.js';
import {
  clearMarkerList,
  createLabelElement,
  ensureGeoOverlayLayers,
  ensureRegionLayers,
  featuresToLngLatBounds,
  setBasemapLabelsVisible,
} from './map-helpers.js';
import {
  COW_LADDER,
  formatCows,
  getSafetyCows,
  loadSavedPlayerName,
} from './millionaire-shared.js';
import {
  markPostRunPollPrompted,
  shouldShowPostRunPollPrompt,
} from './poll.js';
import {
  createStateHelpers,
  escapeHtml,
  formatDurationMs,
  getOrCreateAnonId,
  getWorldCamera,
  getZoneLabelPositions,
  isMobileViewport,
} from './app-helpers.js';

let millEngineMod = null;
let millEnginePromise = null;
async function ensureMillionaireEngine() {
  if (millEngineMod) return millEngineMod;
  if (!millEnginePromise) {
    millEnginePromise = import('./millionaire.js?v=20261222n').then((m) => {
      millEngineMod = m;
      return m;
    });
  }
  return millEnginePromise;
}

let geoMillEngineMod = null;
let geoMillEnginePromise = null;
async function ensureGeoMillionaireEngine() {
  if (geoMillEngineMod) return geoMillEngineMod;
  if (!geoMillEnginePromise) {
    geoMillEnginePromise = import('./geo-millionaire.js?v=20261222n').then((m) => {
      geoMillEngineMod = m;
      return m;
    });
  }
  return geoMillEnginePromise;
}

export function createMillionaireUI({ state, els, maplibregl, deps }) {
  const {
    ensurePlaceIndexLoaded,
    openFeedbackFor,
    stopQuizTimer,
    stopSpeedrun,
    shuffle,
    renderCampaignUI,
    ensureSharedMap,
  } = deps;
  const {
    isMapStyleReady,
    fetchWorldCallingCodesQuiz,
    fetchQuizForEntry,
  } = createStateHelpers(state);

  function isGeoMillionaireActive() {
    return state.tab === 'geo-millionaire';
  }

  const EST_WHITE_FLOWER_SVG =
    '<svg class="est-flower-icon" viewBox="0 0 24 24" aria-hidden="true">' +
    '<g fill="#ffffff" stroke="rgba(45,42,36,0.45)" stroke-width="0.85">' +
    '<ellipse cx="12" cy="5.5" rx="3.4" ry="5.0"/>' +
    '<ellipse cx="12" cy="5.5" rx="3.4" ry="5.0" transform="rotate(60 12 12)"/>' +
    '<ellipse cx="12" cy="5.5" rx="3.4" ry="5.0" transform="rotate(120 12 12)"/>' +
    '<ellipse cx="12" cy="5.5" rx="3.4" ry="5.0" transform="rotate(180 12 12)"/>' +
    '<ellipse cx="12" cy="5.5" rx="3.4" ry="5.0" transform="rotate(240 12 12)"/>' +
    '<ellipse cx="12" cy="5.5" rx="3.4" ry="5.0" transform="rotate(300 12 12)"/>' +
    '</g>' +
    '<circle cx="12" cy="12" r="2.0" fill="#f5ecd0" stroke="#c8be96" stroke-width="0.65"/>' +
    '</svg>';

  let estWhiteFlowerTpl = null;
  function createWhiteFlowerEl() {
    if (!estWhiteFlowerTpl) {
      estWhiteFlowerTpl = document.createElement('template');
      estWhiteFlowerTpl.innerHTML = EST_WHITE_FLOWER_SVG;
    }
    return estWhiteFlowerTpl.content.firstElementChild.cloneNode(true);
  }

  function setTextWithUnitIcons(el, text) {
    if (!el) return;
    const parts = String(text ?? '').split('❀');
    if (parts.length === 1) {
      el.textContent = parts[0];
      return;
    }
    el.replaceChildren();
    parts.forEach((part, idx) => {
      if (part) el.appendChild(document.createTextNode(part));
      if (idx < parts.length - 1) el.appendChild(createWhiteFlowerEl());
    });
  }

  function getMillUnitIcon(m = state.millionaire) {
    const isGeo = m ? m.mode === 'geography' : isGeoMillionaireActive();
    return isGeo ? '❀' : '🐄';
  }

  function getMillUnitHtml(m = state.millionaire) {
    const isGeo = m ? m.mode === 'geography' : isGeoMillionaireActive();
    return isGeo ? EST_WHITE_FLOWER_SVG : '🐄';
  }

  function isMillionaireActive() {
    return state.tab === 'millionaire' || state.tab === 'geo-millionaire';
  }

  async function fetchGeoMillionaireData() {
    if (state.geoMillionaireData) return state.geoMillionaireData;
    const res = await fetch('data/geo-millionaire-data.json?v=3');
    if (!res.ok) throw new Error(`HTTP ${res.status} loading Geo Millionaire dataset`);
    state.geoMillionaireData = await res.json();
    return state.geoMillionaireData;
  }

  function getMillionaireFitPadding() {
    if (isMobileViewport()) {
      return { top: 16, right: 16, bottom: 320, left: 16 };
    }
    return { top: 26, right: 32, bottom: 256, left: 32 };
  }

  function stopMillionaireTimers() {
    if (state.millTimerId !== null) {
      clearInterval(state.millTimerId);
      state.millTimerId = null;
    }
    if (state.millAutoNextTimer !== null) {
      clearTimeout(state.millAutoNextTimer);
      state.millAutoNextTimer = null;
    }
  }

  function updateMillionaireClock() {
    const m = state.millionaire;
    if (!m || !els.millClockText) return;
    const elapsed =
      m.ended || m.status !== 'PLAYING'
        ? m.elapsedMs
        : Math.max(0, performance.now() - m.startedAt);
    els.millClockText.textContent = formatDurationMs(elapsed);
  }

  function canAdvanceMillionaireRung(m) {
    return Boolean(
      m &&
        !m.ended &&
        m.phase === 'reveal' &&
        m.status === 'PLAYING' &&
        m.clearedCount < COW_LADDER.length &&
        m.rungIndex + 1 < COW_LADDER.length
    );
  }

  function renderMillionaireLadder() {
    if (!els.millLadderList) return;
    const m = state.millionaire;
    const unitHtml = getMillUnitHtml(m);
    const currentIdx = m ? m.rungIndex : 0;
    const clearedCount = m ? m.clearedCount : 0;

    els.millLadderList.innerHTML = [...COW_LADDER]
      .reverse()
      .map((item) => {
        const idx = item.rung - 1;
        const isCurrent = m && !m.ended && idx === currentIdx;
        const isCleared = idx < clearedCount;
        const cls = [
          'mill-ladder-row',
          item.safe ? 'is-safe' : '',
          isCurrent ? 'is-current' : '',
          isCleared ? 'is-cleared' : '',
        ]
          .filter(Boolean)
          .join(' ');
        return `
          <div class="${cls}">
            <span>${item.rung}. ${item.safe ? '★ ' : ''}${formatCows(item.cows)} ${unitHtml}</span>
            <span>${isCleared ? '✓' : isCurrent ? '◀' : ''}</span>
          </div>
        `;
      })
      .join('');
  }

  function updateMillionaireLifelineButtons() {
    const m = state.millionaire;
    const locked = !m || m.ended || m.phase !== 'question' || m.status !== 'PLAYING';
    const syncPair = (btns, available) => {
      for (const btn of btns) {
        if (!btn) continue;
        btn.disabled = locked || !available;
        btn.classList.toggle('is-used', Boolean(m && !available));
      }
    };
    syncPair([els.millLifeFiftyBtn, els.millMobFiftyBtn], m?.lifelines.fifty);
    syncPair([els.millLifeAudienceBtn, els.millMobAudienceBtn], m?.lifelines.audience);
    syncPair([els.millLifeHintBtn, els.millMobHintBtn], m?.lifelines.hint);
  }

  function renderMillionaireHUD() {
    const m = state.millionaire;
    if (!m) return;
    const q = m.currentQuestion;
    const rungMeta = COW_LADDER[Math.min(COW_LADDER.length - 1, m.rungIndex)];

    const unitIcon = getMillUnitIcon(m);
    if (els.millRungBadge) els.millRungBadge.textContent = `Q ${rungMeta.rung} / ${COW_LADDER.length}`;
    if (els.millLadderTitle) {
      els.millLadderTitle.textContent = m.mode === 'geography' ? 'ESTONIAN WHITE FLOWERS' : 'GOIÁS COW LADDER';
    }
    renderGlobalPlayStats(m.mode === 'geography' ? 'geography' : 'areacodes');
    if (els.millStakeBadge) setTextWithUnitIcons(els.millStakeBadge, `${formatCows(rungMeta.cows)} ${unitIcon}`);
    if (els.millBankBadge) setTextWithUnitIcons(els.millBankBadge, `Bank: ${formatCows(m.bankedCows)} ${unitIcon}`);
    if (els.millCashOutBtn) {
      const isFreeGuess = m.status === 'CASHED OUT' && m.phase === 'question' && !m.ended;
      els.millCashOutBtn.textContent = isFreeGuess ? 'Skip →' : 'Cash Out';
      els.millCashOutBtn.disabled = isFreeGuess
        ? false
        : m.ended || m.clearedCount === 0 || m.phase !== 'question' || m.status !== 'PLAYING';
    }

    updateMillionaireClock();
    renderMillionaireLadder();
    updateMillionaireLifelineButtons();

    if (!q) return;
    const isCallingCode = q.kind === 'calling-code' || q.kind === 'calling-code-rev';
    if (els.millFlagHero) {
      const isSecret = q.kind === 'calling-code' && m.phase !== 'reveal';
      const isRevealedSecret = isCallingCode && m.phase === 'reveal';
      els.millFlagHero.textContent = isSecret ? '🌎' : q.flag || '🌎';
      els.millFlagHero.title = isSecret
        ? 'Mystery country'
        : q.kind === 'calling-code-rev' && m.phase !== 'reveal'
          ? q.countryName || ''
          : `${q.countryName || ''}${q.callingCode ? ` (${q.callingCode})` : ''}`.trim();
      els.millFlagHero.classList.toggle('is-mystery', isSecret);
      els.millFlagHero.classList.toggle('is-revealed', isRevealedSecret);
    }
    if (els.millCountryTag) {
      if (q.kind === 'calling-code' && m.phase !== 'reveal') {
        els.millCountryTag.textContent = 'CALLING CODE';
      } else if (q.kind === 'calling-code-rev' && m.phase !== 'reveal') {
        els.millCountryTag.textContent = q.countryName || 'CALLING CODE';
      } else if (isCallingCode) {
        els.millCountryTag.textContent = `${q.countryName} (${q.callingCode})`;
      } else {
        const baseBadge = q.badge || q.countryName || '';
        els.millCountryTag.textContent =
          q.callingCode && !baseBadge.includes(q.callingCode)
            ? `${baseBadge} · ${q.callingCode}`
            : baseBadge;
      }
    }
    if (els.millPromptText) {
      const signMatch = String(q.prompt || '').match(/^(.*?)"([^"]*?\d{2,}[^"]*?)"(.*)$/);
      if (signMatch) {
        const [, before, numText, after] = signMatch;
        const surfaceText = `${before} ${after}`;
        const plateCls = /real-estate|for sale|billboard|property/i.test(surfaceText)
          ? 'sign-plate-realestate'
          : /van|electrician|plumber|utility|sticker|pole|truck/i.test(surfaceText)
            ? 'sign-plate-utility'
            : 'sign-plate-shop';
        els.millPromptText.innerHTML =
          `<span class="mill-prompt-prose">${escapeHtml(before.trim())}</span>` +
          `<span class="mill-sign-plaque ${plateCls}"><span class="sign-tag">TEL</span><span>${escapeHtml(numText)}</span></span>` +
          `<span class="mill-prompt-prose">${escapeHtml(after.trim())}</span>`;
      } else {
        els.millPromptText.textContent = q.prompt;
      }
    }
    if (els.millHintBanner) {
      const friendText = m.friendMessage || q.hintText || '';
      els.millHintBanner.textContent = m.hintRevealed ? `Friend: ${friendText}` : '';
      els.millHintBanner.classList.toggle('hidden', !m.hintRevealed);
    }
    if (els.millAudienceChart) {
      const poll = m.audiencePoll;
      if (poll) {
        const letters = ['A', 'B', 'C', 'D'];
        const topPct = Math.max(...letters.map((id) => poll[id] || 0));
        els.millAudienceChart.innerHTML = letters
          .map((id) => {
            const pct = Number(poll[id]) || 0;
            const isZero = pct === 0;
            const isTop = pct > 0 && pct === topPct;
            const cls = ['mill-aud-col', isZero ? 'is-zero' : '', isTop ? 'is-top' : '']
              .filter(Boolean)
              .join(' ');
            return `
              <div class="${cls}">
                <span class="mill-aud-pct">${pct}%</span>
                <div class="mill-aud-track">
                  <div class="mill-aud-bar" style="height:${pct}%"></div>
                </div>
                <span class="mill-aud-letter">${id}</span>
              </div>
            `;
          })
          .join('');
        els.millAudienceChart.classList.remove('hidden');
      } else {
        els.millAudienceChart.innerHTML = '';
        els.millAudienceChart.classList.add('hidden');
      }
    }

    if (els.millChoicesGrid) {
      const locked = m.phase !== 'question' || m.ended;
      els.millChoicesGrid.innerHTML = q.choices
        .map((ch) => {
          const isElim = m.eliminatedIds.has(ch.id);
          const isPicked = m.pickedChoiceId === ch.id;
          const showOutcome = m.phase === 'reveal';
          const cls = [
            'mill-choice-btn',
            isElim ? 'is-eliminated' : '',
            showOutcome && ch.isCorrect ? 'is-correct' : '',
            showOutcome && isPicked && !ch.isCorrect ? 'is-wrong' : '',
          ]
            .filter(Boolean)
            .join(' ');
          const flagMatch = String(ch.label || '').match(/^([\u{1F1E6}-\u{1F1FF}]{2})\s+(.*)$/u);
          const choiceHtml = flagMatch
            ? `<span class="mill-choice-flag">${flagMatch[1]}</span><span>${flagMatch[2]}</span>`
            : ch.label;
          return `
            <button type="button" class="${cls}" data-mill-choice="${ch.id}" ${locked || isElim ? 'disabled' : ''}>
              <span class="mill-choice-letter">${ch.letter}</span>
              <span class="mill-choice-text" title="${ch.label}">${choiceHtml}</span>
            </button>
          `;
        })
        .join('');

      els.millChoicesGrid.querySelectorAll('[data-mill-choice]').forEach((btn) => {
        btn.addEventListener('click', () => handleMillionaireAnswer(btn.dataset.millChoice));
        btn.addEventListener('mouseenter', () =>
          state.millChoicePins?.get(btn.dataset.millChoice)?.classList.add('is-linked')
        );
        btn.addEventListener('mouseleave', () =>
          state.millChoicePins?.get(btn.dataset.millChoice)?.classList.remove('is-linked')
        );
      });
    }

    if (els.millNextBtn) {
      const canNext = canAdvanceMillionaireRung(m);
      els.millNextBtn.classList.toggle('hidden', !canNext);
    }
  }

  function getMillionaireFeaturePaint(feat, m, groups) {
    const q = m.currentQuestion;
    const noMap = state.basemap === 'none';
    const strokeColor = state.theme === 'dark' ? '#0f172a' : '#ffffff';
    const grp = groups ? findGroupForFeature(feat, groups) : null;

    const isPromptTarget =
      m.phase === 'question' &&
      ((q.highlightKey && feat.key === q.highlightKey) ||
        (q.highlightPrefix && grp?.prefix === q.highlightPrefix));

    if (isPromptTarget) {
      return {
        fillColor: '#f59e0b',
        fillOpacity: noMap ? 0.92 : 0.72,
        lineColor: '#ffffff',
        lineWidth: 3,
        lineOpacity: 1,
      };
    }

    const isRevealTarget =
      m.phase === 'reveal' &&
      (q.kind === 'calling-code' ||
        q.kind === 'calling-code-rev' ||
        (q.revealHighlightKey && feat.key === q.revealHighlightKey) ||
        (q.revealHighlightPrefix && grp?.prefix === q.revealHighlightPrefix) ||
        (q.revealCode && feat.code === q.revealCode));

    if (isRevealTarget) {
      return {
        fillColor: '#16a34a',
        fillOpacity: noMap ? 0.92 : 0.68,
        lineColor: '#ffffff',
        lineWidth: 3,
        lineOpacity: 1,
      };
    }

    return {
      fillColor: '#566b7d',
      fillOpacity: noMap ? 0.42 : 0.2,
      lineColor: strokeColor,
      lineWidth: 1.1,
      lineOpacity: 0.78,
    };
  }

  function updateMillionaireSource() {
    const m = state.millionaire;
    if (!isMapStyleReady(state.map, 'mapStyleReady') || !m?.currentQuestion) return;
    const q = m.currentQuestion;
    const isGeo = m.mode === 'geography';

    // Spoiler protection: hide OpenFreeMap basemap symbol labels during Geo Millionaire questions, restore on reveal
    const shouldHideLabels = Boolean(isGeo && q.hideBasemapLabels && m.phase !== 'reveal');
    setBasemapLabelsVisible(state.map, !shouldHideLabels);

    if (isGeo) {
      // Clear area-code region polygons (or show subtle single-country outline when helpful)
      const countryOutline = [];
      if (q.isSingleCountry && q.slug) {
        const ccEntry = state.callingCodeCountries.find((c) => c.slug === q.slug);
        if (ccEntry?.geometry) {
          countryOutline.push({
            type: 'Feature',
            properties: {
              key: ccEntry.slug,
              fillColor: '#566b7d',
              fillOpacity: state.basemap === 'none' ? 0.35 : 0.1,
              lineColor: state.theme === 'dark' ? '#94a3b8' : '#475569',
              lineWidth: 1.5,
              lineOpacity: 0.72,
            },
            geometry: ccEntry.geometry,
          });
        }
      }
      ensureRegionLayers(state.map, { type: 'FeatureCollection', features: countryOutline });

      // Render custom physical-feature overlays (rivers, lakes, islands, mountain ranges)
      const rawOverlay = q.customOverlayGeoJson?.features || [];
      const overlayFeats = rawOverlay
        .filter((f) => f.properties?.role !== 'reveal-only' || m.phase === 'reveal')
        .map((f) => {
          const isRev = m.phase === 'reveal';
          const isRiver = f.properties?.kind === 'river';
          return {
            ...f,
            properties: {
              ...f.properties,
              fillColor: isRev ? '#16a34a' : '#f59e0b',
              fillOpacity: isRev ? 0.56 : 0.62,
              lineColor: isRev ? '#22c55e' : isRiver ? '#f59e0b' : '#ffffff',
              lineWidth: isRiver ? 4 : 2.6,
            },
          };
        });
      ensureGeoOverlayLayers(state.map, { type: 'FeatureCollection', features: overlayFeats });
      return;
    }

    ensureGeoOverlayLayers(state.map, { type: 'FeatureCollection', features: [] });
    if (!m.currentQuiz) return;
    const quiz = m.currentQuiz;
    const hideSilhouette = q.kind === 'calling-code' && m.phase === 'question';
    const lens = (state.countries.find((c) => c.slug === q.slug)?.availablePrefixLens || [1])[0];
    const groups = q.prefixLen ? buildGroups(quiz.features, q.prefixLen || lens) : null;

    const fc = {
      type: 'FeatureCollection',
      features: hideSilhouette
        ? []
        : quiz.features.map((feat) => ({
            type: 'Feature',
            properties: {
              key: feat.key,
              code: feat.code,
              ...getMillionaireFeaturePaint(feat, m, groups),
            },
            geometry: feat.geometry,
          })),
    };
    ensureRegionLayers(state.map, fc);
  }

  function syncMillionaireMarkers() {
    clearMarkerList(state.quizMarkers);
    const m = state.millionaire;
    if (!state.map || !m?.currentQuestion) return;
    const q = m.currentQuestion;
    const isGeo = m.mode === 'geography';
    const quiz = m.currentQuiz;
    const lens = (state.countries.find((c) => c.slug === q.slug)?.availablePrefixLens || [1])[0];
    const groups = !isGeo && quiz && q.prefixLen ? buildGroups(quiz.features, q.prefixLen || lens) : null;

    // Answer pins: letters A-D on the map where each option is, clickable (insta-click the map)
    state.millChoicePins = new Map();
    if ((m.phase === 'question' || m.phase === 'reveal') && !q.hidePinsUntilReveal && q.choices?.some((c) => c.anchor)) {
      for (const ch of q.choices) {
        if (!ch.anchor || m.eliminatedIds.has(ch.id)) continue;
        const pin = document.createElement('button');
        pin.type = 'button';
        pin.className = 'map-choice-pin';
        if (m.phase === 'reveal') {
          if (ch.isCorrect) pin.classList.add('is-correct');
          else if (m.pickedChoiceId === ch.id) pin.classList.add('is-wrong');
        }
        pin.textContent = ch.letter;
        pin.title = m.phase === 'reveal' && ch.revealName ? `${ch.letter}: ${ch.revealName}` : ch.label;
        pin.addEventListener('click', (e) => {
          e.stopPropagation();
          handleMillionaireAnswer(ch.id);
        });
        pin.addEventListener('mouseenter', () => {
          els.millChoicesGrid
            ?.querySelector(`[data-mill-choice="${ch.id}"]`)
            ?.classList.add('is-linked');
        });
        pin.addEventListener('mouseleave', () => {
          els.millChoicesGrid
            ?.querySelector(`[data-mill-choice="${ch.id}"]`)
            ?.classList.remove('is-linked');
        });
        const marker = new maplibregl.Marker({ element: pin, anchor: 'center' })
          .setLngLat(ch.anchor)
          .addTo(state.map);
        state.quizMarkers.push(marker);
        state.millChoicePins.set(ch.id, pin);

        // On reveal of pin-hunt, label all 4 pins so players learn every spot!
        if (isGeo && m.phase === 'reveal' && ch.revealName) {
          const lbl = createLabelElement(
            `${ch.letter} · ${ch.revealName}`,
            ch.isCorrect ? 13 : 11,
            ch.isCorrect ? 'quiz-correct' : ''
          );
          const lblMarker = new maplibregl.Marker({ element: lbl, anchor: 'bottom', offset: [0, -18] })
            .setLngLat(ch.anchor)
            .addTo(state.map);
          state.quizMarkers.push(lblMarker);
        }
      }
    }

    if (isGeo) {
      if (m.phase === 'question' && Array.isArray(q.questionMarker)) {
        const qEl = document.createElement('div');
        qEl.className = 'map-question-marker';
        qEl.textContent = '?';
        const marker = new maplibregl.Marker({ element: qEl, anchor: 'center' })
          .setLngLat(q.questionMarker)
          .addTo(state.map);
        state.quizMarkers.push(marker);
      } else if (m.phase === 'reveal') {
        if (Array.isArray(q.revealAnchorsAll) && q.revealAnchorsAll.length) {
          for (const item of q.revealAnchorsAll) {
            if (!Array.isArray(item.ll)) continue;
            const el = createLabelElement(item.label, item.isCorrect ? 13 : 11, item.isCorrect ? 'quiz-correct' : '');
            const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
              .setLngLat(item.ll)
              .addTo(state.map);
            state.quizMarkers.push(marker);
          }
        } else if (Array.isArray(q.revealAnchor) && q.revealLabel && !q.choices?.some((c) => c.revealName)) {
          const el = createLabelElement(q.revealLabel, 13, 'quiz-correct');
          const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
            .setLngLat(q.revealAnchor)
            .addTo(state.map);
          state.quizMarkers.push(marker);
        }
      }
      return;
    }

    if (!quiz) return;
    if (m.phase === 'question' && q.kind === 'map-to-code') {
      let positions = [];
      if (q.highlightKey) {
        const f = quiz.features.find((x) => x.key === q.highlightKey);
        if (f) positions = [[f.label[0], f.label[1]]];
      } else if (q.highlightPrefix && groups) {
        const g = groups.find((x) => x.prefix === q.highlightPrefix);
        if (g) positions = getZoneLabelPositions(g).map((p) => [p.lon, p.lat]);
      }
      for (const ll of positions) {
        const qEl = document.createElement('div');
        qEl.className = 'map-question-marker';
        qEl.textContent = '?';
        const marker = new maplibregl.Marker({ element: qEl, anchor: 'center' })
          .setLngLat(ll)
          .addTo(state.map);
        state.quizMarkers.push(marker);
      }
    } else if (m.phase === 'reveal') {
      const revKey = q.revealHighlightKey;
      const revCode = q.revealCode;
      const hasChoicePins = Boolean(q.choices?.some((c) => c.anchor && !m.eliminatedIds.has(c.id)));
      const revealMarkerOpts = hasChoicePins
        ? { anchor: 'bottom', offset: [0, -18] }
        : { anchor: 'center' };
      const feat =
        (revKey && quiz.features.find((f) => f.key === revKey)) ||
        (revCode && quiz.features.find((f) => f.code === revCode));
      if (feat) {
        const txt = feat.placeName ? `${feat.code} · ${feat.placeName}` : feat.code;
        const el = createLabelElement(txt, 13, 'quiz-correct');
        const marker = new maplibregl.Marker({ element: el, ...revealMarkerOpts })
          .setLngLat([feat.label[0], feat.label[1]])
          .addTo(state.map);
        state.quizMarkers.push(marker);
      } else if (q.revealHighlightPrefix && groups) {
        const g = groups.find((x) => x.prefix === q.revealHighlightPrefix);
        if (g) {
          for (const pos of getZoneLabelPositions(g)) {
            const el = createLabelElement(pos.label, 15, 'quiz-correct map-zone-label');
            const marker = new maplibregl.Marker({ element: el, ...revealMarkerOpts })
              .setLngLat([pos.lon, pos.lat])
              .addTo(state.map);
            state.quizMarkers.push(marker);
          }
        }
      }
    }
  }

  function renderMillionaireMap(fitZoom = false) {
    const m = state.millionaire;
    if (!m?.currentQuestion) return;
    const isGeo = m.mode === 'geography';
    const q = m.currentQuestion;
    const scopeFeats = m.currentQuiz?.features || [{ bbox: [-150, -50, 150, 65] }];

    if (!state.map) {
      ensureSharedMap();
    } else {
      updateMillionaireSource();
    }
    syncMillionaireMarkers();

    if (fitZoom && state.map) {
      state.map.resize();
      if (isGeo) {
        const targetBounds =
          m.phase === 'reveal' && Array.isArray(q.revealCameraBounds)
            ? q.revealCameraBounds
            : q.cameraBounds;
        if (Array.isArray(targetBounds)) {
          state.map.fitBounds(targetBounds, {
            padding: getMillionaireFitPadding(),
            maxZoom: 7.5,
            duration: 450,
          });
        } else {
          const cam = getWorldCamera();
          state.map.flyTo({ center: cam.center, zoom: cam.zoom, duration: 350 });
        }
      } else if (q.kind === 'calling-code' && m.phase === 'question') {
        const cam = getWorldCamera();
        state.map.flyTo({ center: cam.center, zoom: cam.zoom, duration: 350 });
      } else {
        state.map.fitBounds(featuresToLngLatBounds(scopeFeats), {
          padding: getMillionaireFitPadding(),
          maxZoom: 8.0,
          duration: 420,
        });
      }
    }
  }

  async function loadMillionaireRung(rungIdx) {
    const m = state.millionaire;
    if (!m || m.ended || m.status !== 'PLAYING' || rungIdx < 0 || rungIdx >= COW_LADDER.length) return;
    if (state.millAutoNextTimer !== null) {
      clearTimeout(state.millAutoNextTimer);
      state.millAutoNextTimer = null;
    }

    m.rungIndex = rungIdx;
    m.phase = 'loading';
    m.pickedChoiceId = null;
    m.eliminatedIds = new Set();
    m.hintRevealed = false;
    m.friendMessage = '';
    m.friendRecommendedId = null;
    m.audiencePoll = null;

    if (els.millFeedback) {
      els.millFeedback.textContent = '';
      els.millFeedback.className = 'mill-feedback';
    }
    renderMillionaireHUD();

    if (!state.callingCodeCountries.length) {
      await fetchWorldCallingCodesQuiz().catch(() => null);
    }

    let q = null;
    let quiz = null;
    if (m.mode === 'geography') {
      const [geoEng, geoData] = await Promise.all([
        ensureGeoMillionaireEngine(),
        fetchGeoMillionaireData(),
      ]);
      if (state.millionaire !== m || m.ended) return;
      q = geoEng.generateGeoMillionaireQuestion(rungIdx, {
        geoData,
        usedKeys: m.usedKeys,
        recentKeys: m.recentKeys,
        recentSlugs: m.recentSlugs,
        recentKinds: m.recentKinds || [],
        prevFame: m.lastFame ?? null,
      });
      if (state.millionaire !== m || m.ended) return;
      if (Number.isFinite(q.fame)) m.lastFame = q.fame;
      if (q.slug) m.recentSlugs.push(q.slug);
      if (q.kind) m.recentKinds.push(q.kind);
      if (q.questionKey) {
        m.recentKeys?.add(q.questionKey);
        geoEng.recordGeoRecentKey(q.questionKey);
      }
      if (q.entityKey) {
        m.recentKeys?.add(q.entityKey);
        geoEng.recordGeoRecentKey(q.entityKey);
      }
      quiz = { slug: q.slug || 'world', features: [{ bbox: [-150, -50, 150, 65] }] };
    } else {
      const [millEng] = await Promise.all([
        ensureMillionaireEngine(),
        ensurePlaceIndexLoaded(),
      ]);
      if (state.millionaire !== m || m.ended) return;
      q = await millEng.generateMillionaireQuestion(rungIdx, {
        countries: state.countries,
        callingCountries: state.callingCodeCountries,
        placeIndex: state.placeIndex,
        usedKeys: m.usedKeys,
        recentKeys: m.recentKeys,
        recentSlugs: m.recentSlugs,
        fetchQuiz: fetchQuizForEntry,
      });

      if (state.millionaire !== m || m.ended) return;
      if (q.slug) m.recentSlugs.push(q.slug);
      if (q.questionKey) {
        m.recentKeys?.add(q.questionKey);
        millEng.recordRecentQuestionKey(q.questionKey);
      }
      const entry = state.countries.find((c) => c.slug === q.slug);
      if (entry) {
        quiz = await fetchQuizForEntry(entry);
      } else {
        const ccEntry = state.callingCodeCountries.find((c) => c.slug === q.slug);
        if (ccEntry) {
          quiz = {
            slug: ccEntry.slug,
            features: [
              {
                key: ccEntry.slug,
                code: ccEntry.callingCode,
                codeDigits: String(ccEntry.callingCode || '').replace(/\D/g, ''),
                placeName: ccEntry.shortName || ccEntry.country,
                label: ccEntry.center,
                bbox: ccEntry.bbox,
                geometry: ccEntry.geometry,
              },
            ],
          };
        } else {
          quiz = state.quiz;
        }
      }
    }
    if (state.millionaire !== m || m.ended) return;

    m.currentQuestion = q;
    m.currentQuiz = quiz;
    m.qStartedAt = performance.now();
    m.qLifelines = [];
    m.phase = 'question';

    renderMillionaireHUD();
    renderMillionaireMap(true);
  }

  function renderArcadeTable(highlightEntryId = null) {
    if (!els.arcadeTableBody) return;
    const isGeo = state.millionaire?.mode === 'geography' || isGeoMillionaireActive();
    if (els.arcadeMarquee) {
      els.arcadeMarquee.textContent = isGeo ? 'GEO MILLIONAIRE' : 'GOIÁS COW MILLIONAIRE';
    }
    if (els.arcadeUnitCol) {
      setTextWithUnitIcons(els.arcadeUnitCol, isGeo ? '❀ FLOWERS' : '🐄 COWS');
    }
    const board = isGeo
      ? geoMillEngineMod?.loadGeoHighscores() || []
      : millEngineMod?.loadHighscores() || [];
    els.arcadeTableBody.innerHTML = board
      .slice(0, 15)
      .map((row, idx) => {
        const rank = idx + 1;
        const isHighlight = highlightEntryId && row.id === highlightEntryId;
        const cls = isHighlight ? 'is-player-row' : row.isCpu ? 'is-cpu-row' : '';
        return `
          <tr class="${cls}">
            <td>#${rank}</td>
            <td>${row.name}${row.isCpu ? ' <small style="opacity:.65">[CPU]</small>' : ''}</td>
            <td>${formatCows(row.cows)}</td>
            <td>${formatDurationMs(row.timeMs)}</td>
          </tr>
        `;
      })
      .join('');
  }

  async function openMillionaireArcade({ isEndOfRun = false } = {}) {
    const m = state.millionaire;
    if (!els.millArcadeOverlay) return;
    const isGeo = m?.mode === 'geography' || isGeoMillionaireActive();
    await (isGeo ? ensureGeoMillionaireEngine() : ensureMillionaireEngine());

    if (els.arcadeRunSummary) {
      if (isEndOfRun && m) {
        const unitIcon = getMillUnitIcon(m);
        const headline =
          m.status === 'MILLIONAIRE'
            ? m.mode === 'geography'
              ? '🏆 ESTONIAN WHITE FLOWER MILLIONAIRE!!'
              : '🏆 GOIÁS COW MILLIONAIRE!!'
            : m.status === 'CASHED OUT'
              ? '💰 CASHED OUT SMART!'
              : `💥 BUSTED ON Q${m.rungIndex + 1}`;
        els.arcadeRunSummary.replaceChildren();
        const mainLine = document.createElement('div');
        setTextWithUnitIcons(mainLine, `${headline} · ${formatCows(m.finalCows)} ${unitIcon} in ${formatDurationMs(m.elapsedMs)}`);
        els.arcadeRunSummary.appendChild(mainLine);
        if ((m.status === 'CASHED OUT' || m.status === 'BUSTED') && m.currentQuestion?.revealText) {
          const ansLine = document.createElement('div');
          ansLine.className = 'small-text';
          ansLine.style.opacity = '0.9';
          ansLine.style.marginTop = '4px';
          ansLine.textContent = `Q${m.rungIndex + 1} answer: ${m.currentQuestion.revealText}`;
          els.arcadeRunSummary.appendChild(ansLine);
        }
        els.arcadeRunSummary.classList.remove('hidden');
      } else {
        els.arcadeRunSummary.classList.add('hidden');
      }
    }

    const canSubmitScore = Boolean(isEndOfRun && m && !m.scoreSaved);
    els.arcadeNameForm?.classList.toggle('hidden', !canSubmitScore);
    els.arcadeSavedRank?.classList.add('hidden');
    if (canSubmitScore && els.arcadeNameInput) {
      els.arcadeNameInput.value = loadSavedPlayerName();
      requestAnimationFrame(() => els.arcadeNameInput?.select());
    }

    renderArcadeTable(m?.savedScoreId || null);
    if (els.arcadePollPrompt) {
      const showPrompt = isEndOfRun && shouldShowPostRunPollPrompt();
      els.arcadePollPrompt.classList.toggle('hidden', !showPrompt);
      if (showPrompt) markPostRunPollPrompted();
    }
    els.millArcadeOverlay.classList.remove('hidden');
  }

  function setMillionaireRevealFeedback({ text, statusClass, question }) {
    if (!els.millFeedback) return;
    els.millFeedback.replaceChildren();
    const msgSpan = document.createElement('span');
    setTextWithUnitIcons(msgSpan, text);
    els.millFeedback.appendChild(msgSpan);
    if (question?.slug) {
      const flagBtn = document.createElement('button');
      flagBtn.type = 'button';
      flagBtn.className = 'mill-flag-btn';
      flagBtn.textContent = '💬 Flag';
      flagBtn.addEventListener('click', () => {
        if (state.millAutoNextTimer !== null) {
          clearTimeout(state.millAutoNextTimer);
          state.millAutoNextTimer = null;
        }
        openFeedbackFor(question.slug || '', question.revealCode || '');
      });
      els.millFeedback.appendChild(flagBtn);
    }
    els.millFeedback.className = `mill-feedback ${statusClass}`;
  }

  function renderGlobalPlayStats(mode = null) {
    const el = document.getElementById('millGlobalStats');
    if (!el) return;
    const activeMode = mode || (state.millionaire?.mode === 'geography' || isGeoMillionaireActive() ? 'geography' : 'areacodes');
    const s = state.globalPlayStats?.[activeMode];
    el.classList.remove('hidden');
    if (!s) {
      el.textContent = '';
      return;
    }
    if (activeMode === 'geography') {
      setTextWithUnitIcons(
        el,
        `❀ ${s.players.toLocaleString()} player${s.players === 1 ? '' : 's'} · ${s.plays.toLocaleString()} play${s.plays === 1 ? '' : 's'} · avg ${s.avgCows.toLocaleString()} ❀`
      );
    } else {
      if (!s.plays) {
        el.textContent = '';
        return;
      }
      el.textContent = `🌍 ${s.players.toLocaleString()} player${s.players === 1 ? '' : 's'} · ${s.plays.toLocaleString()} play${s.plays === 1 ? '' : 's'} · avg ${s.avgCows.toLocaleString()} 🐄`;
    }
  }

  async function loadGlobalPlayStats(mode = null) {
    const modes = mode ? [mode] : ['areacodes', 'geography'];
    await Promise.all(
      modes.map(async (m) => {
        try {
          const res = await fetch(`/api/play?mode=${encodeURIComponent(m)}`);
          if (!res.ok) return;
          const s = await res.json();
          if (!s?.ok) return;
          state.globalPlayStats[m] = {
            players: Number(s.players) || 0,
            plays: Number(s.plays) || 0,
            avgCows: Number(s.avgCows) || 0,
          };
        } catch {
          /* ignore */
        }
      })
    );
    renderGlobalPlayStats();
  }

  /** Silent anonymous play telemetry (write-only, private). Never blocks or surfaces errors. */
  function trackPlay(event, m, extra = {}) {
    try {
      const anonId = getOrCreateAnonId();
      const mode = m?.mode === 'geography' ? 'geography' : 'areacodes';
      fetch('/api/play', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event,
          mode,
          anonId,
          rung: m?.clearedCount || 0,
          lifelines: m?.lifelinesUsed || 0,
          ...extra,
        }),
      }).catch(() => {});
    } catch {
      /* ignore */
    }
  }

  function finishMillionaireRun(status, finalCows) {
    const m = state.millionaire;
    if (!m || m.ended) return;
    m.ended = true;
    m.status = status;
    m.finalCows = finalCows;
    if (!m.elapsedMs) {
      m.elapsedMs = Math.max(100, performance.now() - m.startedAt);
    }
    if ((m.answeredCount || 0) >= 2) {
      trackPlay('end', m, { status, cows: finalCows, timeMs: m.elapsedMs, questions: m.history });
    }
    stopMillionaireTimers();
    renderMillionaireHUD();
    openMillionaireArcade({ isEndOfRun: true });
  }

  function handleMillionaireAnswer(choiceId) {
    const m = state.millionaire;
    if (!m || m.ended || m.phase !== 'question' || !m.currentQuestion) return;
    const q = m.currentQuestion;
    const picked = q.choices.find((c) => c.id === choiceId);
    if (!picked || m.eliminatedIds.has(choiceId)) return;

    m.pickedChoiceId = choiceId;
    m.phase = 'reveal';

    const unitIcon = getMillUnitIcon(m);
    if (m.status === 'CASHED OUT') {
      setMillionaireRevealFeedback({
        text: picked.isCorrect
          ? `✓ You WOULD have had it! ${q.revealText} (Banked ${formatCows(m.bankedCows)} ${unitIcon})`
          : `✗ Smart walk-away! ${q.revealText} (Banked ${formatCows(m.bankedCows)} ${unitIcon})`,
        statusClass: picked.isCorrect ? 'ok' : 'err',
        question: q,
      });
      renderMillionaireHUD();
      renderMillionaireMap(q.kind === 'calling-code' || Boolean(q.revealCameraBounds));

      state.millAutoNextTimer = setTimeout(() => {
        state.millAutoNextTimer = null;
        if (state.millionaire === m && !m.ended) {
          finishMillionaireRun('CASHED OUT', m.bankedCows);
        }
      }, 1600);
      return;
    }

    const ansId = q.choices.find((c) => c.isCorrect)?.id || '';
    const audOrder = m.audiencePoll
      ? ['A', 'B', 'C', 'D']
          .filter((id) => (Number(m.audiencePoll[id]) || 0) > 0)
          .sort((a, b) => (Number(m.audiencePoll[b]) || 0) - (Number(m.audiencePoll[a]) || 0))
          .join('')
      : '';

    m.answeredCount = (m.answeredCount || 0) + 1;
    m.history.push({
      r: q.rung || m.rungIndex + 1,
      k: q.questionKey || '',
      kind: q.kind || '',
      s: q.slug || null,
      ok: picked.isCorrect ? 1 : 0,
      ms: Math.max(0, Math.round(performance.now() - (m.qStartedAt || m.startedAt))),
      ll: (m.qLifelines || []).join(','),
      pick: picked.id,
      ans: ansId,
      ...(audOrder ? { aud: audOrder } : {}),
      ...(m.friendRecommendedId ? { fr: m.friendRecommendedId } : {}),
    });
    if (picked.isCorrect) {
      m.clearedCount += 1;
      m.bankedCows = q.cows;
      const wonMillion = m.clearedCount >= COW_LADDER.length;
      if (wonMillion) {
        m.status = 'MILLIONAIRE';
        m.elapsedMs = Math.max(100, performance.now() - m.startedAt);
      }
      if (m.answeredCount >= 2 && !m.playTracked) {
        m.playTracked = true;
        trackPlay('start', m);
      }
      setMillionaireRevealFeedback({
        text: `✓ ${q.revealText}`,
        statusClass: 'ok',
        question: q,
      });
      renderMillionaireHUD();
      renderMillionaireMap(q.kind === 'calling-code' || Boolean(q.revealCameraBounds));

      if (wonMillion) {
        state.millAutoNextTimer = setTimeout(() => {
          state.millAutoNextTimer = null;
          if (state.millionaire === m && !m.ended) {
            finishMillionaireRun('MILLIONAIRE', 1000000);
          }
        }, 1100);
      } else {
        state.millAutoNextTimer = setTimeout(() => {
          state.millAutoNextTimer = null;
          if (state.millionaire === m && !m.ended && isMillionaireActive()) {
            loadMillionaireRung(m.rungIndex + 1);
          }
        }, 1450);
      }
    } else {
      if (m.answeredCount >= 2 && !m.playTracked) {
        m.playTracked = true;
        trackPlay('start', m);
      }
      m.status = 'BUSTED';
      m.elapsedMs = Math.max(100, performance.now() - m.startedAt);
      m.phase = 'reveal';
      const safetyCows = getSafetyCows(m.clearedCount);
      m.bankedCows = safetyCows;
      setMillionaireRevealFeedback({
        text: `✗ ${q.revealText} (Walk away with ${formatCows(safetyCows)} ${unitIcon})`,
        statusClass: 'err',
        question: q,
      });
      renderMillionaireHUD();
      renderMillionaireMap(q.kind === 'calling-code' || Boolean(q.revealCameraBounds));

      state.millAutoNextTimer = setTimeout(() => {
        state.millAutoNextTimer = null;
        if (state.millionaire === m && !m.ended) {
          finishMillionaireRun('BUSTED', safetyCows);
        }
      }, 1700);
    }
  }

  function useLifelineFifty() {
    const m = state.millionaire;
    if (!m || m.ended || m.phase !== 'question' || m.status !== 'PLAYING' || !m.lifelines.fifty || !m.currentQuestion) return;
    m.lifelines.fifty = false;
    m.lifelinesUsed += 1;
    m.qLifelines?.push('50');
    if (m.mode === 'geography') {
      if (!geoMillEngineMod) return;
      for (const id of geoMillEngineMod.applyGeoFiftyFifty(m.currentQuestion, m.rungIndex)) m.eliminatedIds.add(id);
    } else {
      const wrongIds = m.currentQuestion.choices.filter((c) => !c.isCorrect).map((c) => c.id);
      const toDrop = shuffle(wrongIds).slice(0, 2);
      for (const id of toDrop) m.eliminatedIds.add(id);
    }
    renderMillionaireHUD();
    syncMillionaireMarkers();
  }

  function useLifelineHint() {
    const m = state.millionaire;
    if (!m || m.ended || m.phase !== 'question' || m.status !== 'PLAYING' || !m.lifelines.hint || !m.currentQuestion) return;
    m.lifelines.hint = false;
    m.lifelinesUsed += 1;
    m.qLifelines?.push('fr');
    const friendFn =
      m.mode === 'geography'
        ? geoMillEngineMod?.buildGeoPhoneFriendMessage
        : millEngineMod?.buildPhoneFriendMessage;
    if (!friendFn) return;
    const friendRes = friendFn(m.currentQuestion, {
      rungIndex: m.rungIndex,
      eliminatedIds: m.eliminatedIds,
    });
    m.friendMessage = friendRes.text;
    m.friendRecommendedId = friendRes.recommendedId || '-';
    m.hintRevealed = true;
    renderMillionaireHUD();
  }

  function useLifelineAudience() {
    const m = state.millionaire;
    if (!m || m.ended || m.phase !== 'question' || m.status !== 'PLAYING' || !m.lifelines.audience || !m.currentQuestion) return;
    m.lifelines.audience = false;
    m.lifelinesUsed += 1;
    m.qLifelines?.push('aud');
    const audFn =
      m.mode === 'geography'
        ? geoMillEngineMod?.generateGeoAudiencePoll
        : millEngineMod?.generateAudiencePoll;
    if (!audFn) return;
    m.audiencePoll = audFn(m.currentQuestion, {
      eliminatedIds: m.eliminatedIds,
      rungIndex: m.rungIndex,
    });
    renderMillionaireHUD();
  }

  function handleMillionaireCashOut() {
    const m = state.millionaire;
    if (!m || m.ended || m.clearedCount === 0 || m.phase !== 'question') return;

    const q = m.currentQuestion;
    const unitIcon = getMillUnitIcon(m);
    if (m.status === 'CASHED OUT') {
      m.phase = 'reveal';
      if (!q) {
        finishMillionaireRun('CASHED OUT', m.bankedCows);
        return;
      }
      setMillionaireRevealFeedback({
        text: `💰 Cashed out with ${formatCows(m.bankedCows)} ${unitIcon} — Answer: ${q.revealText}`,
        statusClass: 'ok',
        question: q,
      });
      renderMillionaireHUD();
      renderMillionaireMap(q.kind === 'calling-code' || Boolean(q.revealCameraBounds));
      state.millAutoNextTimer = setTimeout(() => {
        state.millAutoNextTimer = null;
        if (state.millionaire === m && !m.ended) {
          finishMillionaireRun('CASHED OUT', m.bankedCows);
        }
      }, 1200);
      return;
    }

    m.elapsedMs = Math.max(100, performance.now() - m.startedAt);
    stopMillionaireTimers();
    m.status = 'CASHED OUT';

    if (!q) {
      finishMillionaireRun('CASHED OUT', m.bankedCows);
      return;
    }

    m.history.push({
      r: q.rung || m.rungIndex + 1,
      k: q.questionKey || '',
      kind: q.kind || '',
      s: q.slug || null,
      ok: -1,
      ms: Math.max(0, Math.round(performance.now() - (m.qStartedAt || m.startedAt))),
      ll: (m.qLifelines || []).join(','),
    });

    if (els.millFeedback) {
      setTextWithUnitIcons(
        els.millFeedback,
        `💰 Banked ${formatCows(m.bankedCows)} ${unitIcon}! Just for fun — what would you have guessed?`
      );
      els.millFeedback.className = 'mill-feedback ok';
    }
    renderMillionaireHUD();
  }

  async function startMillionaireRun(modeOverride = null) {
    stopQuizTimer();
    stopSpeedrun({ rerender: false });
    stopMillionaireTimers();
    els.millArcadeOverlay?.classList.add('hidden');
    if (isMobileViewport()) {
      state.learnSheet?.setSnap('peek');
    }
    const mode = modeOverride || (isGeoMillionaireActive() ? 'geography' : 'areacodes');
    const [geoEng, millEng] = await Promise.all([
      mode === 'geography' ? ensureGeoMillionaireEngine() : Promise.resolve(null),
      mode === 'geography' ? Promise.resolve(null) : ensureMillionaireEngine(),
      mode === 'geography' ? Promise.resolve(null) : ensurePlaceIndexLoaded(),
    ]);

    state.millionaire = {
      mode,
      rungIndex: 0,
      clearedCount: 0,
      answeredCount: 0,
      playTracked: false,
      history: [],
      qStartedAt: 0,
      qLifelines: [],
      bankedCows: 0,
      finalCows: 0,
      status: 'PLAYING',
      phase: 'loading',
      ended: false,
      scoreSaved: false,
      savedScoreId: null,
      startedAt: performance.now(),
      elapsedMs: 0,
      lifelines: { fifty: true, audience: true, hint: true },
      lifelinesUsed: 0,
      usedKeys: new Set(),
      recentKeys: mode === 'geography' ? geoEng.loadGeoRecentKeys() : millEng.loadRecentQuestionKeys(),
      recentSlugs: [],
      recentKinds: [],
      lastFame: null,
      eliminatedIds: new Set(),
      hintRevealed: false,
      friendMessage: '',
      friendRecommendedId: null,
      audiencePoll: null,
      pickedChoiceId: null,
      currentQuestion: null,
      currentQuiz: null,
    };

    renderCampaignUI();
    renderMillionaireHUD();

    state.millTimerId = setInterval(updateMillionaireClock, 100);
    await loadMillionaireRung(0);
  }

  function bindEvents() {
      els.millNewRunBtn?.addEventListener('click', () => startMillionaireRun());
      loadGlobalPlayStats();
      els.millHighscoresBtn?.addEventListener('click', () => openMillionaireArcade({ isEndOfRun: false }));
      els.millCashOutBtn?.addEventListener('click', handleMillionaireCashOut);
      els.millLifeFiftyBtn?.addEventListener('click', useLifelineFifty);
      els.millLifeAudienceBtn?.addEventListener('click', useLifelineAudience);
      els.millLifeHintBtn?.addEventListener('click', useLifelineHint);
      els.millMobFiftyBtn?.addEventListener('click', useLifelineFifty);
      els.millMobAudienceBtn?.addEventListener('click', useLifelineAudience);
      els.millMobHintBtn?.addEventListener('click', useLifelineHint);
      els.millNextBtn?.addEventListener('click', () => {
        const m = state.millionaire;
        if (canAdvanceMillionaireRung(m)) {
          loadMillionaireRung(m.rungIndex + 1);
        }
      });

      els.arcadeNameForm?.addEventListener('submit', (e) => {
        e.preventDefault();
        const m = state.millionaire;
        if (!m || m.scoreSaved) return;
        const saveFn = m.mode === 'geography' ? geoMillEngineMod?.saveGeoHighscore : millEngineMod?.saveHighscore;
        if (!saveFn) return;
        const saved = saveFn({
          name: els.arcadeNameInput?.value || 'PLAYER 1',
          cows: m.finalCows,
          rungReached: m.clearedCount,
          timeMs: m.elapsedMs,
          status: m.status,
          lifelinesUsed: m.lifelinesUsed,
        });
        m.scoreSaved = true;
        m.savedScoreId = saved.entry.id;
        els.arcadeNameForm?.classList.add('hidden');
        if (els.arcadeSavedRank) {
          els.arcadeSavedRank.textContent = `★ RANK #${saved.rank} OF ${saved.totalRuns} ALL-TIME SPEEDRUNS!`;
          els.arcadeSavedRank.classList.remove('hidden');
        }
        renderArcadeTable(saved.entry.id);
      });

      els.arcadePlayAgainBtn?.addEventListener('click', () => startMillionaireRun());
      els.arcadeCloseBtn?.addEventListener('click', () => els.millArcadeOverlay?.classList.add('hidden'));
  }

  return {
    isMillionaireActive,
    isGeoMillionaireActive,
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
    bindEvents,
  };
}
