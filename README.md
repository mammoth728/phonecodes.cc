# phonecodes.cc — Area Code Explorer & Trainer

An interactive GeoGuessr phone area-code study atlas, pattern visualizer, campaign trainer, **"Who Wants to Be a Goiás Cow Millionaire"** speedrun quiz, and **Geo Millionaire (BETA)** covering **83 area-code countries** (**3,405 area codes**, **794 decks**) plus **107 Official Street View (+ China)** countries in `+Dial` and Geo Millionaire.

Open-sourced under the MIT License for anyone in the GeoGuessr community to play, fork, host, maintain, or extend.

For codebase navigation (especially for coding agents and contributors), see [`AGENTS.md`](AGENTS.md), [`src/README.md`](src/README.md), and [`lib/README.md`](lib/README.md).

## Highlights

- **🗺️ Atlas:** Browse 83 countries sorted by `🔥 Best Value` (12-unit knapsack) or `A–Z`, view auto-synthesized **Essentials Cheat-Sheets** (learn-first anchors, pattern tidiness, zone-sufficient prefixes, `"On signs:"` local formatting tips), and watch geographic phone-code **Pattern** sweeps.
- **🎯 Train (`⚡ Decks`, `🌍 Country`, & `📞 +Dial`):** **794 decks** across 6 Episodes plus `🔥 Start here` Core Essentials, smart multi-word tokenized search (`mex 8`, `br 62`, `+39`), US themed decks, and 6 `+Dial` international calling-code decks with passive flag training.
- **🐄 Millionaire:** Top-level 15-rung progressive phone-code speedrun quiz (`S/A` gating through mid-game, `C`-grade boss finishers on Q14–Q15), clickable A–D map pins, **50:50**, **📊 Audience**, **📞 Friend**, mobile-bait traps, and 80s Arcade highscores.
- **✿ Geo Millionaire (BETA):** World geography & placenames 15-rung ladder awarding **Estonian White Flowers**, covering 107 Street View countries, physical overlays (rivers, lakes, islands, mountains, straits), compact-country same-border pin hunts, and distance-weighted smart lifelines.
- **📊 Progress & Community:** Embedded head-to-head **Community Findability Poll** with live Bradley-Terry standings (`GET /api/poll`), private **"Suggest a Fix"** submission form (`POST /api/feedback`), Mastery stats, and granular `localStorage` data management.

## Architecture Notes

- **Zero build step / zero external npm runtime deps:** Native ES modules, pre-optimized static GeoJSON (`data/*.json`), and 6 Cloudflare Pages Functions (`functions/api/*.js`) backed by D1.
- **Single shared MapLibre WebGL canvas:** `src/shared-map.js` manages one `#sharedMapContainer` / `state.map` instance shared across Atlas, Train, and both Millionaire modes.
- **Decoupled lazy engines:** `src/millionaire.js` (with tables in `src/millionaire-tables.js`) and `src/geo-millionaire.js` are dynamically imported only when played and share helpers through `src/millionaire-shared.js`.

## Free Public Hosting (Zero Build Step)

The entire app is plain static HTML/CSS/JS + JSON (no bundler, no API keys needed for static use):

- **GitHub Pages:** Push this repo to GitHub → **Settings → Pages → Deploy from `main` (`/`)**.
- **Cloudflare Pages / Netlify Drop:** Connect the GitHub repo (or drag-and-drop the folder) with no build command and publish directory `.`.

## Local Development & Verification

```bash
# Start local static dev server (default port 4173)
node server.mjs

# Run automated data, EV, deck, UI-integrity, and 3,000-question Millionaire test suite
node scripts/test-all.mjs
```

### How EV is scored (v3)

The question behind every EV badge, Deck Tier, and Country Cheat-Sheet: *with a tiny memory budget, which codes do you learn first?*

```
value(code) = mapWeight x findability   how often the country shows up (ACW+AMW+AIW), and sign findability
            x exposure                  45% sign-weighted Street View density + 50% pop^0.85 + 5% sqrt(area)
            x gain                      GeoGuessr points added (40% vs country + 60% vs parent zone for 3+ digits)
            / cost                      digits, pattern tidiness, look-alike codes, extra numbers on one card
```

