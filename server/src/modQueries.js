// The SQL statements for /api/mods and the row-to-JSON mapping (toMod, toAchievement), kept out of the route file.
// A mod is a `mods` row plus its own `games` row (kind 'mod', parent_game_id = the Steam game); its achievements hang off that games row.
import { query } from './db.js';

// One mod with its author, its own games row (the name lives there) and its parent Steam game. $1 = mod id, $2 = viewer.
export const MOD_SQL = `
SELECT m.id, m.game_id, m.author_id, m.description, m.created_at,
       g.name, u.display_name AS author_name,
       p.steam_appid AS parent_appid, p.name AS parent_name, p.icon_url AS parent_icon_url,
       -- the viewer owns the parent Steam game (a stranger to the mod's author usually does not)
       EXISTS (SELECT 1 FROM user_games ug WHERE ug.user_id = $2 AND ug.game_id = p.id) AS parent_in_library
  FROM mods m
  JOIN games g ON g.id = m.game_id
  JOIN games p ON p.id = g.parent_game_id
  JOIN users u ON u.id = m.author_id
 WHERE m.id = $1`;

// A mod's achievements, or just one when $4 is an id. $1 = the mod's games row id, $2 = viewer, $3 = viewer is the author.
// Every statement that touches a mod's achievement repeats game_id and source = 'mod', so an id of another game's achievement never matches.
export const ACHIEVEMENTS_SQL = `
SELECT a.id, a.api_name, a.name, a.hidden,
       -- a hidden description stays secret from everyone but the author and players who unlocked it
       CASE WHEN a.hidden AND NOT $3::bool AND ua.user_id IS NULL THEN '' ELSE a.description END AS description,
       (ua.user_id IS NOT NULL) AS unlocked, ua.unlocked_at
  FROM achievements a
  -- the viewer's id is in the ON clause so achievements they have not unlocked keep their row
  LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = $2
 WHERE a.game_id = $1 AND a.source = 'mod' AND ($4::int IS NULL OR a.id = $4)
 ORDER BY a.id`;

// The caller's mods first, then everyone's by name. Correlated subquery for the count so no join multiplies rows.
export const LIST_SQL = `
SELECT m.id, g.name, m.description, m.created_at, u.display_name AS author_name,
       (m.author_id = $1) AS is_owner,
       -- the caller has an active (not revoked) link token for this mod
       EXISTS (SELECT 1 FROM link_tokens lt WHERE lt.mod_id = m.id AND lt.user_id = $1 AND lt.revoked_at IS NULL) AS linked,
       p.steam_appid AS parent_appid, p.name AS parent_name,
       (SELECT count(*)::int FROM achievements a WHERE a.game_id = m.game_id AND a.source = 'mod') AS achievement_count
  FROM mods m
  JOIN games g ON g.id = m.game_id
  JOIN games p ON p.id = g.parent_game_id
  JOIN users u ON u.id = m.author_id
 ORDER BY (m.author_id = $1) DESC, lower(g.name), m.id
 LIMIT 100`;

// The Steam game with this app id, only if it is in the caller's library. $1 = user, $2 = app id.
export const PARENT_SQL = `
SELECT g.id
  FROM games g
  JOIN user_games ug ON ug.game_id = g.id AND ug.user_id = $1
 WHERE g.kind = 'steam' AND g.steam_appid = $2`;

// A row lock on a mod: whoever holds it makes other creators for the same mod wait until commit.
// The second form repeats the ownership rule; no row back means the mod is gone (or not the caller's).
export const LOCK_MOD_SQL = 'SELECT 1 FROM mods WHERE id = $1 FOR UPDATE';
export const LOCK_OWN_MOD_SQL = 'SELECT 1 FROM mods WHERE id = $1 AND author_id = $2 FOR UPDATE';

export const COUNT_MODS_SQL = 'SELECT count(*)::int AS n FROM mods WHERE author_id = $1';
export const INSERT_GAME_SQL = `INSERT INTO games (kind, parent_game_id, name) VALUES ('mod', $1, $2) RETURNING id`;
export const INSERT_MOD_SQL = 'INSERT INTO mods (author_id, game_id, description) VALUES ($1, $2, $3) RETURNING id';

// COALESCE($n, column): a field that was not sent is null and keeps its stored value. author_id repeats the ownership rule.
export const UPDATE_MOD_SQL = `
UPDATE mods SET description = COALESCE($2, description)
 WHERE id = $1 AND author_id = $3
RETURNING id`;
// The name lives on the mod's games row; joining through mods keeps the author check in this statement too.
export const UPDATE_MOD_NAME_SQL = `
UPDATE games g SET name = COALESCE($2, g.name)
  FROM mods m
 WHERE m.game_id = g.id AND m.id = $1 AND m.author_id = $3
RETURNING g.id`;

// How many different challenges use any achievement of this mod. $1 = mod id.
export const MOD_USE_SQL = `
SELECT count(DISTINCT ci.challenge_id)::int AS n
  FROM challenge_items ci
  JOIN achievements a ON a.id = ci.achievement_id
  JOIN mods m ON m.game_id = a.game_id
 WHERE m.id = $1`;
