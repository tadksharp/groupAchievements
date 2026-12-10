-- 001_initial_schema.sql
-- Full schema for the Achievement Challenge Platform: the 12 tables from
-- PROPOSAL.md plus `sessions` (serverless functions cannot keep sessions in memory).

CREATE TABLE users (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- 64-bit SteamID kept as text: it does not fit in a JavaScript number.
  steam_id     TEXT UNIQUE CHECK (steam_id ~ '^[0-9]{17}$'),
  display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 64),
  avatar_url   TEXT,
  is_demo      BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Every real account has a SteamID; only the demo account may lack one.
  CHECK (is_demo OR steam_id IS NOT NULL)
);
-- At most one demo user can ever exist.
CREATE UNIQUE INDEX users_single_demo ON users (is_demo) WHERE is_demo;

CREATE TABLE sessions (
  -- HMAC-SHA256 of the random id in the cookie, so a leaked table cannot be replayed.
  id_hash    TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX sessions_user_id ON sessions (user_id);

CREATE TABLE games (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind           TEXT NOT NULL CHECK (kind IN ('steam', 'mod')),
  steam_appid    INTEGER UNIQUE,
  -- A mod's game row points at the Steam game it modifies.
  parent_game_id INTEGER REFERENCES games(id) ON DELETE CASCADE,
  name           TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  icon_url       TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (kind = 'steam' AND steam_appid IS NOT NULL AND parent_game_id IS NULL) OR
    (kind = 'mod'   AND steam_appid IS NULL     AND parent_game_id IS NOT NULL)
  )
);
CREATE INDEX games_parent_game_id ON games (parent_game_id);

CREATE TABLE mods (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  author_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The mod's own row in `games` (kind = 'mod'); its achievements hang off that row.
  game_id     INTEGER NOT NULL UNIQUE REFERENCES games(id) ON DELETE CASCADE,
  description TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX mods_author_id ON mods (author_id);

CREATE TABLE api_keys (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mod_id       INTEGER NOT NULL REFERENCES mods(id) ON DELETE CASCADE,
  -- SHA-256 of the key. The plaintext is shown once and never stored.
  key_hash     TEXT NOT NULL UNIQUE,
  -- First characters of the key, so the owner can tell keys apart in the dashboard.
  key_prefix   TEXT NOT NULL,
  label        TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ
);
CREATE INDEX api_keys_mod_id ON api_keys (mod_id);

CREATE TABLE link_tokens (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mod_id     INTEGER NOT NULL REFERENCES mods(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ
);
CREATE INDEX link_tokens_user_mod ON link_tokens (user_id, mod_id);

CREATE TABLE achievements (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  game_id     INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  source      TEXT NOT NULL CHECK (source IN ('steam', 'mod')),
  api_name    TEXT NOT NULL CHECK (length(api_name) BETWEEN 1 AND 128),
  name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  description TEXT NOT NULL DEFAULT '',
  icon_url    TEXT,
  hidden      BOOLEAN NOT NULL DEFAULT false,
  -- Percent of all players who have it (from Steam). NULL when unknown.
  global_pct  NUMERIC(5,2) CHECK (global_pct BETWEEN 0 AND 100),
  UNIQUE (game_id, api_name)
);

CREATE TABLE user_games (
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id          INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  playtime_minutes INTEGER NOT NULL DEFAULT 0 CHECK (playtime_minutes >= 0),
  last_synced_at   TIMESTAMPTZ,
  PRIMARY KEY (user_id, game_id)
);
CREATE INDEX user_games_game_id ON user_games (game_id);

CREATE TABLE user_achievements (
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_id INTEGER NOT NULL REFERENCES achievements(id) ON DELETE CASCADE,
  unlocked_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- One row per user and achievement: unlocking twice changes nothing.
  PRIMARY KEY (user_id, achievement_id)
);
CREATE INDEX user_achievements_achievement_id ON user_achievements (achievement_id);

CREATE TABLE challenges (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  quote      TEXT NOT NULL DEFAULT '' CHECK (length(quote) <= 280),
  difficulty SMALLINT NOT NULL DEFAULT 3 CHECK (difficulty BETWEEN 1 AND 5),
  is_public  BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX challenges_creator_id ON challenges (creator_id);

CREATE TABLE challenge_items (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  challenge_id   INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  -- RESTRICT: an achievement used by a challenge cannot be deleted out from under it.
  achievement_id INTEGER NOT NULL REFERENCES achievements(id) ON DELETE RESTRICT,
  position       INTEGER NOT NULL CHECK (position >= 0),
  note           TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  UNIQUE (challenge_id, achievement_id),
  -- Deferred so a reorder can swap positions inside one transaction.
  UNIQUE (challenge_id, position) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX challenge_items_achievement_id ON challenge_items (achievement_id);

CREATE TABLE challenge_tags (
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  tag          TEXT NOT NULL CHECK (tag = lower(tag) AND length(tag) BETWEEN 1 AND 30),
  PRIMARY KEY (challenge_id, tag)
);
CREATE INDEX challenge_tags_tag ON challenge_tags (tag);

CREATE TABLE challenge_participants (
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  PRIMARY KEY (challenge_id, user_id)
);
CREATE INDEX challenge_participants_user_id ON challenge_participants (user_id);
