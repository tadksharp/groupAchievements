// Route tests for GET /api/games/:appId (game detail), plus unit tests for parseId.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { pool } from '../src/db.js';
import { parseId } from '../src/ids.js';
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

const get = (appId, cookie) => fetch(`${server.url}/api/games/${appId}`, { headers: cookie ? { cookie } : {} });

async function insertGame(appId, name, iconUrl = null) {
  const { rows } = await pool.query(
    `INSERT INTO games (kind, steam_appid, name, icon_url) VALUES ('steam', $1, $2, $3) RETURNING id`,
    [appId, name, iconUrl],
  );
  return rows[0].id;
}
async function insertAchievement(gameId, apiName, extra = {}) {
  const { rows } = await pool.query(
    `INSERT INTO achievements (game_id, source, api_name, name, description, icon_url, hidden, global_pct)
     VALUES ($1, 'steam', $2, $3, $4, $5, $6, $7) RETURNING id`,
    [gameId, apiName, extra.name ?? apiName, extra.description ?? '', extra.iconUrl ?? null,
      extra.hidden ?? false, extra.globalPct ?? null],
  );
  return rows[0].id;
}
const own = (userId, gameId, minutes = 0) =>
  pool.query(`INSERT INTO user_games (user_id, game_id, playtime_minutes) VALUES ($1, $2, $3)`, [userId, gameId, minutes]);
const unlock = (userId, achievementId, at = null) =>
  pool.query(`INSERT INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES ($1, $2, $3)`, [userId, achievementId, at]);

test('signed out is 401', async () => {
  assert.equal((await get(620)).status, 401);
});

test('a non-numeric or oversized app id is 400 Invalid app id', async () => {
  const me = await createSteamUserSession('76561198000000001');
  for (const bad of ['abc', '0', '99999999999']) {
    const res = await get(bad, me.cookie);
    assert.equal(res.status, 400, bad);
    assert.deepEqual(await res.json(), { error: 'Invalid app id' });
  }
});

test('a game I do not own is 404', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const other = await createSteamUserSession('76561198000000002');
  const game = await insertGame(620, 'Portal 2');
  await own(other.userId, game);
  const res = await get(620, me.cookie);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'That game is not in your library. Sync your library first.' });
});

test('returns the game and its achievements in id order', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const game = await insertGame(620, 'Portal 2', 'https://example.com/portal.jpg');
  await own(me.userId, game, 754);
  // Inserted out of alphabetical order: the response must follow id order.
  const b = await insertAchievement(game, 'ACH_B', {
    name: 'Bee', description: 'Do B', iconUrl: 'https://example.com/b.jpg', hidden: true, globalPct: '12.500',
  });
  await insertAchievement(game, 'ACH_A');
  await unlock(me.userId, b, '2026-12-10T18:00:00Z');

  const res = await get(620, me.cookie);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.game, {
    appId: 620, name: 'Portal 2', iconUrl: 'https://example.com/portal.jpg', playtimeMinutes: 754,
    lastSyncedAt: null, achievementCount: 2, unlockedCount: 1,
  });
  assert.deepEqual(body.achievements.map((a) => a.apiName), ['ACH_B', 'ACH_A']);
  assert.deepEqual(body.achievements[0], {
    id: b, apiName: 'ACH_B', name: 'Bee', description: 'Do B', iconUrl: 'https://example.com/b.jpg',
    hidden: true, globalPct: 12.5, unlocked: true, unlockedAt: '2026-12-10T18:00:00.000Z',
  });
});

test('unlocked is true only for my unlocks', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const other = await createSteamUserSession('76561198000000002');
  const game = await insertGame(620, 'Portal 2');
  await own(me.userId, game);
  await own(other.userId, game);
  const a1 = await insertAchievement(game, 'ACH_1');
  const a2 = await insertAchievement(game, 'ACH_2');
  await unlock(other.userId, a2);
  const body = await (await get(620, me.cookie)).json();
  assert.deepEqual(body.achievements.map((a) => a.unlocked), [false, false]);
  assert.equal(body.game.unlockedCount, 0);
  await unlock(me.userId, a1);
  const afterUnlock = await (await get(620, me.cookie)).json();
  assert.deepEqual(afterUnlock.achievements.map((a) => a.unlocked), [true, false]);
});

test('an unlock with no time is unlocked with unlockedAt null', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const game = await insertGame(620, 'Portal 2');
  await own(me.userId, game);
  await unlock(me.userId, await insertAchievement(game, 'ACH_1'));
  const { achievements } = await (await get(620, me.cookie)).json();
  assert.equal(achievements[0].unlocked, true);
  assert.equal(achievements[0].unlockedAt, null);
});

test('globalPct is a number, and null when unknown', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const game = await insertGame(620, 'Portal 2');
  await own(me.userId, game);
  await insertAchievement(game, 'ACH_1', { globalPct: '4.250' });
  await insertAchievement(game, 'ACH_2');
  const { achievements } = await (await get(620, me.cookie)).json();
  assert.equal(typeof achievements[0].globalPct, 'number');
  assert.equal(achievements[0].globalPct, 4.25);
  assert.equal(achievements[1].globalPct, null);
});

test('a never-synced game answers 200 with lastSyncedAt null and no achievements', async () => {
  const me = await createSteamUserSession('76561198000000001');
  await own(me.userId, await insertGame(620, 'Portal 2'));
  const res = await get(620, me.cookie);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.game.lastSyncedAt, null);
  assert.equal(body.game.achievementCount, 0);
  assert.deepEqual(body.achievements, []);
});

test('parseId accepts strict positive 32-bit integers only', () => {
  assert.equal(parseId('1'), 1);
  assert.equal(parseId('2147483647'), 2147483647);
  for (const bad of ['2147483648', '01', '1.5', '-1', '', '1e3']) assert.equal(parseId(bad), null, bad);
});
