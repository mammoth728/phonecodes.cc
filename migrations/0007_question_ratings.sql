CREATE TABLE IF NOT EXISTS question_ratings (
  voter_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('geography', 'areacodes')),
  question_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  slug TEXT,
  rung INTEGER NOT NULL CHECK (rung BETWEEN 1 AND 15),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 3),
  prompt_preview TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (voter_hash, mode, question_key)
);
CREATE INDEX IF NOT EXISTS idx_question_ratings_mode_kind ON question_ratings (mode, kind);
CREATE INDEX IF NOT EXISTS idx_question_ratings_mode_rating ON question_ratings (mode, rating);
CREATE INDEX IF NOT EXISTS idx_question_ratings_ip_time ON question_ratings (ip_hash, created_at);
