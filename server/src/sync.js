// Copies Steam data into Postgres: syncLibrary (profile, owned games, playtime) and syncGame (one game's
// achievements and the player's unlocks). Knows SQL and steamApi.js, nothing about Express.
import { pool } from './db.js';
import { getPlayerSummary, getOwnedGames, getGameSchema, getGlobalPercentages, getPlayerAchievements } from './steamApi.js';

// Cut to n characters (not UTF-16 units, so an emoji is never split in half) to satisfy the schema's length CHECKs.
const cut = (text, n) => [...String(text ?? '')].slice(0, n).join('');

// Run fn(client) as one transaction on one connection: everything commits together or not at all.
// Steam is always called before this, so a slow Steam never keeps a connection or transaction open.
async function inTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function syncLibrary(user, fetchImpl) {
  const [summary, games] = await Promise.all([
    getPlayerSummary(user.steamId, fetchImpl),
    getOwnedGames(user.steamId, fetchImpl),
  ]);
  // Steam may omit the name; an empty value becomes NULL so COALESCE keeps the old name.
  const name = cut(summary?.displayName, 64).trim() || null;

  return inTransaction(async (client) => {
    // COALESCE(new, old): a missing summary or name leaves the stored value alone.
    await client.query(
      `UPDATE users
          SET display_name = COALESCE($2, display_name),
              avatar_url = COALESCE($3, avatar_url),
              library_synced_at = now()
        WHERE id = $1`,
      [user.id, name, summary?.avatarUrl ?? null],
    );
    if (games === null) return { isPrivate: true, gameCount: 0 }; // hidden games list: keep what we have

    const appIds = games.map((g) => g.appId);
    const names = games.map((g) => cut(g.name, 200) || `App ${g.appId}`);
    const icons = games.map((g) => g.iconUrl);
    const minutes = games.map((g) => g.playtimeMinutes);

    // unnest turns the parallel arrays into rows (one per game), so a library of thousands of games
    // is one round trip. ON CONFLICT (steam_appid): a game another user already added is updated, not duplicated.
    await client.query(
      `INSERT INTO games (kind, steam_appid, name, icon_url)
       SELECT 'steam', t.appid, t.name, t.icon_url
         FROM unnest($1::int[], $2::text[], $3::text[]) AS t(appid, name, icon_url)
       ON CONFLICT (steam_appid) DO UPDATE SET name = EXCLUDED.name, icon_url = EXCLUDED.icon_url`,
      [appIds, names, icons],
    );
    // The JOIN swaps each Steam app id for our games.id. ON CONFLICT (user_id, game_id) refreshes the playtime.
    // Games the user no longer owns are not deleted.
    await client.query(
      `INSERT INTO user_games (user_id, game_id, playtime_minutes)
       SELECT $1, g.id, t.minutes
         FROM unnest($2::int[], $3::int[]) AS t(appid, minutes)
         JOIN games g ON g.steam_appid = t.appid
       ON CONFLICT (user_id, game_id) DO UPDATE SET playtime_minutes = EXCLUDED.playtime_minutes`,
      [user.id, appIds, minutes],
    );
    return { isPrivate: false, gameCount: games.length };
  });
}

// Returns null when the user does not own the game (Steam is not called in that case).
export async function syncGame(user, appId, fetchImpl) {
  const owned = await pool.query(
    `SELECT g.id FROM games g JOIN user_games ug ON ug.game_id = g.id
      WHERE g.steam_appid = $1 AND g.kind = 'steam' AND ug.user_id = $2`,
    [appId, user.id],
  );
  if (owned.rows.length === 0) return null;
  const gameId = owned.rows[0].id;

  const [schema, percentages, unlocks] = await Promise.all([
    getGameSchema(appId, fetchImpl),
    getGlobalPercentages(appId, fetchImpl),
    getPlayerAchievements(user.steamId, appId, fetchImpl),
  ]);

  return inTransaction(async (client) => {
    // One row per schema achievement. ON CONFLICT (game_id, api_name) updates text and rarity when Steam
    // changes them; the achievement's id stays the same, so challenges that point at it keep working.
    // An empty schema inserts zero rows. global_pct is NULL when Steam gave no percentage.
    await client.query(
      `INSERT INTO achievements (game_id, source, api_name, name, description, icon_url, hidden, global_pct)
       SELECT $1, 'steam', t.api_name, t.name, t.description, t.icon_url, t.hidden, t.global_pct
         FROM unnest($2::text[], $3::text[], $4::text[], $5::bool[], $6::text[], $7::numeric[])
              AS t(api_name, name, description, hidden, icon_url, global_pct)
       ON CONFLICT (game_id, api_name) DO UPDATE
         SET name = EXCLUDED.name, description = EXCLUDED.description, icon_url = EXCLUDED.icon_url,
             hidden = EXCLUDED.hidden, global_pct = EXCLUDED.global_pct`,
      [
        gameId,
        schema.map((a) => cut(a.apiName, 128)),
        schema.map((a) => cut(a.name, 200) || cut(a.apiName, 200)), // Steam can send an empty displayName; the CHECK needs 1+ chars
        schema.map((a) => a.description),
        schema.map((a) => a.hidden),
        schema.map((a) => a.iconUrl),
        schema.map((a) => percentages.get(a.apiName) ?? null),
      ],
    );

    // null means the player's progress is hidden: skip the unlocks and keep any stored ones.
    if (unlocks !== null) {
      // The JOIN finds our achievements.id for each api name (names not in the schema drop out).
      // DO NOTHING: an unlock never changes, so a repeated sync leaves the row (and its time) alone.
      await client.query(
        `INSERT INTO user_achievements (user_id, achievement_id, unlocked_at)
         SELECT $1, a.id, t.unlocked_at
           FROM unnest($3::text[], $4::timestamptz[]) AS t(api_name, unlocked_at)
           JOIN achievements a ON a.game_id = $2 AND a.api_name = t.api_name
         ON CONFLICT (user_id, achievement_id) DO NOTHING`,
        [user.id, gameId, unlocks.map((u) => cut(u.apiName, 128)), unlocks.map((u) => u.unlockedAt)],
      );
    }

    await client.query('UPDATE user_games SET last_synced_at = now() WHERE user_id = $1 AND game_id = $2', [user.id, gameId]);

    // Counts come from the database after the writes, so they include earlier syncs.
    const { rows } = await client.query(
      `SELECT (SELECT count(*) FROM achievements WHERE game_id = $1)::int AS achievement_count,
              (SELECT count(*) FROM user_achievements ua JOIN achievements a ON a.id = ua.achievement_id
                WHERE a.game_id = $1 AND ua.user_id = $2)::int AS unlocked_count`,
      [gameId, user.id],
    );
    return { isPrivate: unlocks === null, achievementCount: rows[0].achievement_count, unlockedCount: rows[0].unlocked_count };
  });
}
