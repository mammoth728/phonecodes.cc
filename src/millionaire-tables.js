/**
 * Static curated tables, US/tier code sets, and dynamic street-sign formatting profiles
 * extracted from src/millionaire.js to keep the game generator lean and readable.
 */

import { pickRandom } from './millionaire-shared.js';

export const SEEDED_HIGHSCORES = [
  {
    id: 'cpu-goias-cow',
    name: 'GOIAS COW',
    cows: 1000000,
    rungReached: 15,
    timeMs: 74200,
    status: 'MILLIONAIRE',
    isCpu: true,
    date: '1986-07-04',
  },
  {
    id: 'cpu-jake-lyons',
    name: 'JAKE LYONS',
    cows: 500000,
    rungReached: 14,
    timeMs: 82400,
    status: 'CASHED OUT',
    isCpu: true,
    date: '1986-08-19',
  },
  {
    id: 'cpu-plonk-pro',
    name: 'PLONK PRO',
    cows: 125000,
    rungReached: 12,
    timeMs: 69100,
    status: 'CASHED OUT',
    isCpu: true,
    date: '1986-09-12',
  },
  {
    id: 'cpu-street-view',
    name: 'STREET VIEW',
    cows: 32000,
    rungReached: 11,
    timeMs: 55300,
    status: 'BUSTED',
    isCpu: true,
    date: '1986-10-03',
  },
  {
    id: 'cpu-noobie',
    name: 'NOOBIE',
    cows: 4000,
    rungReached: 7,
    timeMs: 48600,
    status: 'CASHED OUT',
    isCpu: true,
    date: '1986-11-22',
  },
];

const MOBILE_BAIT_CHOICE = 'Nowhere — mobile / toll-free number';

export const MOBILE_BAIT_POOL = [
  {
    id: 'bait-ph-0917',
    slug: 'ph',
    numberText: '0917-482-3109',
    isBait: true,
    correctLabel: MOBILE_BAIT_CHOICE,
    decoys: ['Metro Manila', 'Cebu City', 'Davao City'],
    hint: 'Philippines geographic landlines run 02–08x; check what 09xx means.',
    explain: '09xx in the Philippines is nationwide mobile — huge Street View billboard trap!',
  },
  {
    id: 'bait-co-310',
    slug: 'co',
    numberText: '310-555-8291',
    isBait: true,
    correctLabel: MOBILE_BAIT_CHOICE,
    decoys: ['Bogotá', 'Medellín', 'Cali'],
    hint: 'Colombian landlines switched to 60x; 3xx numbers roam nationwide.',
    explain: '3xx in Colombia is strictly mobile — never region-lock off a 3xx truck number!',
  },
  {
    id: 'bait-fr-06',
    slug: 'fr',
    numberText: '06 42 88 19 04',
    isBait: true,
    correctLabel: MOBILE_BAIT_CHOICE,
    decoys: ['Lyon', 'Marseille', 'Paris'],
    hint: 'French geographic landlines start 01–05; 06 and 07 are reserved.',
    explain: '06 and 07 in France are nationwide mobile prefixes!',
  },
  {
    id: 'bait-br-0800',
    slug: 'br',
    numberText: '0800-721-9000',
    isBait: true,
    correctLabel: MOBILE_BAIT_CHOICE,
    decoys: ['São Paulo', 'Recife', 'Belém'],
    hint: 'Look at the 4-digit prefix 0800 rather than 8x.',
    explain: '0800 in Brazil is national toll-free — definitely NOT Northeast 8x!',
  },
  {
    id: 'bait-ru-916',
    slug: 'ru-3digit',
    numberText: '+7 916 442-18-09',
    isBait: true,
    correctLabel: MOBILE_BAIT_CHOICE,
    decoys: ['Moscow', 'Novosibirsk', 'Kazan'],
    hint: 'Russian geographic landlines live in 3xx, 4xx, and 8xx — never 9xx.',
    explain: '+7 9xx in Russia is nationwide mobile!',
  },
  {
    id: 'bait-it-347',
    slug: 'it-3digit',
    numberText: '347 892 1044',
    isBait: true,
    correctLabel: MOBILE_BAIT_CHOICE,
    decoys: ['Lombardy', 'Veneto', 'Rome'],
    hint: 'Notice there is NO leading 0 — Italian geographic codes start with 0!',
    explain: 'In Italy, geographic landlines start with 0 (01x–09x); 3xx is mobile!',
  },
  {
    id: 'bait-tr-0532',
    slug: 'tr-3digit',
    numberText: '0532 419 88 20',
    isBait: true,
    correctLabel: MOBILE_BAIT_CHOICE,
    decoys: ['Istanbul Europe', 'Ankara', 'Diyarbakır'],
    hint: 'Turkish landlines are only 2xx, 3xx, and 4xx.',
    explain: '05xx in Turkey (0532, 0542, 0555) is 100% mobile!',
  },
  {
    id: 'bait-id-0812',
    slug: 'id',
    numberText: '0812-3490-112',
    isBait: true,
    correctLabel: MOBILE_BAIT_CHOICE,
    decoys: ['Jakarta', 'Surabaya', 'Medan'],
    hint: 'Indonesian geographic area codes run 02x–07x and 09x; 08xx is non-geographic.',
    explain: '08xx in Indonesia is Telkomsel / nationwide mobile — classic warung sign trap!',
  },
  {
    id: 'bait-gb-07700',
    slug: 'gb',
    numberText: '07700 900412',
    isBait: true,
    correctLabel: MOBILE_BAIT_CHOICE,
    decoys: ['London', 'Birmingham', 'Glasgow'],
    hint: 'UK geographic codes start 01x or 02x; 07x is personal numbering.',
    explain: '07xxx in the UK is mobile — no region clues there!',
  },
  {
    id: 'bait-jp-090',
    slug: 'jp',
    numberText: '090-4821-7730',
    isBait: true,
    correctLabel: MOBILE_BAIT_CHOICE,
    decoys: ['Fukuoka / Kyushu', 'Tokyo', 'Sapporo'],
    hint: 'Look closely at 090 vs Kyushu 092–099.',
    explain: '070 / 080 / 090 in Japan are nationwide mobile numbers, not Kyushu!',
  },
  {
    id: 'bait-es-612',
    slug: 'es-3digit',
    numberText: '612 49 88 10',
    isBait: true,
    correctLabel: MOBILE_BAIT_CHOICE,
    decoys: ['Madrid', 'Barcelona', 'Seville'],
    hint: 'Spanish provincial landlines start with 9 (or 8), never 6.',
    explain: '6xx and 7xx in Spain are mobile numbers — zero regional signal!',
  },
  {
    id: 'bait-de-0176',
    slug: 'de',
    numberText: '0176 4829104',
    isBait: true,
    correctLabel: MOBILE_BAIT_CHOICE,
    decoys: ['Essen / Ruhr', 'Berlin', 'Munich'],
    hint: 'German geographic codes start 02–09 (01 is reserved, 015–017 are mobile).',
    explain: '015x / 016x / 017x in Germany are nationwide mobile prefixes!',
  },
  {
    id: 'bait-au-0412',
    slug: 'au',
    numberText: '0412 889 301',
    isBait: true,
    correctLabel: MOBILE_BAIT_CHOICE,
    decoys: ['Sydney / NSW', 'Melbourne / VIC', 'Perth / WA'],
    hint: 'Australian landlines are 02, 03, 07, and 08.',
    explain: '04xx in Australia is strictly mobile across the whole continent!',
  },
  // Legit landlines mixed in so players actually have to check the prefix!
  {
    id: 'legit-br-51',
    slug: 'br',
    numberText: '(51) 3228-4410',
    isBait: false,
    code: '51',
    correctLabel: 'Porto Alegre / Rio Grande do Sul',
    decoys: [MOBILE_BAIT_CHOICE, 'Curitiba / Paraná', 'Brasília / Goiás'],
    hint: '51 is a real Rio Grande do Sul DDD and 3xxx starts a Brazilian landline.',
    explain: '(51) 3xxx-xxxx is a real landline in Porto Alegre (Rio Grande do Sul)!',
  },
  {
    id: 'legit-ru-473',
    slug: 'ru-3digit',
    numberText: '+7 473 255-12-90',
    isBait: false,
    code: '473',
    correctLabel: 'Voronezh',
    decoys: [MOBILE_BAIT_CHOICE, 'Moscow', 'Novosibirsk'],
    hint: 'Russian 47x is Central Black Earth — real geographic prefix!',
    explain: '+7 473 is a genuine Voronezh landline (mobile is +7 9xx).',
  },
  {
    id: 'legit-it-02',
    slug: 'it-3digit',
    numberText: '02 8845 1200',
    isBait: false,
    code: '02',
    correctLabel: 'Milan',
    decoys: [MOBILE_BAIT_CHOICE, 'Rome', 'Turin'],
    hint: 'Starts with leading 0 followed by 2 — short 2-digit city code!',
    explain: '02 is a genuine Milan landline (Italian mobile starts with 3, no 0).',
  },
  {
    id: 'legit-jp-011',
    slug: 'jp',
    numberText: '011-221-4900',
    isBait: false,
    code: '11',
    correctLabel: 'Sapporo, Hokkaido',
    decoys: [MOBILE_BAIT_CHOICE, 'Tokyo', 'Sendai'],
    hint: '01x in Japan is Hokkaido & North Tohoku (mobile is 070/080/090).',
    explain: '011 is a real Sapporo, Hokkaido landline — genuine Hokkaido clue!',
  },
  {
    id: 'legit-cy-25',
    slug: 'cy',
    numberText: '25 412 890',
    isBait: false,
    code: '25',
    correctLabel: 'Limassol',
    decoys: [MOBILE_BAIT_CHOICE, 'Nicosia', 'Paphos'],
    hint: 'Cyprus landlines use 22–26 (Nicosia, Famagusta, Larnaca, Limassol, Paphos); mobile is 9x.',
    explain: '25 is a genuine Limassol landline in Cyprus (mobile starts with 9x)!',
  },
  {
    id: 'bait-cn-138',
    slug: 'cn',
    numberText: '138-4920-1182',
    isBait: true,
    correctLabel: MOBILE_BAIT_CHOICE,
    decoys: ['Beijing', 'Shanghai', 'Hangzhou'],
    hint: 'Chinese mobile numbers are 11 digits starting with 13–19 (no leading 0).',
    explain: '13x–19x in China (like 138-xxxx-xxxx) is strictly mobile — landlines start 010/02x/03xx–09xx!',
  },
  {
    id: 'legit-cn-0571',
    slug: 'cn',
    numberText: '0571-8820-4100',
    isBait: false,
    code: '0571',
    correctLabel: 'Hangzhou, Zhejiang',
    decoys: [MOBILE_BAIT_CHOICE, 'Shanghai', 'Guangzhou'],
    hint: '057x in East China is Zhejiang province, led by 0571.',
    explain: '0571 is the genuine Hangzhou (Zhejiang) landline area code!',
  },
  {
    id: 'bait-us-800',
    slug: 'us',
    numberText: '1-800-555-0199',
    isBait: true,
    correctLabel: MOBILE_BAIT_CHOICE,
    decoys: ['Honolulu, HI', 'Los Angeles, CA', 'Chicago, IL'],
    hint: 'Check 800 vs Hawaii (808) — North American toll-free prefixes are 800, 888, 877, 866, 855, 844, 833.',
    explain: '1-800 in the US/Canada is nationwide toll-free — huge billboard & truck trap!',
  },
];

