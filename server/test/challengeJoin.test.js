// Route tests for joining and leaving challenges, completion stamping, and the viewer-aware challenge detail.
import { test, before, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { config } from '../src/env.js';
import { pool } from '../src/db.js';
import { startTestServer, resetDatabase, createSteamUserSession } from './helpers.js';
import { fakeSteam, schemaBody, playerAchievementsBody, privateAchievementsBody } from './steamFixtures.js';

let server;
let oldKey;
before(async () => {
  await resetDatabase();
  oldKey = config.steamApiKey;
  config.steamApiKey = 'test-key';
  server = await startTestServer(app);
});
beforeEach(() => pool.query('TRUNCATE users, games RESTART IDENTITY CASCADE'));
afterEach(() => {
  app.set('steamFetch', undefined);
});
after(async () => {
  config.steamApiKey = oldKey;
  await server.close();
  await pool.end();
});

const call = (method, path, cookie, body) =>
  fetch(`${server.url}/api${path}`, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
const join = (id, cookie) => call('POST', `/challenges/${id}/join`, cookie);
const leave = (id, cookie) => call('DELETE', `/challenges/${id}/join`, cookie);

async function insertGame(appId) {
  const { rows } = await pool.query(`INSERT INTO games (kind, steam_appid, name) VALUES ('steam', $1, $2) RETURNING id`, [appId, `Game ${appId}`]);
  return rows[0].id;
}
async function insertAchievement(gameId, apiName) {
  const { rows } = await pool.query(
    `INSERT INTO achievements (game_id, source, api_name, name) VALUES ($1, 'steam', $2, 'A') RETURNING id`,
    [gameId, apiName],
  );
  return rows[0].id;
}
async function insertChallenge(creatorId, achievementIds = [], { isPublic = true } = {}) {
  const { rows } = await pool.query(`INSERT INTO challenges (creator_id, name, is_public) VALUES ($1, 'C', $2) RETURNING id`, [creatorId, isPublic]);
  for (const [position, achievementId] of achievementIds.entries()) {
    await pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position) VALUES ($1, $2, $3)', [rows[0].id, achievementId, position]);
  }
  return rows[0].id;
}
const unlock = (userId, achievementId) =>
  pool.query('INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)', [userId, achievementId]);
const addParticipant = (challengeId, userId) =>
  pool.query('INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2)', [challengeId, userId]);
const participants = async (challengeId) =>
  (await pool.query('SELECT user_id, joined_at, completed_at FROM challenge_participants WHERE challenge_id = $1 ORDER BY user_id', [challengeId])).rows;
const ownGame = (userId, gameId) => pool.query('INSERT INTO user_games (user_id, game_id) VALUES ($1, $2)', [userId, gameId]);

test('signed out is 401 for join and leave, and a bad id is 400', async () => {
  assert.equal((await join(1, null)).status, 401);
  assert.equal((await leave(1, null)).status, 401);
  const me = await createSteamUserSession('76561198000000001');
  for (const res of [await join('abc', me.cookie), await leave('abc', me.cookie)]) {
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'Invalid challenge id' });
  }
});

test('joining a public challenge returns it with joined true and participantCount 1', async () => {
  const creator = await createSteamUserSession('76561198000000001');
  const me = await createSteamUserSession('76561198000000002');
  const c = await insertChallenge(creator.userId);
  const res = await join(c, me.cookie);
  assert.equal(res.status, 200);
  const { challenge } = await res.json();
  assert.equal(challenge.id, c);
  assert.equal(challenge.joined, true);
  assert.equal(challenge.participantCount, 1);
  assert.ok(!Number.isNaN(Date.parse(challenge.joinedAt)));
  assert.equal(challenge.completedAt, null);
});

test('joining twice keeps one row and the first joinedAt', async () => {
  const creator = await createSteamUserSession('76561198000000001');
  const me = await createSteamUserSession('76561198000000002');
  const c = await insertChallenge(creator.userId);
  const first = (await (await join(c, me.cookie)).json()).challenge;
  const second = (await (await join(c, me.cookie)).json()).challenge;
  assert.equal(second.joinedAt, first.joinedAt);
  assert.equal(second.participantCount, 1);
  assert.equal((await participants(c)).length, 1);
  assert.equal((await participants(c))[0].joined_at.toISOString(), first.joinedAt);
});

test('joining a challenge I have already finished sets completedAt at once', async () => {
  const creator = await createSteamUserSession('76561198000000001');
  const me = await createSteamUserSession('76561198000000002');
  const a = await insertAchievement(await insertGame(10), 'ach0');
  const c = await insertChallenge(creator.userId, [a]);
  await unlock(me.userId, a);
  const { challenge } = await (await join(c, me.cookie)).json();
  assert.notEqual(challenge.completedAt, null);
  assert.equal(challenge.unlockedCount, 1);
});

