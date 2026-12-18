// The SQL statements for /api/challenges (the small one-line ones live in the route file), plus toChallenge,
// which loads a challenge's items and maps the rows to the JSON the client gets (it runs ITEMS_SQL itself).
import { query } from './db.js';
import { ACTIVE_INVITE_SQL } from './inviteQueries.js';
import { RATING_SUMMARY_SQL } from './feedbackQueries.js';

export const MINE_SQL = `
SELECT c.id, c.name, c.quote, c.difficulty, c.is_public, c.is_group, c.updated_at,
       -- subqueries instead of two JOINs: joining tags AND items would repeat every item once per tag
       (SELECT count(*)::int FROM challenge_items ci WHERE ci.challenge_id = c.id) AS item_count,
       ARRAY(SELECT t.tag FROM challenge_tags t WHERE t.challenge_id = c.id ORDER BY t.tag) AS tags
  FROM challenges c
 WHERE c.creator_id = $1
 ORDER BY c.updated_at DESC, c.id DESC`;

export const CHALLENGE_SQL = `
SELECT c.id, c.creator_id, c.name, c.quote, c.difficulty, c.is_public, c.is_group, c.created_at, c.updated_at,
       u.display_name AS creator_name,
       ARRAY(SELECT t.tag FROM challenge_tags t WHERE t.challenge_id = c.id ORDER BY t.tag) AS tags,
       cp.joined_at, cp.completed_at,
       -- a subquery, so the participant JOIN below (the viewer's own row) cannot multiply the count
       (SELECT count(*)::int FROM challenge_participants p WHERE p.challenge_id = c.id) AS participant_count
  FROM challenges c
  JOIN users u ON u.id = c.creator_id
  -- $2 is the viewer: LEFT JOIN keeps the challenge when they have not joined (joined_at is then NULL)
  LEFT JOIN challenge_participants cp ON cp.challenge_id = c.id AND cp.user_id = $2
 WHERE c.id = $1`;

export const ITEMS_SQL = `
SELECT ci.achievement_id, ci.position, ci.note,
       a.name, a.icon_url, a.hidden, a.global_pct,
       -- a hidden mod description stays secret from everyone but the mod's author and players who unlocked it
       CASE WHEN a.source = 'mod' AND a.hidden AND ua.user_id IS NULL
                 AND NOT EXISTS (SELECT 1 FROM mods m WHERE m.game_id = a.game_id AND m.author_id = $2)
            THEN '' ELSE a.description END AS description,
       (ua.user_id IS NOT NULL) AS unlocked,
       g.name AS game_name, g.steam_appid AS game_appid, g.icon_url AS game_icon_url,
       -- a mod's achievements belong to the mod's own game row; the player owns its parent Steam game
       EXISTS (SELECT 1 FROM user_games ug WHERE ug.user_id = $2 AND ug.game_id = COALESCE(g.parent_game_id, g.id)) AS in_library
  FROM challenge_items ci
  JOIN achievements a ON a.id = ci.achievement_id
  JOIN games g ON g.id = a.game_id
  -- the viewer's id is in the ON clause so achievements they have not unlocked keep their row
  LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = $2
 WHERE ci.challenge_id = $1
 ORDER BY ci.position`;

// A new row gets every field (the defaults were filled in by parseChallengeFields).
export const INSERT_SQL = `
INSERT INTO challenges (creator_id, name, quote, difficulty, is_public, is_group)
VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`;

// COALESCE($n, column): a field the client did not send is passed as null and keeps its stored value.
// (false and '' are not null, so they still overwrite.) updated_at always moves forward.
// $7 (is_group) was added later; the numbers are positions in the parameter array, not the order they appear in the statement.
export const UPDATE_SQL = `
UPDATE challenges
   SET name = COALESCE($2, name), quote = COALESCE($3, quote), difficulty = COALESCE($4, difficulty),
       is_public = COALESCE($5, is_public), is_group = COALESCE($7, is_group), updated_at = now()
 -- creator_id repeats the ownership rule, so the write itself cannot touch someone else's row
 WHERE id = $1 AND creator_id = $6
RETURNING id`;

// Same ownership rule in the WHERE clause; no row back means it was not deleted.
export const DELETE_SQL = 'DELETE FROM challenges WHERE id = $1 AND creator_id = $2 RETURNING id';

// unnest turns the tag array into one row per tag.
export const INSERT_TAGS_SQL = 'INSERT INTO challenge_tags (challenge_id, tag) SELECT $1, unnest($2::text[])';

