# Implementation Plan: World Geography & Placenames Millionaire (Agent Playbook)

> **Target Executor:** Fast coding models (e.g., **Neon High**).
> **Design Reference:** Read [`docs/geo-millionaire-design.md`](./geo-millionaire-design.md) before starting.
> **Execution Rule:** Complete **one phase at a time** in strict order (`Phase 1` → `Phase 5`). Run the phase's **Verification Command** and fix any assertion failures before advancing to the next phase.

---

## 0. Global Guardrails (DO NOT VIOLATE)

1. **Zero Build Step / Zero NPM Runtime Dependencies:** The frontend is plain ES modules (`index.html`, `app.js`, `src/*.js`, `lib/*.js`) + static `data/*.json`. Never introduce bundlers, TypeScript, React, or runtime network fetches to external APIs.
2. **Do Not Regress AreaCodes GG:** `node scripts/test-all.mjs` MUST continue passing `100%` after every single phase. Never delete or rename keys in `data/countries.json`, `data/place-index.json`, `data/decks.json`, or `data/comp-map-weights.json` (`countries` key).
3. **Neutral Findability (`1.0`):** NEVER multiply country weights by `country-editorial.json` `findability` inside Geography Millionaire. Every country has `findability = 1.0`. Use competitive moving map weights (`comp-map-weights.json` → `worldCountries[slug].blendedWeight`, with `1.5` floor for `cn` and `0.08` floor for microstates).
4. **Map-Visible Places Only:**
   - Reject all GeoNames `fcode === 'PPLX'` (suburban wards/sections like *Favoriten*, *Kennedy*, *Stróvolos*, *Songjiang*, *Ecatepec*).
   - Reject non-capital satellite suburbs within `25 km` of a city with `≥ 4×` their population.
   - For Indonesia (`id`), NEVER emit bare `Kabupaten` regency names that are not standalone `PPLC` / `PPLA` / `pop ≥ 120,000` cities or physical islands/lakes/volcanoes.
5. **No Basemap Label Spoilers:** On any question that shows map pins `A–D` or highlights a target polygon/point/line on the MapLibre map, OpenFreeMap `symbol` layers MUST be hidden during `phase === 'question'` and restored during `phase === 'reveal'`.

---

## Phase 1: Expand Competitive Map Weights to All 107 SV Countries

### 1.1 Files to Read First
- `scripts/build-comp-map-weights.mjs`
- `data/calling-codes-world.json` (contains all 107 Official Street View + China countries with `slug`, `country`, `shortName`, `flag`, `continent`, `center`, `bbox`, `geometry`)
- `data/comp-map-weights.json`

### 1.2 Files to Modify
- `scripts/build-comp-map-weights.mjs`
- `data/comp-map-weights.json` (regenerated output)

### 1.3 Exact Specification
1. In `scripts/build-comp-map-weights.mjs`:
   - Keep `output.countries` **100% unchanged** (keyed by the 60 slugs from `data/countries.json`) so `scripts/compute-code-ev.mjs` and `scripts/test-all.mjs` remain untouched.
   - Expand `NAME_TO_ISO` to cover all 47 extra Official Street View countries in `data/calling-codes-world.json`:
     `AD, BD, BT, BW, CR, CW, DK, EE, FO, GE, GH, GI, GL, GT, HK, IL, IN, IS, JO, KE, KG, LA, LB, LS, LU, LV, MC, MG, MN, MO, MT, NA, NG, NP, OM, PA, PY, QA, RW, SG, SM, SN, ST, SZ, TN, UG, VN` (handle ACW sheet aliases like `"eswatini"` / `"swaziland"` → `SZ`, `"curacao"` / `"curaçao"` → `CW`, `"faroe islands"` → `FO`, `"sao tome and principe"` / `"são tomé and príncipe"` → `ST`, `"hong kong"` → `HK`, `"macau"` / `"macao"` → `MO`).
   - Load `data/calling-codes-world.json` and build a new top-level map `output.worldCountries` keyed by all **107** `entry.slug`s:
     ```json
     "in": {
       "iso": "IN",
       "country": "India",
       "acw": { "count": 2650, "pct": 2.373 },
       "amw": { "weight": 2500, "pct": 2.269 },
       "aiw": { "count": 2498, "pct": 2.283 },
       "blendedWeight": 2.308,
       "effectiveGeoWeight": 2.308
     }
     ```
   - Compute `effectiveGeoWeight`:
     - For `cn`: `Math.max(1.5, blendedWeight)`
     - For all others: `Math.max(0.08, blendedWeight)`
