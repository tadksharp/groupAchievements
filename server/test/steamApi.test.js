// Unit tests for the Steam Web API client. Steam is faked through fetchImpl.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../src/env.js';
import {
  SteamApiError, getPlayerSummary, getOwnedGames, getGameSchema, getGlobalPercentages, getPlayerAchievements,
} from '../src/steamApi.js';
import {
  fakeSteam, summaryBody, ownedGamesBody, privateOwnedGamesBody, schemaBody, noAchievementsSchemaBody,
  percentagesBody, playerAchievementsBody, privateAchievementsBody, noStatsBody,
} from './steamFixtures.js';

const STEAM_ID = '76561198000000001';
let oldKey;
before(() => { oldKey = config.steamApiKey; config.steamApiKey = 'test-key'; });
after(() => { config.steamApiKey = oldKey; });

const rejectsWith = (promise, kind) =>
  assert.rejects(promise, (err) => err instanceof SteamApiError && err.kind === kind);

test('getOwnedGames maps appid, name, minutes and builds the icon URL', async () => {
  const fake = fakeSteam({ GetOwnedGames: { body: ownedGamesBody } });
  assert.deepEqual(await getOwnedGames(STEAM_ID, fake), [
    { appId: 620, name: 'Portal 2', playtimeMinutes: 754,
      iconUrl: 'https://media.steampowered.com/steamcommunity/public/images/apps/620/2e478fc6874d06ae5baf0d147f6f21203291aa02.jpg' },
    { appId: 440, name: 'Team Fortress 2', playtimeMinutes: 0, iconUrl: null },
  ]);
});

test('getOwnedGames sends key, steamid, include_appinfo and include_played_free_games', async () => {
  const fake = fakeSteam({ GetOwnedGames: { body: ownedGamesBody } });
  await getOwnedGames(STEAM_ID, fake);
  const url = new URL(fake.calls[0]);
  assert.equal(url.origin + url.pathname, 'https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/');
  assert.equal(url.searchParams.get('key'), 'test-key');
  assert.equal(url.searchParams.get('steamid'), STEAM_ID);
  assert.equal(url.searchParams.get('include_appinfo'), '1');
  assert.equal(url.searchParams.get('include_played_free_games'), '1');
});

test('getOwnedGames returns null when the games list is hidden', async () => {
  const fake = fakeSteam({ GetOwnedGames: { body: privateOwnedGamesBody } });
  assert.equal(await getOwnedGames(STEAM_ID, fake), null);
});

test('getPlayerSummary returns name and avatar, or null when Steam knows no such player', async () => {
  const found = fakeSteam({ GetPlayerSummaries: { body: summaryBody } });
  assert.deepEqual(await getPlayerSummary(STEAM_ID, found), {
    displayName: 'Tad', avatarUrl: 'https://avatars.steamstatic.com/abc_full.jpg',
  });
  const missing = fakeSteam({ GetPlayerSummaries: { body: { response: { players: [] } } } });
  assert.equal(await getPlayerSummary(STEAM_ID, missing), null);
});

test('getGameSchema maps achievements; hidden ones get an empty description', async () => {
  const fake = fakeSteam({ GetSchemaForGame: { body: schemaBody } });
  assert.deepEqual(await getGameSchema(620, fake), [
    { apiName: 'ACH.SURVIVE_CONTAINER_RIDE', name: 'Wake Up Call', description: 'Survive the manual override',
      hidden: false, iconUrl: 'https://cdn.example/a.jpg' },
    { apiName: 'ACH.SECRET', name: 'Secret', description: '', hidden: true, iconUrl: 'https://cdn.example/s.jpg' },
  ]);
  const url = new URL(fake.calls[0]);
  assert.equal(url.searchParams.get('appid'), '620');
  assert.equal(url.searchParams.get('l'), 'english');
});

test('getGameSchema returns [] for a game without achievements', async () => {
  const fake = fakeSteam({ GetSchemaForGame: { body: noAchievementsSchemaBody } });
  assert.deepEqual(await getGameSchema(620, fake), []);
});

test('getGlobalPercentages accepts string and number percents', async () => {
  const fake = fakeSteam({ GetGlobalAchievementPercentagesForApp: { body: percentagesBody } });
  const map = await getGlobalPercentages(620, fake);
  assert.equal(map.get('ACH.SURVIVE_CONTAINER_RIDE'), 92.4);
  assert.equal(map.get('ACH.SECRET'), 0.004);
  assert.equal(new URL(fake.calls[0]).searchParams.get('gameid'), '620');
});

