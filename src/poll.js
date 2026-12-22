/**
 * Client-side helper for the Community Findability Poll (/api/poll).
 */

const STORAGE_VOTER_ID = 'lpc_poll_voter_id';
const STORAGE_VOTED_PAIRS = 'lpc_poll_voted_pairs';
const SESSION_PROMPTED_KEY = 'lpc_poll_prompted';

const EDITORIAL_FINDABILITY = {
  us: 1.0, ca: 0.95, br: 0.95, 'mx-3digit': 0.9, fr: 0.85, 'it-3digit': 0.85, jp: 0.85,
  de: 0.8, za: 0.8, at: 0.75, kr: 0.75, th: 0.75, nz: 0.75, 'es-3digit': 0.72, 'gr-3digit': 0.72,
  gb: 0.7, cl: 0.7, ua: 0.7, au: 0.7, tw: 0.7, nl: 0.7, ch: 0.7, il: 0.7, cy: 0.65,
  'ru-3digit': 0.6, kz: 0.6, pt: 0.6, pl: 0.6, ro: 0.6, bg: 0.6, hu: 0.6, be: 0.6, ie: 0.6,
  se: 0.6, fi: 0.6, my: 0.6, ph: 0.6, lk: 0.6, 'ar-3digit': 0.55,
  cn: 0.5, ec: 0.5, bo: 0.5, uy: 0.5, hr: 0.5, rs: 0.5,
  bw: 0.45, na: 0.45, jo: 0.45, tn: 0.45, py: 0.45, pa: 0.45, lb: 0.45,
  cz: 0.4, sk: 0.4, kh: 0.4, om: 0.4, ge: 0.4,
  'tr-3digit': 0.35, id: 0.35, kg: 0.35, mn: 0.35, bt: 0.35,
  no: 0.3, si: 0.3, bd: 0.3, gh: 0.3, ke: 0.3, la: 0.3, np: 0.3, vn: 0.3,
  pe: 0.25, in: 0.25, mg: 0.25, ng: 0.25, ug: 0.25, co: 0.2,
};

