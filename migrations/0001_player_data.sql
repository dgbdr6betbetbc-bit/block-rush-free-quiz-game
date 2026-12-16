-- ============================================================
-- Block Rush — player data schema
--
-- ADDITIVE ONLY. Every statement here creates something new.
-- Nothing is dropped, deleted, renamed, altered or reset, and no
-- existing row anywhere is touched.
--
-- The live database already holds the knowledge library tables
-- (knowledge, questions, education_levels, subjects, settings,
-- quiz_requests, the FTS indexes ...). This file does not reference
-- any of them and cannot affect them.
--
-- Every statement is safe to run more than once:
--   CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS.
--
-- Creates, in order:
--   1. players            accounts, coins, streak, best score
--   2. player_stats       lifetime counters
--   3. progress_imports   one-time browser -> account upload guard
--   4. recovery_attempts  recovery-code throttle
--   5. quiz_sessions      server-scored quiz + answer key
--   6. quiz_answers       one row per answered question
--   7. match_results      multiplayer results
--
-- TEST IT LOCALLY FIRST, never against the live database:
--   npx wrangler d1 migrations apply block-rush-knowledge --local
-- ============================================================


-- ------------------------------------------------------------
-- 1. players — one row per account.
--
-- token_hash and recovery_hash store SHA-256 hex digests. The real
-- token and the real recovery code are never stored, so a copy of
-- this database cannot be used to sign in as anyone.
--
-- recovery_hash holds the digest of the NORMALISED 12-character
-- code: upper case, dashes and spaces removed. worker.js does
--   sha256Hex(normalizeRecovery(code))
-- so ABCD-EFGH-JKLM, abcd efgh jklm and ABCDEFGHJKLM all hash to
-- the same value. The column is plain TEXT because the digest is
-- always 64 hex characters regardless of the code's length.
--
-- coins defaults to 1250 to match startingDemoCoins in script.js,
-- so a brand-new account starts with the same balance a brand-new
-- browser does.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS players (
  player_id      TEXT    PRIMARY KEY,
  display_name   TEXT    NOT NULL,
  token_hash     TEXT    NOT NULL,
  recovery_hash  TEXT    NOT NULL,
  coins          INTEGER NOT NULL DEFAULT 1250,
  best_score     INTEGER NOT NULL DEFAULT 0,
  daily_answers  INTEGER NOT NULL DEFAULT 0,
  streak_days    INTEGER NOT NULL DEFAULT 0,
  last_played_on TEXT,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  CHECK (length(display_name) BETWEEN 2 AND 18),
  CHECK (coins >= 0),
  CHECK (best_score BETWEEN 0 AND 100),
  CHECK (daily_answers BETWEEN 0 AND 10),
  CHECK (streak_days >= 0)
);

-- Sign-in lookup: authenticate() and the Durable Object's verifyToken()
-- both query players WHERE token_hash = ?.
CREATE UNIQUE INDEX IF NOT EXISTS idx_players_token_hash
  ON players (token_hash);

-- Recovery lookup: recoverPlayer() queries players WHERE recovery_hash = ?.
CREATE UNIQUE INDEX IF NOT EXISTS idx_players_recovery_hash
  ON players (recovery_hash);


-- ------------------------------------------------------------
-- 2. player_stats — one row per player, created at registration.
--
-- registerPlayer() inserts the row with only player_id, so every
-- counter must have a DEFAULT.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS player_stats (
  player_id          TEXT    PRIMARY KEY,
  games_played       INTEGER NOT NULL DEFAULT 0,
  questions_answered INTEGER NOT NULL DEFAULT 0,
  questions_correct  INTEGER NOT NULL DEFAULT 0,
  multiplayer_wins   INTEGER NOT NULL DEFAULT 0,
  multiplayer_losses INTEGER NOT NULL DEFAULT 0,
  multiplayer_ties   INTEGER NOT NULL DEFAULT 0,
  updated_at         TEXT    NOT NULL DEFAULT (datetime('now')),
  CHECK (games_played >= 0),
  CHECK (questions_answered >= 0),
  CHECK (questions_correct >= 0),
  CHECK (multiplayer_wins >= 0),
  CHECK (multiplayer_losses >= 0),
  CHECK (multiplayer_ties >= 0),
  FOREIGN KEY (player_id) REFERENCES players (player_id) ON DELETE CASCADE
);


