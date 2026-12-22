# `lib/` — Shared Browser & Cloudflare Workers Pure Logic

Zero-DOM pure ES modules imported by both frontend code / offline scripts and `functions/api/*.js` Cloudflare Pages Functions. Keeping shared Workers code here (outside `functions/`) prevents Wrangler from exposing helper files as public HTTP routes.

- `api-utils.js` — Shared Pages Functions helpers (`JSON_HEADERS`, `jsonResponse`, `readJsonBody`, `sha256Short`, `getClientIpHash`).
- `map-core.js` — Core GeoJSON grouping, prefix logic, color assignment, and point-in-polygon math (`buildGroups`, `findGroupForFeature`, `pointInMultiPolygon`, etc.).
- `learnability.js` — Code/pattern tidiness & learnability heuristics used by the EV pipeline.
- `poll-stats.js` — Canonical slug validation (synced with all 83 countries in `data/countries.json`), vote normalization, and Bradley-Terry standings solver.
- `feedback.js` — Payload validation/normalization for `POST /api/feedback`.
- `play-stats.js` — Payload validation/normalization for Millionaire play telemetry (`/api/play`).
- `deck-stats.js` — Payload validation/normalization for Train deck telemetry (`/api/deck-play`).
- `deck-ratings.js` — Validation & aggregation for 1–5★ deck usefulness ratings (`/api/deck-rating`).
- `question-ratings.js` — Validation for 1–3★ question ratings (`/api/question-rating`).