export function getOrCreateVoterId(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return 'ephemeral-voter';
  try {
    let id = storage.getItem(STORAGE_VOTER_ID);
    if (!id || id.length < 8) {
      id = `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      storage.setItem(STORAGE_VOTER_ID, id);
    }
    return id;
  } catch {
    return 'ephemeral-voter';
  }
}

export function loadVotedPairs(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return new Set();
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_VOTED_PAIRS) || '[]');
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}

export function pairKey(slugA, slugB) {
  return slugA < slugB ? `${slugA}|${slugB}` : `${slugB}|${slugA}`;
}

export function markPairVoted(slugA, slugB, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return;
  try {
    const set = loadVotedPairs(storage);
    set.add(pairKey(slugA, slugB));
    storage.setItem(STORAGE_VOTED_PAIRS, JSON.stringify([...set].slice(-400)));
  } catch {
    // ignore quota errors
  }
}

export function shouldShowPostRunPollPrompt(session = typeof sessionStorage !== 'undefined' ? sessionStorage : null) {
  if (!session) return false;
  try {
    return !session.getItem(SESSION_PROMPTED_KEY);
  } catch {
    return false;
  }
}

export function markPostRunPollPrompted(session = typeof sessionStorage !== 'undefined' ? sessionStorage : null) {
  if (!session) return;
  try {
    session.setItem(SESSION_PROMPTED_KEY, '1');
  } catch {
    // ignore
  }
}

function pickWeightedCountry(countries, excludeSlug = null) {
  const pool = countries.filter((c) => c.slug !== excludeSlug);
  const weights = pool.map((c) => (c.evTier === 1 ? 3.2 : c.evTier === 2 ? 1.8 : 0.9));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let r = Math.random() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool[0] || null;
}

export function pickNextPollPair(countries, votedPairs = new Set(), skippedKeys = new Set()) {
  if (!countries || countries.length < 2) return null;
  const preferClose = Math.random() < 0.65;

  for (let attempt = 0; attempt < 60; attempt++) {
    const a = pickWeightedCountry(countries);
    if (!a) break;
    const fA = EDITORIAL_FINDABILITY[a.slug] ?? 0.6;
    const candidates = countries.filter((b) => {
      if (b.slug === a.slug) return false;
      const pk = pairKey(a.slug, b.slug);
      if (votedPairs.has(pk) || skippedKeys.has(pk)) return false;
      if (attempt < 40 && preferClose) {
        const fB = EDITORIAL_FINDABILITY[b.slug] ?? 0.6;
        return Math.abs(fA - fB) <= 0.28;
      }
      return true;
    });
    if (candidates.length) {
      const b = pickWeightedCountry(candidates, a.slug) || candidates[0];
      return Math.random() < 0.5 ? [a, b] : [b, a];
    }
  }

  // Fallback ignoring votedPairs if user voted through most pairs
  const a = pickWeightedCountry(countries);
  const b = pickWeightedCountry(countries, a?.slug);
  return a && b ? [a, b] : null;
}

export async function submitPollVote({ slugA, slugB, choice, source = 'modal' }) {
  const voterId = getOrCreateVoterId();
  const res = await fetch('/api/poll', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ voterId, slugA, slugB, choice, source }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  markPairVoted(slugA, slugB);
  return data;
}

export async function fetchPollStandings() {
  const res = await fetch(`/api/poll?_=${Date.now()}`, { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export function renderPollStandingsMarkup(data, countries = [], lastVote = null) {
  const bySlug = new Map(countries.map((c) => [c.slug, c]));
  const rows = data.countries || [];
  const totalTies =
    Number.isFinite(data.totalTies)
      ? data.totalTies
      : Math.round(rows.reduce((sum, r) => sum + (Number(r.ties) || 0), 0) / 2);
  const tieSummary = totalTies > 0 ? ` (${totalTies} tie${totalTies === 1 ? '' : 's'})` : '';
  const header = `<div class="poll-standings-head"><span>${data.totalVotes} live vote${data.totalVotes === 1 ? '' : 's'}${tieSummary} · ${data.uniqueVoters} voter${data.uniqueVoters === 1 ? '' : 's'} · 300-vote prior</span><span class="muted">W–L–T · Score</span></div>`;
  if (!rows.length) {
    return `${header}<p class="muted small-text" style="margin:6px 0 0;">No votes yet — cast the first one!</p>`;
  }

  const votedSet = new Set(lastVote ? [lastVote.slugA, lastVote.slugB].filter(Boolean) : []);
  const keepIndices = new Set();
  if (rows.length <= 14) {
    rows.forEach((_, idx) => keepIndices.add(idx));
  } else {
    for (let i = 0; i < 7; i++) keepIndices.add(i);
    for (let i = rows.length - 7; i < rows.length; i++) keepIndices.add(i);
    // Always surface the two countries that were just voted on even if they rank in the middle
    rows.forEach((r, idx) => {
      if (votedSet.has(r.slug)) keepIndices.add(idx);
    });
  }

  const orderedIndices = [...keepIndices].sort((a, b) => a - b);
  const items = [];
  for (let i = 0; i < orderedIndices.length; i++) {
    const idx = orderedIndices[i];
    if (i > 0 && idx > orderedIndices[i - 1] + 1) {
      items.push('<div class="poll-standings-sep">· · ·</div>');
    }
    const r = rows[idx];
    const meta = bySlug.get(r.slug);
    const isVoted = votedSet.has(r.slug);
    const tieCount = Number(r.ties) || 0;
    const recordStr =
      r.appearances > 0
        ? tieCount > 0
          ? `${r.wins}W–${r.losses}L–${tieCount}T`
          : `${r.wins}W–${r.losses}L`
        : 'prior';

    let badgeHtml = '';
    if (isVoted && lastVote) {
      const delta = lastVote.deltas?.get(r.slug) ?? 0;
      const deltaTxt = delta > 0 ? `+${delta}` : delta < 0 ? `${delta}` : '0';
      if (lastVote.choice === 'tie') {
        badgeHtml = `<span class="poll-delta-pill is-tie" title="Roughly equal tie recorded (each gets +0.5 win)">≈ tie${delta !== 0 ? ` (${deltaTxt})` : ''}</span>`;
      } else {
        const won =
          (lastVote.choice === 'a_easier' && r.slug === lastVote.slugA) ||
          (lastVote.choice === 'b_easier' && r.slug === lastVote.slugB);
        badgeHtml = won
          ? `<span class="poll-delta-pill is-up">▲ ${delta > 0 ? `+${delta}` : 'won'}</span>`
          : `<span class="poll-delta-pill is-down">▼ ${delta < 0 ? `${delta}` : 'lost'}</span>`;
      }
    }

    items.push(`
      <div class="poll-standings-row${isVoted ? ' is-just-voted' : ''}">
        <span class="poll-standings-country"><span class="poll-standings-rank">#${idx + 1}</span> ${meta?.flag || ''} ${meta?.shortName || meta?.country || r.slug} ${badgeHtml}</span>
        <span class="muted small-text">${recordStr} · <strong>${r.btScore}</strong></span>
      </div>
    `);
  }

  return `${header}<div class="poll-standings-list">${items.join('')}</div>`;
}

/**
 * Shared controller for both the modal poll and the embedded Progress tab poll.
 */
export function createPollWidgetController({
  getCountries,
  skippedKeys = new Set(),
  elements = {},
  getSource = () => 'modal',
  shouldRefreshStandings = () => true,
  onVoted = null,
}) {
  let pair = null;
  let submitting = false;
  let lastScoresBySlug = new Map();
  let lastVoteSummary = null;

  const snapshotScores = (data) => {
    const m = new Map();
    for (const c of data?.countries || []) {
      if (c?.slug && Number.isFinite(c.btScore)) m.set(c.slug, c.btScore);
    }
    return m;
  };

  const renderStandingsData = (data, voteMeta = lastVoteSummary) => {
    lastScoresBySlug = snapshotScores(data);
    if (!elements.standingsEl || !shouldRefreshStandings()) return;
    elements.standingsEl.innerHTML = renderPollStandingsMarkup(data, getCountries(), voteMeta);
  };

  const setStatus = (text, tone = '') => {
    if (!elements.statusEl) return;
    elements.statusEl.textContent = text;
    elements.statusEl.className = `poll-status-text small-text${tone ? ` ${tone}` : ' muted'}`;
  };

  const setButtonsDisabled = (disabled) => {
    if (elements.cardA) elements.cardA.disabled = disabled;
    if (elements.cardB) elements.cardB.disabled = disabled;
    if (elements.tieBtn) elements.tieBtn.disabled = disabled;
    if (elements.skipBtn) elements.skipBtn.disabled = disabled;
  };

  const loadPair = () => {
    const nextPair = pickNextPollPair(getCountries(), loadVotedPairs(), skippedKeys);
    pair = nextPair;
    if (!nextPair || !elements.cardA || !elements.cardB) return;
    const [a, b] = nextPair;
    if (elements.flagA) elements.flagA.textContent = a.flag || '🌍';
    if (elements.nameA) elements.nameA.textContent = a.shortName || a.country;
    if (elements.codeA) elements.codeA.textContent = a.callingCode || '';
    if (elements.flagB) elements.flagB.textContent = b.flag || '🌍';
    if (elements.nameB) elements.nameB.textContent = b.shortName || b.country;
    if (elements.codeB) elements.codeB.textContent = b.callingCode || '';
  };

  const refreshStandings = async ({ silent = false } = {}) => {
    if (!elements.standingsEl || !shouldRefreshStandings()) return;
    if (!silent) {
      elements.standingsEl.innerHTML = '<span class="muted small-text">Loading live community standings…</span>';
    }
    try {
      const data = await fetchPollStandings();
      renderStandingsData(data, lastVoteSummary);
    } catch (err) {
      elements.standingsEl.innerHTML = `<span class="muted small-text">Could not load standings (${err.message}).</span>`;
    }
  };

  const submitChoice = async (choice) => {
    if (submitting || !pair) return;
    const [a, b] = pair;
    const prevA = lastScoresBySlug.get(a.slug);
    const prevB = lastScoresBySlug.get(b.slug);
    submitting = true;
    setButtonsDisabled(true);
    setStatus('Saving vote…');
    try {
      const res = await submitPollVote({
        slugA: a.slug,
        slugB: b.slug,
        choice,
        source: getSource() || 'modal',
      });
      if (typeof onVoted === 'function') onVoted(res);

      const newScores = snapshotScores(res);
      const nextA = newScores.get(a.slug);
      const nextB = newScores.get(b.slug);
      const deltas = new Map();
      if (Number.isFinite(prevA) && Number.isFinite(nextA)) deltas.set(a.slug, nextA - prevA);
      if (Number.isFinite(prevB) && Number.isFinite(nextB)) deltas.set(b.slug, nextB - prevB);
      lastVoteSummary = { slugA: a.slug, slugB: b.slug, choice, deltas };

      const nameA = `${a.flag || ''} ${a.shortName || a.country}`.trim();
      const nameB = `${b.flag || ''} ${b.shortName || b.country}`.trim();
      const fmtScoreShift = (prev, next) =>
        Number.isFinite(next)
          ? Number.isFinite(prev) && prev !== next
            ? `${prev}→${next}`
            : `${next}`
          : '';
      const scoreInfo =
        Number.isFinite(nextA) && Number.isFinite(nextB)
          ? ` (${fmtScoreShift(prevA, nextA)} / ${fmtScoreShift(prevB, nextB)})`
          : '';

      if (choice === 'tie') {
        setStatus(
          `✓ Tie saved: ${nameA} ≈ ${nameB}${scoreInfo} · ${res.totalVotes} vote${res.totalVotes === 1 ? '' : 's'} total`,
          'ok'
        );
      } else {
        const winner = choice === 'a_easier' ? nameA : nameB;
        const loser = choice === 'a_easier' ? nameB : nameA;
        setStatus(
          `✓ Saved: ${winner} > ${loser}${scoreInfo} · ${res.totalVotes} vote${res.totalVotes === 1 ? '' : 's'} total`,
          'ok'
        );
      }

      if (Array.isArray(res.countries)) {
        renderStandingsData(res, lastVoteSummary);
      } else if (shouldRefreshStandings()) {
        refreshStandings({ silent: true });
      }
      loadPair();
    } catch (err) {
      setStatus(`Could not save vote: ${err.message}`, 'err');
    } finally {
      submitting = false;
      setButtonsDisabled(false);
    }
  };

  const skip = () => {
    if (pair) {
      skippedKeys.add(pairKey(pair[0].slug, pair[1].slug));
    }
    loadPair();
    setStatus('Skipped — here is another pair!');
  };

  const bindEvents = () => {
    elements.cardA?.addEventListener('click', () => submitChoice('a_easier'));
    elements.cardB?.addEventListener('click', () => submitChoice('b_easier'));
    elements.tieBtn?.addEventListener('click', () => submitChoice('tie'));
    elements.skipBtn?.addEventListener('click', skip);
  };

  return { loadPair, refreshStandings, submitChoice, skip, setStatus, bindEvents };
}