2. If running inside an offline sandbox where GitHub/Google Sheets cannot be fetched, add an `--offline-fallback` path or fallback reader that preserves existing `countries` entries and estimates any missing country from cached data; when network is permitted, run `node scripts/build-comp-map-weights.mjs` normally.

### 1.4 Phase 1 Verification
Run:
```bash
node -e "
const fs = require('fs');
const cmw = JSON.parse(fs.readFileSync('data/comp-map-weights.json', 'utf8'));
const ccw = JSON.parse(fs.readFileSync('data/calling-codes-world.json', 'utf8'));
if (Object.keys(cmw.countries).length !== 60) throw new Error('countries broken');
if (!cmw.worldCountries || Object.keys(cmw.worldCountries).length !== ccw.length) {
  throw new Error('Expected ' + ccw.length + ' worldCountries, got ' + Object.keys(cmw.worldCountries || {}).length);
}
if (cmw.worldCountries.cn.effectiveGeoWeight < 1.5) throw new Error('China floor missing');
if (cmw.worldCountries.in.effectiveGeoWeight < 1.0) throw new Error('India weight too low');
console.log('Phase 1 OK:', Object.keys(cmw.worldCountries).length, 'world countries');
" && node scripts/test-all.mjs
```

---

## Phase 2: Offline Map-Visible Places & Physical Features Dataset

### 2.1 Files to Read First
- `scripts/build-place-names.mjs` (reuse `/tmp/lpc-place-cache/cities15000.txt` and `admin1CodesASCII.txt` download/cache helpers)
- `scripts/build-calling-codes-world.mjs` (reuse Natural Earth fetch + `simplifyClosedRing` / `roundCoords` helpers)
- `data/place-index.json`

### 2.2 Files to Create
- `data/geo-feature-overrides.json` (curated river–city links, mountain–city links, strait/sea pairs, homonym sets, and display-name cleanups)
- `scripts/build-geo-millionaire-data.mjs`
- `data/geo-millionaire-data.json` (generated compact runtime bundle — target size: **`≤ 650 KB` uncompressed**, `≤ 160 KB` gzipped)