export { MOBILE_BAIT_CHOICE };

export const CAPITAL_CODE_ENTRIES = [
  { slug: 'jp', code: '3' },
  { slug: 'jp', code: '6' },
  { slug: 'br', code: '11' },
  { slug: 'br', code: '21' },
  { slug: 'fr', code: '01 XX' },
  { slug: 'gb', code: '020' },
  { slug: 'de', code: '30' },
  { slug: 'it-3digit', code: '06' },
  { slug: 'it-3digit', code: '02' },
  { slug: 'es-3digit', code: '91' },
  { slug: 'es-3digit', code: '93' },
  { slug: 'ru-3digit', code: '495-499' },
  { slug: 'ru-3digit', code: '812' },
  { slug: 'cn', code: '010' },
  { slug: 'cn', code: '021' },
  { slug: 'kr', code: '02' },
  { slug: 'tw', code: '02' },
  { slug: 'th', code: '02' },
  { slug: 'ar-3digit', code: '11' },
  { slug: 'mx-3digit', code: '55/56' },
  { slug: 'ca', code: '416' },
  { slug: 'us', code: '212/917/646/332' },
  { slug: 'gr-3digit', code: '210' },
  { slug: 'pt', code: '21' },
  { slug: 'at', code: '01' },
  { slug: 'cz', code: '2' },
  { slug: 'hu', code: '061' },
  { slug: 'pl', code: '22' },
  { slug: 'za', code: '11' },
  { slug: 'za', code: '21' },
  { slug: 'tr-3digit', code: '212' },
  { slug: 'tr-3digit', code: '312' },
  { slug: 'lk', code: '01' },
  { slug: 'ua', code: '44' },
];

export const LANDMARK_METRO_KEYS = new Set([
  ...CAPITAL_CODE_ENTRIES.map((e) => `${e.slug}:${e.code}`),
  'za:12',
  'za:31',
  'de:40',
  'de:61/69',
  'de:81/89',
  'de:69',
  'de:89',
  'tr-3digit:216',
  'nl:20',
  'nl:10',
  'br:31',
  'br:41',
  'br:51',
  'br:61',
  'br:71',
  'br:81',
  'br:85',
  'jp:11',
  'jp:45',
  'jp:52',
  'jp:75',
  'jp:92',
  'pl:12',
  'it-3digit:011',
  'it-3digit:081',
  'it-3digit:055',
  'it-3digit:051',
  'es-3digit:95',
  'es-3digit:96',
  'mx-3digit:33',
  'mx-3digit:81',
]);

