// Route tests for POST /api/sync and POST /api/sync/:appId. Steam is faked with app.set('steamFetch', ...).
import { test, before, beforeEach, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { config } from '../src/env.js';
import { pool } from '../src/db.js';
import { createSession } from '../src/sessions.js';
import { startTestServer, resetDatabase, cookieFrom } from './helpers.js';
import {
  fakeSteam, summaryBody, ownedGamesBody, privateOwnedGamesBody, schemaBody, noAchievementsSchemaBody,
  percentagesBody, playerAchievementsBody, privateAchievementsBody, noStatsBody,
} from './steamFixtures.js';

const STEAM_ID = '76561198000000001';
const OTHER_STEAM_ID = '76561198000000002';

let server;
let oldKey;
before(async () => {
  await resetDatabase();
  oldKey = config.steamApiKey;
  config.steamApiKey = 'test-key';
  server = await startTestServer(app);
});
// Every test starts from an empty database (the schema stays).
beforeEach(() => pool.query('TRUNCATE users, games RESTART IDENTITY CASCADE'));
afterEach(() => {
  app.set('steamFetch', undefined);
});
after(async () => {
  config.steamApiKey = oldKey;
  await server.close();
  await pool.end();
});

// Insert a Steam user and a session for it; returns the `sid=<token>` cookie string.
async function signInSteamUser(steamId = STEAM_ID) {
  const { rows } = await pool.query(
    `INSERT INTO users (steam_id, display_name) VALUES ($1, $2) RETURNING id`,
    [steamId, `Steam user ${steamId.slice(-4)}`],
  );
  return `sid=${await createSession(rows[0].id)}`;
}
async function signInDemo() {
  const res = await fetch(`${server.url}/api/auth/demo`, { method: 'POST' });
  return cookieFrom(res);
}

const post = (path, cookie) =>
  fetch(`${server.url}${path}`, { method: 'POST', headers: cookie ? { cookie } : {} });

// A fake Steam that answers every endpoint; pass overrides to change single answers.
function steamWith(overrides = {}) {
  const fake = fakeSteam({
    GetPlayerSummaries: { body: summaryBody },
    GetOwnedGames: { body: ownedGamesBody },
    GetSchemaForGame: { body: schemaBody },
    GetGlobalAchievementPercentagesForApp: { body: percentagesBody },
    GetPlayerAchievements: { body: playerAchievementsBody },
    ...overrides,
  });
  app.set('steamFetch', fake);
  return fake;
}

const count = async (table) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

test('POST /api/sync without a session is 401', async () => {
  const res = await post('/api/sync');
  assert.equal(res.status, 401);
});

test('POST /api/sync as the demo user is 400 and never calls Steam', async () => {
  const fake = steamWith();
  const cookie = await signInDemo();
  const res = await post('/api/sync', cookie);
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'The demo account uses sample data and cannot sync with Steam' });
  const res2 = await post('/api/sync/620', cookie);
  assert.equal(res2.status, 400);
  assert.equal(fake.calls.length, 0);
});

test('POST /api/sync stores games, playtime, profile name and avatar', async () => {
  steamWith();
  const cookie = await signInSteamUser();
  const res = await post('/api/sync', cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { isPrivate: false, gameCount: 2 });

  const games = await pool.query('SELECT kind, steam_appid FROM games ORDER BY steam_appid');
  assert.deepEqual(games.rows, [{ kind: 'steam', steam_appid: 440 }, { kind: 'steam', steam_appid: 620 }]);
  const owned = await pool.query(
    `SELECT g.steam_appid, ug.playtime_minutes FROM user_games ug JOIN games g ON g.id = ug.game_id ORDER BY g.steam_appid`);
  assert.deepEqual(owned.rows, [
    { steam_appid: 440, playtime_minutes: 0 }, { steam_appid: 620, playtime_minutes: 754 }]);
  const user = (await pool.query('SELECT display_name, avatar_url, library_synced_at FROM users')).rows[0];
  assert.equal(user.display_name, 'Tad');
  assert.equal(user.avatar_url, summaryBody.response.players[0].avatarfull);
  assert.notEqual(user.library_synced_at, null);
});

test('syncing the library twice does not duplicate and updates playtime', async () => {
  const cookie = await signInSteamUser();
  steamWith();
  await post('/api/sync', cookie);
  const changed = structuredClone(ownedGamesBody);
  changed.response.games[0].playtime_forever = 800;
  steamWith({ GetOwnedGames: { body: changed } });
  const res = await post('/api/sync', cookie);
  assert.equal(res.status, 200);
  assert.equal(await count('games'), 2);
  assert.equal(await count('user_games'), 2);
  const { rows } = await pool.query(
    `SELECT ug.playtime_minutes FROM user_games ug JOIN games g ON g.id = ug.game_id WHERE g.steam_appid = 620`);
  assert.equal(rows[0].playtime_minutes, 800);
});