test('a stranger cannot join a private challenge (404), and no row is created', async () => {
  const creator = await createSteamUserSession('76561198000000001');
  const me = await createSteamUserSession('76561198000000002');
  const c = await insertChallenge(creator.userId, [], { isPublic: false });
  const res = await join(c, me.cookie);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'Challenge not found' });
  assert.equal((await participants(c)).length, 0);
  assert.equal((await join(999999, me.cookie)).status, 404);
});

test('the creator can join their own private challenge', async () => {
  const creator = await createSteamUserSession('76561198000000001');
  const c = await insertChallenge(creator.userId, [], { isPublic: false });
  const res = await join(c, creator.cookie);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).challenge.joined, true);
});

test('leaving removes only my participation', async () => {
  const creator = await createSteamUserSession('76561198000000001');
  const me = await createSteamUserSession('76561198000000002');
  const c = await insertChallenge(creator.userId);
  await addParticipant(c, creator.userId);
  await addParticipant(c, me.userId);
  const res = await leave(c, me.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.deepEqual((await participants(c)).map((p) => p.user_id), [creator.userId]);
});

test('leaving a challenge I never joined is still 200', async () => {
  const creator = await createSteamUserSession('76561198000000001');
  const me = await createSteamUserSession('76561198000000002');
  const c = await insertChallenge(creator.userId);
  const res = await leave(c, me.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test('a participant can still read a challenge after it is made private; a stranger gets 404', async () => {
  const creator = await createSteamUserSession('76561198000000001');
  const member = await createSteamUserSession('76561198000000002');
  const stranger = await createSteamUserSession('76561198000000003');
  const c = await insertChallenge(creator.userId);
  await join(c, member.cookie);
  await pool.query('UPDATE challenges SET is_public = false WHERE id = $1', [c]);
  assert.equal((await call('GET', `/challenges/${c}`, member.cookie)).status, 200);
  assert.equal((await call('GET', `/challenges/${c}`, stranger.cookie)).status, 404);
  // Reading is allowed, writing is not: a participant is not the creator.
  assert.equal((await call('PATCH', `/challenges/${c}`, member.cookie, { name: 'X' })).status, 403);
});

test("detail shows my own joined, completedAt and unlockedCount, not another participant's", async () => {
  const creator = await createSteamUserSession('76561198000000001');
  const me = await createSteamUserSession('76561198000000002');
  const other = await createSteamUserSession('76561198000000003');
  const game = await insertGame(10);
  const [a, b] = [await insertAchievement(game, 'ach0'), await insertAchievement(game, 'ach1')];
  const c = await insertChallenge(creator.userId, [a, b]);
  await addParticipant(c, me.userId);
  await addParticipant(c, other.userId);
  await unlock(other.userId, a);
  await unlock(other.userId, b);
  await unlock(me.userId, a);
  await pool.query('UPDATE challenge_participants SET completed_at = now() WHERE user_id = $1', [other.userId]);

  const { challenge } = await (await call('GET', `/challenges/${c}`, me.cookie)).json();
  assert.equal(challenge.joined, true);
  assert.equal(challenge.completedAt, null);
  assert.equal(challenge.itemCount, 2);
  assert.equal(challenge.unlockedCount, 1);
  assert.equal(challenge.participantCount, 2);

  const seenByCreator = (await (await call('GET', `/challenges/${c}`, creator.cookie)).json()).challenge;
  assert.equal(seenByCreator.joined, false);
  assert.equal(seenByCreator.joinedAt, null);
  assert.equal(seenByCreator.unlockedCount, 0);
});

test('each item says whether its game is in my library', async () => {
  const creator = await createSteamUserSession('76561198000000001');
  const me = await createSteamUserSession('76561198000000002');
  const owned = await insertGame(10);
  const notOwned = await insertGame(20);
  const c = await insertChallenge(creator.userId, [await insertAchievement(owned, 'a'), await insertAchievement(notOwned, 'b')]);
  await ownGame(me.userId, owned);
  const { challenge } = await (await call('GET', `/challenges/${c}`, me.cookie)).json();
  assert.deepEqual(challenge.items.map((i) => i.inLibrary), [true, false]);
});

test('an item of a mod game counts as in my library when I own the parent game', async () => {
  const creator = await createSteamUserSession('76561198000000001');
  const me = await createSteamUserSession('76561198000000002');
  const parent = await insertGame(10);
  const mod = (await pool.query(`INSERT INTO games (kind, name, parent_game_id) VALUES ('mod', 'Mod', $1) RETURNING id`, [parent])).rows[0].id;
  const modAch = (await pool.query(`INSERT INTO achievements (game_id, source, api_name, name) VALUES ($1, 'mod', 'm0', 'M') RETURNING id`, [mod])).rows[0].id;
  const c = await insertChallenge(creator.userId, [modAch]);
  await ownGame(me.userId, parent);
  const { challenge } = await (await call('GET', `/challenges/${c}`, me.cookie)).json();
  assert.deepEqual(challenge.items.map((i) => i.inLibrary), [true]);
});

// Gives the user game 620 with the schema's two achievements and returns the id of the first ('ACH.SURVIVE_CONTAINER_RIDE').
async function setUpSyncedGame(userId) {
  const game = await insertGame(620);
  await ownGame(userId, game);
  return insertAchievement(game, 'ACH.SURVIVE_CONTAINER_RIDE');
}
const syncGame = (cookie) => call('POST', '/sync/620', cookie);
const completedOf = async (challengeId, userId) =>
  (await pool.query('SELECT completed_at FROM challenge_participants WHERE challenge_id = $1 AND user_id = $2', [challengeId, userId])).rows[0].completed_at;

test('a sync that unlocks my last missing achievement completes the challenge', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const a = await setUpSyncedGame(me.userId);
  const c = await insertChallenge(me.userId, [a]);
  await join(c, me.cookie);
  assert.equal(await completedOf(c, me.userId), null);

  app.set('steamFetch', fakeSteam({ GetSchemaForGame: { body: schemaBody }, GetPlayerAchievements: { body: playerAchievementsBody } }));
  assert.equal((await syncGame(me.cookie)).status, 200);
  assert.notEqual(await completedOf(c, me.userId), null);
});

test('a sync with hidden progress does not stamp anything', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const a = await setUpSyncedGame(me.userId);
  const c = await insertChallenge(me.userId, [a]);
  // Unlocked and joined by SQL, so the row is complete in fact but not yet stamped.
  await unlock(me.userId, a);
  await addParticipant(c, me.userId);

  app.set('steamFetch', fakeSteam({ GetSchemaForGame: { body: schemaBody }, GetPlayerAchievements: { status: 403, body: privateAchievementsBody } }));
  assert.equal((await syncGame(me.cookie)).status, 200);
  assert.equal(await completedOf(c, me.userId), null);
});

test('saving a new item list clears completion for those no longer complete and keeps the time of those who still are', async () => {
  const creator = await createSteamUserSession('76561198000000001');
  const other = await createSteamUserSession('76561198000000002');
  const game = await insertGame(10);
  await ownGame(creator.userId, game);
  const [a, b] = [await insertAchievement(game, 'ach0'), await insertAchievement(game, 'ach1')];
  const c = await insertChallenge(creator.userId, [a]);
  await unlock(creator.userId, a);
  await unlock(creator.userId, b);
  await unlock(other.userId, a);
  await join(c, creator.cookie);
  await join(c, other.cookie);
  await pool.query(`UPDATE challenge_participants SET completed_at = '2020-01-01T00:00:00Z' WHERE user_id = $1`, [creator.userId]);
  assert.notEqual(await completedOf(c, other.userId), null);

  const res = await call('PUT', `/challenges/${c}/items`, creator.cookie, { items: [{ achievementId: a }, { achievementId: b }] });
  assert.equal(res.status, 200);
  assert.equal((await completedOf(c, creator.userId)).toISOString(), '2020-01-01T00:00:00.000Z');
  assert.equal(await completedOf(c, other.userId), null);
});

test("a note-only save changes nobody's completion time", async () => {
  const creator = await createSteamUserSession('76561198000000001');
  const game = await insertGame(10);
  await ownGame(creator.userId, game);
  const a = await insertAchievement(game, 'ach0');
  const c = await insertChallenge(creator.userId, [a]);
  await unlock(creator.userId, a);
  await join(c, creator.cookie);
  await pool.query(`UPDATE challenge_participants SET completed_at = '2020-01-01T00:00:00Z'`);

  const res = await call('PUT', `/challenges/${c}/items`, creator.cookie, { items: [{ achievementId: a, note: 'fixed a typo' }] });
  assert.equal(res.status, 200);
  assert.equal((await completedOf(c, creator.userId)).toISOString(), '2020-01-01T00:00:00.000Z');
});

test('saving an empty item list clears every completion', async () => {
  const creator = await createSteamUserSession('76561198000000001');
  const game = await insertGame(10);
  await ownGame(creator.userId, game);
  const a = await insertAchievement(game, 'ach0');
  const c = await insertChallenge(creator.userId, [a]);
  await unlock(creator.userId, a);
  await join(c, creator.cookie);
  assert.notEqual(await completedOf(c, creator.userId), null);

  assert.equal((await call('PUT', `/challenges/${c}/items`, creator.cookie, { items: [] })).status, 200);
  assert.equal(await completedOf(c, creator.userId), null);
});

test('a participant of someone else\'s private challenge gets 403 for PUT items and DELETE, and nothing changes', async () => {
  const creator = await createSteamUserSession('76561198000000001');
  const member = await createSteamUserSession('76561198000000002');
  const a = await insertAchievement(await insertGame(10), 'ach0');
  const c = await insertChallenge(creator.userId, [a], { isPublic: false });
  await addParticipant(c, member.userId);
  const put = await call('PUT', `/challenges/${c}/items`, member.cookie, { items: [] });
  assert.equal(put.status, 403);
  assert.equal((await call('DELETE', `/challenges/${c}`, member.cookie)).status, 403);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM challenge_items WHERE challenge_id = $1', [c])).rows[0].n, 1);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM challenges WHERE id = $1', [c])).rows[0].n, 1);
});
