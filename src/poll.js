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
  const res = await fetch('/api/poll');
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export function renderPollStandingsMarkup(data, countries = []) {
  const bySlug = new Map(countries.map((c) => [c.slug, c]));
  const rows = (data.countries || []).filter((c) => c.appearances > 0);
  const header = `<div class="poll-standings-head"><span>${data.totalVotes} community vote${data.totalVotes === 1 ? '' : 's'} · ${data.uniqueVoters} voter${data.uniqueVoters === 1 ? '' : 's'}</span><span class="muted">Findability (0–100)</span></div>`;
  if (!rows.length) {
    return `${header}<p class="muted small-text" style="margin:6px 0 0;">No votes yet — cast the first one!</p>`;
  }
  const showList = rows.length <= 14 ? rows : [...rows.slice(0, 7), null, ...rows.slice(-7)];
  const items = showList
    .map((r) => {
      if (!r) return '<div class="poll-standings-sep">· · ·</div>';
      const meta = bySlug.get(r.slug);
      return `
        <div class="poll-standings-row">
          <span>${meta?.flag || ''} ${meta?.shortName || meta?.country || r.slug}</span>
          <span class="muted small-text">${r.wins}W–${r.losses}L · <strong>${r.btScore}</strong></span>
        </div>
      `;
    })
    .join('');
  return `${header}<div class="poll-standings-list">${items}</div>`;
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

  const refreshStandings = async () => {
    if (!elements.standingsEl || !shouldRefreshStandings()) return;
    elements.standingsEl.innerHTML = '<span class="muted small-text">Loading live community standings…</span>';
    try {
      const data = await fetchPollStandings();
      elements.standingsEl.innerHTML = renderPollStandingsMarkup(data, getCountries());
    } catch (err) {
      elements.standingsEl.innerHTML = `<span class="muted small-text">Could not load standings (${err.message}).</span>`;
    }
  };

  const submitChoice = async (choice) => {
    if (submitting || !pair) return;
    const [a, b] = pair;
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
      setStatus(`✓ Saved (${res.totalVotes} community vote${res.totalVotes === 1 ? '' : 's'} total) — next matchup!`, 'ok');
      loadPair();
      if (shouldRefreshStandings()) refreshStandings();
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
