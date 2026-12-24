-- 잇셈 ranking database (Cloudflare D1 / SQLite).
-- Run once after creating the database:  npx wrangler d1 execute itsem --remote --file=schema.sql

-- One row per device that has sent a score. No personal data: a random id, a hash of its secret key, and the name the player typed.
CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  created INTEGER NOT NULL,
  seen INTEGER NOT NULL
);

-- A player's best result on each board: 'daily:YYYY-MM-DD', 'endless', 'stage'.
-- On the stage board `score` is the number of stars and `extra` the furthest stage.
CREATE TABLE IF NOT EXISTS scores (
  board TEXT NOT NULL,
  player TEXT NOT NULL,
  score INTEGER NOT NULL,
  extra INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL,
  PRIMARY KEY (board, player)
);
CREATE INDEX IF NOT EXISTS scores_rank ON scores (board, score DESC, at ASC);

-- Best stars for every stage a player has cleared.
CREATE TABLE IF NOT EXISTS stage_clears (
  player TEXT NOT NULL,
  stage INTEGER NOT NULL,
  stars INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (player, stage)
);
