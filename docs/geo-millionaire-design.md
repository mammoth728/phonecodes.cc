# World Geography & Placenames Millionaire — Design Specification

> **Purpose:** Architectural and game-design blueprint for a classic *"Who Wants to Be a Millionaire"* geography & placenames game built on the AreaCodes GG stack (`MapLibre GL JS` + `OpenFreeMap` + static JSON + Cloudflare Pages/D1).
> **Companion Execution Guide:** See [`docs/geo-millionaire-implementation-plan.md`](./geo-millionaire-implementation-plan.md) for the atomic, step-by-step build plan tailored for fast implementation models (Neon High).

---

## 1. Core Design Philosophy: A Quiz Show, Not a Flashcard Loop

A classic *Millionaire* run is 15 questions with escalating tension, two safe havens (Rungs 5 and 10), three lifelines (`50:50`, `📊 Audience`, `📞 Friend`), and a dramatic Boss stretch (Rungs 14–15). To feel like a real television quiz show rather than a repetitive map-pin drill, the engine controls **three orthogonal dimensions** on every rung:

1. **General Knowledge → Specialist Knowledge (`fameScore`):**
   - **Rungs 1–5 (Easy / Safe Haven 1):** Household world geography — national capitals, iconic megacities, world-famous islands, major mountain ranges, great rivers, and continent/sea literacy. Any sharp trivia player can clear Rung 5.
   - **Rungs 6–10 (Medium / Safe Haven 2):** Informed world geography & core GeoGuessr map knowledge — Admin-1 states/provinces/oblasts, major regional hubs (`pop > 250k` or major regional capitals), river-to-city pairings, coastal vs. inland contrasts, and cardinal latitude/longitude comparisons.
   - **Rungs 11–13 (Hard):** Competitive map-scanning mastery — secondary regional cities, remote frontier hubs (Siberia, Outback, Patagonia, Western China, Indonesian islands), tight intra-region pin clusters, and homonym/false-friend traps.
   - **Rungs 14–15 (Boss Finishers):** Deep specialist precision — still **100% map-visible places** (never obscure suburban neighbourhoods or unlabelled admin abstractions), paired against close geographic neighbors or demanding multi-clue deduction.
2. **Question Framing Variety (10 Archetypes):** Mixing clickable map-pin hunts, mystery highlighted locations, *"Which river flows through…"*, mountain/lake/sea anchors, *"Which of these four lies farthest North?"*, *"Odd One Out"*, and homonym showdowns (*Córdoba* ES vs. AR vs. CO; *La Paz* BO vs. MX).
3. **4-Option Distractor Engineering:** In *Millionaire*, **the 3 wrong options determine at least half the difficulty**. Asking *"Where is Manaus?"* against *São Paulo, Porto Alegre, Recife* is a Rung 2 warmup; asking *"Where is Manaus?"* against *Santarém, Porto Velho, Boa Vista* is a Rung 11 sweat.

---

## 2. Country Weighting: Neutral Findability + Full 107-Country Comp Weights

### 2.1 Why AreaCodes EV Weights Must Not Be Reused Directly
In AreaCodes GG (`scripts/compute-code-ev.mjs` and `data/country-editorial.json`), each country's weight is `mapWeight × findability`, where `findability` penalizes countries whose Street View signs mostly show mobile numbers or omit landline area codes (e.g. Colombia `0.12`, Peru `0.16`, Indonesia `0.18`, Philippines `0.18`, Ecuador `0.18`, Bolivia `0.16`, Albania `0.15`). Furthermore, `data/countries.json` only covers the **60 countries** with landline area-code polygons — omitting 47 Official Street View countries such as **India, Kenya, Nigeria, Denmark, Iceland, Vietnam, Bangladesh, Mongolia, Kyrgyzstan, Guatemala, Costa Rica, Panama, Senegal, Ghana, Namibia, Botswana**, etc.

