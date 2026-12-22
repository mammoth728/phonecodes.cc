CREATE TABLE IF NOT EXISTS deck_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash TEXT NOT NULL,
  anon_id TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('start', 'complete')),
  deck_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  direction TEXT NOT NULL DEFAULT 'code-to-map',
  cards INTEGER NOT NULL DEFAULT 0,
  acc INTEGER NOT NULL DEFAULT 0,
  time_ms INTEGER NOT NULL DEFAULT 0,
  stars INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_deck_created ON deck_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_deck_id ON deck_events (deck_id, event);
CREATE INDEX IF NOT EXISTS idx_deck_ip_time ON deck_events (ip_hash, created_at);