// Database row -> response shape (snake_case to camelCase), shared by GET, POST and PATCH.
export async function toChallenge(row, viewerId) {
  const items = await query(ITEMS_SQL, [row.id, viewerId]);
  const rating = (await query(RATING_SUMMARY_SQL, [row.id, viewerId])).rows[0];
  // Only the creator of a group challenge sees invite info (when the link was made); everyone else gets no key at all.
  const showInvite = row.creator_id === viewerId && row.is_group;
  const invite = showInvite ? (await query(ACTIVE_INVITE_SQL, [row.id])).rows[0] : undefined;
  return {
    id: row.id,
    name: row.name,
    quote: row.quote,
    difficulty: row.difficulty,
    isPublic: row.is_public,
    isGroup: row.is_group,
    // JSON.stringify drops a key whose value is undefined
    invite: showInvite ? (invite ? { createdAt: invite.created_at } : null) : undefined,
    tags: row.tags,
    creatorName: row.creator_name,
    isOwner: row.creator_id === viewerId,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    // joined_at is NOT NULL in the table, so a non-null value from the LEFT JOIN means the viewer joined
    joined: row.joined_at !== null,
    joinedAt: row.joined_at,
    completedAt: row.completed_at,
    participantCount: row.participant_count,
    rating, // { average, count, mine }
    itemCount: items.rows.length,
    unlockedCount: items.rows.filter((i) => i.unlocked).length,
    items: items.rows.map((i) => ({
      achievementId: i.achievement_id,
      position: i.position,
      note: i.note,
      name: i.name,
      description: i.description,
      iconUrl: i.icon_url,
      hidden: i.hidden,
      // pg returns NUMERIC as a string, so convert; keep null when the rarity is unknown
      globalPct: i.global_pct === null ? null : Number(i.global_pct),
      unlocked: i.unlocked,
      gameName: i.game_name,
      gameAppId: i.game_appid,
      gameIconUrl: i.game_icon_url,
      inLibrary: i.in_library,
    })),
  };
}

// Lock the challenge row so two saves of the same challenge run one after the other.
// Without this, both could delete the old list and then both insert, and the second would hit the unique constraint.
// creator_id repeats the ownership rule; no row back means the challenge is gone (or not the caller's).
// is_group comes back too, so a caller can re-check the flag on the locked row (it may have been turned off since an earlier read).
export const LOCK_SQL = 'SELECT id, is_group FROM challenges WHERE id = $1 AND creator_id = $2 FOR UPDATE';

// Which of the requested achievements may this user use? Only those from a game in their library.
export const ALLOWED_SQL = `
SELECT a.id
  FROM achievements a
  JOIN games g ON g.id = a.game_id
  -- a mod's achievements belong to the mod's own game row; the player owns its parent Steam game
  JOIN user_games ug ON ug.user_id = $1 AND ug.game_id = COALESCE(g.parent_game_id, g.id)
 WHERE a.id = ANY($2::int[])`;

// WITH ORDINALITY numbers the array elements 1, 2, 3... in order, so position = index.
export const INSERT_ITEMS_SQL = `
INSERT INTO challenge_items (challenge_id, achievement_id, position, note)
SELECT $1, t.achievement_id, t.ord - 1, t.note
  FROM unnest($2::int[], $3::text[]) WITH ORDINALITY AS t(achievement_id, note, ord)`;

// Browse and "joined" lists share one statement; $5 (joined) picks which WHERE branch applies.
export const BROWSE_SQL = `
SELECT c.id, c.name, c.quote, c.difficulty, c.is_public, c.is_group, c.updated_at,
       u.display_name AS creator_name,
       (c.creator_id = $1) AS is_owner,
       -- correlated subqueries: each count is computed on its own, so they cannot multiply each other
       (SELECT count(*)::int FROM challenge_items ci WHERE ci.challenge_id = c.id) AS item_count,
       (SELECT count(*)::int
          FROM challenge_items ci
          JOIN user_achievements ua ON ua.achievement_id = ci.achievement_id AND ua.user_id = $1
         WHERE ci.challenge_id = c.id) AS unlocked_count,
       (SELECT count(*)::int FROM challenge_participants p WHERE p.challenge_id = c.id) AS participant_count,
       -- NULL when unrated; ::float8 because pg would return the NUMERIC average as a string
       (SELECT round(avg(r.rating), 1)::float8 FROM challenge_ratings r WHERE r.challenge_id = c.id) AS rating_average,
       (SELECT count(*)::int FROM challenge_ratings r WHERE r.challenge_id = c.id) AS rating_count,
       ARRAY(SELECT t.tag FROM challenge_tags t WHERE t.challenge_id = c.id ORDER BY t.tag) AS tags,
       ARRAY(SELECT DISTINCT g.name
               FROM challenge_items ci
               JOIN achievements a ON a.id = ci.achievement_id
               JOIN games g ON g.id = a.game_id
              WHERE ci.challenge_id = c.id
              ORDER BY g.name) AS game_names,
       (cp.user_id IS NOT NULL) AS joined, cp.completed_at
  FROM challenges c
  JOIN users u ON u.id = c.creator_id
  LEFT JOIN challenge_participants cp ON cp.challenge_id = c.id AND cp.user_id = $1
 WHERE CASE WHEN $5::bool
            THEN cp.user_id IS NOT NULL
            -- browse: public, and never an empty challenge
            ELSE c.is_public AND EXISTS (SELECT 1 FROM challenge_items ci WHERE ci.challenge_id = c.id)
       END
   -- each filter is skipped when its parameter is NULL
   AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM challenge_tags t WHERE t.challenge_id = c.id AND t.tag = $2))
   AND ($3::int IS NULL OR EXISTS (
         SELECT 1
           FROM challenge_items ci
           JOIN achievements a ON a.id = ci.achievement_id
           JOIN games g ON g.id = a.game_id
           -- a mod's achievements hang off the mod's own game row, whose parent is the Steam game
           JOIN games pg ON pg.id = COALESCE(g.parent_game_id, g.id)
          WHERE ci.challenge_id = c.id AND pg.steam_appid = $3))
   AND ($4::int IS NULL OR c.difficulty = $4)
 ORDER BY c.updated_at DESC, c.id DESC
 LIMIT 100`;