### 2.2 The Geography Millionaire Country Weight Rule
- **Findability is strictly neutral (`findability = 1.0`) for every country.** Every country has directional highway signs, town entrance signs, storefront addresses, and physical geography.
- **Universe = All 107 Official Street View (+ China) countries** already present with polygons in `data/calling-codes-world.json`.
- **Country Selection Weight = Competitive GeoGuessr Moving Map Weight (`compMapWeight`):**
  - Computed from the existing 3-way competitive blend in `scripts/build-comp-map-weights.mjs`:
    $$\text{compMapWeight}(c) = \frac{\text{ACW}_{\%}(c) + \text{AMW}_{\%}(c) + \text{AIW}_{\%}(c)}{3}$$
    *(A Community World + Vali's A Moving World + slashP's An Informed World).*
  - **China Floor:** Because AMW and AIW exclude China while ACW and community formats include it, retain the existing `mapWeightFloor = 1.5` for `cn` (matching `data/country-editorial.json`).
  - **Microstate / Island Floor & Cap:** Give tiny official SV territories (`mc`, `sm`, `ad`, `gi`, `mt`, `fo`, `cw`, `st`, etc.) a small floor (`0.08`) so they can occasionally appear in world/island/capital trivia without spamming runs, and apply mild sub-linear damping ($\text{weight}^{0.85}$) on Rungs 1–4 so early general-knowledge rungs span diverse continents while Rungs 5–15 track competitive GeoGuessr distribution closely.

---

## 3. OpenFreeMap vs. Google Maps — What Actually Shows Up on Maps?

### 3.1 Technical Comparison: OpenFreeMap (OpenMapTiles / OSM) vs. Google Maps (GeoGuessr)

AreaCodes GG renders vector basemaps from **OpenFreeMap** (`https://tiles.openfreemap.org/styles/{bright,liberty,positron,dark}`), which uses the **OpenMapTiles v3.14 schema** compiled from OpenStreetMap + Wikidata. GeoGuessr's in-game guess map uses **Google Maps**. Understanding how they agree and diverge prevents us from ever asking about names that players cannot actually find on a map:

| Feature Class | Google Maps (GeoGuessr Guess Map) | OpenFreeMap (`bright` / `liberty`) | Overlap & Game Design Implication |
| :--- | :--- | :--- | :--- |
| **Countries & Capitals (`PPLC`)** | Visible at `z2–z4`; English exonyms | Visible at `z2–z4`; `name:en` → `name:latin` | **~100% match.** Safe for all rungs. |
| **Admin-1 (`state`, `province`, `oblast`)** | Visible at `z4–z6` in most large/medium countries (US, BR, RU, CN, AU, CA, MX, AR, IN, ID provinces) | Visible at `z4–z6` (`place=state` / `rank 1–6`) | **~90% match.** Great for Easy/Medium regional questions. |
| **Admin-2 (`county`, `kabupaten`, `prefecture-level`, `département`)** | **Almost NEVER rendered as area labels on Google Maps.** Only visible if the seat city shares the exact name. | **Omitted as area labels** in OpenMapTiles. Only `place=city` / `place=town` point labels appear. | **Critical Trap (Indonesia!).** Never ask Admin-2 / Kabupaten names unless the name is also a standalone map-visible city (`Kota` / `PPLA` / `PPL`). |
| **Major Cities (`pop ≥ 150k` or `PPLA`)** | Visible at `z5–z7` worldwide | Visible at `z5–z7` (`place=city`, `rank 1–7`) | **~92% match.** Core pool for Rungs 4–12. |
| **Isolated Frontier Towns (`pop 10k–80k` in empty desert/tundra)** | **Heavily boosted at `z5–z6`** via empty-space label collision grid (e.g. *Alice Springs, Coober Pedy, Ust-Nera, Perito Moreno, Whitehorse*). | Boosted moderately via OpenMapTiles label-grid rank + Wikidata sitelinks, slightly later (`z6–z8`). | **High GeoGuessr value!** Must boost isolated places via **Voronoi / nearest-larger-city isolation radius** rather than raw population alone. |
| **Metro Suburbs / Wards (`PPLX` or `<25 km` satellites)** | Hidden until `z10–z13` (*Ecatepec, Favoriten, Stróvolos, Kennedy, Songjiang, Manukau*) | Hidden until `z10–z13` due to parent megacity label collision box | **Hard Exclude!** `place-index.json` currently contains some `PPLX`/suburb names from GeoNames polygon top-cities. Must be stripped. |
| **Rivers, Lakes, Seas, Islands, Mountain Peaks** | Major seas/islands/lakes at `z4–z7`; rivers along zoomed channels (`z7+`); mountain ranges shaded by terrain, rarely bold text at low zoom. | Explicit `water_name` (seas, lakes), `waterway` (rivers), `place=island`, and `mountain_peak` layers (`z5–z9`). | OpenFreeMap actually labels islands, lakes, and peaks *more* consistently than Google Maps, and we can overlay crisp vector highlights for rivers/ranges! |
| **Scripts & Exonyms** | Often dual-script (`東京 / Tokyo`, `Москва / Moscow`) | `bright`/`liberty` prefer `coalesce(name:en, name:latin, name)` | Always use clean English/Latin exonyms (`asciiName` or curated English name, e.g. *Moscow*, *Vienna*, *Florence*, *Gothenburg*). |