test('a private library answers isPrivate and keeps existing games', async () => {
  const cookie = await signInSteamUser();
  steamWith();
  await post('/api/sync', cookie);
  await pool.query('UPDATE users SET library_synced_at = NULL');
  steamWith({ GetOwnedGames: { body: privateOwnedGamesBody } });
  const res = await post('/api/sync', cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { isPrivate: true, gameCount: 0 });
  assert.equal(await count('user_games'), 2);
  const user = (await pool.query('SELECT library_synced_at FROM users')).rows[0];
  assert.notEqual(user.library_synced_at, null);
});

async function syncLibraryAndGame(cookie) {
  await post('/api/sync', cookie);
  return post('/api/sync/620', cookie);
}

test('POST /api/sync/620 stores achievements, rarity and unlocks', async () => {
  steamWith();
  const cookie = await signInSteamUser();
  const res = await syncLibraryAndGame(cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { isPrivate: false, achievementCount: 2, unlockedCount: 1 });

  const { rows } = await pool.query('SELECT api_name, source, hidden, global_pct FROM achievements ORDER BY api_name');
  assert.deepEqual(rows, [
    { api_name: 'ACH.SECRET', source: 'steam', hidden: true, global_pct: '0.004' },
    { api_name: 'ACH.SURVIVE_CONTAINER_RIDE', source: 'steam', hidden: false, global_pct: '92.400' },
  ]);
  const unlocks = await pool.query(
    `SELECT a.api_name, ua.unlocked_at FROM user_achievements ua JOIN achievements a ON a.id = ua.achievement_id`);
  assert.equal(unlocks.rows.length, 1);
  assert.equal(unlocks.rows[0].api_name, 'ACH.SURVIVE_CONTAINER_RIDE');
  assert.equal(unlocks.rows[0].unlocked_at.toISOString(), '2011-03-13T07:06:40.000Z');
});

test('syncing a game twice changes nothing', async () => {
  steamWith();
  const cookie = await signInSteamUser();
  await syncLibraryAndGame(cookie);
  const res = await post('/api/sync/620', cookie);
  assert.deepEqual(await res.json(), { isPrivate: false, achievementCount: 2, unlockedCount: 1 });
  assert.equal(await count('achievements'), 2);
  assert.equal(await count('user_achievements'), 1);
});

test('a second sync picks up a renamed achievement and a new unlock', async () => {
  steamWith();
  const cookie = await signInSteamUser();
  await syncLibraryAndGame(cookie);

  const schema = structuredClone(schemaBody);
  schema.game.availableGameStats.achievements[0].displayName = 'Wake Up Call (renamed)';
  const player = structuredClone(playerAchievementsBody);
  player.playerstats.achievements[1] = { apiname: 'ACH.SECRET', achieved: 1, unlocktime: 0 };
  steamWith({ GetSchemaForGame: { body: schema }, GetPlayerAchievements: { body: player } });
  const res = await post('/api/sync/620', cookie);
  assert.deepEqual(await res.json(), { isPrivate: false, achievementCount: 2, unlockedCount: 2 });

  const renamed = await pool.query(`SELECT name FROM achievements WHERE api_name = 'ACH.SURVIVE_CONTAINER_RIDE'`);
  assert.equal(renamed.rows[0].name, 'Wake Up Call (renamed)');
  const secret = await pool.query(
    `SELECT ua.unlocked_at FROM user_achievements ua JOIN achievements a ON a.id = ua.achievement_id
      WHERE a.api_name = 'ACH.SECRET'`);
  assert.equal(secret.rows[0].unlocked_at, null);
});

test('a game with no achievements syncs to zero and is marked synced', async () => {
  const cookie = await signInSteamUser();
  steamWith();
  await post('/api/sync', cookie);
  steamWith({
    GetSchemaForGame: { body: noAchievementsSchemaBody },
    GetGlobalAchievementPercentagesForApp: { status: 404, body: {} },
    GetPlayerAchievements: { status: 400, body: noStatsBody },
  });
  const res = await post('/api/sync/440', cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { isPrivate: false, achievementCount: 0, unlockedCount: 0 });
  const { rows } = await pool.query(
    `SELECT ug.last_synced_at FROM user_games ug JOIN games g ON g.id = ug.game_id WHERE g.steam_appid = 440`);
  assert.notEqual(rows[0].last_synced_at, null);
});

test('an achievement with an empty display name falls back to its api name', async () => {
  const schema = structuredClone(schemaBody);
  schema.game.availableGameStats.achievements[0].displayName = '';
  steamWith({ GetSchemaForGame: { body: schema } });
  const cookie = await signInSteamUser();
  const res = await syncLibraryAndGame(cookie);
  assert.equal(res.status, 200);
  const { rows } = await pool.query(`SELECT name FROM achievements WHERE api_name = 'ACH.SURVIVE_CONTAINER_RIDE'`);
  assert.equal(rows[0].name, 'ACH.SURVIVE_CONTAINER_RIDE');
});