export const SWEEP_DIRECTION_ITEMS = [
  {
    slug: 'jp',
    correct: 'North → South (1x Hokkaido down to 9x Kyushu & Okinawa)',
    decoys: [
      'South → North (1x Kyushu up to 9x Hokkaido)',
      'West → East (1x Hiroshima across to 9x Sapporo)',
      'Randomly by city population (Tokyo 1x, Osaka 2x)',
    ],
    hint: 'Japanese landlines walk geographically down the islands from Hokkaido (1x) through Tokyo (3) and Osaka (6) to Kyushu (9x).',
    explain: 'Japan sweeps cleanly North → South: 1x Hokkaido/Tohoku, 3 Tokyo, 6 Osaka, 9x Kyushu & Okinawa.',
  },
  {
    slug: 'tw',
    correct: 'North → South from Taipei (02) down the west coast (03–07) to Pingtung/Taitung (08)',
    decoys: [
      'South → North (02 in Kaohsiung up to 08 in Taipei)',
      'Strictly East → West (02 in Hualien across to 07 on Penghu)',
      'Randomly assigned by highway number',
    ],
    hint: '02 anchors Taipei at the north tip, 03 covers NW + Yilan/Hualien, then 04–07 step south down the west coast to 08 in Pingtung/Taitung.',
    explain: 'Taiwan runs North → South from 02 Taipei through 03 (NW + NE/Hualien) and 04–07 down the west coast to 08 (Pingtung, Taitung & offshore islands).',
  },
  {
    slug: 'kr',
    correct: 'Seoul (02) → Gyeonggi/Gangwon (03x) → Chungcheong (04x) → South (05x–06x)',
    decoys: [
      'Jeju (02) northward up to Seoul (06x)',
      'East coast odd numbers, West coast even numbers',
      'Busan (02) radiating outward to Seoul (06x)',
    ],
    hint: 'South Korea starts at 02 in Seoul & 03x surrounding it, then moves south through 04x, 05x (SE), and 06x (SW/Jeju).',
    explain: 'South Korea sweeps South/East-to-West from 02 Seoul down to 05x Gyeongsang & 06x Jeolla/Jeju.',
  },
  {
    slug: 'nz',
    correct: 'South → North: 03 South Island, then 04–09 up the North Island',
    decoys: [
      'North → South: 03 Auckland down to 09 Invercargill',
      '03 West Coast, 09 East Coast across both islands',
      'Unordered North/South mix across islands',
    ],
    hint: 'The entire South Island shares 03, Wellington starts the North Island at 04, and 09 sits at Auckland in the north.',
    explain: 'New Zealand sweeps South → North: 03 South Island, 04 Wellington, 06/07 Central NI, 09 Auckland/Northland.',
  },
  {
    slug: 'no',
    correct: 'Southeast (Oslo 2x / East 3x–6x) up the coast to Arctic North (7x)',
    decoys: [
      'North → South from Tromsø (2x) down to Oslo (7x)',
      'Alphabetical by county name',
      'Fiord-by-fiord West to East starting in Bergen (2x)',
    ],
    hint: 'Oslo starts low in the 2x range while 7x sits way up in Trøndelag, Nordland, and Arctic Norway.',
    explain: 'Norway climbs Southeast (2x Oslo, 3x South, 6x East) → West (5x) → North & Arctic (7x).',
  },
  {
    slug: 'se',
    correct: 'Mostly South/Central (01–04) northward up the Baltic coast to 09 (Umeå/Luleå)',
    decoys: [
      'Arctic Lapland (01) straight south to Malmö (09)',
      '08 Stockholm with random non-geographic provinces elsewhere',
      'Strictly East → West across Gotland and Värmland',
    ],
    hint: 'Remember 08 Stockholm in the middle, 04 Malmö in the south, and 09 way up north in Västerbotten/Norrbotten.',
    explain: 'Sweden clusters 01–05 in the south/central belt (plus 08 Stockholm) and climbs 06 → 09 toward Arctic Norrland.',
  },
  {
    slug: 'it-3digit',
    correct: 'North → South (01x Piedmont/02 Milan down through 06 Rome to 09x Sicily)',
    decoys: [
      'South → North (01x Sicily up to 09x Milan/Turin)',
      'Islands first (01x–02x) then mainland West → East',
      'Randomly split with Rome as 01 and Milan as 09',
    ],
    hint: 'Italy marches from 01x Turin & 02 Milan down past 05x Florence and 06 Rome to 08x Naples and 09x Calabria/Sicily.',
    explain: 'Italy sweeps cleanly North → South: 01x–04x North, 05x Tuscany/Emilia, 06 Rome, 08x South, 09x Calabria & Sicily.',
  },
  {
    slug: 'ua',
    correct: 'West → East (3x Lviv → 4x Kyiv → 5x Dnipro → 6x Kharkiv/East)',
    decoys: [
      'East → West (3x Kharkiv → 6x Lviv)',
      'North → South (3x Chernihiv → 6x Odesa)',
      'Capital Kyiv is 1x and coasts are 9x',
    ],
    hint: 'Ukrainian 3-digit codes advance across the Dnieper from Lviv (03x) in the west toward Kharkiv (057/06x) in the east.',
    explain: 'Ukraine moves West → East: 3x West (Lviv), 4x Central/Kyiv, 5x Central-South, 6x East & Black Sea.',
  },
  {
    slug: 'sk',
    correct: 'West → East (2 Bratislava → 3x West → 4x Central → 5x Košice/East)',
    decoys: [
      'East → West (2 Košice → 5x Bratislava)',
      'North → South across the High Tatras',
      'No directional sweep across Slovakia',
    ],
    hint: 'Bratislava on the far western border is 2, then 3x, 4x, and 5x step eastward to Košice.',
    explain: 'Slovakia is a textbook West → East sweep: 2 Bratislava → 3x Western → 4x Central → 5x Eastern Slovakia.',
  },
  {
    slug: 'cz',
    correct: 'West → East (2 Prague → 3x West Bohemia → 4x North/East → 5x Moravia)',
    decoys: [
      'East → West (2 Ostrava/Brno → 5x Prague)',
      'Counter-clockwise from South Bohemia around Prague',
      'Moravia is 2x while Prague uses 9x',
    ],
    hint: '2 anchors Prague, 3x sits around Plzeň in the west, 4x North/East Bohemia, and 5x covers Moravia (Brno/Ostrava) in the east.',
    explain: 'Czechia steps Prague (2) & Bohemia (3x–4x) eastward into Moravia (5x).',
  },
  {
    slug: 'br',
    correct: 'Southeast (1x–3x) → South (4x–5x) → Interior (6x) → NE/North (7x–9x)',
    decoys: [
      'Amazon North (1x–2x) southward to São Paulo (9x)',
      'Coast-to-inland strictly East → West',
      'Every state uses a random 3-digit prefix',
    ],
    hint: '1x is São Paulo, 4x–5x head south, 6x covers Center-West/Brasília, and 7x–9x climb Bahia, Northeast, and Amazon.',
    explain: 'Brazil loops from 1x São Paulo / 2x–3x Southeast → 4x–5x South → 6x Interior → 7x–9x Northeast & Amazon!',
  },
  {
    slug: 'fr',
    correct: 'Clockwise ring around 01 Paris: 02 NW → 03 NE → 04 SE → 05 SW',
    decoys: [
      'Clean North → South: 01 Lille down to 05 Marseille',
      'West → East strips: 01 Brittany across to 05 Alsace',
      'Random 2-digit zone per département',
    ],
    hint: 'Think of a clock face centered on Paris (01): 02 Northwest, 03 Northeast, 04 Southeast, 05 Southwest.',
    explain: 'France splits into 01 Paris plus 4 clockwise quadrants: 02 NW, 03 NE, 04 SE, 05 SW (while the 3rd digit groups départements!).',
  },
  {
    slug: 'at',
    correct: 'East → West (01 Vienna/02–03 East → 06 Salzburg → 05 Tyrol/Vorarlberg)',
    decoys: [
      'West → East (01 Innsbruck → 07 Vienna)',
      'Alpine South → Danube North',
      'Every Bundesland shares random 02xx numbers',
    ],
    hint: '01 is Vienna on the far east, 03 Graz, 04 Carinthia, 06 Salzburg, and 05 covers far-west Tyrol & Vorarlberg.',
    explain: 'Austria begins at 01 Vienna in the east and fans west/south through 02–07.',
  },
  {
    slug: 'au',
    correct: 'Four big regional blocks: 02 NSW/ACT, 03 VIC/TAS, 07 QLD, 08 SA/WA/NT',
    decoys: [
      'Outback Interior (02) outward to all coasts (09)',
      'West → East: 02 Perth across to 08 Sydney',
      'South → North across uniform 3-digit bands',
    ],
    hint: 'Just 4 mainland blocks: 02 Sydney/NSW, 03 Melbourne/VIC/TAS, 07 Brisbane/QLD, and huge 08 covering SA, NT & WA.',
    explain: 'Australia uses 4 broad geographic prefixes: 02 (NSW/ACT), 03 (VIC/TAS), 07 (QLD), and 08 (SA/NT/WA).',
  },
  {
    slug: 'za',
    correct: '01x Gauteng & North → 02x Cape → 03x KZN → 04x Eastern Cape → 05x Free State',
    decoys: [
      'South → North: 01x Cape Town up to 05x Limpopo',
      'West → East: 01x Northern Cape across to 05x Durban',
      'Randomly split per province with Johannesburg on 09x',
    ],
    hint: 'Start in Gauteng (011 Joburg, 012 Pretoria), jump to Cape Town (021), then swing east to Durban (031), Eastern Cape (04x), and inland Free State (05x).',
    explain: 'South African landlines run 01x Gauteng/North → 02x W/N Cape → 03x KwaZulu-Natal → 04x Eastern Cape → 05x Free State & Interior.',
  },
  {
    slug: 'tr-3digit',
    correct: 'West → East: 2xx Marmara/Aegean → 3xx Central/Mediterranean → 4xx East/SE Anatolia',
    decoys: [
      'East → West: 2xx Van/Kars across to 4xx Istanbul',
      'North → South: 2xx Black Sea down to 4xx Antalya',
      'Ankara is 1xx while coastal provinces use 5xx',
    ],
    hint: 'Turkey runs cleanly West → East: Istanbul (212/216) & Izmir (232) sit in 2xx, Ankara (312) in 3xx, and Trabzon/Erzurum/Diyarbakır in 4xx.',
    explain: 'Turkish landlines sweep West → East across three blocks: 2xx Marmara/Aegean, 3xx Central/Mediterranean, and 4xx East/SE Anatolia (05xx is mobile).',
  },
  {
    slug: 'ru-3digit',
    correct: 'Three macro blocks: 4xx Central/Far East, 8xx NW/Volga/South, 3xx Urals & Siberia',
    decoys: [
      'Strictly West → East: 3xx Kaliningrad across to 8xx Vladivostok',
      'North → South: 3xx Arctic down to 8xx Caucasus',
      'European Russia is 9xx while Siberia uses 4xx',
    ],
    hint: 'Russia packs 81 regions into just 3 prefixes: 4xx (Moscow + Far East), 8xx (St. Petersburg/Volga/South), and 3xx (Urals & Siberia).',
    explain: 'Russian landlines use 3 macro prefixes: 3xx Urals & Siberia, 4xx Central Russia & Far East, and 8xx NW, Volga & South (+7 9xx is mobile).',
  },
  {
    slug: 'ar-3digit',
    correct: '11 Buenos Aires → 2xx South/West (Cuyo & Patagonia) → 3xx North & Central',
    decoys: [
      'North → South: 11 Salta down to 3xx Ushuaia',
      'East → West strips starting from 11 Mendoza',
      'Patagonia uses 4xx while Buenos Aires is 01',
    ],
    hint: '11 anchors Buenos Aires; 2xx covers BA Province, Mendoza & Patagonia to the south/west; 3xx covers Córdoba, Rosario & the North.',
    explain: 'Argentina uses 3 macro zones: 11 Buenos Aires Metro, 2xx West & South (Mendoza, La Plata, Patagonia), and 3xx North & Central (Córdoba, Rosario, Salta).',
  },
  {
    slug: 'de',
    correct: 'Clockwise from 02x Ruhr/West → 03x East & 04x North → 07x–08x South → 06x/09x Center',
    decoys: [
      'Strict North → South: 02x Hamburg down to 09x Munich',
      'Strict South → North: 02x Bavaria up to 09x Kiel',
      '01x is Berlin and 02x–09x run West → East',
    ],
    hint: 'Remember 030 Berlin (East), 040 Hamburg (North), 069 Frankfurt (Rhine-Main), 089 Munich (South Bavaria), and 02x Ruhr (West).',
    explain: 'Germany clusters 02x West/Ruhr, 03x Berlin/East, 04x North, 05x West, 06x Rhine-Main, 07x SW, 08x South Bavaria, and 09x Franconia/Thuringia.',
  },
  {
    slug: 'lk',
    correct: '011 Colombo outward: 02x North, 03x West/NW, 04x South, 05x–06x East, 08x Central, 09x Galle',
    decoys: [
      'Straight North → South: 01x Jaffna down to 09x Matara',
      'Coast is even digits, inland highlands are odd digits',
      'Strictly West → East: 01x Negombo to 09x Batticaloa',
    ],
    hint: 'Colombo anchors 011, Jaffna/North starts 02x, Kandy sits in 08x, and Galle uses 091 in the far southwest.',
    explain: 'Sri Lanka runs 01 Colombo, 02x Northern, 03x West/NW, 04x Southern Interior, 05x Uva/Sabaragamuwa, 06x East, 08x Central (Kandy), and 09x Galle.',
  },
];

export const SIGN_SURFACES = [
  'a delivery van',
  'a shopfront awning',
  'a roadside billboard',
  'a work truck door',
  'a real-estate sign',
  'an electrician sticker',
];

function randSubscriber(len) {
  let s = String(2 + Math.floor(Math.random() * 7));
  for (let i = 1; i < len; i++) s += String(Math.floor(Math.random() * 10));
  return s;
}

export function firstCodeDigits(feat) {
  return String(feat.codeDigits || feat.code || '')
    .split(/[\/-]/)[0]
    .replace(/\D/g, '');
}