// The tag choices for the browse page: how many public, non-empty challenges use each tag.
export const FILTER_TAGS_SQL = `
SELECT t.tag, count(DISTINCT c.id)::int AS count
  FROM challenge_tags t
  JOIN challenges c ON c.id = t.challenge_id
 WHERE c.is_public AND EXISTS (SELECT 1 FROM challenge_items ci WHERE ci.challenge_id = c.id)
 GROUP BY t.tag
 ORDER BY count DESC, t.tag
 LIMIT 50`;

// The game choices: Steam games whose achievements appear in a public challenge.
export const FILTER_GAMES_SQL = `
SELECT pg.steam_appid AS app_id, pg.name,
       -- DISTINCT: a challenge with two achievements from one game counts once for that game
       count(DISTINCT c.id)::int AS count
  FROM challenge_items ci
  JOIN challenges c ON c.id = ci.challenge_id
  JOIN achievements a ON a.id = ci.achievement_id
  JOIN games g ON g.id = a.game_id
  -- a mod's achievements hang off the mod's own game row, whose parent is the Steam game
  JOIN games pg ON pg.id = COALESCE(g.parent_game_id, g.id)
 -- joining through items means the challenge is never empty
 WHERE c.is_public AND pg.steam_appid IS NOT NULL
 GROUP BY pg.id, pg.steam_appid, pg.name
 ORDER BY pg.name, pg.steam_appid`;

// One row per participant of challenge $1, with how many of the challenge's current items they own.
// $2 is the viewer (for isYou). Most unlocked first, then earliest joined; userId makes the order stable.
export const MEMBERS_SQL = `
SELECT u.id AS user_id, u.display_name, u.avatar_url, p.joined_at, p.completed_at,
       (u.id = c.creator_id) AS is_creator,
       (u.id = $2) AS is_you,
       -- correlated subquery: counts only achievements that are items of THIS challenge
       (SELECT count(*)::int
          FROM challenge_items ci
          JOIN user_achievements ua ON ua.achievement_id = ci.achievement_id AND ua.user_id = u.id
         WHERE ci.challenge_id = c.id) AS unlocked_count
  FROM challenge_participants p
  JOIN challenges c ON c.id = p.challenge_id
  JOIN users u ON u.id = p.user_id
 WHERE p.challenge_id = $1
 ORDER BY unlocked_count DESC, p.joined_at ASC, u.id ASC
 LIMIT 100`;

// The 20 newest unlocks inside group challenge $1: by a current member, of an achievement that is an item of it.
export const ACTIVITY_SQL = `
SELECT u.id AS user_id, u.display_name, u.avatar_url, a.name AS achievement_name, g.name AS game_name, ua.unlocked_at
  FROM challenge_items ci
  -- the JOIN to challenge_participants keeps only current members (someone who left or was removed drops out)
  JOIN challenge_participants p ON p.challenge_id = ci.challenge_id
  JOIN user_achievements ua ON ua.achievement_id = ci.achievement_id AND ua.user_id = p.user_id
  JOIN users u ON u.id = p.user_id
  JOIN achievements a ON a.id = ci.achievement_id
  JOIN games g ON g.id = a.game_id
 WHERE ci.challenge_id = $1
   -- unlocked_at may be NULL (time unknown); those cannot be placed in a "newest first" list
   AND ua.unlocked_at IS NOT NULL
 ORDER BY ua.unlocked_at DESC, u.id ASC, a.id ASC
 LIMIT 20`;
