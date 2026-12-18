-- Separate account database only. Adds private server-scored pass-and-play history.
CREATE TABLE IF NOT EXISTS local_game_players (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  player_index INTEGER NOT NULL CHECK (player_index BETWEEN 0 AND 3),
  display_name TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0 CHECK (score >= 0),
  UNIQUE(game_id, player_index)
);
CREATE TABLE IF NOT EXISTS local_game_answers (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  player_index INTEGER NOT NULL CHECK (player_index BETWEEN 0 AND 3),
  question_index INTEGER NOT NULL CHECK (question_index >= 0),
  choice_index INTEGER NOT NULL CHECK (choice_index BETWEEN 0 AND 3),
  is_correct INTEGER NOT NULL CHECK (is_correct IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(game_id, player_index, question_index)
);
CREATE INDEX IF NOT EXISTS idx_local_answers_game
  ON local_game_answers(game_id, question_index, player_index);
