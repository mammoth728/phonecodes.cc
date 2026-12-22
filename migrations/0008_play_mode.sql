ALTER TABLE play_events ADD COLUMN mode TEXT NOT NULL DEFAULT 'areacodes';
CREATE INDEX IF NOT EXISTS idx_play_mode ON play_events (mode, created_at DESC);