### 2.3 Curated Overrides Schema (`data/geo-feature-overrides.json`)
Seed this file cleanly with deterministic high-value geographical facts that automated point-to-line proximity can miss or under-describe:
1. **`cityNameFixes`**: `{ "JT.123": ... }` or `"CountryISO:RawName": "CleanName"` (e.g. `"AT:Wien": "Vienna"`, `"IT:Firenze": "Florence"`, `"IT:Napoli": "Naples"`, `"IT:Venezia": "Venice"`, `"DE:München": "Munich"`, `"DE:Köln": "Cologne"`, `"SE:Göteborg": "Gothenburg"`, `"DK:København": "Copenhagen"`, `"PL:Warszawa": "Warsaw"`, `"PL:Kraków": "Kraków"`, `"RO:București": "Bucharest"`, `"RS:Beograd": "Belgrade"`, `"UA:Kyiv": "Kyiv"`, `"RU:Moskva": "Moscow"`, `"RU:Sankt-Peterburg": "St. Petersburg"`, `"CN:Guangzhou": "Guangzhou"`, `"EG:Al Qāhirah": "Cairo"`). *(Note: GeoNames `cities15000.txt` col 1/2 already uses English for many capitals, but verify top 100 cities!)*
2. **`riverCities`**: At least **45 iconic rivers** mapped to verified major cities on their banks + outflow sea/basin:
   - Examples: `Danube` (`Vienna, Bratislava, Budapest, Novi Sad, Belgrade`, outflow `Black Sea`), `Rhine` (`Basel, Strasbourg, Mannheim, Cologne, Rotterdam`, outflow `North Sea`), `Volga` (`Nizhny Novgorod, Kazan, Samara, Saratov, Volgograd, Astrakhan`, outflow `Caspian Sea`), `Seine` (`Paris, Rouen, Le Havre`), `Loire` (`Orléans, Tours, Nantes`), `Rhône` (`Geneva, Lyon, Avignon`), `Tagus` (`Toledo, Lisbon`), `Po` (`Turin, Piacenza, Cremona`), `Vistula` (`Kraków, Warsaw, Gdańsk`), `Dnieper` (`Kyiv, Dnipro, Zaporizhzhia, Kherson`), `Don` (`Voronezh, Rostov-on-Don`), `Ob` (`Barnaul, Novosibirsk, Surgut`), `Yenisei` (`Krasnoyarsk`), `Angara` (`Irkutsk`), `Amur` (`Blagoveshchensk, Khabarovsk`), `Yangtze` (`Chongqing, Wuhan, Nanjing, Shanghai`), `Yellow River` (`Lanzhou, Zhengzhou, Jinan`), `Mekong` (`Vientiane, Phnom Penh, Can Tho`), `Ganges` (`Kanpur, Varanasi, Patna`), `Nile` (`Khartoum, Cairo`), `Niger` (`Bamako, Niamey`), `Mississippi` (`Minneapolis, St. Louis, Memphis, New Orleans`), `St. Lawrence` (`Montréal, Québec City`), `Amazon` (`Iquitos, Manaus, Santarém, Macapá`), `Paraná` (`Posadas, Corrientes, Paraná, Rosario`), `Río de la Plata` (`Buenos Aires, Montevideo`), `Murray` (`Albury, Mildura, Murray Bridge`).
3. **`mountainAnchors`**: At least **30 mountain range → city / border pairings** (e.g. `Andes` → `Santiago, Mendoza, Quito, La Paz, Cusco`; `Alps` → `Innsbruck, Grenoble, Salzburg, Bolzano, Zürich`; `Pyrenees` → border `France & Spain`, cities `Pau, Pamplona, Andorra la Vella`; `Carpathians` → `Brașov, Cluj-Napoca, Košice, Zakopane`; `Urals` → `Yekaterinburg, Chelyabinsk, Perm`; `Caucasus` → `Tbilisi, Vladikavkaz, Sochi`; `Apennines` → `Italy`; `Drakensberg` → `Lesotho / KwaZulu-Natal`; `Southern Alps` → `South Island, New Zealand`; `Rockies` → `Denver, Calgary, Salt Lake City`; `Atlas Mountains` → `Morocco / Algeria / Tunisia`; `Himalayas` → `Kathmandu, Thimphu`).
4. **`lakeAndStraitFacts`**: At least **30 iconic lakes & straits** with anchor cities/borders (e.g. `Lake Baikal` ↔ `Irkutsk / Buryatia`; `Lake Titicaca` ↔ `Puno & La Paz (Bolivia / Peru)`; `Lake Toba` ↔ `North Sumatra (Medan)`; `Tonlé Sap` ↔ `Cambodia (Siem Reap)`; `Issyk-Kul` ↔ `Kyrgyzstan`; `Lake Balkhash` ↔ `Kazakhstan`; `Lake Victoria` ↔ `Uganda, Kenya & Tanzania (Kampala, Kisumu)`; `Lake Geneva` ↔ `Geneva & Lausanne`; `Strait of Malacca` ↔ `Sumatra & Peninsular Malaysia`; `Sunda Strait` ↔ `Java & Sumatra`; `Strait of Gibraltar` ↔ `Spain & Morocco`; `Bosphorus` ↔ `Istanbul (Black Sea to Sea of Marmara)`; `Bass Strait` ↔ `Victoria & Tasmania`; `Cook Strait` ↔ `North & South Island, New Zealand`; `Magellan Strait` ↔ `Punta Arenas, Southern Chile`; `Bering Strait` ↔ `Chukotka (Russia) & Alaska (USA)`).
5. **`homonymGroups`**: At least **18 cross-country homonym city groups** with coordinates and country slugs (`Córdoba` AR/ES/CO, `Mérida` MX/ES, `La Paz` BO/MX, `Santiago` CL/ES, `Valencia` ES/VE, `Brest` FR/BY, `San José` CR/US, `Georgetown` MY-Penang/GY/US, `Newcastle` GB/AU/ZA, `Hamilton` NZ/CA, `Perth` AU/GB, `granada` ES/NI, `Cartagena` CO/ES, `Toledo` ES/US, `St. Petersburg` RU/US, `Colombo`/`Colón`, `Victoria` CA-BC/SC/HK, ` Santa Cruz` BO/ES-Tenerife/AR).

