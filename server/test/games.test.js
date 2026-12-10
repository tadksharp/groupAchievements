// Route tests for GET /api/games: the library list with achievement totals and my unlock counts.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { pool } from '../src/db.js';
import { startTestServer, resetDatabase, createSteamUserSession } from './helpers.js';

let server;
before(async () => {
  await resetDatabase();
  server = await startTestServer(app);
});
beforeEach(() => pool.query('TRUNCATE users, games RESTART IDENTITY CASCADE'));
after(async () => {
  await server.close();
  await pool.end();
});

const get = (cookie) => fetch(`${server.url}/api/games`, { headers: cookie ? { cookie } : {} });

async function insertGame(appId, name, iconUrl = null) {
  const { rows } = await pool.query(
    `INSERT INTO games (kind, steam_appid, name, icon_url) VALUES ('steam', $1, $2, $3) RETURNING id`,
    [appId, name, iconUrl],
  );
  return rows[0].id;
}
async function insertAchievements(gameId, n) {
  const ids = [];
  for (let i = 1; i <= n; i++) {
    const { rows } = await pool.query(
      `INSERT INTO achievements (game_id, source, api_name, name) VALUES ($1, 'steam', $2, $2) RETURNING id`,
      [gameId, `ACH_${i}`],
    );
    ids.push(rows[0].id);
  }
  return ids;
}
const own = (userId, gameId, minutes = 0) =>
  pool.query(`INSERT INTO user_games (user_id, game_id, playtime_minutes) VALUES ($1, $2, $3)`, [userId, gameId, minutes]);
const unlock = (userId, achievementId) =>
  pool.query(`INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)`, [userId, achievementId]);

// Me: owns Portal 2 (3 achievements, 2 unlocked) and "apple game" (none).
// Other: owns Portal 2 (1 unlocked) and a game only they own.
async function seed() {
  const me = await createSteamUserSession('76561198000000001');
  const other = await createSteamUserSession('76561198000000002');
  const portal = await insertGame(620, 'Portal 2', 'https://example.com/portal.jpg');
  const apple = await insertGame(10, 'apple game');
  const secret = await insertGame(30, 'Other only');
  const [a1, a2, a3] = await insertAchievements(portal, 3);
  await own(me.userId, portal, 754);
  await own(me.userId, apple);
  await own(other.userId, portal);
  await own(other.userId, secret);
  await unlock(me.userId, a1);
  await unlock(me.userId, a2);
  await unlock(other.userId, a3);
  return { me, other };
}

test('GET /api/games without a session is 401', async () => {
  const res = await get();
  assert.equal(res.status, 401);
});

test('lists only my games, ordered by name ignoring case', async () => {
  const { me } = await seed();
  const body = await (await get(me.cookie)).json();
  assert.deepEqual(body.games.map((g) => g.name), ['apple game', 'Portal 2']);
});

test('counts achievements and my unlocks per game', async () => {
  const { me } = await seed();
  const { games } = await (await get(me.cookie)).json();
  assert.deepEqual(games.map((g) => [g.achievementCount, g.unlockedCount]), [[0, 0], [3, 2]]);
});

test("another user's unlocks do not count for me", async () => {
  const { other } = await seed();
  const { games } = await (await get(other.cookie)).json();
  const portal = games.find((g) => g.appId === 620);
  assert.equal(portal.achievementCount, 3);
  assert.equal(portal.unlockedCount, 1);
});

test('returns playtime, icon, lastSyncedAt and librarySyncedAt', async () => {
  const { me } = await seed();
  let body = await (await get(me.cookie)).json();
  assert.equal(body.librarySyncedAt, null);
  assert.deepEqual(body.games[1], {
    appId: 620, name: 'Portal 2', iconUrl: 'https://example.com/portal.jpg',
    playtimeMinutes: 754, lastSyncedAt: null, achievementCount: 3, unlockedCount: 2,
  });

  await pool.query(`UPDATE users SET library_synced_at = '2026-12-10T18:00:00Z' WHERE id = $1`, [me.userId]);
  await pool.query(`UPDATE user_games SET last_synced_at = '2026-12-10T18:05:00Z' WHERE user_id = $1`, [me.userId]);
  body = await (await get(me.cookie)).json();
  assert.equal(body.librarySyncedAt, '2026-12-10T18:00:00.000Z');
  assert.equal(body.games[1].lastSyncedAt, '2026-12-10T18:05:00.000Z');
});

test('a user with no games gets an empty list', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const res = await get(me.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { librarySyncedAt: null, games: [] });
});
