// Route tests for PUT /api/challenges/:id/items (replace a challenge's ordered achievement list).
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

const putItems = (id, cookie, body) =>
  fetch(`${server.url}/api/challenges/${id}/items`, {
    method: 'PUT',
    headers: { ...(cookie ? { cookie } : {}), 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

async function insertGame(appId) {
  const { rows } = await pool.query(
    `INSERT INTO games (kind, steam_appid, name, icon_url) VALUES ('steam', $1, $2, 'g.png') RETURNING id`,
    [appId, `Game ${appId}`],
  );
  return rows[0].id;
}
async function insertAchievement(gameId, apiName, source = 'steam') {
  const { rows } = await pool.query(
    `INSERT INTO achievements (game_id, source, api_name, name) VALUES ($1, $2, $3, $4) RETURNING id`,
    [gameId, source, apiName, `Name ${apiName}`],
  );
  return rows[0].id;
}
// Several achievements in one game the user owns; returns their ids.
async function ownGameWithAchievements(userId, appId, n) {
  const gameId = await insertGame(appId);
  await pool.query('INSERT INTO user_games (user_id, game_id) VALUES ($1, $2)', [userId, gameId]);
  const ids = [];
  for (let i = 0; i < n; i++) ids.push(await insertAchievement(gameId, `ach${i}`));
  return { gameId, ids };
}
async function insertChallenge(creatorId, { isPublic = false } = {}) {
  const { rows } = await pool.query(
    `INSERT INTO challenges (creator_id, name, is_public) VALUES ($1, 'C', $2) RETURNING id`,
    [creatorId, isPublic],
  );
  return rows[0].id;
}
const addItem = (challengeId, achievementId, position, note = '') =>
  pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position, note) VALUES ($1, $2, $3, $4)', [
    challengeId, achievementId, position, note,
  ]);
// The stored list as [[achievementId, position, note], ...] in position order.
const stored = async (challengeId) =>
  (await pool.query('SELECT achievement_id, position, note FROM challenge_items WHERE challenge_id = $1 ORDER BY position', [challengeId]))
    .rows.map((r) => [r.achievement_id, r.position, r.note]);

test('signed out is 401', async () => {
  assert.equal((await putItems(1, null, { items: [] })).status, 401);
});

test('a bad challenge id is 400', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const res = await putItems('abc', me.cookie, { items: [] });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Invalid challenge id');
});

test('saves the items in the order sent, with notes', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const { ids } = await ownGameWithAchievements(me.userId, 10, 3);
  const challengeId = await insertChallenge(me.userId);
  const res = await putItems(challengeId, me.cookie, {
    items: [{ achievementId: ids[2], note: 'first' }, { achievementId: ids[0] }, { achievementId: ids[1], note: 'last' }],
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await stored(challengeId), [[ids[2], 0, 'first'], [ids[0], 1, ''], [ids[1], 2, 'last']]);
});

test('saving again replaces the list: reorder, remove and add in one call', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const { ids } = await ownGameWithAchievements(me.userId, 10, 4);
  const challengeId = await insertChallenge(me.userId);
  await addItem(challengeId, ids[0], 0, 'old');
  await addItem(challengeId, ids[1], 1);
  await addItem(challengeId, ids[2], 2);
  // ids[1] removed, ids[3] added, ids[2] and ids[0] reordered
  const res = await putItems(challengeId, me.cookie, {
    items: [{ achievementId: ids[2] }, { achievementId: ids[3], note: 'new' }, { achievementId: ids[0] }],
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await stored(challengeId), [[ids[2], 0, ''], [ids[3], 1, 'new'], [ids[0], 2, '']]);
});

test('an empty list removes every item', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const { ids } = await ownGameWithAchievements(me.userId, 10, 2);
  const challengeId = await insertChallenge(me.userId);
  await addItem(challengeId, ids[0], 0);
  await addItem(challengeId, ids[1], 1);
  const res = await putItems(challengeId, me.cookie, { items: [] });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).challenge.items, []);
  assert.deepEqual(await stored(challengeId), []);
});

test('an achievement from a game I do not own is 400 and the list is unchanged', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const { ids } = await ownGameWithAchievements(me.userId, 10, 2);
  const foreign = await insertAchievement(await insertGame(20), 'theirs');
  const challengeId = await insertChallenge(me.userId);
  await addItem(challengeId, ids[0], 0, 'keep');
  const res = await putItems(challengeId, me.cookie, { items: [{ achievementId: ids[1] }, { achievementId: foreign }] });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Every achievement must come from a game in your library');
  assert.deepEqual(await stored(challengeId), [[ids[0], 0, 'keep']]);
});