### 2.4 Builder Algorithm (`scripts/build-geo-millionaire-data.mjs`)
1. **Inputs:**
   - `data/calling-codes-world.json` (107 SV countries)
   - `data/comp-map-weights.json` (`worldCountries`)
   - `data/countries.json` + `data/place-index.json` (for existing curated region/group names & eponymous matching)
   - GeoNames `cities15000.zip` (`cities15000.txt`) + `admin1CodesASCII.txt` (cached in `/tmp/lpc-place-cache/`)
   - Natural Earth `50m` Physical GeoJSONs (cached in `/tmp/`):
     - `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_rivers_lake_centerlines.geojson`
     - `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_lakes.geojson`
     - `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_geography_regions_polys.geojson`
     - `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_coastline.geojson`
   - `data/geo-feature-overrides.json`
2. **Map-Visible City Filtering (`isMapVisiblePlace`):**
   - Only consider cities whose ISO2 maps to one of the 107 SV countries (plus `PR, GU, VI` → `us`, `GL` → `gl`, `FO` → `fo`, `GI` → `gi`, `HK` → `hk`, `MO` → `mo`, `CW` → `cw`).
   - **Step A (Drop wards):** Reject `fcode === 'PPLX'` or `fcode.startsWith('PPLH')` / `PPLQ` / `PPLW`. Keep only `PPLC`, `PPLA`, `PPLA2`, `PPLA3`, `PPL`, `PPLG`.
   - **Step B (Compute Isolation Radius):** For each city $c$ in the global pool, compute `isolationKm` = Haversine distance to the nearest city $c'$ with `c'.pop > c.pop * 1.15` (if global #1 Tokyo/Shanghai, set `isolationKm = 5000`).
   - **Step C (Metro-Shadow Dedupe):** Reject any non-`PPLC` city that sits within `25 km` of another city in the same country having `pop >= 4 * c.pop` (and within `16 km` if `pop >= 2.2 * c.pop` unless `c.fcode === 'PPLA'`).
   - **Step D (Visibility Threshold — "Shows Up On Maps"):** Keep city $c$ if ANY of:
     - `fcode === 'PPLC'` (national capital)
     - `fcode === 'PPLA'` AND (`pop >= 45000` OR `isolationKm >= 80`)
     - `pop >= 150000` (for giant-pop countries `CN, IN, ID, BR, US, MX, JP, PH, NG, BD`: require `pop >= 220000` unless `fcode === 'PPLA'` or `isolationKm >= 110`)
     - `pop >= 30000` AND `isolationKm >= 130`
     - `pop >= 10000` AND `isolationKm >= 260` (captures iconic frontier hubs: *Alice Springs, Ushuaia, Whitehorse, Yellowknife, Tromsø, Rovaniemi, Hammerfest, Qaqortoq/Nuuk, Magadan, Yakutsk, Iquitos, Punta Arenas, Walvis Bay, Maun*)
   - **Per-Country Cap:** Keep top **65** cities per country ranked by `fameScore` (ensures giant countries like `CN`/`US`/`IN`/`BR` stay balanced and total global city count sits cleanly around **1,600–2,200** high-signal map-visible cities!).
3. **Physical & Graphical Tagging per City:**
   - **`isCoastal`:** True if within `18 km` of `ne_50m_coastline.geojson` (and elevation `< 120 m` if elevation col 15/16 present in GeoNames).
   - **`rivers`:** Match from `geo-feature-overrides.json` + within `14 km` of a named `ne_50m_rivers_lake_centerlines` feature (`scalerank <= 6`).
   - **`lakes`:** Match from `geo-feature-overrides.json` + within `16 km` of a named `ne_50m_lakes` polygon (`scalerank <= 5`).
   - **`eponymousFeature`:** True if city name or its `admin1Name` shares a root token (`>= 4` chars) with a Natural Earth river, lake, mountain range, desert, or island in the same continent, OR matches `geo-feature-overrides.json`.
4. **Compute `fameScore` (`0.00` to `1.00`, rounded to 3 decimals):**
   - Implement the exact formula from Section 5.1 of `docs/geo-millionaire-design.md`.
   - Also store `selectionWeight = (1 + 0.45 * (rivers.length || lakes.length || eponymousFeature ? 1 : 0))` so physical-feature-connected places get a **1.45× natural boost**!
5. **Extract Compact Physical Feature Shapes (`features` array in `data/geo-millionaire-data.json`):**
   - Include top ~120 major rivers (simplified to `0.08°` tolerance), top ~50 lakes, top ~70 islands (`ISLAND` from `ne_50m_geography_regions_polys` or multi-polygon components like *Hokkaido, Honshu, Kyushu, Shikoku, Sakhalin, Kamchatka, Sumatra, Java, Kalimantan, Sulawesi, Bali, Flores, Timor, Luzon, Mindanao, Tasmania, South Island, North Island, Sicily, Sardinia, Corsica, Crete, Cyprus, Peloponnese, Gotland, Jutland, Newfoundland, Vancouver Island, Baffin Island, Tierra del Fuego, Chiloé, Hainan*), and top ~45 mountain ranges / deserts (`RANGE/MTN`, `DESERT`).
6. **Compact Output Schema (`data/geo-millionaire-data.json`):**
   ```json
   {
     "version": 1,
     "generatedAt": "...",
     "countries": [
       { "s": "br", "iso": "BR", "n": "Brazil", "flag": "🇧🇷", "cont": "South America", "w": 5.12, "bbox": [-73.99, -33.75, -34.79, 5.27] }
     ],
     "places": [
       {
         "id": "br:manaus",
         "s": "br",
         "n": "Manaus",
         "a1": "Amazonas",
         "ll": [-60.025, -3.102],
         "pop": 2063689,
         "fc": "PPLA",
         "isoKm": 1045,
         "coast": false,
         "fame": 0.812,
         "featBoost": true,
         "rivers": ["Amazon", "Rio Negro"],
         "lakes": [],
         "mtn": null,
         "isl": null
       }
     ],
     "physical": [
       {
         "id": "riv:danube",
         "kind": "river",
         "n": "Danube",
         "cont": "Europe",
         "sr": 1,
         "fame": 0.96,
         "outflow": "Black Sea",
         "cities": ["Vienna", "Bratislava", "Budapest", "Belgrade"],
         "ll": [19.04, 47.5],
         "bbox": [8.15, 43.6, 29.7, 49.0],
         "geom": { "type": "MultiLineString", "coordinates": [...] }
       }
     ],
     "facts": {
       "mountains": [...],
       "straitsAndLakes": [...],
       "homonyms": [...]
     }
   }
   ```

### 2.5 Phase 2 Verification
Run:
```bash
node scripts/build-geo-millionaire-data.mjs && node -e "
const fs = require('fs');
const stat = fs.statSync('data/geo-millionaire-data.json');
console.log('Bundle KB:', (stat.size / 1024).toFixed(1));
if (stat.size > 850 * 1024) throw new Error('Bundle exceeds 850 KB cap!');
const d = JSON.parse(fs.readFileSync('data/geo-millionaire-data.json', 'utf8'));
if (d.countries.length < 100) throw new Error('Expected >= 100 countries');
if (d.places.length < 1200 || d.places.length > 2800) throw new Error('Unexpected places count: ' + d.places.length);
if (d.places.some((p) => p.fc === 'PPLX')) throw new Error('PPLX suburb leaked!');
if (d.places.some((p) => /kabupaten|regency/i.test(p.n))) throw new Error('Kabupaten leaked!');
const idPlaces = d.places.filter((p) => p.s === 'id');
console.log('Indonesia clean places:', idPlaces.length, idPlaces.slice(0, 8).map((p) => p.n));
console.log('Physical features:', d.physical.length);
"
```

---

## Phase 3: Pure Game Engine (`src/geo-millionaire.js`)

### 3.1 Files to Read First
- `src/millionaire.js` (match the exact return object conventions used by `app.js`: `questionKey`, `kind`, `badge`, `prompt`, `slug`, `flag`, `countryName`, `choices` (`[{ id: 'A'..'D', letter, label, isCorrect, anchor }]`), `hintText`, `revealText`, `rung`, `cows`, `safe`, `tier`, plus new optional fields `hideBasemapLabels`, `customOverlayGeoJson`, `cameraBounds`).

### 3.2 Files to Create
- `src/geo-millionaire.js`

### 3.3 Exact Engine Rules & Exports
Export:
- `GEO_STORAGE_HIGHSCORES_KEY = 'lpc_geo_millionaire_scores'`
- `GEO_STORAGE_RECENT_KEYS = 'lpc_geo_millionaire_recent'`
- `GEO_SEEDED_HIGHSCORES` (5 fun 80s arcade geography legends, e.g. `HUMBOLDT`, `ZI8GZAG`, `MAGELLAN`, `MERCATOR`, `TOURIST`)
- `generateGeoMillionaireQuestion(rungIndex, { geoData, worldCountries, usedKeys, recentKeys, recentSlugs, recentKinds })`
- `applyGeoFiftyFifty(question)` (on `rungIndex >= 10`, keeps correct choice + the wrong choice with smallest Haversine distance or highest thematic overlap; removes the other 2)
- `generateGeoAudiencePoll(question, { eliminatedIds, rungIndex })` (weights wrong-choice vote share inversely to Haversine distance from correct choice when anchors exist)
- `buildGeoPhoneFriendMessage(question, { eliminatedIds, rungIndex })` (uses place metadata — continent, `a1`, `coast`, `rivers`, `mtn`, cardinal quadrant — to speak realistic GeoGuessr streamer reasoning!)

#### Rung Difficulty & Distractor Schedule (`rungIndex` `0..14`)
Enforce strict `fame` bands and distractor distance bands so **no obscure town ever leaks into Rungs 1–8** and **no trivial capital-vs-other-continent giveaway ever leaks into Rungs 11–15**:

| `rungIndex` | Rung # | Allowed `fame` Range | Allowed Pin / Decoy Distance (`minKm .. maxKm`) | Allowed Question `kind`s |
| :--- | :--- | :--- | :--- | :--- |
| `0..1` | Q1–Q2 | `[0.82, 1.00]` | `[700, 12000]` | `pin-hunt`, `mystery-spot`, `river-city`, `mountain-lake-sea`, `cardinal-extreme` |
| `2..4` | Q3–Q5 | `[0.68, 0.92]` | `[450, 5000]` | `pin-hunt`, `mystery-spot`, `river-city`, `mountain-lake-sea`, `coast-vs-inland`, `odd-one-out`, `region-hub` |
| `5..7` | Q6–Q8 | `[0.50, 0.76]` | `[260, 1800]` | All 10 archetypes |
| `8..9` | Q9–Q10 | `[0.38, 0.64]` | `[160, 950]` | All 10 archetypes |
| `10..12` | Q11–Q13 | `[0.22, 0.48]` | `[80, 480]` | `pin-hunt`, `mystery-spot`, `river-city`, `mountain-lake-sea`, `cardinal-extreme`, `homonym-trap`, `odd-one-out`, `coast-vs-inland` |
| `13..14` | Q14–Q15 (Boss) | `[0.08, 0.32]` | `[58, 280]` | `pin-hunt`, `mystery-spot`, `cardinal-extreme`, `homonym-trap`, `river-city`, `mountain-lake-sea` |

#### Country Sampling & Variety Guardrails
1. **Country Sampling:** Pick target country via weighted random over `country.w` (`effectiveGeoWeight` from `comp-map-weights.json` — `findability = 1.0`!). On `rungIndex <= 3`, use `Math.pow(country.w, 0.80)` so global capitals/landmarks have slightly broader continental variety; on `rungIndex >= 4`, use `country.w` directly (`1.0` exponent).
2. **Physical Feature Quota:** Maintain at least a **35% attempt weight** for physical/geographical feature questions (`river-city`, `mountain-lake-sea`, `coast-vs-inland`, `eponymous-twin`, or island/lake `mystery-spot`/`pin-hunt`), PLUS multiply city candidate weight by `1.45` whenever `place.featBoost === true`.
3. **Cooldowns:**
   - Never repeat the same `slug` (country) on consecutive rungs, and max `2` appearances of any single country in one 15-rung game.
   - Never repeat the same `kind` (question archetype) on consecutive rungs, and max `3` of any single `kind` per 15-rung game.
   - On `cardinal-extreme` (*Farthest North / South / East / West*), enforce a minimum coordinate margin (`≥ 2.2°` on Rungs 1–8, `≥ 0.9°` on Rungs 9–15) and avoid antimeridian wrap traps (`|lon1 - lon2| > 150°`) on East/West prompts.
   - On `pin-hunt`, enforce **pairwise pin separation `≥ 55 km`** across all 4 choices (`A, B, C, D`) so two pins never stack on top of each other.
   - Set `hideBasemapLabels: true` on every question so the map never leaks city, state, river, or sea names during `phase === 'question'`!

---

## Phase 4: MapLibre Basemap Spoiler Guard & UI Mode Toggle

### 4.1 Files to Read First
- `src/map-helpers.js`
- `index.html` (Millionaire HUD & sidebar panel `#millionairePanel`, `#millionaireHud`)
- `app.js` (lines `4815–5450`, Millionaire state machine & MapLibre rendering)
- `styles.css` (Millionaire styles `.mill-*`)