-- ------------------------------------------------------------
-- 3. progress_imports — the duplicate guard for the one-time upload
-- of progress that was already sitting in the browser.
--
-- player_id is the PRIMARY KEY, so INSERT OR IGNORE reports
-- meta.changes = 0 on a second attempt and the import cannot run
-- twice or double-count coins.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS progress_imports (
  player_id   TEXT PRIMARY KEY,
  source      TEXT NOT NULL DEFAULT 'localStorage',
  imported_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (player_id) REFERENCES players (player_id) ON DELETE CASCADE
);


-- ------------------------------------------------------------
-- 4. recovery_attempts — a throttle so recovery codes cannot be
-- guessed.
--
-- Keyed by a hash of the caller's IP plus a 10-minute time bucket,
-- so the table holds no raw IP addresses. worker.js deletes the row
-- on a successful recovery.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS recovery_attempts (
  ip_hash      TEXT    NOT NULL,
  window_start INTEGER NOT NULL,
  attempts     INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (ip_hash, window_start),
  CHECK (attempts >= 0)
);

CREATE INDEX IF NOT EXISTS idx_recovery_attempts_window
  ON recovery_attempts (window_start);


-- ------------------------------------------------------------
-- 5. quiz_sessions — one row per server-scored quiz.
--
-- questions_json holds the full question set INCLUDING the correct
-- answers. It never leaves the server: createQuizSession() strips
-- "correct" before replying.
--
-- completed_at is NULL until the quiz is finished, and is the flag
-- completeQuizSession() claims with a single UPDATE so a session can
-- only be scored once.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quiz_sessions (
  session_id     TEXT    PRIMARY KEY,
  player_id      TEXT    NOT NULL,
  questions_json TEXT    NOT NULL,
  question_count INTEGER NOT NULL,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  completed_at   TEXT,
  CHECK (question_count BETWEEN 1 AND 100),
  FOREIGN KEY (player_id) REFERENCES players (player_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_quiz_sessions_player
  ON quiz_sessions (player_id);

-- Used by the per-player hourly session cap in createQuizSession().
CREATE INDEX IF NOT EXISTS idx_quiz_sessions_player_created
  ON quiz_sessions (player_id, created_at);


-- ------------------------------------------------------------
-- 6. quiz_answers — one row per answered question.
--
-- The composite PRIMARY KEY (session_id, question_index) is what
-- makes a repeated answer a no-op, so the 25-coin award in
-- submitQuizAnswer() can never be paid twice for one question.
--
-- correct is stored as 0 or 1 because worker.js compares it with
-- row.correct === 1.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quiz_answers (
  session_id     TEXT    NOT NULL,
  question_index INTEGER NOT NULL,
  choice         INTEGER NOT NULL CHECK (choice BETWEEN 0 AND 3),
  correct        INTEGER NOT NULL CHECK (correct IN (0, 1)),
  answered_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (session_id, question_index),
  CHECK (question_index >= 0),
  FOREIGN KEY (session_id) REFERENCES quiz_sessions (session_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_quiz_answers_session
  ON quiz_answers (session_id);


-- ------------------------------------------------------------
-- 7. match_results — one row per player per finished online match.
--
-- match_id is built by the Durable Object as
-- room code + player id + room creation time, and is the PRIMARY KEY,
-- so INSERT OR IGNORE makes recording a match idempotent even if the
-- alarm and the "next" message both reach the finish line.
--
-- Only players who proved ownership of their id with a token are
-- recorded, so a guest can never write a result onto an account.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS match_results (
  match_id       TEXT    PRIMARY KEY,
  room_code      TEXT    NOT NULL,
  player_id      TEXT    NOT NULL,
  score          INTEGER NOT NULL DEFAULT 0,
  opponent_score INTEGER NOT NULL DEFAULT 0,
  result         TEXT    NOT NULL CHECK (result IN ('win', 'loss', 'tie')),
  created_at     TEXT    NOT NULL DEFAULT (datetime('now')),
  CHECK (score >= 0),
  CHECK (opponent_score >= 0),
  CHECK (length(room_code) = 8),
  FOREIGN KEY (player_id) REFERENCES players (player_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_match_results_player
  ON match_results (player_id);

CREATE INDEX IF NOT EXISTS idx_match_results_room
  ON match_results (room_code);