### 3.2 Solving the Indonesia Problem (and Similar Admin-Trap Countries)
Indonesia is notoriously frustrating in GeoGuessr because roadside signs constantly print **`Kabupaten <X>`** (Regency) and **`Kecamatan <Y>`** (District), yet neither Google Maps nor OpenFreeMap labels Kabupaten boundaries:
- *Kabupaten Malang*, *Kabupaten Jember*, *Kabupaten Kediri*, *Kabupaten Cirebon*, *Kabupaten Kupang* **show up on maps** only because the city *Malang*, *Jember*, *Kediri*, *Cirebon*, *Kupang* sits right there as a `place=city` node.
- *Kabupaten Gunungkidul* (seat: *Wonosari*), *Kabupaten Minahasa* (seat: *Tondano*), *Kabupaten Bone* (seat: *Watampone*), *Kabupaten Agam* (seat: *Lubuk Basung*), *Kabupaten Kampar* (seat: *Bangkinang*) **do not show up on maps** as Kabupaten names.

**Our Strict "Map-Scannable" Inclusion Filter (`isMapVisiblePlace`):**
1. **GeoNames Feature Code Whitelist:** Allow only `PPLC` (national capital), `PPLA` (Admin-1 capital — e.g. provincial capitals like *Banda Aceh, Padang, Pekanbaru, Pontianak, Banjarmasin, Samarinda, Manado, Palu, Makassar, Kendari, Ambon, Jayapura, Mataram, Kupang*), `PPLA2` / `PPL` **only if** population meets country-scaled visibility thresholds (`pop ≥ 100,000` in dense countries like ID/IN/CN/BR/MX/US, or `pop ≥ 25,000` when **isolation radius** to any larger city is `≥ 120 km`, or `pop ≥ 10,000` when isolation radius is `≥ 250 km` like *Alice Springs* or *Ushuaia*).
2. **Hard `PPLX` & Metro-Shadow Suppression:** Reject all `PPLX` (city sections/boroughs) and any non-capital city within `25 km` of a city with `≥ 4×` its population (eliminates *Ecatepec, Soacha, Depok, Tangerang, Bekasi, Sidoarjo, Favoriten, Lakatámeia, Villa Nova de Gaia, Zapopan* unless specifically paired).
3. **Indonesia Physical & Island Boost:** Instead of obscure regency towns, Indonesia's question pool leans into what *does* appear prominently on every map: **major islands** (*Sumatra, Java, Kalimantan, Sulawesi, Bali, Lombok, Sumbawa, Flores, Sumba, Timor, Halmahera, Seram, Bangka, Belitung, Nias*), **seas/straits** (*Sunda Strait, Malacca Strait, Makassar Strait, Java Sea, Banda Sea*), **famous lakes/volcanoes** (*Lake Toba, Krakatoa, Mount Bromo/Semeru, Mount Rinjani*), **38 Admin-1 Provinces**, and **true `Kota` / provincial hub cities** (*Medan, Padang, Palembang, Bandar Lampung, Jakarta, Bandung, Semarang, Yogyakarta, Surabaya, Malang, Denpasar, Pontianak, Balikpapan, Banjarmasin, Makassar, Palu, Manado, Ambon, Kupang, Jayapura*).

### 3.3 Basemap Label Spoiler Guard (Crucial MapLibre UX Detail)
In AreaCodes Millionaire, seeing `"Barcelona"` on the OpenFreeMap basemap does not spoil phone code `93`. In **Geography Millionaire**, if Pin `B` sits directly on top of the OpenFreeMap text `"Barcelona"` while the prompt asks *"Which pin marks Barcelona?"*, the basemap spoils the question!
- **During `phase === 'question'` on spatial/map questions:** Hide all MapLibre `symbol` layers (`map.setLayoutProperty(layerId, 'visibility', 'none')`) while keeping **coastlines, ocean/land fills, rivers, lakes, country borders, and Admin-1 borders visible**. Players read pure cartography — coastlines, river bends, peninsulas, and borders!
- **During `phase === 'reveal'` (the moment an answer is locked):** Immediately turn `symbol` layers back **ON** (`visibility: 'visible'`) and smoothly fly/fit to the target so the player sees the real map labels, neighboring cities, and surrounding geography.

