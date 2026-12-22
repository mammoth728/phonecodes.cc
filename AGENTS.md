# AGENTS.md — Repository Guide for Coding Agents

Interactive GeoGuessr phone area-code atlas, trainer, and dual Millionaire quiz app (`https://phonecodes.cc`).
**Zero build step / zero external npm runtime deps** — plain native ES modules + static JSON + Cloudflare Pages Functions + D1.

## Architecture at a Glance

| Path | Responsibility |
| --- | --- |
| `index.html`, `styles.css`, `how-it-works.html` | Single-page shell, themes (`dark`/`light`), and technical spec page |
| `app.js` (~1.3k lines) | Bootstrap, global `state`/`els`, tab/hash router wiring, and controller composition |
| `src/` | Frontend ES modules & pure game engines (see [`src/README.md`](src/README.md)) |
| `lib/` | Shared browser + Cloudflare Workers pure logic (see [`lib/README.md`](lib/README.md)) |
| `functions/api/` | 6 Cloudflare Pages Functions backed by D1 (all import `lib/api-utils.js`) |
| `data/` | Prebuilt static JSON (`countries.json`, `decks.json`, `place-index.json`, `geo-millionaire-data.json`, 83 country polygon files) |
| `scripts/` | Offline data pipelines, polygon optimizer, D1 readers, and `test-all.mjs` |
| `migrations/` | D1 SQL schema migrations |

## Key Invariants (Do Not Break)

1. **Single shared MapLibre WebGL canvas:** There is strictly ONE `<div id="sharedMapContainer" class="map-canvas"></div>` in `index.html` and ONE `state.map` instance owned by `src/shared-map.js` (never re-introduce `studyMap` or `quizMap`).
2. **Decoupled Millionaire engines:** `src/geo-millionaire.js` MUST NOT import from `./millionaire.js` or `./millionaire-tables.js` — both engines share helpers exclusively via `src/millionaire-shared.js`.
3. **Workers helpers live in `lib/`, never `functions/api/`:** Cloudflare Pages Functions compiles files inside `functions/` as HTTP routes, so shared API helpers live in `lib/api-utils.js`.
4. **Lazy startup data:** `state.placeIndex` MUST initialize to `null` (not a truthy object) so `ensurePlaceIndexLoaded()` fetches `data/place-index.json` on demand.
5. **Cache busting:** Cloudflare serves `.js` modules with a 4-hour browser cache (`max-age=14400`). Whenever editing `app.js`, `styles.css`, `src/*.js`, or `lib/*.js`, bump the `?v=...` version token across `index.html` (`app.js`, `<script type="importmap">`, and `styles.css` if changed) and the dynamic imports in `src/millionaire-ui.js`. `scripts/test-all.mjs` verifies that every `src/*.js` and `lib/*.js` file is mapped in the `index.html` import map with the same `?v=...` token as `app.js`.

## Verification & Deploy

```bash
# 1. Syntax-check every runtime JS file
for f in app.js src/*.js lib/*.js functions/api/*.js; do node --check "$f" || exit 1; done

# 2. Run full automated suite (decks, search, router, SRS, EV, poll, API utils, UI integrity, 3000 simulated Millionaire Qs)
node scripts/test-all.mjs

# 3. Optional static JSDoc typecheck (zero runtime deps; checks jsconfig.json + types/app.d.ts + // @ts-check modules)
npm run typecheck

# 4. Local static dev server (default port 4173)
node server.mjs

# 5. Production deploy (Cloudflare Pages)
npx wrangler@3 pages deploy . --project-name=areacodesgg --branch=production --commit-dirty=true
```

Always smoke-test **`https://phonecodes.cc`** (not `areacodesgg.pages.dev`) after deploying.
Note: `scripts/test-all.mjs` runs `testUiModuleIntegrity()`, which checks static ESM import/export resolution, exact `deps` parity across all 8 UI factory controllers, unique `els` keys, `placeIndex: null`, single-canvas invariant, and zero unbound bare function calls.

## Where to Edit Common Tasks

- **Atlas map / country explorer / global search:** `src/atlas-ui.js`
- **Train deck catalog / SRS queue / calling codes:** `src/deck-browser-ui.js` (wired via `src/train-ui.js`)
- **Live quiz HUD / speedrun / quiz map click & hover:** `src/quiz-session-ui.js` (wired via `src/train-ui.js`)
- **Shared MapLibre lifecycle / reparenting / style switching:** `src/shared-map.js` + `src/map-helpers.js`
- **Pattern sweep animation overlay:** `src/pattern-overlay.js`
- **Progress tab / Poll modal / Credits modal / Feedback form:** `src/progress-modals-ui.js` + `src/poll.js`
- **Area-Code Millionaire rules / questions:** `src/millionaire.js` + `src/millionaire-tables.js`
- **Geo Millionaire rules / questions:** `src/geo-millionaire.js`
- **Shared Millionaire ladder, highscores, lifelines, haversine:** `src/millionaire-shared.js`
- **Millionaire UI / arcade scoreboard / map reveals:** `src/millionaire-ui.js`
- **New/updated API endpoint:** `functions/api/*.js` + matching normalizer in `lib/*.js`