test('getGlobalPercentages returns an empty Map when Steam answers 403', async () => {
  const fake = fakeSteam({ GetGlobalAchievementPercentagesForApp: { status: 403, body: {} } });
  const map = await getGlobalPercentages(620, fake);
  assert.equal(map.size, 0);
});

test('getGlobalPercentages still rejects as unavailable on a 500', async () => {
  const fake = fakeSteam({ GetGlobalAchievementPercentagesForApp: { status: 500, body: {} } });
  await rejectsWith(getGlobalPercentages(620, fake), 'unavailable');
});

test('getPlayerAchievements returns only unlocked ones; unlocktime 0 gives null', async () => {
  const body = structuredClone(playerAchievementsBody);
  body.playerstats.achievements.push({ apiname: 'ACH.NO_TIME', achieved: 1, unlocktime: 0 });
  const fake = fakeSteam({ GetPlayerAchievements: { body } });
  assert.deepEqual(await getPlayerAchievements(STEAM_ID, 620, fake), [
    { apiName: 'ACH.SURVIVE_CONTAINER_RIDE', unlockedAt: new Date(1300000000 * 1000) },
    { apiName: 'ACH.NO_TIME', unlockedAt: null },
  ]);
  const url = new URL(fake.calls[0]);
  assert.equal(url.searchParams.get('steamid'), STEAM_ID);
  assert.equal(url.searchParams.get('appid'), '620');
});

test('getPlayerAchievements returns null for a private profile (403 + error)', async () => {
  const fake = fakeSteam({ GetPlayerAchievements: { status: 403, body: privateAchievementsBody } });
  assert.equal(await getPlayerAchievements(STEAM_ID, 620, fake), null);
});

test('getPlayerAchievements returns [] when the app has no stats (400)', async () => {
  const fake = fakeSteam({ GetPlayerAchievements: { status: 400, body: noStatsBody } });
  assert.deepEqual(await getPlayerAchievements(STEAM_ID, 620, fake), []);
});

test('a 403 without a playerstats error is a bad key', async () => {
  const fake = fakeSteam({ GetOwnedGames: { status: 403, body: {} } });
  await rejectsWith(getOwnedGames(STEAM_ID, fake), 'bad_key');
});

test('429 is reported as rate_limited', async () => {
  const fake = fakeSteam({ GetOwnedGames: { status: 429, body: {} } });
  await rejectsWith(getOwnedGames(STEAM_ID, fake), 'rate_limited');
});

test('a network failure is reported as unavailable and the message hides the key', async () => {
  const fetchImpl = async () => { throw new Error('connect ECONNREFUSED https://api.steampowered.com/x?key=test-key'); };
  await assert.rejects(getOwnedGames(STEAM_ID, fetchImpl), (err) =>
    err instanceof SteamApiError && err.kind === 'unavailable' && !err.message.includes('test-key'));
});

test('a 200 with a non-JSON body is reported as unavailable, not as private', async () => {
  const fake = fakeSteam({ GetOwnedGames: { body: '<html>Service Unavailable</html>' } });
  await rejectsWith(getOwnedGames(STEAM_ID, fake), 'unavailable');
});

test('an unexpected status from GetOwnedGames is unavailable, not private', async () => {
  const fake = fakeSteam({ GetOwnedGames: { status: 404, body: {} } });
  await rejectsWith(getOwnedGames(STEAM_ID, fake), 'unavailable');
});

test('GetSchemaForGame treats 400 as no achievements and 404 as unavailable', async () => {
  const none = fakeSteam({ GetSchemaForGame: { status: 400, body: {} } });
  assert.deepEqual(await getGameSchema(620, none), []);
  const missing = fakeSteam({ GetSchemaForGame: { status: 404, body: {} } });
  await rejectsWith(getGameSchema(620, missing), 'unavailable');
});

test('a public account with zero games gives an empty list', async () => {
  const fake = fakeSteam({ GetOwnedGames: { body: { response: { game_count: 0 } } } });
  assert.deepEqual(await getOwnedGames(STEAM_ID, fake), []);
});