---

## 4. Geological & Physical Features (Mountains, Lakes, Rivers, Islands, Seas)

To satisfy the preference for **mountains, lakes, rivers, and physical geography** without heavy GIS dependencies, we combine **two synergistic layers** offline at build time:

### Layer A: Eponymous & Feature-Linked Boost on Our Existing Places
Many high-value places and regions share their name or identity with major rivers, lakes, mountains, islands, or deserts:
- **Eponymous River/Lake/Mountain Matches (`featureBonus = 1.35× – 1.55×`):**
  - *Rivers:* Amazonas, Paraná, Río Negro, Río Cuarto, Colorado, Ohio, Mississippi, Missouri, Columbia, Loire, Rhône, Seine, Rhine, Main, Oder, Elbe, Danube, Volga (Volgograd), Don (Rostov-on-Don), Ural (Uralsk / Orenburg), Irtysh, Ob, Yenisei, Lena, Amur, Mekong, Indus, Niger, Limpopo, Orange, Murray, Waikato.
  - *Lakes:* Baikal / Irkutsk / Buryatia, Balkhash, Issyk-Kul, Tonlé Sap, Toba, Titicaca / Puno, Maracaibo, Lake Victoria, Great Lakes (Ontario, Michigan, Superior, Erie, Huron), Garda, Como, Ohrid, Balaton, Constance, Geneva.
  - *Mountains, Islands, Peninsulas & Deserts:* Andes / Mendoza, Patagonia, Tierra del Fuego, Atacama, Chihuahua, Sonora, Yucatán, Baja California, Sierra Nevada, Appalachia, Pyrenees, Alps / Tyrol, Apennines, Dolomites, Carpathians / Transylvania, Balkans, Pindus, Peloponnese, Crete, Sicily, Sardinia, Corsica, Caucasus, Urals, Altai, Kamchatka, Sakhalin, Hokkaido, Kyushu, Shikoku, Okinawa, Taiwan, Luzon, Mindanao, Kalimantan, Sulawesi, Sumatra, Java, Bali, Tasmania, Kimberley, Nullarbor, Sinai, Atlas, Drakensberg, Rift Valley.
- When the offline builder detects that a city, Admin-1 region, or existing `place-index.json` group name matches or references a physical feature, it tags the entity with `linkedFeatures` and boosts its selection weight so physical-geography-flavored places surface naturally more often than flat generic towns.

### Layer B: Compact Public-Domain Natural Earth Physical Pack (`data/geo-features.json`)
Our repo **already** pulls from `nvkelso/natural-earth-vector` (Public Domain CC0) in `scripts/build-calling-codes-world.mjs`. From Natural Earth `50m` (and selective `10m` for famous regional features), an offline script extracts ~450 curated physical features (~95 KB minified):
- **Rivers (`ne_50m_rivers_lake_centerlines`):** Simplified `LineString`/`MultiLineString` + `scalerank` (e.g., *Danube, Rhine, Volga, Rhône, Loire, Po, Tagus, Ebro, Vistula, Dnieper, Don, Ural, Ob, Yenisei, Lena, Amur, Yangtze, Yellow River, Mekong, Ganges, Indus, Tigris, Euphrates, Nile, Niger, Congo, Zambezi, Limpopo, Mississippi, Missouri, Rio Grande, St. Lawrence, Yukon, Columbia, Colorado, Amazon, Paraná, Orinoco, Magdalena, Murray–Darling*).
- **Lakes (`ne_50m_lakes`):** *Caspian Sea, Superior, Victoria, Huron, Michigan, Tanganyika, Baikal, Great Bear, Malawi, Great Slave, Erie, Winnipeg, Ontario, Ladoga, Balkhash, Onega, Titicaca, Nicaragua, Athabasca, Taymyr, Turkana, Vänern, Issyk-Kul, Urmia, Qinghai, Tonlé Sap, Toba, Ohrid, Balaton, Geneva, Garda*.
- **Ranges, Deserts, Islands, Peaks & Straits (`ne_50m_geography_regions_polys`, `elevation_points`, `marine_polys`):** *Andes, Rockies, Alps, Pyrenees, Apennines, Carpathians, Scandinavian Mountains, Urals, Caucasus, Himalayas, Kunlun, Tian Shan, Altai, Great Dividing Range, Southern Alps, Atlas, Drakensberg; Sahara, Atacama, Gobi, Taklamakan, Kalahari, Namib, Rub' al Khali, Outback/Simpson, Chihuahua, Sonora, Patagonian Steppe; major straits/seas; top 60 iconic peaks/volcanoes*.
- **Spatial City–Feature Join (Offline):** During build, every map-visible city within `18 km` of a major Natural Earth river centerline (or verified in `data/geo-feature-overrides.json` so bridges/deltas never miss) gets `rivers: ["Danube"]`, `lakes: [...]`, `mountainRange: "..."`, `coastWater: "..."`, and `isCoastal: boolean`. That unlocks deterministic, zero-hallucination questions like *"Which river flows through Vienna, Bratislava, Budapest, and Belgrade?"* or *"Which of these cities sits on the Volga?"*!