// Deleting the games row cascades to the mod, its achievements, keys, tokens and unlocks.
export const DELETE_MOD_SQL = `
DELETE FROM games g
  USING mods m
 WHERE m.game_id = g.id AND m.id = $1 AND m.author_id = $2
RETURNING g.id`;

export const COUNT_ACHIEVEMENTS_SQL = `SELECT count(*)::int AS n FROM achievements WHERE game_id = $1 AND source = 'mod'`;
// INSERT ... SELECT from mods: no row is inserted unless this mod exists and is the caller's.
export const INSERT_ACHIEVEMENT_SQL = `
INSERT INTO achievements (game_id, source, api_name, name, description, hidden)
SELECT m.game_id, 'mod', $2, $3, $4, $5
  FROM mods m
 WHERE m.id = $1 AND m.author_id = $6
RETURNING id`;
export const UPDATE_ACHIEVEMENT_SQL = `
UPDATE achievements a
   SET name = COALESCE($3, a.name), description = COALESCE($4, a.description), hidden = COALESCE($5, a.hidden)
  FROM mods m
 WHERE a.id = $1 AND m.id = $2 AND a.game_id = m.game_id AND a.source = 'mod' AND m.author_id = $6
RETURNING a.id`;
export const ACHIEVEMENT_USE_SQL = 'SELECT count(DISTINCT challenge_id)::int AS n FROM challenge_items WHERE achievement_id = $1';
export const DELETE_ACHIEVEMENT_SQL = `
DELETE FROM achievements a
  USING mods m
 WHERE a.id = $1 AND m.id = $2 AND a.game_id = m.game_id AND a.source = 'mod' AND m.author_id = $3
RETURNING a.id`;

// The viewer's active link token for a mod. $1 = user, $2 = mod. Never selects token_hash.
export const LINK_TOKEN_SQL = `
SELECT id, created_at FROM link_tokens
 WHERE user_id = $1 AND mod_id = $2 AND revoked_at IS NULL
 ORDER BY id DESC LIMIT 1`;

// A mod's API keys, newest first, revoked ones included. $1 = mod. Never selects key_hash.
export const KEYS_SQL = `
SELECT id, key_prefix, label, created_at, last_used_at, revoked_at
  FROM api_keys WHERE mod_id = $1 ORDER BY created_at DESC, id DESC`;
export const COUNT_ACTIVE_KEYS_SQL = 'SELECT count(*)::int AS n FROM api_keys WHERE mod_id = $1 AND revoked_at IS NULL';
export const INSERT_KEY_SQL = `
INSERT INTO api_keys (mod_id, key_hash, key_prefix, label) VALUES ($1, $2, $3, $4)
RETURNING id, key_prefix, label, created_at, last_used_at, revoked_at`;
// COALESCE keeps the first revocation time on a repeat call; mod_id makes a key of another mod match nothing,
// and the sub-select on author_id ($3) repeats the ownership rule so only the mod's author can revoke.
export const REVOKE_KEY_SQL = `
UPDATE api_keys SET revoked_at = COALESCE(revoked_at, now())
 WHERE id = $1 AND mod_id = $2
   AND EXISTS (SELECT 1 FROM mods m WHERE m.id = api_keys.mod_id AND m.author_id = $3)
RETURNING id, key_prefix, label, created_at, last_used_at, revoked_at`;

export const toKey = (r) => ({
  id: r.id,
  prefix: r.key_prefix,
  label: r.label,
  createdAt: r.created_at,
  lastUsedAt: r.last_used_at,
  revokedAt: r.revoked_at,
});

export const toAchievement = (r) => ({
  id: r.id,
  apiName: r.api_name,
  name: r.name,
  description: r.description,
  hidden: r.hidden,
  unlocked: r.unlocked,
  unlockedAt: r.unlocked_at,
});

// Loads one mod's achievements for this viewer (one achievement when achievementId is given); rows may be empty.
export async function loadAchievements(gameId, viewerId, isAuthor, achievementId = null) {
  const { rows } = await query(ACHIEVEMENTS_SQL, [gameId, viewerId, isAuthor, achievementId]);
  return rows.map(toAchievement);
}

// MOD_SQL row -> response shape (snake_case to camelCase), shared by GET, POST and PATCH.
export async function toMod(row, viewerId) {
  const isOwner = row.author_id === viewerId;
  const { rows: [token] } = await query(LINK_TOKEN_SQL, [viewerId, row.id]);
  const mod = {
    id: row.id,
    name: row.name,
    description: row.description,
    authorName: row.author_name,
    isOwner,
    createdAt: row.created_at,
    parentGame: { appId: row.parent_appid, name: row.parent_name, iconUrl: row.parent_icon_url },
    parentInLibrary: row.parent_in_library,
    achievements: await loadAchievements(row.game_id, viewerId, isOwner),
    linkToken: token ? { id: token.id, createdAt: token.created_at } : null,
  };
  // Only the author gets keys; for everyone else the property does not exist and the query never runs.
  if (isOwner) mod.keys = (await query(KEYS_SQL, [row.id])).rows.map(toKey);
  return mod;
}