test('an achievement id that does not exist is 400 and the list is unchanged', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const { ids } = await ownGameWithAchievements(me.userId, 10, 1);
  const challengeId = await insertChallenge(me.userId);
  await addItem(challengeId, ids[0], 0);
  const res = await putItems(challengeId, me.cookie, { items: [{ achievementId: 999999 }] });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Every achievement must come from a game in your library');
  assert.deepEqual(await stored(challengeId), [[ids[0], 0, '']]);
});

test('a mod achievement is allowed when I own the parent game', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const { gameId } = await ownGameWithAchievements(me.userId, 10, 0);
  const { rows } = await pool.query(
    `INSERT INTO games (kind, parent_game_id, name) VALUES ('mod', $1, 'A mod') RETURNING id`,
    [gameId],
  );
  const modAchievement = await insertAchievement(rows[0].id, 'modach', 'mod');
  const challengeId = await insertChallenge(me.userId);
  const res = await putItems(challengeId, me.cookie, { items: [{ achievementId: modAchievement }] });
  assert.equal(res.status, 200);
  assert.deepEqual(await stored(challengeId), [[modAchievement, 0, '']]);
});

test('a repeated achievement, 101 items, or a 501-character note is 400 with its own message', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const { ids } = await ownGameWithAchievements(me.userId, 10, 1);
  const challengeId = await insertChallenge(me.userId);
  const cases = [
    [{ items: [{ achievementId: ids[0] }, { achievementId: ids[0] }] }, 'An achievement can only appear once in a challenge'],
    [{ items: Array.from({ length: 101 }, (_, i) => ({ achievementId: i + 1 })) }, 'A challenge can have at most 100 achievements'],
    [{ items: [{ achievementId: ids[0], note: 'x'.repeat(501) }] }, 'Notes must be 500 characters or fewer'],
  ];
  for (const [body, message] of cases) {
    const res = await putItems(challengeId, me.cookie, body);
    assert.equal(res.status, 400, message);
    assert.equal((await res.json()).error, message);
  }
  assert.deepEqual(await stored(challengeId), []);
});

test('a mod achievement is rejected when I do not own the parent game', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const { ids } = await ownGameWithAchievements(me.userId, 10, 1);
  const parent = await insertGame(20); // a Steam game I do not own
  const { rows } = await pool.query(
    `INSERT INTO games (kind, parent_game_id, name) VALUES ('mod', $1, 'Their mod') RETURNING id`,
    [parent],
  );
  const modAchievement = await insertAchievement(rows[0].id, 'modach', 'mod');
  const challengeId = await insertChallenge(me.userId);
  await addItem(challengeId, ids[0], 0, 'keep');
  const res = await putItems(challengeId, me.cookie, { items: [{ achievementId: modAchievement }] });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Every achievement must come from a game in your library');
  assert.deepEqual(await stored(challengeId), [[ids[0], 0, 'keep']]);
});

test('PUT items on a challenge id that does not exist is 404', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const res = await putItems(99999, me.cookie, { items: [] });
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'Challenge not found' });
});

test("a stranger gets 404 or 403 before any body error", async () => {
  const me = await createSteamUserSession('76561198000000001');
  const other = await createSteamUserSession('76561198000000002');
  const priv = await insertChallenge(other.userId);
  const pub = await insertChallenge(other.userId, { isPublic: true });
  assert.equal((await putItems(priv, me.cookie, { items: 'bad' })).status, 404);
  assert.equal((await putItems(pub, me.cookie, { items: 'bad' })).status, 403);
});

test('100 items with 500-character emoji notes are saved', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const { ids } = await ownGameWithAchievements(me.userId, 10, 100);
  const challengeId = await insertChallenge(me.userId);
  const items = ids.map((achievementId) => ({ achievementId, note: '😀'.repeat(500) }));
  const res = await putItems(challengeId, me.cookie, { items });
  assert.equal(res.status, 200);
  assert.equal((await stored(challengeId)).length, 100);
});

test("someone else's private challenge is 404; their public one is 403; neither changes", async () => {
  const me = await createSteamUserSession('76561198000000001');
  const other = await createSteamUserSession('76561198000000002');
  const { ids } = await ownGameWithAchievements(me.userId, 10, 2);
  const priv = await insertChallenge(other.userId);
  const pub = await insertChallenge(other.userId, { isPublic: true });
  await addItem(pub, ids[0], 0);
  const body = { items: [{ achievementId: ids[1] }] };
  assert.equal((await putItems(priv, me.cookie, body)).status, 404);
  assert.equal((await putItems(pub, me.cookie, body)).status, 403);
  assert.deepEqual(await stored(priv), []);
  assert.deepEqual(await stored(pub), [[ids[0], 0, '']]);
});