---

## 5. Dual-Axis Difficulty Math (`fameScore` × `distractorTightness`)

### 5.1 Computing `fameScore ∈ [0, 1]` (1.0 = Global Household Knowledge, 0.0 = Deep Specialist)
Unlike AreaCodes EV (which divides by phone-digit memorization cost), general geography fame measures **how likely a well-read human or GeoGuessr player is to recognize the place**:

$$\text{rawFame}(p) = 0.38 \cdot \text{popNorm}(p) + 0.24 \cdot \text{capitalTier}(p) + 0.18 \cdot \text{isolationProminence}(p) + 0.12 \cdot \text{physicalFeatureBonus}(p) + 0.08 \cdot \text{countryGlobalFamiliarity}(p)$$

Where:
- `popNorm`: $\min\left(1, \frac{\log_{10}(\max(10000, \text{pop})) - 4}{3.0}\right)$ (maps `10k → 0.0`, `100k → 0.33`, `1M → 0.67`, `10M → 1.0`).
- `capitalTier`: `1.0` for world-famous national capitals (`PPLC`), `0.70` for smaller national capitals, `0.50` for major Admin-1 state/province capitals (`PPLA`), `0.15` for `PPLA2`, `0.0` otherwise.
- `isolationProminence`: $\min\left(1, \frac{\text{distToLargerCityKm}}{600}\right)$ — rewards isolated map anchors (*Reykjavik, Manaus, Perth, Irkutsk, Alice Springs, Iquitos, Tromsø, Ushuaia*) that dominate huge blank areas of the world map!
- `physicalFeatureBonus`: `1.0` if eponymous with or sitting on a `scalerank ≤ 3` world river/lake/mountain/island, `0.5` for `scalerank 4–6`, `0.0` otherwise.
- For pure **Physical Features** (rivers, ranges, lakes, islands), `fameScore` comes directly from Natural Earth `scalerank` (`scalerank 0–1 → 0.92–1.0`, `scalerank 2–3 → 0.72–0.88`, `scalerank 4–5 → 0.48–0.68`, `scalerank 6–8 → 0.22–0.45`).

### 5.2 Distractor Engineering: 4 Tiers of 4-Option Spread
For any target with difficulty $1 - \text{fameScore}$, the **choice generator** shapes effective rung difficulty by selecting 3 wrong options from a controlled spatial/semantic band:

