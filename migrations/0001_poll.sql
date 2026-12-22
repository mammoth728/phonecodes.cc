CREATE TABLE IF NOT EXISTS findability_votes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  voter_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  slug_a TEXT NOT NULL,
  slug_b TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('a_easier', 'b_easier', 'tie')),
  source TEXT NOT NULL DEFAULT 'modal',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(voter_hash, slug_a, slug_b)
);

CREATE INDEX IF NOT EXISTS idx_votes_created ON findability_votes(created_at);
CREATE INDEX IF NOT EXISTS idx_votes_ip_created ON findability_votes(ip_hash, created_at);
