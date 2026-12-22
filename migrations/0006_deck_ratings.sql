CREATE TABLE IF NOT EXISTS deck_ratings (
  voter_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  deck_id TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (voter_hash, deck_id)
);
CREATE INDEX IF NOT EXISTS idx_deck_ratings_deck ON deck_ratings (deck_id);
CREATE INDEX IF NOT EXISTS idx_deck_ratings_ip_time ON deck_ratings (ip_hash, created_at);
