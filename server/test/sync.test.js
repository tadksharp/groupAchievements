// Route tests for POST /api/sync and POST /api/sync/:appId. Steam is faked with app.set('steamFetch', ...).
import { test, before, beforeEach, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { config } from '../src/env.js';
import { pool } from '../src/db.js';
import { runSeed } from '../src/seed.js';
import { startTestServer, resetDatabase, cookieFrom, createSteamUserSession } from './helpers.js';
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
  return (await createSteamUserSession(steamId)).cookie;
}
async function signInDemo() {
  const res = await fetch(`${server.url}/api/auth/demo`, { method: 'POST' });
  return cookieFrom(res);
}

const postNow = (path, cookie) =>
  fetch(`${server.url}${path}`, { method: 'POST', headers: cookie ? { cookie } : {} });
// Most tests sync the same thing twice, so `post` first pretends the last sync was an hour ago (the cooldown tests use postNow).
async function post(path, cookie) {
  await pool.query("UPDATE users SET library_synced_at = now() - interval '1 hour' WHERE library_synced_at IS NOT NULL");
  await pool.query("UPDATE user_games SET last_synced_at = now() - interval '1 hour' WHERE last_synced_at IS NOT NULL");
  return postNow(path, cookie);
}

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

test('a private library sync starts the cooldown: an immediate second sync is 429', async () => {
  const cookie = await signInSteamUser();
  steamWith({ GetOwnedGames: { body: privateOwnedGamesBody } });
  const first = await postNow('/api/sync', cookie);
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { isPrivate: true, gameCount: 0 });
  assert.equal((await postNow('/api/sync', cookie)).status, 429);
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
  // Hidden progress must not mark the game as synced (the Library would show 0% as fact).
  const synced = await pool.query(
    `SELECT ug.last_synced_at FROM user_games ug JOIN games g ON g.id = ug.game_id WHERE g.steam_appid = 620`);
  assert.equal(synced.rows[0].last_synced_at, null);

  // Unlocks stored earlier stay when a later sync finds the progress hidden.
  steamWith();
  await post('/api/sync/620', cookie);
  steamWith({ GetPlayerAchievements: { status: 403, body: privateAchievementsBody } });
  const again = await post('/api/sync/620', cookie);
  assert.deepEqual(await again.json(), { isPrivate: true, achievementCount: 2, unlockedCount: 1 });
});

test('a failed rarity call does not fail the game sync', async () => {
  steamWith({ GetGlobalAchievementPercentagesForApp: { status: 500, body: {} } });
  const cookie = await signInSteamUser();
  const res = await syncLibraryAndGame(cookie);
  assert.equal(res.status, 200);
  assert.equal(await count('achievements'), 2);
  const { rows } = await pool.query('SELECT global_pct FROM achievements');
  assert.deepEqual(rows, [{ global_pct: null }, { global_pct: null }]);
});

test('a sync without rarity keeps the stored percentages', async () => {
  steamWith();
  const cookie = await signInSteamUser();
  await syncLibraryAndGame(cookie);
  steamWith({ GetGlobalAchievementPercentagesForApp: { status: 403, body: {} } });
  assert.equal((await post('/api/sync/620', cookie)).status, 200);
  const { rows } = await pool.query(`SELECT global_pct FROM achievements WHERE api_name = 'ACH.SURVIVE_CONTAINER_RIDE'`);
  assert.equal(rows[0].global_pct, '92.400');
});

test('global_pct is NULL for an achievement Steam gave no percentage for', async () => {
  const percentages = { achievementpercentages: { achievements: [{ name: 'ACH.SURVIVE_CONTAINER_RIDE', percent: '50' }] } };
  steamWith({ GetGlobalAchievementPercentagesForApp: { body: percentages } });
  const cookie = await signInSteamUser();
  await syncLibraryAndGame(cookie);
  const { rows } = await pool.query('SELECT api_name, global_pct FROM achievements ORDER BY api_name');
  assert.deepEqual(rows, [
    { api_name: 'ACH.SECRET', global_pct: null },
    { api_name: 'ACH.SURVIVE_CONTAINER_RIDE', global_pct: '50.000' },
  ]);
});