- **Competitive Moving weights (`data/comp-map-weights.json`)** blend A Community World, A Moving World, and An Informed World (with a first-class floor for China).
- **Street View exposure (`data/code-sv-exposure.json`)** bins 80k+ Vali/AAW coordinates into area-code polygons and weights them by urban sign density.
- **Hierarchical gain (`gainVsZone`)** discounts codes clustered tightly inside a 2-digit zone (e.g. Mexico `476`, Argentina `236`) while preserving far-flung or distinct sub-zones (`mx:664`, `ar:29x`, `ru:41x`), and flags compact prefixes where the 2-digit prefix alone suffices (`groupEv[prefix].zoneSufficient`).
- **Country EV ranking** uses a 12-effort-unit greedy knapsack (`evKnapsack`) rather than averaging across hundreds of sub-codes.

### Community Poll, Feedback & Rebuilding Data

- Tune editorial `findability` in `data/country-editorial.json` or constants in `scripts/compute-code-ev.mjs`; fix city/region labels in `data/place-name-overrides.json`.
  ```bash
  node scripts/build-place-names.mjs      # only if names/overrides changed (needs network for GeoNames)
  node scripts/build-code-population.mjs  # only if the GeoNames cache or polygons changed
  node scripts/optimize-polygons.mjs      # simplify & quantize country GeoJSON (~69% smaller)
  node scripts/build-comp-map-weights.mjs # refresh blended ACW/AMW/AIW country weights
  node scripts/build-sv-exposure.mjs      # re-bin SV coordinate pools into code polygons
  node scripts/compute-code-ev.mjs
  node scripts/build-decks.mjs
  node scripts/build-geo-millionaire-data.mjs
  node scripts/probe-ev.mjs               # optional: check where specific codes rank
  node scripts/analyze-poll.mjs           # inspect live Community Findability Poll standings
  node scripts/read-feedback.mjs          # read submitted community feedback notes from D1 (--local for dev)
  node scripts/test-all.mjs
  ```

## Data Credits & Shoutouts

- **Community & Inspiration:**
  - **Emily** ([geo.emily.bz](https://geo.emily.bz/)) — area-code polygons for 29 countries and map-quiz UX inspiration.
  - **HelloQuiz** ([helloquiz.app](https://helloquiz.app/)) & its community quiz authors — area-code polygons for 23 countries.
  - **Plonk It**, **LearnableMeta**, and the GeoGuessr community (players, mapmakers, and streamers) — sign-reading conventions, findability notes, and collective meta inspiration.
- **Human + AI Authorship:**
  - Concept, GeoGuessr direction, curation, QA, and ongoing design by Creator ([GeoGuessr Profile](https://www.geoguessr.com/user/6a14984e0f49baf293f42303)).
  - Code, data pipelines, and Cloudflare Functions written collaboratively with AI coding tools (**Google Antigravity / Gemini / Claude**).
- **Boundaries, Metadata & Libraries:**
  - **GADM** & **Wikipedia** — admin boundaries & numbering plans (AL, BA, XK, LT, ME, MK, AE).
  - **Aliyun DataV** — China prefectural boundaries.
  - **GeoNames** (`cities5000` / `cities15000` / `admin1CodesASCII`, CC BY 4.0) — city names, populations, and capitals.
  - **Google [`libphonenumber`](https://github.com/google/libphonenumber)** (Apache-2.0) — calling & area-code metadata.
  - **ACW**, **slashP** (`Vali` / `slashpeekbot` — AMW & AIW), **Lonanche** (`likeacw`), and **GeoGuess-Maps** (`aaw-5000`) — competitive moving-map & Street View exposure weights.
  - **MapLibre GL JS** (BSD-3-Clause) & **[OpenFreeMap](https://openfreemap.org/) / OpenMapTiles / [OpenStreetMap](https://www.openstreetmap.org/copyright)** (ODbL) — vector basemaps.
  - **Natural Earth** (Public Domain) — world, `+Dial`, and physical-geography overlay boundaries.
  - **Cloudflare Pages & D1** — hosting & anonymous poll/feedback/deck-stats storage.

## Disclaimer

Fan-made, non-commercial community study tool (not affiliated with GeoGuessr AB). Area-code boundaries, EV scores, and mobile-trap notes are community-curated aids; progress and Millionaire highscores save locally in your browser.