test('achieved and hidden sent as strings are understood', async () => {
  const schema = fakeSteam({ GetSchemaForGame: { body: { game: { availableGameStats: { achievements: [
    { name: 'A', displayName: 'A', hidden: '1' }] } } } } });
  assert.equal((await getGameSchema(620, schema))[0].hidden, true);
  const player = fakeSteam({ GetPlayerAchievements: { body: { playerstats: { achievements: [
    { apiname: 'A', achieved: '1', unlocktime: '1300000000' }, { apiname: 'B', achieved: '0', unlocktime: '0' }] } } } });
  assert.deepEqual(await getPlayerAchievements(STEAM_ID, 620, player),
    [{ apiName: 'A', unlockedAt: new Date(1300000000 * 1000) }]);
});

test('an unexpected shape (a list that is not an array) is a Steam error, not a crash', async () => {
  const schema = fakeSteam({ GetSchemaForGame: { body: { game: { availableGameStats: { achievements: { oops: 1 } } } } } });
  await rejectsWith(getGameSchema(620, schema), 'unavailable');
  const player = fakeSteam({ GetPlayerAchievements: { body: { playerstats: { achievements: 'none' } } } });
  await rejectsWith(getPlayerAchievements(STEAM_ID, 620, player), 'unavailable');
  const percents = fakeSteam({ GetGlobalAchievementPercentagesForApp: { body: { achievementpercentages: { achievements: 5 } } } });
  await rejectsWith(getGlobalPercentages(620, percents), 'unavailable'); // the sync treats rarity as optional and catches this
  const players = fakeSteam({ GetPlayerSummaries: { body: { response: { players: 'x' } } } });
  await rejectsWith(getPlayerSummary(STEAM_ID, players), 'unavailable');
  const owned = fakeSteam({ GetOwnedGames: { body: { response: { game_count: 1, games: 'oops' } } } });
  await rejectsWith(getOwnedGames(STEAM_ID, owned), 'unavailable');
  // An absent list is just empty.
  assert.deepEqual(await getGameSchema(620, fakeSteam({ GetSchemaForGame: { body: noAchievementsSchemaBody } })), []);
});

test('a timeout while reading the body is unavailable', async () => {
  const fetchImpl = async () => ({ status: 200, ok: true, text: async () => { throw new Error('aborted'); } });
  await rejectsWith(getOwnedGames(STEAM_ID, fetchImpl), 'unavailable');
});

test('with no STEAM_API_KEY every call rejects as not_configured without calling Steam', async (t) => {
  t.after(() => { config.steamApiKey = 'test-key'; });
  config.steamApiKey = '';
  const fake = fakeSteam({});
  await rejectsWith(getPlayerSummary(STEAM_ID, fake), 'not_configured');
  await rejectsWith(getOwnedGames(STEAM_ID, fake), 'not_configured');
  await rejectsWith(getGameSchema(620, fake), 'not_configured');
  await rejectsWith(getGlobalPercentages(620, fake), 'not_configured');
  await rejectsWith(getPlayerAchievements(STEAM_ID, 620, fake), 'not_configured');
  assert.equal(fake.calls.length, 0);
});

test('owned games that are null or lack a usable app id are skipped', async () => {
  const body = { response: { game_count: 4, games: [null, { name: 'No id' }, { appid: 'x', name: 'Text id' }, { appid: 620, name: 'Portal 2' }] } };
  const games = await getOwnedGames(STEAM_ID, fakeSteam({ GetOwnedGames: { body } }));
  assert.deepEqual(games.map((g) => g.appId), [620]);
});

test('schema and unlock entries that are null or lack an api name are skipped', async () => {
  const schemaWith = { game: { availableGameStats: { achievements: [null, { displayName: 'Nameless' }, { name: 'OK', displayName: 'Ok' }] } } };
  const schema = await getGameSchema(620, fakeSteam({ GetSchemaForGame: { body: schemaWith } }));
  assert.deepEqual(schema.map((a) => a.apiName), ['OK']);
  const playerWith = { playerstats: { achievements: [null, { achieved: 1 }, { apiname: 'OK', achieved: 1, unlocktime: 5 }] } };
  const unlocks = await getPlayerAchievements(STEAM_ID, 620, fakeSteam({ GetPlayerAchievements: { body: playerWith } }));
  assert.deepEqual(unlocks.map((a) => a.apiName), ['OK']);
});