| Rung Band | Tier Name | Target `fameScore` | 4-Option Distractor Strategy | Example (*Target: Manaus, Brazil*) |
| :--- | :--- | :--- | :--- | :--- |
| **Q1–Q3** | `warmup` | `0.82 – 1.00` | **Cross-Continent or Iconic Contrast** (`> 1,500 km` apart, distinct continents/seas/countries) | *Which country is home to the Amazon rainforest metropolis of Manaus?* → `Brazil` / `Kenya` / `Indonesia` / `Australia` |
| **Q4–Q5** | `easy` (Safe 1) | `0.68 – 0.90` | **Wide National / Macro-Biome Spread** (`> 800 km` or opposite corners of country/continent) | *Pins A–D across Brazil:* `Manaus` (NW Amazon) vs `São Paulo` (SE) vs `Porto Alegre` (Far South) vs `Recife` (NE Coast) |
| **Q6–Q8** | `medium-early` | `0.50 – 0.75` | **Regional / Thematic Rivals** (`350–900 km` apart, or 4 famous rivers/ranges on the same continent) | *Which Brazilian city sits near the confluence of the Rio Negro and Amazon?* → `Manaus` / `Belém` / `Cuiabá` / `Salvador` |
| **Q9–Q10** | `medium-late` (Safe 2) | `0.38 – 0.62` | **Same Macro-Region or Shared Feature** (`200–500 km` apart, same part of country or same river basin) | *Pins A–D all inside Northern Brazil:* `Manaus` / `Belém` / `Porto Velho` / `Boa Vista` |
| **Q11–Q13** | `hard` | `0.22 – 0.48` | **Tight Neighbor Cluster or Homonym / Relational Trap** (`90–300 km` apart, or close latitude/coastline test) | *Which of these Amazon Basin hubs lies farthest West?* → `Iquitos` / `Manaus` / `Santarém` / `Macapá` |
| **Q14–Q15** | `boss` | `0.10 – 0.32` | **Boss Precision** (`70–220 km` neighbor pinsamong real map-visible cities, or deep regional river/peak/island test) | *4 pins on Sulawesi's arms:* `Manado` / `Gorontalo` / `Palu` / `Kendari` (ask for `Gorontalo` or `Palu`) |

> **Hard Floor Guardrail:** Pins on a map question must **never be closer than `55 km`** (or `0.8%` of viewport diagonal) so markers `A`, `B`, `C`, `D` never visually overlap or turn into pixel-squinting!

---

## 6. Classic Millionaire Question Taxonomy (10 Archetypes)

Every 15-rung game enforces **archetype cooldowns** (no two identical `kind`s back-to-back, max 3 of any single `kind` per 15-question run, and at least **4 physical-geography / relational questions** per run):

1. **`pin-hunt` (Map Pins A–D → Named Place):**
   - *Map:* Basemap text labels hidden; country/continent zoomed nicely; 4 clickable `A`, `B`, `C`, `D` pins placed at real city/island/lake coordinates.
   - *Prompt:* `"Which pin marks the city of Córdoba in Argentina?"` or `"Which pin marks Lake Baikal?"`
2. **`mystery-spot` (Single `?` Marker or Highlighted Polygon → 4 Names):**
   - *Map:* Basemap text labels hidden; amber highlight polygon (island, lake, Admin-1 region, or mountain range) or `?` pin.
   - *Prompt:* `"Which Mediterranean island is highlighted in amber?"` (`Crete` / `Cyprus` / `Sicily` / `Sardinia`) or `"Which Russian city sits at the '?' marker on the Pacific coast?"` (`Vladivostok` / `Khabarovsk` / `Magadan` / `Petropavlovsk-Kamchatsky`).
3. **`river-city` (Hydrology & River-Through-City):**
   - *Two variants:*
     - Forward: `"Which major river flows right through Budapest?"` (`Danube` / `Rhine` / `Vistula` / `Elbe`) — on reveal, the actual river `LineString` glows green on the map!
     - Reverse: `"Which of these cities sits on the banks of the Volga River?"` (`Kazan` / `Yekaterinburg` / `Novosibirsk` / `Rostov-on-Don`).
4. **`mountain-lake-sea` (Geological & Graphical Landmarks):**
   - *Prompts:*
     - `"Which mountain range separates the Iberian Peninsula from the rest of Europe?"` (`Pyrenees` / `Alps` / `Apennines` / `Carpathians`)
     - `"Irkutsk sits near the southern tip of which world-famous lake?"` (`Lake Baikal` / `Lake Balkhash` / `Issyk-Kul` / `Lake Ladoga`)
     - `"Which strait separates Sumatra from Peninsular Malaysia?"` (`Strait of Malacca` / `Sunda Strait` / `Makassar Strait` / `Lombok Strait`)