export const DYNAMIC_SIGN_COUNTRIES = [
  {
    slug: 'br',
    formatLandline: (feat) => {
      const c = firstCodeDigits(feat).slice(0, 2);
      return `(${c}) 3${randSubscriber(3)}-${randSubscriber(4)}`;
    },
    baitNumber: () => `0800-${randSubscriber(3)}-${randSubscriber(4)}`,
    baitHint: 'Look at the 4-digit 0800 prefix — and notice Brazilian mobiles start 9xxxx.',
    baitExplain: '0800 (and 9xxxx-xxxx cell numbers) in Brazil are non-geographic traps!',
    landlineHint: (feat) => `(${firstCodeDigits(feat).slice(0, 2)}) with a 3xxx subscriber line is a real geographic DDD!`,
  },
  {
    slug: 'jp',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area}-${randSubscriber(3)}-${randSubscriber(4)}`;
    },
    baitNumber: () => `${pickRandom(['090', '080', '070'])}-${randSubscriber(4)}-${randSubscriber(4)}`,
    baitHint: 'Check 070 / 080 / 090 vs Japanese geographic prefixes (01x–09x).',
    baitExplain: '070, 080, and 090 in Japan are nationwide mobile numbers — never use them to region-lock!',
    landlineHint: (feat) => `In Japan, 070/080/090 are mobile while geographic landlines follow 1x–9x (here ${feat.code}).`,
  },
  {
    slug: 'cn',
    formatLandline: (feat) => `${firstCodeDigits(feat)}-${randSubscriber(4)}-${randSubscriber(4)}`,
    baitNumber: () => `1${pickRandom(['38', '39', '58', '86'])}-${randSubscriber(4)}-${randSubscriber(4)}`,
    baitHint: 'Chinese mobile numbers are 11 digits starting with 13–19 (and NO leading 0!).',
    baitExplain: '13x–19x without a leading 0 in China is strictly mobile — real landlines begin with 010/02x/03xx–09xx!',
    landlineHint: (feat) => `Starts with leading 0 (${feat.code}), marking a genuine Chinese geographic landline.`,
  },
  {
    slug: 'fr',
    formatLandline: (feat) => {
      const raw = String(feat.code || '').split(/[\/-]/)[0].replace(/\D/g, '');
      const p1 = raw.slice(0, 2);
      const p2 = raw.length >= 4 ? raw.slice(2, 4) : randSubscriber(2);
      return `${p1} ${p2} ${randSubscriber(2)} ${randSubscriber(2)} ${randSubscriber(2)}`;
    },
    baitNumber: () => `${pickRandom(['06', '07'])} ${randSubscriber(2)} ${randSubscriber(2)} ${randSubscriber(2)} ${randSubscriber(2)}`,
    baitHint: 'French geographic zones strictly run 01–05; check 06/07.',
    baitExplain: '06 and 07 in France are nationwide mobile numbers (plus 08 toll-free / 09 VoIP)!',
    landlineHint: (feat) => `01–05 is geographic in France (notice the 3rd–4th digits narrow down the département!).`,
  },
  {
    slug: 'de',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area} ${randSubscriber(3)} ${randSubscriber(4)}`;
    },
    baitNumber: () => `${pickRandom(['0176', '0151', '0162'])} ${randSubscriber(4)}${randSubscriber(3)}`,
    baitHint: 'German geographic codes use 02–09; 015x/016x/017x belong to mobile carriers.',
    baitExplain: '015x / 016x / 017x in Germany are strictly nationwide mobile numbers!',
    landlineHint: () => 'German geographic landlines begin 02–09 (01 is mobile/special).',
  },
  {
    slug: 'it-3digit',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(4)} ${randSubscriber(3)}`,
    baitNumber: () => `${pickRandom(['347', '339', '328'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'In Italy, geographic landlines ALWAYS start with leading 0 (never 3xx without 0!).',
    baitExplain: 'Italian 3xx numbers with no leading 0 are mobile — classic truck/van trap!',
    landlineHint: (feat) => `Italian landline starts with 0 (${feat.code}), so it locks the region cleanly!`,
  },
  {
    slug: 'es-3digit',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      return d.length <= 2
        ? `${d} ${randSubscriber(3)} ${randSubscriber(2)} ${randSubscriber(2)}`
        : `${d.slice(0, 3)} ${randSubscriber(2)} ${randSubscriber(2)} ${randSubscriber(2)}`;
    },
    baitNumber: () => `${pickRandom(['612', '648', '722'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Spanish landlines start 9 (or 8); 6xx and 7xx are mobile!',
    baitExplain: '6xx and 7xx in Spain are nationwide mobile prefixes with zero regional signal!',
    landlineHint: () => 'Spanish numbers beginning 9xx (or 8xx) are genuine provincial landlines.',
  },
  {
    slug: 'ru-3digit',
    formatLandline: (feat) => `+7 ${firstCodeDigits(feat).slice(0, 3)} ${randSubscriber(3)}-${randSubscriber(2)}-${randSubscriber(2)}`,
    baitNumber: () => `+7 ${pickRandom(['916', '926', '903', '985'])} ${randSubscriber(3)}-${randSubscriber(2)}-${randSubscriber(2)}`,
    baitHint: 'Russian geographic codes run 3xx, 4xx, and 8xx; +7 9xx is reserved.',
    baitExplain: '+7 9xx in Russia is nationwide mobile!',
    landlineHint: () => 'Starts with 3xx, 4xx, or 8xx after +7 — a real Russian geographic region!',
  },
  {
    slug: 'gb',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitNumber: () => `${pickRandom(['07700', '07911', '07812'])} ${randSubscriber(6)}`,
    baitHint: 'UK geographic codes begin 01 or 02; 07 is personal mobile numbering.',
    baitExplain: '07xxx in the UK is strictly mobile — zero geographic clue!',
    landlineHint: () => 'Starts with 01/02 in the UK — real geographic STD code!',
  },
  {
    slug: 'au',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const rest = d.slice(2);
      return `(${d.slice(0, 2)}) ${rest}${randSubscriber(Math.max(1, 4 - rest.length))} ${randSubscriber(4)}`;
    },
    baitNumber: () => `${pickRandom(['0412', '0438', '0409'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Australian landlines are 02, 03, 07, 08 — 04xx is mobile!',
    baitExplain: '04xx in Australia is nationwide mobile across every state and territory!',
    landlineHint: () => '02, 03, 07, and 08 (followed by 8 digits) are Australian geographic landlines!',
  },
  {
    slug: 'us',
    formatLandline: (feat) => `(${firstCodeDigits(feat).slice(0, 3)}) ${randSubscriber(3)}-${randSubscriber(4)}`,
    baitNumber: () => `1-${pickRandom(['800', '888', '877', '866'])}-${randSubscriber(3)}-${randSubscriber(4)}`,
    baitHint: 'Watch out for 800/888/877/866 toll-free traps vs geographic 808 Hawaii.',
    baitExplain: '800/888/877/866/855/844/833 in North America are nationwide toll-free!',
    landlineHint: () => 'Standard 3-digit US geographic NPA code (toll-free uses 800/888/877/866/855/844/833).',
  },
  {
    slug: 'ca',
    formatLandline: (feat) => `(${firstCodeDigits(feat).slice(0, 3)}) ${randSubscriber(3)}-${randSubscriber(4)}`,
    baitNumber: () => `1-${pickRandom(['800', '888', '877', '855'])}-${randSubscriber(3)}-${randSubscriber(4)}`,
    baitHint: 'In Canada, 800/888/877/866/855/844/833 are toll-free, while 867 is Northern Canada.',
    baitExplain: '1-800/888/877/855 is toll-free nationwide across US & Canada!',
    landlineHint: () => 'Real Canadian geographic NPA code (shared by both landlines & mobiles in that province).',
  },
  {
    slug: 'tr-3digit',
    formatLandline: (feat) => `0${firstCodeDigits(feat).slice(0, 3)} ${randSubscriber(3)} ${randSubscriber(2)} ${randSubscriber(2)}`,
    baitNumber: () => `${pickRandom(['0532', '0542', '0555', '0505'])} ${randSubscriber(3)} ${randSubscriber(2)} ${randSubscriber(2)}`,
    baitHint: 'Turkish landlines start 02xx, 03xx, or 04xx; 05xx is mobile.',
    baitExplain: '05xx in Turkey (Turkcell, Vodafone, Türk Telekom Mobile) is 100% mobile!',
    landlineHint: () => 'Begins 02xx/03xx/04xx — a real Turkish provincial code!',
  },
  {
    slug: 'id',
    formatLandline: (feat) => `${firstCodeDigits(feat)}-${randSubscriber(3)}-${randSubscriber(4)}`,
    baitNumber: () => `${pickRandom(['0812', '0852', '0813', '0878'])}-${randSubscriber(4)}-${randSubscriber(3)}`,
    baitHint: 'In Indonesia 08xx dominates every warung & banner — only 02x–07x and 09x are regional.',
    baitExplain: '08xx in Indonesia is mobile — nearly every shop sign on Street View shows 08xx!',
    landlineHint: () => 'Starts 02x–07x or 09x in Indonesia (non-08xx is actually a real regional landline!).',
  },
  {
    slug: 'ph',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return d.length <= 1
        ? `(${area}) 8${randSubscriber(3)}-${randSubscriber(4)}`
        : `(${area}) ${randSubscriber(3)}-${randSubscriber(4)}`;
    },
    baitNumber: () => `${pickRandom(['0917', '0918', '0998', '0927'])}-${randSubscriber(3)}-${randSubscriber(4)}`,
    baitHint: 'Philippine landlines run 02–08x; 09xx is nationwide mobile.',
    baitExplain: '09xx in the Philippines is strictly mobile!',
    landlineHint: () => 'Runs 02–08x in the Philippines — genuine geographic landline!',
  },
  {
    slug: 'co',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitNumber: () => `${pickRandom(['310', '315', '320', '300'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'Colombian landlines switched to 60x; 3xx numbers roam nationwide.',
    baitExplain: '3xx in Colombia is strictly mobile!',
    landlineHint: () => '60x in Colombia is the real post-2021 geographic landline prefix!',
  },
  {
    slug: 'za',
    formatLandline: (feat) => `0${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitNumber: () => `${pickRandom(['082', '083', '072', '061'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'South African landlines start 01x–05x; 06x, 07x, and 08x are mobile!',
    baitExplain: '06x / 07x / 08x in South Africa (MTN, Vodacom, Cell C) are mobile — landlines stay strictly 01–05!',
    landlineHint: () => 'Begins 01x–05x — a genuine South African geographic area code!',
  },
  {
    slug: 'mx-3digit',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      return d.length <= 2
        ? `${d} ${randSubscriber(4)} ${randSubscriber(4)}`
        : `${d.slice(0, 3)} ${randSubscriber(3)} ${randSubscriber(4)}`;
    },
    baitNumber: () => `800 ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: '800 in Mexico is nationwide Lada sin costo (toll-free).',
    baitExplain: '800 in Mexico is toll-free — while real Mexican geographic Lada codes run 2xx–9xx (except 800)!',
    landlineHint: () => 'Real geographic Lada code (note: Mexico unified mobile/landline dialing locally, so 800 is toll-free!).',
  },
  {
    slug: 'ar-3digit',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area} ${randSubscriber(4)}-${randSubscriber(4)}`;
    },
    baitNumber: () => `0800-${randSubscriber(3)}-${randSubscriber(4)}`,
    baitHint: 'In Argentina, 0800 and 0810 are national toll-free (mobiles still keep the regional area code!).',
    baitExplain: '0800 in Argentina is toll-free nationwide — zero regional clue!',
    landlineHint: (feat) => `Argentine geographic area code (${feat.code}); mobiles keep the area code too.`,
  },
  {
    slug: 'pl',
    formatLandline: (feat) => `${firstCodeDigits(feat).slice(0, 2)} ${randSubscriber(3)} ${randSubscriber(2)} ${randSubscriber(2)}`,
    baitNumber: () => `${pickRandom(['501', '602', '691', '728', '884'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Polish mobile numbers start with 50/51/53/57, 60/66/69, 72/73/78/79, or 88.',
    baitExplain: '50x/60x/69x/72x/88x in Poland are nationwide mobile numbers!',
    landlineHint: () => '2-digit Polish regional landline prefix (not one of the 50/60/72/88 mobile ranges).',
  },
  {
    slug: 'nl',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area}-${randSubscriber(7 - Math.min(3, area.length - 1))}`;
    },
    baitNumber: () => `06-${randSubscriber(4)}${randSubscriber(4)}`,
    baitHint: 'In the Netherlands, 06 is strictly mobile; regional landlines use 01x–05x and 07x.',
    baitExplain: '06 in the Netherlands is nationwide mobile — never region-lock off 06!',
    landlineHint: () => 'Starts with 01x–05x or 07x — a genuine Dutch geographic area code.',
  },
  {
    slug: 'se',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area}-${randSubscriber(3)} ${randSubscriber(2)} ${randSubscriber(2)}`;
    },
    baitNumber: () => `${pickRandom(['070', '072', '073', '076'])}-${randSubscriber(3)} ${randSubscriber(2)} ${randSubscriber(2)}`,
    baitHint: 'Swedish 07x numbers are nationwide mobile (and 010 is corporate/gov).',
    baitExplain: '070/072/073/076 in Sweden are strictly mobile — zero regional clue!',
    landlineHint: () => 'Genuine Swedish regional area code (not 07x mobile or 010/020 non-geo).',
  },
  {
    slug: 'no',
    formatLandline: (feat) => `${firstCodeDigits(feat).slice(0, 2)} ${randSubscriber(2)} ${randSubscriber(2)} ${randSubscriber(2)}`,
    baitNumber: () => `${pickRandom(['41', '45', '90', '92', '95'])} ${randSubscriber(2)} ${randSubscriber(2)} ${randSubscriber(2)}`,
    baitHint: 'Norwegian 8-digit numbers starting with 4 or 9 are mobile; landlines start 2, 3, 5, 6, or 7.',
    baitExplain: '4x and 9x in Norway are nationwide mobile — dominating Street View signs!',
    landlineHint: () => 'Starts with 2, 3, 5, 6, or 7 — a genuine Norwegian regional landline.',
  },
  {
    slug: 'fi',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area} ${randSubscriber(3)} ${randSubscriber(4)}`;
    },
    baitNumber: () => `${pickRandom(['040', '044', '045', '050'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'Finnish 04x and 050 numbers are mobile (plus 010/020/029 corporate).',
    baitExplain: '040/044/045/050 in Finland are strictly mobile!',
    landlineHint: () => 'Genuine Finnish regional area code (not 04x/050 mobile).',
  },
  {
    slug: 'be',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area} ${randSubscriber(3)} ${randSubscriber(2)} ${randSubscriber(2)}`;
    },
    baitNumber: () => `${pickRandom(['0475', '0486', '0495', '0478'])} ${randSubscriber(2)} ${randSubscriber(2)} ${randSubscriber(2)}`,
    baitHint: 'Belgian 045x–049x (10 digits) are mobile — watch out vs 9-digit 04 Liège!',
    baitExplain: '047x/048x/049x in Belgium are nationwide mobile (unlike 04 Liège landlines)!',
    landlineHint: () => 'Real Belgian regional landline prefix (9 digits).',
  },
  {
    slug: 'at',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area} ${randSubscriber(3)} ${randSubscriber(4)}`;
    },
    baitNumber: () => `${pickRandom(['0664', '0676', '0699', '0660'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'Austrian 0650/0660/0664/067x/068x/0699 are mobile (while 0662 is Salzburg!).',
    baitExplain: '0664/0676/0699/0660 in Austria are nationwide mobile carriers!',
    landlineHint: () => 'Real Austrian regional area code (1 Vienna, 2-7 provinces).',
  },
  {
    slug: 'ch',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area} ${randSubscriber(3)} ${randSubscriber(2)} ${randSubscriber(2)}`;
    },
    baitNumber: () => `${pickRandom(['076', '078', '079'])} ${randSubscriber(3)} ${randSubscriber(2)} ${randSubscriber(2)}`,
    baitHint: 'Swiss 076–079 are mobile — watch out for 071 (St. Gallen, geographic!).',
    baitExplain: '076, 078, and 079 in Switzerland are nationwide mobile!',
    landlineHint: () => 'Genuine Swiss regional landline prefix (02x–06x, 071, 081, 091).',
  },
  {
    slug: 'pt',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitNumber: () => `${pickRandom(['91', '92', '93', '96'])}${randSubscriber(1)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Portuguese landlines always start with 2; 91/92/93/96 are mobile.',
    baitExplain: '91x/92x/93x/96x in Portugal are nationwide mobile numbers!',
    landlineHint: () => 'Starts with 2 — a real Portuguese geographic landline (21 Lisbon, 22 Porto, etc.).',
  },
  {
    slug: 'cz',
    formatLandline: (feat) => `${firstCodeDigits(feat).slice(0, 2)}${randSubscriber(1)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitNumber: () => `${pickRandom(['602', '608', '724', '777', '731'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Czech landlines start 2 (Prague) or 3x–5x; 60x and 7xx are mobile.',
    baitExplain: '60x and 7xx in Czechia are nationwide mobile numbers!',
    landlineHint: () => 'Starts 2–5 — a real Czech regional landline!',
  },
  {
    slug: 'hu',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      return `06 ${d} ${randSubscriber(3)} ${randSubscriber(3)}`;
    },
    baitNumber: () => `06 ${pickRandom(['20', '30', '70'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'Hungarian 20, 30, 50, and 70 are mobile carriers (Yettel, Telekom, One).',
    baitExplain: '20, 30, and 70 in Hungary are nationwide mobile numbers!',
    landlineHint: () => 'Real Hungarian regional area code (not 20/30/50/70 mobile).',
  },
  {
    slug: 'ro',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area} ${randSubscriber(3)} ${randSubscriber(3)}`;
    },
    baitNumber: () => `${pickRandom(['0722', '0744', '0751', '0766'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Romanian landlines start 02x or 03x; 07xx is mobile.',
    baitExplain: '07xx in Romania is nationwide mobile!',
    landlineHint: () => 'Starts 02x/03x — a genuine Romanian county landline.',
  },
  {
    slug: 'bg',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area} ${randSubscriber(3)} ${randSubscriber(3)}`;
    },
    baitNumber: () => `${pickRandom(['088', '089', '087', '098'])}${randSubscriber(1)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Bulgarian 087/088/089 and 098/099 are mobile; oblast landlines are 02–097.',
    baitExplain: '087/088/089/098 in Bulgaria are strictly mobile!',
    landlineHint: () => 'Genuine Bulgarian oblast landline code (02 Sofia, 03x–09x).',
  },
  {
    slug: 'gr-3digit',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitNumber: () => `${pickRandom(['694', '697', '698', '693'])}${randSubscriber(1)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Greek landlines always start with 2 (210 Athens, 2310 Thessaloniki); 69x is mobile.',
    baitExplain: '69x in Greece is nationwide mobile!',
    landlineHint: () => 'Starts with 2 — a real Greek regional landline!',
  },
  {
    slug: 'ie',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area} ${randSubscriber(3)} ${randSubscriber(4)}`;
    },
    baitNumber: () => `${pickRandom(['085', '086', '087', '089'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'Irish 083/085/086/087/089 are nationwide mobile; landlines use 01/02x/04x–07x/09x.',
    baitExplain: '085/086/087/089 in Ireland are strictly mobile!',
    landlineHint: () => 'Real Irish geographic area code (not 08x mobile).',
  },
  {
    slug: 'ua',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area} ${randSubscriber(3)} ${randSubscriber(2)} ${randSubscriber(2)}`;
    },
    baitNumber: () => `${pickRandom(['050', '067', '097', '095', '063', '093'])} ${randSubscriber(3)} ${randSubscriber(2)} ${randSubscriber(2)}`,
    baitHint: 'Ukrainian mobile codes include 050, 063, 066–068, 073, and 09x.',
    baitExplain: '050/063/067/093/095/097 in Ukraine are nationwide mobile carriers!',
    landlineHint: () => 'Real Ukrainian oblast landline (03x/04x/051-057/061-065).',
  },
  {
    slug: 'hr',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area} ${randSubscriber(3)} ${randSubscriber(3)}`;
    },
    baitNumber: () => `${pickRandom(['091', '095', '098', '099'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'Croatian 091/092/095/097/098/099 are mobile; landlines run 01–05x.',
    baitExplain: '09x in Croatia is nationwide mobile!',
    landlineHint: () => 'Starts 01–05x — a genuine Croatian regional landline.',
  },
  {
    slug: 'rs',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area}/${randSubscriber(3)}-${randSubscriber(3)}`;
    },
    baitNumber: () => `${pickRandom(['060', '063', '064', '065'])}/${randSubscriber(3)}-${randSubscriber(4)}`,
    baitHint: 'Serbian 060–069 are nationwide mobile; landlines run 01x–03x.',
    baitExplain: '06x in Serbia is strictly mobile!',
    landlineHint: () => 'Starts 01x–03x — a genuine Serbian regional landline.',
  },
  {
    slug: 'sk',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area}/${randSubscriber(3)} ${randSubscriber(3)}`;
    },
    baitNumber: () => `${pickRandom(['0905', '0911', '0948', '0903'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Slovak 09xx numbers are mobile; regional landlines start 02–05x.',
    baitExplain: '09xx in Slovakia is strictly mobile!',
    landlineHint: () => 'Starts 02–05x — a genuine Slovak geographic area code.',
  },
  {
    slug: 'kr',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area}-${randSubscriber(3)}-${randSubscriber(4)}`;
    },
    baitNumber: () => `010-${randSubscriber(4)}-${randSubscriber(4)}`,
    baitHint: 'South Korean 010 (and 070 VoIP) are nationwide non-geographic; landlines are 02–06x.',
    baitExplain: '010 in South Korea is nationwide mobile!',
    landlineHint: () => 'Starts 02–06x — a genuine South Korean regional area code.',
  },
  {
    slug: 'tw',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `(${area}) ${randSubscriber(4)}-${randSubscriber(4)}`;
    },
    baitNumber: () => `${pickRandom(['0912', '0932', '0988', '0955'])}-${randSubscriber(3)}-${randSubscriber(3)}`,
    baitHint: 'Taiwanese 09xx numbers are nationwide mobile; landlines run 02–08x.',
    baitExplain: '09xx in Taiwan is strictly mobile!',
    landlineHint: () => 'Runs 02–08x — a genuine Taiwanese regional landline.',
  },
  {
    slug: 'th',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area}-${randSubscriber(3)}-${randSubscriber(3)}`;
    },
    baitNumber: () => `${pickRandom(['081', '089', '092', '061'])}-${randSubscriber(3)}-${randSubscriber(4)}`,
    baitHint: 'Thai 06x, 08x, and 09x are nationwide mobile; landlines use 02, 03x, 04x, 05x, 07x.',
    baitExplain: '06x/08x/09x in Thailand are strictly mobile!',
    landlineHint: () => 'Starts 02, 03x, 04x, 05x, or 07x — a genuine Thai geographic landline.',
  },
  {
    slug: 'my',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area}-${randSubscriber(3)} ${randSubscriber(4)}`;
    },
    baitNumber: () => `${pickRandom(['012', '016', '019', '017'])}-${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'Malaysian 01x numbers are nationwide mobile; regional landlines run 03–09.',
    baitExplain: '01x in Malaysia is strictly mobile!',
    landlineHint: () => 'Starts 03–09 — a genuine Malaysian regional landline (08x = Borneo).',
  },
  {
    slug: 'nz',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area} ${randSubscriber(3)} ${randSubscriber(4)}`;
    },
    baitNumber: () => `${pickRandom(['021', '022', '027'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'New Zealand 02x is mobile (plus 0800/0508 toll-free); landlines are 03/04/06/07/09.',
    baitExplain: '021/022/027 in New Zealand are nationwide mobile!',
    landlineHint: () => 'Starts 03, 04, 06, 07, or 09 — a genuine New Zealand regional landline.',
  },
  {
    slug: 'kz',
    formatLandline: (feat) => `+7 (${firstCodeDigits(feat).slice(0, 3)}) ${randSubscriber(3)}-${randSubscriber(2)}-${randSubscriber(2)}`,
    baitNumber: () => `+7 (${pickRandom(['701', '705', '707', '777'])}) ${randSubscriber(3)}-${randSubscriber(2)}-${randSubscriber(2)}`,
    baitHint: 'Kazakhstan 70x/747/77x are mobile; regional landlines strictly start 71x or 72x.',
    baitExplain: '701/705/707/777 in Kazakhstan are nationwide mobile!',
    landlineHint: () => 'Starts 71x or 72x — a genuine Kazakhstani regional landline.',
  },
  {
    slug: 'lk',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const area = d.startsWith('0') ? d : `0${d}`;
      return `${area} ${randSubscriber(3)} ${randSubscriber(4)}`;
    },
    baitNumber: () => `${pickRandom(['071', '077', '076', '075'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'Sri Lankan 07x numbers are nationwide mobile; landlines use 011 and 02x–09x.',
    baitExplain: '07x in Sri Lanka is strictly mobile!',
    landlineHint: () => 'Starts 011 or 02x–09x (not 07x) — a genuine Sri Lankan regional landline.',
  },
  {
    slug: 'cl',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitNumber: () => `9 ${randSubscriber(4)} ${randSubscriber(4)}`,
    baitHint: 'Chilean 9-digit numbers starting with 9 are mobile; landlines start 2–7.',
    baitExplain: '9 xxxx xxxx in Chile is nationwide mobile!',
    landlineHint: () => 'Starts 2–7 — a real Chilean regional landline (2 Santiago, 3x–7x north to south).',
  },
  {
    slug: 'pe',
    formatLandline: (feat) => `(${firstCodeDigits(feat)}) ${randSubscriber(3)}-${randSubscriber(3)}`,
    baitNumber: () => `9${randSubscriber(2)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Peruvian 9-digit numbers starting with 9 are mobile; landlines use 01 (Lima) and 04x–08x.',
    baitExplain: '9xx xxx xxx in Peru is strictly mobile!',
    landlineHint: () => 'Genuine Peruvian regional area code (01 Lima, 04x–08x provinces).',
  },
  {
    slug: 'ec',
    formatLandline: (feat) => `(${firstCodeDigits(feat)}) ${randSubscriber(3)}-${randSubscriber(4)}`,
    baitNumber: () => `09${randSubscriber(1)}-${randSubscriber(3)}-${randSubscriber(4)}`,
    baitHint: 'Ecuadorian 09x numbers are mobile; geographic landlines run 02–07.',
    baitExplain: '09x in Ecuador is nationwide mobile!',
    landlineHint: () => 'Starts 02–07 — a genuine Ecuadorian regional landline.',
  },
  {
    slug: 'uy',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(4)}`,
    baitNumber: () => `09${pickRandom(['1', '4', '8', '9'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Uruguayan 09x numbers are mobile; landlines use 2 (Montevideo) or 4xxx (interior).',
    baitExplain: '09x in Uruguay is strictly mobile!',
    landlineHint: () => 'Starts 2 (Montevideo) or 4xxx (interior) — a genuine Uruguayan landline.',
  },
  {
    slug: 'in',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      const metro = ['011', '020', '022', '033', '040', '044', '079', '080'].includes(d);
      return metro
        ? `${d}-${randSubscriber(4)}-${randSubscriber(4)}`
        : `${d}${randSubscriber(1)}-${randSubscriber(3)}-${randSubscriber(4)}`;
    },
    baitNumber: () => `${pickRandom(['98', '97', '88', '70', '62'])}${randSubscriber(3)} ${randSubscriber(5)}`,
    baitHint: 'Indian mobiles are 10 digits starting 6, 7, 8, or 9 with NO leading 0 (while 01x–08x with leading 0 are STD landlines!).',
    baitExplain: '10-digit numbers starting 6/7/8/9 (no leading 0) in India are nationwide mobile — dominating Street View shop signs!',
    landlineHint: () => 'Starts with leading 0 (01x–08x) — a genuine Indian STD landline (06xx is Bihar/Jharkhand/Odisha, NOT mobile!).',
  },
  {
    slug: 'vn',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      return d === '024' || d === '028'
        ? `${d}-${randSubscriber(4)}-${randSubscriber(4)}`
        : `${d}-${randSubscriber(3)}-${randSubscriber(4)}`;
    },
    baitNumber: () => `0${pickRandom(['3', '7', '8', '9'])}${randSubscriber(2)}-${randSubscriber(3)}-${randSubscriber(3)}`,
    baitHint: 'Vietnamese 10-digit mobile numbers start 03x, 05x, 07x, 08x, or 09x; provincial landlines all start 02!',
    baitExplain: '03x/05x/07x/08x/09x in Vietnam are nationwide mobile — only 02xx numbers are geographic landlines!',
    landlineHint: () => 'Starts with 02 (post-2017 reform) — a genuine Vietnamese provincial landline!',
  },
  {
    slug: 'na',
    formatLandline: (feat) => `${firstCodeDigits(feat)}-${randSubscriber(3)}-${randSubscriber(3)}`,
    baitNumber: () => `${pickRandom(['081', '085'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'Namibian landlines use 061–067; 081 and 085 are nationwide mobile.',
    baitExplain: '081 and 085 in Namibia are nationwide mobile — zero regional clue!',
    landlineHint: () => 'Starts 061–067 — a genuine Namibian regional landline!',
  },
  {
    slug: 'il',
    formatLandline: (feat) => `${firstCodeDigits(feat)}-${randSubscriber(3)}-${randSubscriber(4)}`,
    baitNumber: () => `${pickRandom(['050', '052', '053', '054', '058'])}-${randSubscriber(3)}-${randSubscriber(4)}`,
    baitHint: 'Israeli mobile numbers start with 05x (050/052/053/054/058); regional landlines are 02, 03, 04, 08, 09.',
    baitExplain: '05x in Israel is nationwide mobile — zero geographic signal!',
    landlineHint: () => 'Starts 02, 03, 04, 08, or 09 — a genuine Israeli regional landline!',
  },
  {
    slug: 'py',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      return d === '021'
        ? `021 ${randSubscriber(3)} ${randSubscriber(3)}`
        : `${d} ${randSubscriber(3)} ${randSubscriber(3)}`;
    },
    baitNumber: () => `09${pickRandom(['61', '71', '81', '91'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Paraguayan mobile numbers start 09x (096–099); regional landlines run 02–08.',
    baitExplain: '09x in Paraguay is strictly mobile — dominating billboards!',
    landlineHint: () => 'Starts 02–08 — a genuine Paraguayan regional landline!',
  },
  {
    slug: 'tn',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitNumber: () => `${pickRandom(['2', '5', '9'])}${randSubscriber(1)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Tunisian 8-digit landlines always start with 7 (71–78); 2x/4x/5x/9x are mobile.',
    baitExplain: '2x/4x/5x/9x in Tunisia are nationwide mobile — only 7x numbers are geographic landlines!',
    landlineHint: () => 'Starts with 7 (71–78) — a genuine Tunisian regional landline!',
  },
  {
    slug: 'bw',
    formatLandline: (feat) => `${firstCodeDigits(feat)}${randSubscriber(2)} ${randSubscriber(4)}`,
    baitNumber: () => `7${pickRandom(['1', '2', '4', '6'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Botswana 8-digit mobiles start 7x; 7-digit regional landlines start 2–6.',
    baitExplain: '7x in Botswana is nationwide mobile — landlines use 2–6!',
    landlineHint: () => 'Starts 2–6 (7 digits) — a genuine Botswana regional landline!',
  },
  {
    slug: 'om',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(2)} ${randSubscriber(4)}`,
    baitNumber: () => `${pickRandom(['9', '7'])}${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'Omani 8-digit mobiles start 9x or 7x; regional landlines always start 2 (22–26).',
    baitExplain: '9x and 7x in Oman are nationwide mobile — only 2x numbers are geographic landlines!',
    landlineHint: () => 'Starts with 2 (22–26) — a genuine Omani regional landline!',
  },
  {
    slug: 'jo',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitNumber: () => `07${pickRandom(['7', '8', '9'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'Jordanian mobiles start 077/078/079; regional landlines are 02, 03, 05, and 06.',
    baitExplain: '07x in Jordan is strictly mobile — zero regional clue!',
    landlineHint: () => 'Starts 02, 03, 05, or 06 — a genuine Jordanian regional landline!',
  },
  {
    slug: 'ke',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitNumber: () => `07${pickRandom(['01', '12', '22', '91'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Kenyan mobile numbers start 07xx or 01xx; regional landlines use 020, 04x, 05x, and 06x.',
    baitExplain: '07xx and 01xx in Kenya are nationwide mobile — dominating Street View signs!',
    landlineHint: () => 'Starts 020, 04x, 05x, or 06x — a genuine Kenyan regional landline!',
  },
  {
    slug: 'bd',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      return d === '02'
        ? `02-${randSubscriber(4)}-${randSubscriber(4)}`
        : `${d}${randSubscriber(1)}-${randSubscriber(6)}`;
    },
    baitNumber: () => `01${pickRandom(['7', '8', '9', '6'])}${randSubscriber(2)}-${randSubscriber(6)}`,
    baitHint: 'Bangladeshi 11-digit mobile numbers start 01x (013–019); regional landlines run 02–09.',
    baitExplain: '01x in Bangladesh is strictly mobile — zero geographic clue!',
    landlineHint: () => 'Starts 02–09 — a genuine Bangladeshi regional landline!',
  },
  {
    slug: 'np',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      return d === '01'
        ? `01-${randSubscriber(7)}`
        : `${d}${randSubscriber(1)}-${randSubscriber(6)}`;
    },
    baitNumber: () => `98${pickRandom(['0', '4', '5', '6'])}${randSubscriber(2)}-${randSubscriber(5)}`,
    baitHint: 'Nepali 10-digit mobiles start 98x or 97x; regional landlines run 01 (Kathmandu) through 09 (Far West).',
    baitExplain: '98x and 97x in Nepal are nationwide mobile numbers!',
    landlineHint: () => 'Starts 01–09 (East to West) — a genuine Nepali regional landline!',
  },
  {
    slug: 'ge',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      return d.length >= 3
        ? `0${d} ${randSubscriber(2)} ${randSubscriber(2)} ${randSubscriber(2)}`
        : `0${d} 2${randSubscriber(2)} ${randSubscriber(2)} ${randSubscriber(2)}`;
    },
    baitNumber: () => `5${pickRandom(['55', '77', '95', '99'])} ${randSubscriber(2)} ${randSubscriber(2)} ${randSubscriber(2)}`,
    baitHint: 'Georgian mobile numbers start with 5xx; regional landlines use 03x (East) and 04x (West).',
    baitExplain: '5xx in Georgia is nationwide mobile — zero regional clue!',
    landlineHint: () => 'Starts 03x (East) or 04x (West) — a genuine Georgian regional landline!',
  },
  {
    slug: 'ng',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitNumber: () => `0${pickRandom(['803', '806', '813', '703', '903'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'Nigerian 11-digit GSM mobiles start 080/081/070/090/091; regional landlines use 01–09.',
    baitExplain: '080x/081x/070x/090x/091x in Nigeria are nationwide mobile — dominating shopfronts!',
    landlineHint: () => 'Classic Nigerian regional landline prefix (01–09, not 080/081/070/090/091 mobile).',
  },
  {
    slug: 'gh',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitNumber: () => `0${pickRandom(['24', '20', '54', '55', '59'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'Ghanaian mobile numbers start 02x or 05x; regional landlines use 030–039.',
    baitExplain: '02x and 05x in Ghana are nationwide mobile — dominating Street View signs!',
    landlineHint: () => 'Starts 030–039 — a genuine Ghanaian regional landline!',
  },
  {
    slug: 'ug',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      return d.length >= 4
        ? `${d} ${randSubscriber(2)} ${randSubscriber(3)}`
        : `${d} ${randSubscriber(3)} ${randSubscriber(3)}`;
    },
    baitNumber: () => `07${pickRandom(['0', '5', '7', '8'])}${randSubscriber(1)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Ugandan mobile numbers start 07x; regional landlines use 041–048x.',
    baitExplain: '07x in Uganda is nationwide mobile — zero regional clue!',
    landlineHint: () => 'Starts 041–048x — a genuine Ugandan regional landline!',
  },
  {
    slug: 'kg',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      return d.length >= 4
        ? `${d} ${randSubscriber(2)}-${randSubscriber(2)}-${randSubscriber(2)}`
        : `${d}2 ${randSubscriber(2)}-${randSubscriber(2)}-${randSubscriber(2)}`;
    },
    baitNumber: () => `0${pickRandom(['555', '700', '772', '501'])} ${randSubscriber(2)}-${randSubscriber(2)}-${randSubscriber(2)}`,
    baitHint: 'Kyrgyz mobile numbers start 05xx or 07xx; regional landlines use 03xx.',
    baitExplain: '05xx and 07xx in Kyrgyzstan are nationwide mobile!',
    landlineHint: () => 'Starts 03xx — a genuine Kyrgyz regional landline!',
  },
  {
    slug: 'la',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitNumber: () => `${pickRandom(['020', '030'])} ${randSubscriber(4)} ${randSubscriber(4)}`,
    baitHint: 'Laotian 020 (mobile) and 030 (wireless desktop) are nationwide — NOT Vientiane or South!',
    baitExplain: '020 and 030 in Laos are nationwide mobile/wireless prefixes — zero regional clue!',
    landlineHint: () => 'Provincial landline prefix (021, 023, 031–088 — not 020 or 030)!',
  },
  {
    slug: 'lb',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitNumber: () => `${pickRandom(['03', '70', '71', '76', '81'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Lebanese mobiles start 03, 70, 71, 76, 78, 79, or 81; landlines are 01 and 04–09.',
    baitExplain: '03/70/71/76/81 in Lebanon are nationwide mobile — dominating shopfronts!',
    landlineHint: () => 'Starts 01 or 04–09 — a genuine Lebanese regional landline!',
  },
  {
    slug: 'bt',
    formatLandline: (feat) => `${firstCodeDigits(feat)}-${randSubscriber(3)}-${randSubscriber(3)}`,
    baitNumber: () => `${pickRandom(['17', '77'])}${randSubscriber(2)}-${randSubscriber(4)}`,
    baitHint: 'Bhutanese 8-digit mobile numbers start 17 or 77; regional landlines use 02–08.',
    baitExplain: '17xx and 77xx in Bhutan are nationwide mobile — zero regional clue!',
    landlineHint: () => 'Starts 02–08 — a genuine Bhutanese regional landline!',
  },
  {
    slug: 'mn',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat);
      return d === '11'
        ? `11-${randSubscriber(6)}`
        : `${pickRandom(['01', '70'])}${d.slice(2)}-${randSubscriber(4)}`;
    },
    baitNumber: () => `${pickRandom(['99', '95', '88', '89', '80'])}${randSubscriber(2)}-${randSubscriber(4)}`,
    baitHint: 'Mongolian 8-digit mobiles start 99, 95, 94, 88, 89, or 80; landlines use 11 or 01xx/70xx.',
    baitExplain: '99xx/95xx/88xx/89xx/80xx in Mongolia are nationwide mobile — dominating signs!',
    landlineHint: () => '11 (Ulaanbaatar) or 01xx/70xx aimag prefix — a genuine Mongolian landline!',
  },
  {
    slug: 'mg',
    formatLandline: (feat) => {
      const d = firstCodeDigits(feat).replace(/\s+/g, '');
      return `020 ${d.slice(2)}${randSubscriber(1)} ${randSubscriber(3)} ${randSubscriber(2)}`;
    },
    baitNumber: () => `03${pickRandom(['2', '3', '4', '8'])} ${randSubscriber(2)} ${randSubscriber(3)} ${randSubscriber(2)}`,
    baitHint: 'Malagasy mobiles start 032, 033, 034, or 038; regional landlines start 020.',
    baitExplain: '032/033/034/038 in Madagascar are nationwide mobile!',
    landlineHint: () => 'Starts 020 — a genuine Malagasy provincial landline!',
  },
  {
    slug: 'pa',
    formatLandline: (feat) => `${firstCodeDigits(feat)}${randSubscriber(2)}-${randSubscriber(4)}`,
    baitNumber: () => `6${randSubscriber(3)}-${randSubscriber(4)}`,
    baitHint: 'Panamanian 8-digit numbers starting with 6 are mobile; 7-digit landlines start 2, 3, 4, 7, or 9.',
    baitExplain: '6xxx-xxxx in Panama is nationwide mobile — dominating signs!',
    landlineHint: () => '7-digit landline starting 2, 3, 4, 7, or 9 — a genuine Panamanian regional prefix!',
  },
  {
    slug: 'cy',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitNumber: () => `9${pickRandom(['5', '6', '7', '9'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Cypriot mobiles start with 9x; district landlines use 22–26.',
    baitExplain: '9x in Cyprus is nationwide mobile — zero regional clue!',
    landlineHint: () => 'Starts 22–26 — a genuine Cypriot district landline!',
  },
  {
    slug: 'lt',
    formatLandline: (feat) => `0 ${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitNumber: () => `0 6${randSubscriber(2)} ${randSubscriber(5)}`,
    baitHint: 'Lithuanian 6xx numbers are mobile; regional landlines use 5 (Vilnius), 3x, or 4x.',
    baitExplain: '6xx in Lithuania is nationwide mobile — zero regional clue!',
    landlineHint: () => 'Starts 5, 3x, or 4x — a genuine Lithuanian regional landline!',
  },
  {
    slug: 'si',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(2)} ${randSubscriber(2)}`,
    baitNumber: () => `${pickRandom(['031', '040', '041', '051', '070'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Slovenian 030/031/040/041/051/06x/070 numbers are mobile; landlines use 01–05 and 07.',
    baitExplain: '031/040/041/051/070 in Slovenia are nationwide mobile!',
    landlineHint: () => '2-digit regional landline prefix (01–05 or 07)!',
  },
  {
    slug: 'ae',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitNumber: () => `05${pickRandom(['0', '2', '4', '5', '6'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'UAE mobiles start with 05x; emirate landlines use 02, 03, 04, 06, 07, and 09.',
    baitExplain: '05x in the UAE is nationwide mobile — zero emirate clue!',
    landlineHint: () => 'Starts 02/03/04/06/07/09 — a genuine UAE emirate landline!',
  },
  {
    slug: 'al',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitNumber: () => `06${pickRandom(['7', '8', '9'])} ${randSubscriber(3)} ${randSubscriber(4)}`,
    baitHint: 'Albanian 067/068/069 numbers are mobile; landlines use 04, 02x, 03x, 05x, and 08x.',
    baitExplain: '06x in Albania is nationwide mobile — dominating Street View signs!',
    landlineHint: () => 'Starts 04, 02x, 03x, 05x, or 08x — a genuine Albanian regional landline!',
  },
  {
    slug: 'bo',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)}-${randSubscriber(4)}`,
    baitNumber: () => `${pickRandom(['6', '7'])}${randSubscriber(3)}-${randSubscriber(4)}`,
    baitHint: 'Bolivian 8-digit mobiles start 6 or 7; 7-digit landlines start 2 (West), 3 (East), or 4 (Center).',
    baitExplain: '6x and 7x in Bolivia are nationwide mobile!',
    landlineHint: () => '7-digit landline starting 2, 3, or 4 — a genuine Bolivian regional prefix!',
  },
  {
    slug: 'ba',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)}-${randSubscriber(3)}`,
    baitNumber: () => `06${pickRandom(['1', '2', '3', '5', '6'])} ${randSubscriber(3)}-${randSubscriber(3)}`,
    baitHint: 'Bosnian 06x numbers are mobile; landlines use 03x (Federation), 049 (Brčko), or 05x (RS).',
    baitExplain: '06x in Bosnia & Herzegovina is nationwide mobile!',
    landlineHint: () => 'Starts 03x, 049, or 05x — a genuine Bosnian regional landline!',
  },
  {
    slug: 'kh',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitNumber: () => `0${pickRandom(['12', '15', '77', '89', '92'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Cambodian mobiles start 01x, 070/077, 08x, or 09x; provincial landlines are 02x–07x.',
    baitExplain: '01x/077/08x/09x in Cambodia are nationwide mobile — dominating shopfronts!',
    landlineHint: () => 'Genuine Cambodian provincial landline prefix!',
  },
  {
    slug: 'xk',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitNumber: () => `04${pickRandom(['4', '5', '9'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Kosovo mobiles start 044/045/049; regional landlines use 028, 029, 038, and 039.',
    baitExplain: '04x in Kosovo is nationwide mobile — dominating Street View signs!',
    landlineHint: () => 'Starts 028, 029, 038, or 039 — a genuine Kosovo regional landline!',
  },
  {
    slug: 'me',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitNumber: () => `06${pickRandom(['7', '8', '9'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'Montenegrin mobiles start 067/068/069; landlines use 020, 03x, 04x, and 05x.',
    baitExplain: '06x in Montenegro is nationwide mobile — dominating street signs!',
    landlineHint: () => 'Starts 020, 03x, 04x, or 05x — a genuine Montenegrin regional landline!',
  },
  {
    slug: 'mk',
    formatLandline: (feat) => `${firstCodeDigits(feat)} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitNumber: () => `07${pickRandom(['0', '1', '2', '5', '8'])} ${randSubscriber(3)} ${randSubscriber(3)}`,
    baitHint: 'North Macedonian mobiles start 07x; landlines use 02 (Skopje), 03x (East), and 04x (West/South).',
    baitExplain: '07x in North Macedonia is nationwide mobile!',
    landlineHint: () => 'Starts 02, 03x, or 04x — a genuine North Macedonian regional landline!',
  },
];

export const HARD_NON_PATTERN_SLUGS = new Set(['us']);

export const US_SINGLE_STATE_CODES = new Set([
  '207', '401', '603', '802', '302', '202', '304',
  '605', '701', '208', '307', '406', '808', '907',
]);
export const US_TERRITORY_CODES = new Set(['340', '670', '671', '684', '787']);
export const US_ICONIC_METRO_CODES = new Set([
  '212', '213', '312', '305', '404', '214', '713', '415', '617',
  '206', '303', '602', '702', '215', '313', '612', '503', '504',
  '512', '619', '407', '704', '615', '314', '412', '216',
]);
export const US_GIANT_RURAL_CODES = new Set([
  '907', '406', '775', '307', '575', '928', '541', '435',
  '208', '605', '701', '970', '760', '218', '308',
]);
export const US_OG_X0X_CODES = new Set([
  '201', '203', '205', '206', '301', '303', '305', '402', '404', '405',
  '408', '501', '502', '503', '504', '505', '601', '602', '702', '801',
]);
export const POPULAR_T2_SLUGS = new Set([
  'us', 'gb', 'de', 'pl', 'nl', 'se', 'at', 'fi',
  'ch', 'cl', 'th', 'ru-3digit', 'ro', 'hu', 'cz', 'my',
]);

export const EXTRA_MACRO_ZONE_DECOYS = {
  'ru-3digit': ['9xx', '5xx'],
  'tr-3digit': ['5xx', '1xx'],
  'ar-3digit': ['4xx', '9xx'],
  'lt': ['6xx'],
  'rs': ['6x'],
};

export const S_TIER_WARMUP_SLUGS = new Set([
  'br',
  'jp',
  'za',
  'au',
  'nz',
  'fr',
  'gb',
  'de',
  'it-3digit',
  'es-3digit',
  'ru-3digit',
  'tr-3digit',
  'ar-3digit',
  'mx-3digit',
  'us',
  'ca',
  'kr',
  'cn',
]);

export const ICONIC_EASY_SLUGS = new Set([
  'br',
  'jp',
  'cn',
  'it-3digit',
  'fr',
  'de',
  'es-3digit',
  'pt',
  'cy',
  'kr',
  'tw',
  'au',
  'nz',
  'za',
  'ar-3digit',
  'tr-3digit',
  'mx-3digit',
  'ua',
  'gr-3digit',
  'gb',
  'ca',
  'lk',
]);
