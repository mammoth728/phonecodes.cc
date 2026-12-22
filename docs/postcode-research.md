# Postcode Meta & Dataset Research (2026-12-09)

Snapshot of existing GeoGuessr postcode coverage across **Plonk It** (`49` major country guides scanned), **Emily (`geo.emily.bz`, `168` map quizzes)**, and **HelloQuiz (`/category/postcode`)** — saved for future reference if postcode decks or a Community Postcode Worth Poll are added later.

## 1. Consensus Countries (11 Core Postcode Markets)

| Country | Plonk It Guide | Emily (`geo.emily.bz`) | HelloQuiz (`/category/postcode`) | HelloQuiz ID | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Germany** | Map + counter-clockwise rule | `/map-quiz/germany/post-codes` | Germany post codes (2 digits) | `AW23PVB7CO4t` | `0` around Saxony → `9` in N. Bavaria / Thuringia |
| **Mexico** | Map + sign-placement tip | `/map-quiz/mexico/postcodes` | Mexico post codes (2 digits) | `o1hFDRDBe8tt` | Often printed at the bottom of street signs |
| **Indonesia** | Map + `1xxxx–9xxxx` rule | `/map-quiz/indonesia/post-codes` | Indonesia post codes (2 digits) | `dS9lE6vjHuOK` | Secondary to kabupaten names; `1xxxx` Jakarta → `9xxxx` Papua |
| **France** | Map + département rule | `/map-quiz/france/departments` | France post codes (2 digits) | `xwrMMQQWIUpL` | First 2 digits = département number (also on license plates) |
| **Brazil** | Map (`CEP`) + street-sign link | — | Brazil post codes (2 digits) | `rUeMA4lfIEe9` | Seen frequently on street signs |
| **Malaysia** | Map + street-sign note | — | Malaysia Post Codes (2 Digits) | `7GKUGAN8ZIgi` | Appears on most street signs |
| **Kenya** | Map + `PO BOX XXX-YYYZZ` guide | — | Kenya post codes (3 digits) | `T3YVduuzoi0L` | `YYY` segment identifies the post office / town |
| **Cyprus** | Map + sign link | — | Cyprus Post Codes (1st digit) | `0MZrkvy2T3l5` | 4-digit codes grouped by region on street signs |
| **India** | — | `/map-quiz/india/post-codes` | 2-digit & 3-digit PIN codes | `SmKNUTQlJpZh`, `cpKHbBtVhMNL` | Selective utility (e.g., Tamil Nadu `6xx` is high value; other states vary) |
| **Switzerland** | Map + West → East 1st-digit rule | — | — | — | First digit increases West → East |
| **Turkey** | — | — | Turkey post codes (2 digits) | `56Ari2COls00` | Matches `01–81` license plate / province codes |

### Additional Notes from Scan
- **United Kingdom**: Plonk It mentions London street signs (black street name + red postcode and borough) but does not provide a national UK postcode map/quiz; none of the three sites has a dedicated UK postcode polygon quiz.
- **HelloQuiz extra community quizzes**: Outside the official 11-quiz `Post codes` category, community search/listings include user-made quizzes for **Poland**, **Austria**, **Slovakia**, and regional Germany/Mexico splits.
- **No dedicated postcode sections** in main Plonk It guides for USA, Canada, Spain, Italy, Poland, Netherlands, Austria, Belgium, Sweden, Norway, Finland, Denmark, Ireland, Japan, Australia, New Zealand, South Africa, Russia, Argentina, or India.

## 2. Possible Future Extensions (Notes)
- **Poll design (if revisiting Postcodes)**: Single-country 4-tier rating (*Must-learn 2-digit+*, *1-digit zones*, *Niche / specific region*, *Not worth it*) with an optional 1-line regional note (to catch hyper-local value like Tamil Nadu `6xx`) rather than pairwise A-vs-B duels.
- **Higher-interest alternative noted**: Place-name quizzes / cards (popular with streamers) and a possible Place-Name Millionaire variant later on.
