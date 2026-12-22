CREATE TABLE IF NOT EXISTS community_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('ev', 'boundary', 'mobile_trap', 'bug', 'idea')),
  country_slug TEXT,
  area_code TEXT,
  handle TEXT,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_feedback_ip_time ON community_feedback (ip_hash, created_at);
CREATE INDEX IF NOT EXISTS idx_feedback_created ON community_feedback (created_at DESC);
