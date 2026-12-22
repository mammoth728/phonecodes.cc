CREATE TABLE IF NOT EXISTS play_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash TEXT NOT NULL,
  anon_id TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('start', 'end')),
  status TEXT,
  rung INTEGER NOT NULL DEFAULT 0,
  cows INTEGER NOT NULL DEFAULT 0,
  time_ms INTEGER NOT NULL DEFAULT 0,
  lifelines INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_play_created ON play_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_play_anon ON play_events (anon_id, created_at);
CREATE INDEX IF NOT EXISTS idx_play_ip_time ON play_events (ip_hash, created_at);