### 4.2 Files to Modify
- `src/map-helpers.js`
- `index.html`
- `styles.css`
- `app.js`

### 4.3 Exact MapLibre Spoiler Guard (`src/map-helpers.js`)
Add and export an idempotent helper in `src/map-helpers.js`:
```js
export function setBasemapLabelsVisible(map, visible) {
  if (!map) return;
  const style = map.getStyle();
  if (!style || !Array.isArray(style.layers)) return;
  const targetVis = visible ? 'visible' : 'none';
  for (const layer of style.layers) {
    if (layer.type !== 'symbol') continue;
    // Preserve any custom app layers if ever added; hide all OpenFreeMap basemap symbol layers
    if (layer.id.startsWith('region-') || layer.id.startsWith('geo-mill-')) continue;
    try {
      if (map.getLayoutProperty(layer.id, 'visibility') !== targetVis) {
        map.setLayoutProperty(layer.id, 'visibility', targetVis);
      }
    } catch {
      // Ignore layers disposed mid-style-switch
    }
  }
}
```
> **CRITICAL:** Call `setBasemapLabelsVisible(state.quizMap, true)` whenever:
> 1. `m.phase === 'reveal'` in Geography Millionaire!
> 2. Exiting Millionaire (`state.tab !== 'millionaire'`) or switching Millionaire mode back to `areacodes`!
> 3. Right inside `quizMap.on('styledata', ...)` / style-switch handler if an active Geography Millionaire question currently has `m.phase === 'question' && q.hideBasemapLabels`!

