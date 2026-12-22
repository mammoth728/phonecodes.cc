# `src/` — Frontend Modules & Game Engines

Every file is a native ES module with zero build step. `testUiModuleIntegrity()` in `scripts/test-all.mjs` checks imports/exports, `deps` parity, single-canvas usage, and unbound calls across these files.

## Core Shell & Shared Helpers
- `shared-map.js` — Owns the single MapLibre WebGL instance (`state.map`), reparents `#sharedMapContainer` between `#exploreMapViewport` and `#learnMapViewport`, routes layer events by active tab, and manages style sync/reload.
- `map-helpers.js` — Pure MapLibre styling/layer helpers (`getMapStyle`, `ensureRegionLayers`, `ensureRegionLabelLayer`, `ensureGeoOverlayLayers`, `setRegionsHoverKeys`, `setBasemapLabelsVisible`, `FitBoundsControl`, `exportCountryPng`).
- `app-helpers.js` — Shared constants (`STORAGE_PROGRESS_KEY`, `CREATOR_PROFILE_URL`, `WORLD_CALLING_CODES_ENTRY`), pure storage/UI/geometry utilities (`loadProgress`, safe `saveProgress`, `escapeHtml`, `formatDurationMs`, `getDefaultPreset`, `getZoneLabelPositions`), and `createStateHelpers(state)`.
- `router.js` — Hash/query URL parsing, formatting, and history sync (`#/` routes).
- `sheet.js` — Draggable mobile bottom sheet / collapsible desktop sidebar controller.
- `regions.js` — Country-to-continent mapping and filter labels.

## Feature Controllers (`create*` Factories)
- `atlas-ui.js` — Atlas world map, country explorer, region sidebar, Cheat-Sheets, PNG export, and global search autocomplete.
- `train-ui.js` — Thin facade composing `deck-browser-ui.js` + `quiz-session-ui.js` behind a single `createTrainUI(...)` interface.
- `deck-browser-ui.js` — 794-deck campaign catalog, SRS review/muted views, `+Dial` calling-code panel, quick decks, and 1–5★ deck ratings.
- `quiz-session-ui.js` — Live quiz HUD, timers, speedrun runtime, quiz map paint/hover/click picking, and hint/study controls.
- `pattern-overlay.js` — Animated numeric phone-code sweep SVG/HUD overlay and polygon flash crossfade.
- `millionaire-ui.js` — Shared UI controller for both Millionaire modes, map reveal pins/overlays, arcade highscores, and lazy `import()` of the active engine.
- `progress-modals-ui.js` — Progress dashboard, Community Poll modal, Credits/About modal, Feedback form, and granular local-data reset.
- `poll.js` — Head-to-head Community Findability Poll pair picker, API client, standings renderer, and reusable widget controller.

## Pure Logic & Game Engines (Browser + Node Testable)
- `millionaire-shared.js` — Shared ladder (`COW_LADDER`), highscore/recent-key `localStorage` CRUD, `shuffleList`, `pickRandom`, `randInt`, `haversineKm`, `FRIEND_PERSONAS`, and unified lifeline simulators (`applySmartFiftyFifty`, `simulateAudiencePoll`, `simulatePhoneFriend`).
- `millionaire.js` — Area-Code ("Goiás Cow") Millionaire 15-rung question generator (imports tables from `millionaire-tables.js`).
- `millionaire-tables.js` — Static curated tables (`SEEDED_HIGHSCORES`, `MOBILE_BAIT_POOL`, `CAPITAL_CODE_ENTRIES`, `SWEEP_DIRECTION_ITEMS`, `DYNAMIC_SIGN_COUNTRIES`, US/tier code sets, `ICONIC_EASY_SLUGS`).
- `geo-millionaire.js` — World Geography & Placenames ("Estonian White Flowers") Millionaire engine. Strictly decoupled from `millionaire.js` and `millionaire-tables.js`.
- `deck-search.js` — Tokenized multi-word smart search & normalization for the 794-deck catalog.
- `srs.js` — Spaced-repetition box scheduling, snooze, mute/restore, due queue, and suggested decks.
- `speedrun.js` — Episode speedrun state machine (hearts, splits, PB tracking).
