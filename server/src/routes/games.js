// GET /api/games (library list with totals and unlock counts) and GET /api/games/:appId (one game with its Steam and mod achievements).
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { query } from '../db.js';
import { parseId } from '../ids.js';

const router = Router();

// One row per game, so one query. Counts come from joining achievements and the user's unlocks.
const LIBRARY_SQL = `
SELECT g.steam_appid, g.name, g.icon_url, ug.playtime_minutes, ug.last_synced_at,
       count(a.id)::int              AS achievement_count,
       -- count(column) skips NULLs, so this counts only achievements the user has unlocked
       count(ua.achievement_id)::int AS unlocked_count
  FROM user_games ug
  JOIN games g ON g.id = ug.game_id
  -- LEFT JOINs keep games that have no achievements yet (count 0)
  LEFT JOIN achievements a ON a.game_id = g.id
  LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = ug.user_id
 WHERE ug.user_id = $1 AND g.kind = 'steam'
 GROUP BY g.id, ug.playtime_minutes, ug.last_synced_at
 ORDER BY lower(g.name), g.steam_appid`;

// Database column names (snake_case) -> response keys (camelCase).
const toGame = (row) => ({
  appId: row.steam_appid,
  name: row.name,
  iconUrl: row.icon_url,
  playtimeMinutes: row.playtime_minutes,
  lastSyncedAt: row.last_synced_at,
  achievementCount: row.achievement_count,
  unlockedCount: row.unlocked_count,
});

router.get('/games', requireUser, async (req, res) => {
  const games = await query(LIBRARY_SQL, [req.user.id]);
  const synced = await query('SELECT library_synced_at FROM users WHERE id = $1', [req.user.id]);
  res.json({ librarySyncedAt: synced.rows[0].library_synced_at, games: games.rows.map(toGame) });
});

// Detail page, query 1: the game, only if this user owns it (no user_games row means 404).
const GAME_SQL = `
SELECT g.id, g.steam_appid, g.name, g.icon_url, ug.playtime_minutes, ug.last_synced_at
  FROM user_games ug JOIN games g ON g.id = ug.game_id
 WHERE ug.user_id = $1 AND g.steam_appid = $2`;

// Detail page, query 2: every achievement of the game, with this user's unlock state.
const ACHIEVEMENTS_SQL = `
SELECT a.id, a.api_name, a.name, a.description, a.icon_url, a.hidden, a.global_pct,
       (ua.user_id IS NOT NULL) AS unlocked, ua.unlocked_at
  FROM achievements a
  -- the user id is in the ON clause so locked achievements keep their row
  LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = $1
 WHERE a.game_id = $2
 ORDER BY a.id`;

// Detail page, query 3: the achievements of every mod of this game. The mod's own games row (m_game) points at this game via parent_game_id.
const MOD_ACHIEVEMENTS_SQL = `
SELECT a.id, a.api_name, a.name, a.icon_url, a.hidden, a.global_pct,
       -- a hidden description stays secret from everyone but the author and players who unlocked it
       CASE WHEN a.hidden AND m.author_id <> $1 AND ua.user_id IS NULL THEN '' ELSE a.description END AS description,
       (ua.user_id IS NOT NULL) AS unlocked, ua.unlocked_at,
       m.id AS mod_id, mg.name AS mod_name
  FROM games mg
  JOIN mods m ON m.game_id = mg.id
  JOIN achievements a ON a.game_id = mg.id AND a.source = 'mod'
  LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = $1
 WHERE mg.parent_game_id = $2
 ORDER BY lower(mg.name), m.id, a.id`;

const toAchievement = (row) => ({
  id: row.id,
  apiName: row.api_name,
  name: row.name,
  description: row.description,
  iconUrl: row.icon_url,
  hidden: row.hidden,
  // pg returns NUMERIC as a string, so convert; keep null when the rarity is unknown
  globalPct: row.global_pct === null ? null : Number(row.global_pct),
  unlocked: row.unlocked,
  unlockedAt: row.unlocked_at,
});

router.get('/games/:appId', requireUser, async (req, res) => {
  const appId = parseId(req.params.appId);
  if (appId === null) return res.status(400).json({ error: 'Invalid app id' });

  const gameResult = await query(GAME_SQL, [req.user.id, appId]);
  if (gameResult.rows.length === 0) {
    return res.status(404).json({ error: 'That game is not in your library. Sync your library first.' });
  }
  const row = gameResult.rows[0];
  const achievementResult = await query(ACHIEVEMENTS_SQL, [req.user.id, row.id]);
  const achievements = achievementResult.rows.map(toAchievement);

  const modResult = await query(MOD_ACHIEVEMENTS_SQL, [req.user.id, row.id]);
  const modAchievements = modResult.rows.map((r) => ({ ...toAchievement(r), modId: r.mod_id, modName: r.mod_name }));

  res.json({
    game: {
      appId: row.steam_appid,
      name: row.name,
      iconUrl: row.icon_url,
      playtimeMinutes: row.playtime_minutes,
      lastSyncedAt: row.last_synced_at,
      achievementCount: achievements.length,
      unlockedCount: achievements.filter((a) => a.unlocked).length,
    },
    achievements,
    modAchievements,
  });
});

export default router;