test('a duplicate app id from Steam is stored once', async () => {
  const dup = structuredClone(ownedGamesBody);
  dup.response.games.push({ appid: 620, name: 'Portal 2 again', playtime_forever: 1, img_icon_url: '' });
  steamWith({ GetOwnedGames: { body: dup } });
  const res = await post('/api/sync', await signInSteamUser());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { isPrivate: false, gameCount: 2 });
  assert.equal(await count('games'), 2);
  assert.equal(await count('user_games'), 2);
});

test('an achievement without an api name is skipped', async () => {
  const schema = structuredClone(schemaBody);
  schema.game.availableGameStats.achievements.push({ displayName: 'Nameless', hidden: 0 });
  steamWith({ GetSchemaForGame: { body: schema } });
  const res = await syncLibraryAndGame(await signInSteamUser());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { isPrivate: false, achievementCount: 2, unlockedCount: 1 });
});

test('two achievements with the same api name after cutting are stored once', async () => {
  const schema = structuredClone(schemaBody);
  const long = 'X'.repeat(128);
  schema.game.availableGameStats.achievements.push(
    { name: `${long}1`, displayName: 'One', hidden: 0 }, { name: `${long}2`, displayName: 'Two', hidden: 0 });
  steamWith({ GetSchemaForGame: { body: schema } });
  const res = await syncLibraryAndGame(await signInSteamUser());
  assert.equal(res.status, 200);
  assert.equal(await count('achievements'), 3);
});

test('a failed profile lookup does not fail the library sync', async () => {
  const cookie = await signInSteamUser();
  steamWith();
  await post('/api/sync', cookie);
  steamWith({ GetPlayerSummaries: { status: 500, body: {} } });
  const res = await post('/api/sync', cookie);
  assert.equal(res.status, 200);
  assert.equal(await count('games'), 2);
  assert.equal((await pool.query('SELECT display_name FROM users')).rows[0].display_name, 'Tad');
});

test('a 2,000-game library syncs in one request', async () => {
  const games = Array.from({ length: 2000 }, (_, i) => ({ appid: 1000 + i, name: `Game ${i}`, playtime_forever: i, img_icon_url: '' }));
  steamWith({ GetOwnedGames: { body: { response: { game_count: 2000, games } } } });
  const res = await post('/api/sync', await signInSteamUser());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { isPrivate: false, gameCount: 2000 });
  assert.equal(await count('games'), 2000);
  assert.equal(await count('user_games'), 2000);
});