test('hidden achievement progress answers isPrivate but still stores the schema', async () => {
  const cookie = await signInSteamUser();
  steamWith({ GetPlayerAchievements: { status: 403, body: privateAchievementsBody } });
  await post('/api/sync', cookie);
  const res = await post('/api/sync/620', cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { isPrivate: true, achievementCount: 2, unlockedCount: 0 });
  assert.equal(await count('achievements'), 2);

  // Unlocks stored earlier stay when a later sync finds the progress hidden.
  steamWith();
  await post('/api/sync/620', cookie);
  steamWith({ GetPlayerAchievements: { status: 403, body: privateAchievementsBody } });
  const again = await post('/api/sync/620', cookie);
  assert.deepEqual(await again.json(), { isPrivate: true, achievementCount: 2, unlockedCount: 1 });
});

test('a game the user does not own is 404 and never calls Steam', async () => {
  const fake = steamWith();
  const cookie = await signInSteamUser();
  const res = await post('/api/sync/999999', cookie);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'That game is not in your library. Sync your library first.' });
  assert.equal(fake.calls.length, 0);
});

test('a non-numeric or oversized app id is 400', async () => {
  const fake = steamWith();
  const cookie = await signInSteamUser();
  for (const id of ['abc', '0', '99999999999', '2147483648', '-5', '1.5']) {
    const res = await post(`/api/sync/${id}`, cookie);
    assert.equal(res.status, 400, id);
    assert.deepEqual(await res.json(), { error: 'Invalid app id' });
  }
  assert.equal(fake.calls.length, 0);
});

test('Steam being down is a 502 with a message and leaves the database unchanged', async () => {
  const cookie = await signInSteamUser();
  steamWith();
  await syncLibraryAndGame(cookie);
  steamWith({ GetSchemaForGame: { status: 500, body: {} } });
  const res = await post('/api/sync/620', cookie);
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: 'Steam did not respond. Try again in a moment.' });
  assert.equal(await count('achievements'), 2);
  assert.equal(await count('user_achievements'), 1);

  // Library sync too: the profile name must not change when the games call fails.
  steamWith({ GetOwnedGames: { status: 500, body: {} }, GetPlayerSummaries: { body: { response: { players: [{ personaname: 'Changed' }] } } } });
  const lib = await post('/api/sync', cookie);
  assert.equal(lib.status, 502);
  assert.equal((await pool.query('SELECT display_name FROM users')).rows[0].display_name, 'Tad');
});

test('a rate limit is a 503 with a message', async () => {
  const cookie = await signInSteamUser();
  steamWith({ GetOwnedGames: { status: 429, body: {} } });
  const res = await post('/api/sync', cookie);
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: 'Steam is rate limiting requests. Wait a minute and try again.' });
});

test('a rejected key is a 502 with a message', async () => {
  const cookie = await signInSteamUser();
  steamWith({ GetOwnedGames: { status: 403, body: {} } });
  const res = await post('/api/sync', cookie);
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: "Steam rejected this server's API key" });
});

test('a missing STEAM_API_KEY is a 503 saying sync is not set up', async (t) => {
  t.after(() => { config.steamApiKey = 'test-key'; });
  config.steamApiKey = '';
  steamWith();
  const cookie = await signInSteamUser();
  const res = await post('/api/sync', cookie);
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: 'Steam sync is not set up on this server yet' });
});

test("one user cannot see or change another user's sync", async () => {
  const first = await signInSteamUser();
  steamWith();
  await post('/api/sync', first);

  const second = await signInSteamUser(OTHER_STEAM_ID);
  const other = structuredClone(ownedGamesBody);
  other.response.games = [{ appid: 730, name: 'Counter-Strike 2', playtime_forever: 5, img_icon_url: '' }];
  steamWith({ GetOwnedGames: { body: other } });
  assert.equal((await post('/api/sync', second)).status, 200);

  const rows = await pool.query(
    `SELECT u.steam_id, g.steam_appid FROM user_games ug
       JOIN users u ON u.id = ug.user_id JOIN games g ON g.id = ug.game_id ORDER BY u.steam_id, g.steam_appid`);
  assert.deepEqual(rows.rows, [
    { steam_id: STEAM_ID, steam_appid: 440 }, { steam_id: STEAM_ID, steam_appid: 620 },
    { steam_id: OTHER_STEAM_ID, steam_appid: 730 },
  ]);
  // The second user does not own 620, even though the first one synced it.
  assert.equal((await post('/api/sync/620', second)).status, 404);
});
