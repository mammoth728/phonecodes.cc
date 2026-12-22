// @ts-check
/**
 * Episode Speedrun Gauntlet state machine:
 * - Play sequentially from Level 1 through an Episode on one cumulative clock
 * - Start with 3 hearts; lose 1 per wrong click/reveal; clean sweep heals +1 heart (max 3)
 */

export const MAX_HEARTS = 3;

/**
 * @param {{ episodeId: number | string, decks: DeckEntry[] }} opts
 * @returns {SpeedrunState}
 */
export function createSpeedrun({ episodeId, decks }) {
  const queue = [...decks].sort((a, b) => (a.levelNum || 0) - (b.levelNum || 0));
  return {
    active: true,
    episodeId,
    queue,
    index: 0,
    hearts: MAX_HEARTS,
    maxHearts: MAX_HEARTS,
    clearedCount: 0,
    totalCorrect: 0,
    totalAttempts: 0,
    startedAt: performance.now(),
    finishedMs: null,
    splits: [],
    ended: false,
    won: false,
  };
}

/**
 * @param {SpeedrunState | null | undefined} run
 * @returns {SpeedrunState | null | undefined}
 */
export function applySpeedrunHit(run) {
  if (!run || run.ended) return run;
  run.totalCorrect += 1;
  run.totalAttempts += 1;
  return run;
}

/**
 * @param {SpeedrunState | null | undefined} run
 * @returns {SpeedrunState | null | undefined}
 */
export function applySpeedrunMiss(run) {
  if (!run || run.ended) return run;
  run.hearts = Math.max(0, run.hearts - 1);
  run.totalAttempts += 1;
  if (run.hearts <= 0) {
    run.ended = true;
    run.won = false;
    run.finishedMs = Math.max(100, performance.now() - run.startedAt);
  }
  return run;
}

/**
 * @param {SpeedrunState | null | undefined} run
 * @param {{ deck: DeckEntry, levelMs: number, levelAcc: number, cleanSweep: boolean }} opts
 * @returns {{ healed: boolean, run: SpeedrunState | null | undefined }}
 */
export function completeSpeedrunLevel(run, { deck, levelMs, levelAcc, cleanSweep }) {
  if (!run || run.ended) return { healed: false, run };
  run.splits.push({
    deckId: deck.id,
    levelNum: deck.levelNum,
    title: deck.title,
    flag: deck.flag || '',
    ms: levelMs,
    acc: levelAcc,
  });
  run.clearedCount += 1;

  let healed = false;
  if (cleanSweep && run.hearts < run.maxHearts) {
    run.hearts += 1;
    healed = true;
  }

  run.index += 1;
  if (run.index >= run.queue.length) {
    run.ended = true;
    run.won = true;
    run.finishedMs = Math.max(100, performance.now() - run.startedAt);
  }
  return { healed, run };
}

export function renderHeartsMarkup(hearts, maxHearts = MAX_HEARTS) {
  let out = '';
  for (let i = 1; i <= maxHearts; i++) {
    out += i <= hearts ? '❤️' : '🖤';
  }
  return out;
}
