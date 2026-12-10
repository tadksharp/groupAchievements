// GET /api/games: the signed-in user's Steam library with achievement totals and their own unlock counts.
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { query } from '../db.js';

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

export default router;