### 4.4 Custom GeoJSON Overlay Layer for Rivers, Lakes & Islands
In `app.js` (or `src/map-helpers.js`), add `ensureGeoOverlayLayers(map, featureCollection)` supporting both `Polygon`/`MultiPolygon` (amber highlight `#f59e0b` during `question`, emerald `#16a34a` during `reveal`) AND `LineString`/`MultiLineString` (for rivers: `#38bdf8` / `#f59e0b` width `4px` casing `#0f172a` width `7px` so rivers pop crisply on both light and dark basemaps!).

### 4.5 Millionaire Mode Switch (`🌍 World Geography` | `📞 Area Codes`)
1. In `index.html` inside `#millionairePanel` (and/or `#millionaireHud` start bar), add a two-button segmented toggle:
   - `data-mill-mode="geography"` (`🌍 Geography`)
   - `data-mill-mode="areacodes"` (`📞 Area Codes`)
2. Lazy-load `data/geo-millionaire-data.json` only when the user enters the Millionaire tab in `geography` mode (caches in `state.geoMillionaireData`), keeping initial Atlas/Decks page load **0 bytes heavier**!
3. Support direct route hash `#/millionaire/geo` and `#/millionaire/codes` in `src/router.js` (while keeping `#/millionaire` valid as default!).
4. Keep highscores independent per mode (`lpc_geo_millionaire_scores` vs `lpc_millionaire_scores`) so leaderboard records are fair.

