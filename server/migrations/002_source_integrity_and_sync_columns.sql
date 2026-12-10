-- 002_source_integrity_and_sync_columns.sql
-- Fixes found in review before the first Steam sync is built.

-- 1. An achievement's source must match the kind of game it belongs to.
--    A foreign key can only point at columns covered by a UNIQUE constraint,
--    so (id, kind) is declared unique on games first (id alone already is).
ALTER TABLE games
  ADD CONSTRAINT games_id_kind_key UNIQUE (id, kind);

ALTER TABLE achievements
  ADD CONSTRAINT achievements_source_matches_game
  FOREIGN KEY (game_id, source) REFERENCES games (id, kind) ON DELETE CASCADE;

-- 2. Steam reports unlocktime 0 for some old achievements: unlocked, time unknown.
--    NULL now means "unlocked, but we do not know when". The row existing is what
--    marks the achievement as unlocked.
ALTER TABLE user_achievements
  ALTER COLUMN unlocked_at DROP NOT NULL;

-- 3. Two decimals rounded the rarest achievements (under 0.005%) to 0.00, so they
--    tied in "rarest first" sorts. Three decimals keeps them apart.
ALTER TABLE achievements
  ALTER COLUMN global_pct TYPE NUMERIC(6,3);

-- 4. When this user's owned-games list was last fetched from Steam. NULL = never.
--    user_games.last_synced_at cannot record this for a user with zero games
--    (for example a private profile).
ALTER TABLE users
  ADD COLUMN library_synced_at TIMESTAMPTZ;
