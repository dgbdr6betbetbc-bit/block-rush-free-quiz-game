-- Server-authoritative quiz sessions and idempotent answer records.
-- Apply only to the separate Block Rush accounts database after review.
ALTER TABLE coin_events ADD COLUMN answer_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_coin_events_answer_id
  ON coin_events(answer_id)
  WHERE answer_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS game_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  questions_json TEXT NOT NULL,
  total_questions INTEGER NOT NULL CHECK (total_questions BETWEEN 1 AND 20),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_game_sessions_user_created
  ON game_sessions(user_id, created_at);

CREATE TABLE IF NOT EXISTS game_answers (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_index INTEGER NOT NULL CHECK (question_index >= 0),
  choice_index INTEGER NOT NULL CHECK (choice_index BETWEEN 0 AND 3),
  is_correct INTEGER NOT NULL CHECK (is_correct IN (0,1)),
  coins_awarded INTEGER NOT NULL DEFAULT 0 CHECK (coins_awarded IN (0,25)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(game_id, question_index)
);

CREATE INDEX IF NOT EXISTS idx_game_answers_user_created
  ON game_answers(user_id, created_at);
