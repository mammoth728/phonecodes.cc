interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

interface CountryEntry {
  slug: string;
  country: string;
  shortName?: string;
  flag?: string;
  callingCode?: string;
  file?: string;
  featureCount?: number;
  availablePrefixLens?: Array<number | string>;
  defaultPrefixLen?: number | string;
  noZoneView?: boolean;
  noNumericPattern?: boolean;
  evTier?: number;
  defaultRank?: number;
  evKnapsack?: number;
  evValue?: number;
  learnScore?: number | null;
  findability?: number;
  continent?: string;
  bbox?: number[];
  center?: [number, number];
  geometry?: unknown;
}

interface QuizFeature {
  key: string;
  code: string;
  codeDigits?: string;
  placeName?: string;
  flag?: string;
  customGroup?: string;
  label: [number, number];
  labelRadius?: number;
  areaKm2?: number;
  inset?: boolean;
  bbox?: number[];
  geometry?: unknown;
}

interface PrefixGroup {
  prefix: string;
  label: string;
  color?: string;
  features: QuizFeature[];
  featureKeys?: Set<string>;
}

interface QuizData {
  slug: string;
  country: string;
  shortName?: string;
  availablePrefixLens?: Array<number | string>;
  defaultPrefixLen?: number | string;
  noZoneView?: boolean;
  noNumericPattern?: boolean;
  groupNames?: Record<string, string>;
  features: QuizFeature[];
}

interface DeckProgress {
  clears?: number;
  bestAcc?: number;
  bestTimeMs?: number;
  stars?: number;
  box?: number;
  dueAt?: number;
  lastPlayedAt?: number;
  snoozedUntil?: number;
  muted?: boolean;
  mutedAt?: number;
}

interface DeckEntry {
  id: string;
  slug: string;
  episode: number;
  levelNum: number;
  title: string;
  subtitle?: string;
  flag?: string;
  kind?: string;
  evTierBadge?: string;
  deckEvScore?: number;
  cardCount?: number;
  regionLabel?: string;
  selector?: {
    type?: string;
    slug?: string;
    prefixLen?: number | string;
    level?: string;
    prefixes?: string[];
  };
}

interface SpeedrunSplit {
  deckId: string;
  levelNum: number;
  title: string;
  flag: string;
  ms: number;
  acc: number;
}

interface SpeedrunState {
  active: boolean;
  episodeId: number | string;
  queue: DeckEntry[];
  index: number;
  hearts: number;
  maxHearts: number;
  clearedCount: number;
  totalCorrect: number;
  totalAttempts: number;
  startedAt: number;
  finishedMs: number | null;
  splits: SpeedrunSplit[];
  ended: boolean;
  won: boolean;
}

interface UserProgress {
  xp: number;
  countries: Record<string, unknown>;
  decks: Record<string, DeckProgress>;
  speedruns: Record<string, unknown>;
}

interface RouteState {
  tab: string;
  slug: string | null;
  deckId?: string | null;
  path: string[];
  prefix?: string;
  fromLegacyQuery?: boolean;
}

interface MillionaireChoice {
  id: string;
  letter: string;
  label: string;
  isCorrect: boolean;
  anchor?: [number, number] | null;
}

interface MillionaireQuestion {
  questionKey?: string;
  entityKey?: string;
  kind?: string;
  slug?: string | null;
  prompt?: string;
  hintText?: string;
  revealText?: string;
  choices: MillionaireChoice[];
}

interface HighscoreEntry {
  id: string;
  name: string;
  cows: number;
  rungReached: number;
  timeMs: number;
  status: string;
  lifelinesUsed?: number;
  isCpu: boolean;
  date: string;
}

interface AudiencePollResult {
  A: number;
  B: number;
  C: number;
  D: number;
  [key: string]: number;
}

interface PhoneFriendResult {
  persona: string;
  recommendedId: string | null;
  certainty: number;
  text: string;
}

interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<{ meta?: { last_row_id?: number } }>;
}

interface D1Database {
  prepare(sql: string): D1Statement;
}

interface PagesEnv {
  DB: D1Database;
}