---

## Phase 5: 1,500-Question Simulation & Automated Test Gate

### 5.1 Files to Create / Modify
- Create `scripts/test-geo-millionaire.mjs`
- Wire `testGeoMillionaire()` into `scripts/test-all.mjs`

### 5.2 Required Automated Assertions (`scripts/test-geo-millionaire.mjs`)
Simulate **100 full 15-rung games (1,500 questions)** and assert EVERY ONE of the following:
1. **Structural Integrity (1,500/1,500 Qs):**
   - Non-null question on all 15 rungs; exactly 4 unique, non-empty choices `A, B, C, D`; exactly 1 `isCorrect === true`.
   - Zero prompt spoilers (the correct choice's label must not appear verbatim inside `prompt` unless `kind === 'homonym-trap'` where choices are country names).
   - `hideBasemapLabels === true` on 100% of spatial/map questions.
2. **Zero Dirty Data:**
   - `0` places with `fc === 'PPLX'`.
   - `0` labels matching `/\bkabupaten\b|\bregency\b/i`.
   - On `pin-hunt` questions, all 6 pairwise distances among the 4 choice `anchor` coordinates are **`≥ 55 km`**.
3. **Neutral Findability & Competitive Weight Alignment:**
   - Across 1,500 questions, aggregate country frequencies on single-country questions (`rungIndex >= 4`) and verify Pearson correlation **$r \ge 0.80$** against `comp-map-weights.json` `worldCountries[slug].effectiveGeoWeight`.
   - Specifically assert that low-phone-findability countries (`co`, `pe`, `id`, `ph`) and non-area-code SV heavyweights (`in`, `ke`/`za`/`ng`, `dk`/`se`) appear in proportion to their competitive map weight (not suppressed to ~0.15×!).
4. **Monotonic General-Knowledge → Specialist Curve:**
   - Mean target `fame` on Rungs 1–5 **`> 0.72`**.
   - Mean target `fame` on Rungs 6–10 **`∈ [0.44, 0.68]`**.
   - Mean target `fame` on Rungs 11–13 **`∈ [0.24, 0.46]`**.
   - Mean target `fame` on Rungs 14–15 (Boss) **`< 0.28`**.
   - Strict monotonic inequality: `meanFame(Q1..5) > meanFame(Q6..10) > meanFame(Q11..13) > meanFame(Q14..15)`.
   - On `pin-hunt` questions, median distance from correct pin to nearest wrong pin strictly tightens: `medianNearestDecoyKm(Q1..5) > medianNearestDecoyKm(Q6..10) > medianNearestDecoyKm(Q11..15)`.
5. **Show Variety & Physical Geography Presence:**
   - `0` consecutive duplicate `kind`s and `0` consecutive duplicate `slug`s within any 15-rung game.
   - At least **8 distinct `kind`s** appear across the 100 simulated runs, and an average of **`≥ 4.0` physical-feature / hydrological / geological / coastal questions** per 15-rung game.
6. **Lifelines (`50:50`, Audience, Friend):**
   - `applyGeoFiftyFifty` always leaves `2` choices including `isCorrect`, and on Rungs 11–15 keeps the spatially closest decoy at least `80%` of the time when anchors are present.
   - `generateGeoAudiencePoll` sums to `100`, zeroes eliminated choices, and leads with the correct choice more often on Rung 2 than Rung 14 (`300` trials).
   - `buildGeoPhoneFriendMessage` respects `eliminatedIds` and has higher accuracy on Rung 2 than Rung 14 (`300` trials).

### 5.3 Final Verification Command
```bash
node scripts/test-geo-millionaire.mjs && node scripts/test-all.mjs
```
Both suites must exit with code `0` and print `ALL TESTS PASSED`.