5. **`cardinal-extreme` (Mental Map Compass Test — Classic Millionaire Crowd-Pleaser!):**
   - *Map:* Zoomed out to world or neutral globe without pins during `question`, then drops all 4 pins with latitude/longitude dashed reference line on `reveal`!
   - *Prompt:* `"Which of these four European capitals lies farthest NORTH?"` (`Riga` / `Copenhagen` / `Dublin` / `Warsaw` — minimum `1.5°` margin so there is never a cheap tie!).
   - *Variants:* Farthest North, Farthest South, Farthest East, Farthest West.
6. **`odd-one-out` (3 Share a Region/Feature, 1 Doesn't):**
   - *Prompt:* `"Three of these cities sit on the island of Hokkaido. Which one does NOT?"` (`Sendai` vs `Sapporo`, `Asahikawa`, `Hakodate`) or `"Three of these rivers empty into the Black Sea. Which one empties into the Caspian Sea?"` (`Volga` vs `Danube`, `Dnieper`, `Don`).
7. **`coast-vs-inland` (Graphical Coastline Literacy):**
   - *Prompt:* `"Which of these major Spanish cities is a coastal port rather than an inland city?"` (`Valencia` vs `Zaragoza`, `Valladolid`, `Seville`) — or inverted: `"Which of these Australian cities lies inland rather than on the coast?"` (`Canberra` / `Alice Springs` vs coastal decoys).
8. **`homonym-trap` (Same Name, Different Place!):**
   - *Map:* Highlights the target location with `?` (labels hidden).
   - *Prompt:* `"Many countries have a city named Mérida. Which country is home to the Mérida marked on the map?"` (`Mexico — Yucatán` / `Spain — Extremadura` / `Venezuela — Andes` / `Philippines — Leyte`), or *Córdoba* (`AR` vs `ES` vs `CO`), *La Paz* (`BO` vs `MX — Baja California Sur`), *Santiago* (`CL` vs `ES` vs `DO`), *Brest* (`FR` vs `BY`), *Tripoli* (`LY` vs `LB` vs `GR`), *Hyderabad* (`IN` vs `PK`), *San José* (`CR` vs `US`), *Newcastle* (`GB` vs `AU` vs `ZA`).
9. **`region-hub` (Admin-1 / Historical Region → Capital or Anchor City):**
   - *Prompt:* `"Which city is the largest urban hub of Transylvania in Romania?"` (`Cluj-Napoca` / `Constanța` / `Iași` / `Craiova`) or `"Which city is the capital of Western Australia?"` (`Perth` / `Adelaide` / `Darwin` / `Hobart`).
10. **`eponymous-twin` (Placename ↔ Physical Feature Connection):**
    - *Prompt:* `"The city of Mendoza, famous for wine and high peaks, sits at the eastern foothills of which mountain range?"` (`The Andes`) or `"Which river gives its name to both a Brazilian state and an Argentine provincial capital?"` (`Paraná River`).

---

## 7. Upgraded Geography Lifelines & UX Polish

- **`50:50`:** Eliminates 2 wrong answers (and hides their map pins immediately if pins `A–D` are shown). On Rungs 11–15, keeps the **closest spatial or thematic decoy** + the correct answer so `50:50` creates a thrilling 2-way showdown rather than giving away the answer by leaving a cross-country outlier.
- **`📊 Ask the Audience`:** Simulates 100 GeoGuessr viewers. Beyond scaling accuracy by rung (`92%` R1–R5 → `75%` R6–R10 → `58%` R11–R13 → `45%` R14–R15), it weights wrong-answer votes by **inverse distance / thematic similarity** to the correct answer — so a realistic trap city right next door steals the second-most audience votes!
- **`📞 Phone a Friend`:** Streamer personas (*Rainbolt, Zi8gzag, Jake Lyons, Debre, Finbarr, GeoPeter, Plonk It Discord*) quote **geographic clues** from the target's metadata (e.g., *"Zi8gzag: 'Wait, that bend in the coastline is southern Sulawesi — lock B (Makassar), ~80% sure!'"* or *"Jake Lyons: 'I'm torn between A and C — pretty sure it sits north of the Loire though, leaning A (~62%).'"*).
- **Seamless Mode Integration:** Lives right inside the existing `🐄 Millionaire` tab via a crisp arcade mode pill at the top of the Millionaire lobby (`🌍 World Geography` | `📞 Area Codes`), sharing the 15-rung money/cow ladder, timer, keyboard shortcuts (`1–4` / `A–D`), clickable map pins, sound/animations, and separate 80s Arcade Highscore table (`lpc_geo_millionaire_scores`).