test('two saves at the same moment both succeed', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const { ids } = await ownGameWithAchievements(me.userId, 10, 5);
  const forward = ids.map((achievementId) => ({ achievementId }));
  const backward = [...forward].reverse();
  for (let round = 0; round < 5; round++) {
    const challengeId = await insertChallenge(me.userId);
    const [a, b] = await Promise.all([
      putItems(challengeId, me.cookie, { items: forward }),
      putItems(challengeId, me.cookie, { items: backward }),
    ]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    const list = (await stored(challengeId)).map(([id, position]) => [id, position]);
    const expected = (order) => order.map(({ achievementId }, position) => [achievementId, position]);
    assert.ok(
      [forward, backward].some((order) => JSON.stringify(expected(order)) === JSON.stringify(list)),
      `round ${round}: stored list matches neither save`,
    );
  }
});

test('saving items bumps updatedAt', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const { ids } = await ownGameWithAchievements(me.userId, 10, 1);
  const challengeId = await insertChallenge(me.userId);
  const updatedBefore = (await pool.query('SELECT updated_at FROM challenges WHERE id = $1', [challengeId])).rows[0].updated_at;
  const res = await putItems(challengeId, me.cookie, { items: [{ achievementId: ids[0] }] });
  const { challenge } = await res.json();
  assert.ok(new Date(challenge.updatedAt) > updatedBefore);
});

test('the response is the full challenge with the new items', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const { ids } = await ownGameWithAchievements(me.userId, 10, 2);
  const challengeId = await insertChallenge(me.userId);
  const res = await putItems(challengeId, me.cookie, { items: [{ achievementId: ids[1], note: 'n' }, { achievementId: ids[0] }] });
  const { challenge } = await res.json();
  assert.equal(challenge.id, challengeId);
  assert.equal(challenge.isOwner, true);
  assert.equal(challenge.creatorName, 'Steam user 0001');
  assert.deepEqual(challenge.items.map((i) => [i.achievementId, i.position, i.note, i.gameName]), [
    [ids[1], 0, 'n', 'Game 10'],
    [ids[0], 1, '', 'Game 10'],
  ]);
  const get = await fetch(`${server.url}/api/challenges/${challengeId}`, { headers: { cookie: me.cookie } });
  assert.deepEqual((await get.json()).challenge, challenge);
});

test('a challenge item that is a hidden mod achievement hides its description from a non-author who has not unlocked it', async () => {
  const author = await createSteamUserSession('76561198000000002');
  const me = await createSteamUserSession('76561198000000001');
  const { gameId } = await ownGameWithAchievements(me.userId, 10, 0);
  await pool.query('INSERT INTO user_games (user_id, game_id) VALUES ($1, $2)', [author.userId, gameId]);
  const modGame = (await pool.query(`INSERT INTO games (kind, parent_game_id, name) VALUES ('mod', $1, 'Mod') RETURNING id`, [gameId])).rows[0].id;
  await pool.query('INSERT INTO mods (author_id, game_id) VALUES ($1, $2)', [author.userId, modGame]);
  const ach = (await pool.query(
    `INSERT INTO achievements (game_id, source, api_name, name, description, hidden) VALUES ($1, 'mod', 'H', 'H', 'Secret text', true) RETURNING id`,
    [modGame])).rows[0].id;
  // the challenge's creator is a third user, so a check on the creator instead of the mod's author would fail
  const creator = await createSteamUserSession('76561198000000003');
  const challengeId = await insertChallenge(creator.userId, { isPublic: true });
  await addItem(challengeId, ach, 0);
  const description = async (user) =>
    (await (await fetch(`${server.url}/api/challenges/${challengeId}`, { headers: { cookie: user.cookie } })).json()).challenge.items[0].description;
  assert.equal(await description(me), '');
  assert.equal(await description(creator), '');
  assert.equal(await description(author), 'Secret text');
  await pool.query('INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)', [me.userId, ach]);
  assert.equal(await description(me), 'Secret text');
});

test('a hidden Steam achievement in a challenge keeps its description for everyone', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const creator = await createSteamUserSession('76561198000000003');
  const gameId = await insertGame(10);
  const ach = (await pool.query(
    `INSERT INTO achievements (game_id, source, api_name, name, description, hidden) VALUES ($1, 'steam', 'H', 'H', 'Steam text', true) RETURNING id`,
    [gameId])).rows[0].id;
  const challengeId = await insertChallenge(creator.userId, { isPublic: true });
  await addItem(challengeId, ach, 0);
  for (const user of [me, creator]) {
    const res = await fetch(`${server.url}/api/challenges/${challengeId}`, { headers: { cookie: user.cookie } });
    assert.equal((await res.json()).challenge.items[0].description, 'Steam text');
  }
});