test('very long and non-ASCII names are stored truncated', async () => {
  const long = { response: { game_count: 1, games: [{ appid: 7, name: '🎮'.repeat(300), playtime_forever: 0, img_icon_url: '' }] } };
  steamWith({ GetOwnedGames: { body: long }, GetPlayerSummaries: { body: { response: { players: [{ personaname: '🎮'.repeat(100) }] } } } });
  const res = await post('/api/sync', await signInSteamUser());
  assert.equal(res.status, 200);
  assert.equal((await pool.query('SELECT char_length(name) AS n FROM games')).rows[0].n, 200);
  assert.equal((await pool.query('SELECT char_length(display_name) AS n FROM users')).rows[0].n, 64);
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
  const text = await res.text();
  assert.deepEqual(JSON.parse(text), { error: "Steam rejected this server's API key" });
  assert.ok(!text.includes('test-key')); // the key never reaches a response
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

test('a second library sync inside 60 seconds is 429 and never calls Steam', async () => {
  const cookie = await signInSteamUser();
  const fake = steamWith();
  assert.equal((await postNow('/api/sync', cookie)).status, 200);
  const calls = fake.calls.length;
  const res = await postNow('/api/sync', cookie);
  assert.equal(res.status, 429);
  const body = await res.json();
  assert.match(body.error, /^Synced a moment ago\. Try again in \d+ seconds\.$/);
  const wait = Number(res.headers.get('retry-after'));
  assert.ok(wait >= 1 && wait <= 60, `Retry-After was ${wait}`);
  assert.equal(body.error, `Synced a moment ago. Try again in ${wait} seconds.`);
  assert.equal(fake.calls.length, calls);
  // 61 seconds later it works again.
  await pool.query("UPDATE users SET library_synced_at = now() - interval '61 seconds'");
  assert.equal((await postNow('/api/sync', cookie)).status, 200);
});

test('a second sync of the same game inside 30 seconds is 429, a different game is not', async () => {
  const cookie = await signInSteamUser();
  const fake = steamWith();
  await post('/api/sync', cookie);
  assert.equal((await postNow('/api/sync/620', cookie)).status, 200);
  const calls = fake.calls.length;
  const again = await postNow('/api/sync/620', cookie);
  assert.equal(again.status, 429);
  const wait = Number(again.headers.get('retry-after'));
  assert.ok(wait >= 1 && wait <= 30, `Retry-After was ${wait}`);
  assert.equal((await again.json()).error, `Synced a moment ago. Try again in ${wait} seconds.`);
  assert.equal(fake.calls.length, calls);
  // "Sync all games" goes through different games one after another: game 440 is not blocked by 620.
  assert.equal((await postNow('/api/sync/440', cookie)).status, 200);
  await pool.query("UPDATE user_games SET last_synced_at = now() - interval '31 seconds'");
  assert.equal((await postNow('/api/sync/620', cookie)).status, 200);
});

test('a first-ever sync is never blocked, and one user does not block another', async () => {
  steamWith();
  const first = await signInSteamUser();
  assert.equal((await postNow('/api/sync', first)).status, 200);
  const second = await signInSteamUser(OTHER_STEAM_ID);
  assert.equal((await postNow('/api/sync', second)).status, 200);
});

test('a duplicate api name in the schema or the unlocks is stored once, and the last duplicate wins', async () => {
  const schema = structuredClone(schemaBody);
  schema.game.availableGameStats.achievements.push({ name: 'ACH.SECRET', displayName: 'Secret v2', hidden: 1 });
  const player = structuredClone(playerAchievementsBody);
  player.playerstats.achievements.push({ apiname: 'ACH.SURVIVE_CONTAINER_RIDE', achieved: 1, unlocktime: 1300000000 });
  steamWith({ GetSchemaForGame: { body: schema }, GetPlayerAchievements: { body: player } });
  const res = await syncLibraryAndGame(await signInSteamUser());
  assert.equal(res.status, 200);
  assert.equal(await count('achievements'), 2);
  assert.equal((await pool.query(`SELECT name FROM achievements WHERE api_name = 'ACH.SECRET'`)).rows[0].name, 'Secret v2');
  assert.equal(await count('user_achievements'), 1);
});

test('games are upserted in app id order, whatever order Steam sends them', async () => {
  const shuffled = { response: { game_count: 3, games: [
    { appid: 730, name: 'C', playtime_forever: 0, img_icon_url: '' }, { appid: 10, name: 'A', playtime_forever: 0, img_icon_url: '' },
    { appid: 440, name: 'B', playtime_forever: 0, img_icon_url: '' }] } };
  steamWith({ GetOwnedGames: { body: shuffled } });
  await post('/api/sync', await signInSteamUser());
  assert.deepEqual((await pool.query('SELECT steam_appid FROM games ORDER BY id')).rows.map((r) => r.steam_appid), [10, 440, 730]);
});

test('a missing persona name keeps the stored display name', async () => {
  const cookie = await signInSteamUser();
  steamWith();
  await post('/api/sync', cookie);
  steamWith({ GetPlayerSummaries: { body: { response: { players: [{ steamid: STEAM_ID, avatarfull: 'https://avatars.steamstatic.com/new.jpg' }] } } } });
  assert.equal((await post('/api/sync', cookie)).status, 200);
  const user = (await pool.query('SELECT display_name, avatar_url FROM users')).rows[0];
  assert.deepEqual(user, { display_name: 'Tad', avatar_url: 'https://avatars.steamstatic.com/new.jpg' });
});

test('a non-array games list from Steam is a 502 and stores nothing', async () => {
  steamWith({ GetOwnedGames: { body: { response: { game_count: 1, games: 'oops' } } } });
  const res = await post('/api/sync', await signInSteamUser());
  assert.equal(res.status, 502);
  assert.equal(await count('games'), 0);
});

test('POST /api/sync as a sample player is 400 and never calls Steam', async () => {
  await runSeed(pool);
  const fake = steamWith();
  const login = await fetch(`${server.url}/api/auth/demo`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ persona: 'player' }),
  });
  const cookie = cookieFrom(login);
  for (const path of ['/api/sync', '/api/sync/620']) {
    const res = await post(path, cookie);
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'The demo account uses sample data and cannot sync with Steam' });
  }
  assert.equal(fake.calls.length, 0);
});
