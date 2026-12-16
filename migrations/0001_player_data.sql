-- Additive schema for Block Rush player accounts and saved progress.
CREATE TABLE IF NOT EXISTS players (
  player_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  coins INTEGER NOT NULL DEFAULT 1250 CHECK (coins >= 0),
  best_score INTEGER NOT NULL DEFAULT 0 CHECK (best_score BETWEEN 0 AND 100),
  daily_answers INTEGER NOT NULL DEFAULT 0 CHECK (daily_answers BETWEEN 0 AND 10),
  token_hash TEXT UNIQUE NOT NULL,
  recovery_hash TEXT UNIQUE NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_players_token_hash ON players(token_hash);
CREATE INDEX IF NOT EXISTS idx_players_recovery_hash ON players(recovery_hash);
