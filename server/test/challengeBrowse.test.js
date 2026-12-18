// Route tests for GET /api/challenges (browse, filters, joined) and GET /api/challenges/filters.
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

const get = (path, cookie) => fetch(`${server.url}/api${path}`, { headers: cookie ? { cookie } : {} });
const browse = async (qs, cookie) => (await (await get(`/challenges${qs}`, cookie)).json()).challenges;

async function insertGame(appId, name = `Game ${appId}`) {
  const { rows } = await pool.query(`INSERT INTO games (kind, steam_appid, name) VALUES ('steam', $1, $2) RETURNING id`, [appId, name]);
  return rows[0].id;
}
async function insertAchievement(gameId, apiName) {
  const { rows } = await pool.query(
    `INSERT INTO achievements (game_id, source, api_name, name) VALUES ($1, 'steam', $2, 'A') RETURNING id`,
    [gameId, apiName],
  );
  return rows[0].id;
}
async function insertChallenge(creatorId, achievementIds, { isPublic = true, difficulty = 3, tags = [], name = 'C' } = {}) {
  const { rows } = await pool.query(
    `INSERT INTO challenges (creator_id, name, difficulty, is_public) VALUES ($1, $2, $3, $4) RETURNING id`,
    [creatorId, name, difficulty, isPublic],
  );
  for (const [position, achievementId] of achievementIds.entries()) {
    await pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position) VALUES ($1, $2, $3)', [rows[0].id, achievementId, position]);
  }
  for (const tag of tags) await pool.query('INSERT INTO challenge_tags (challenge_id, tag) VALUES ($1, $2)', [rows[0].id, tag]);
  return rows[0].id;
}
const unlock = (userId, achievementId) =>
  pool.query('INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)', [userId, achievementId]);
const addParticipant = (challengeId, userId) =>
  pool.query('INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2)', [challengeId, userId]);

// Two users and one game with three achievements: the starting point of most tests.
async function setUp() {
  const me = await createSteamUserSession('76561198000000001', 'Me');
  const other = await createSteamUserSession('76561198000000002', 'Other');
  const game = await insertGame(10, 'Alpha');
  const a = [await insertAchievement(game, 'a0'), await insertAchievement(game, 'a1'), await insertAchievement(game, 'a2')];
  return { me, other, game, a };
}

test('signed out is 401 for both routes', async () => {
  assert.equal((await get('/challenges')).status, 401);
  assert.equal((await get('/challenges/filters')).status, 401);
});

test('lists public challenges with items, newest update first', async () => {
  const { me, other, a } = await setUp();
  const older = await insertChallenge(other.userId, [a[0]], { name: 'Older' });
  const newer = await insertChallenge(other.userId, [a[0], a[1]], { name: 'Newer', difficulty: 4, tags: ['speedrun', 'co-op'] });
  await pool.query(`UPDATE challenges SET updated_at = now() - interval '1 day' WHERE id = $1`, [older]);
  await addParticipant(newer, other.userId);
  await unlock(me.userId, a[0]);

  const list = await browse('', me.cookie);
  assert.deepEqual(list.map((c) => c.name), ['Newer', 'Older']);
  const { updatedAt, ...rest } = list[0];
  assert.ok(!Number.isNaN(Date.parse(updatedAt)));
  assert.deepEqual(rest, {
    id: newer, name: 'Newer', quote: '', difficulty: 4, tags: ['co-op', 'speedrun'], gameNames: ['Alpha'],
    creatorName: 'Other', isOwner: false, itemCount: 2, unlockedCount: 1, participantCount: 1, ratingAverage: null, ratingCount: 0, joined: false, completedAt: null, isPublic: true, isGroup: false,
  });
});

test('a private challenge and an empty public challenge are not listed', async () => {
  const { me, other, a } = await setUp();
  await insertChallenge(other.userId, [a[0]], { isPublic: false });
  await insertChallenge(other.userId, [], { isPublic: true });
  const shown = await insertChallenge(other.userId, [a[0]]);
  assert.deepEqual((await browse('', me.cookie)).map((c) => c.id), [shown]);
});

test('filter by tag', async () => {
  const { me, other, a } = await setUp();
  const tagged = await insertChallenge(other.userId, [a[0]], { tags: ['speedrun'] });
  await insertChallenge(other.userId, [a[0]], { tags: ['co-op'] });
  assert.deepEqual((await browse('?tag=speedrun', me.cookie)).map((c) => c.id), [tagged]);
});

test('filter by game', async () => {
  const { me, other, a } = await setUp();
  const beta = await insertAchievement(await insertGame(20, 'Beta'), 'b0');
  await insertChallenge(other.userId, [a[0]]);
  const onBeta = await insertChallenge(other.userId, [a[1], beta]);
  assert.deepEqual((await browse('?appId=20', me.cookie)).map((c) => c.id), [onBeta]);
});

test('filter by difficulty', async () => {
  const { me, other, a } = await setUp();
  await insertChallenge(other.userId, [a[0]], { difficulty: 2 });
  const hard = await insertChallenge(other.userId, [a[0]], { difficulty: 5 });
  assert.deepEqual((await browse('?difficulty=5', me.cookie)).map((c) => c.id), [hard]);
});

test('filters combine', async () => {
  const { me, other, a } = await setUp();
  await insertChallenge(other.userId, [a[0]], { difficulty: 5, tags: ['speedrun'] });
  await insertChallenge(other.userId, [a[0]], { difficulty: 2, tags: ['speedrun'] });
  // matches difficulty and game but not the tag: it must drop out once the tag is part of the query
  await insertChallenge(other.userId, [a[0]], { difficulty: 5, tags: ['co-op'] });
  const both = await insertChallenge(other.userId, [a[0]], { difficulty: 5, tags: ['speedrun'], name: 'Both' });
  await pool.query(`UPDATE challenges SET updated_at = now() + interval '1 day' WHERE id = $1`, [both]);
  assert.deepEqual((await browse('?tag=speedrun&difficulty=5&appId=10', me.cookie)).map((c) => c.id).slice(0, 1), [both]);
  assert.equal((await browse('?tag=speedrun&difficulty=5&appId=10', me.cookie)).length, 2);
  assert.equal((await browse('?tag=speedrun&difficulty=2&appId=10', me.cookie)).length, 1);
  assert.equal((await browse('?tag=speedrun&difficulty=2&appId=99', me.cookie)).length, 0);
});

test('an unknown tag or a game nobody used gives an empty list', async () => {
  const { me, other, a } = await setUp();
  await insertChallenge(other.userId, [a[0]]);
  assert.deepEqual(await browse('?tag=nothing', me.cookie), []);
  assert.deepEqual(await browse('?appId=999', me.cookie), []);
});

test('tag is matched case-insensitively', async () => {
  const { me, other, a } = await setUp();
  const c = await insertChallenge(other.userId, [a[0]], { tags: ['soulslike'] });
  assert.deepEqual((await browse('?tag=SoulsLike', me.cookie)).map((x) => x.id), [c]);
});

test('bad filters are 400', async () => {
  const { me } = await setUp();
  const cases = [
    ['tag=a%20b', 'Invalid tag'],
    ['appId=abc', 'Invalid app id'],
    ['difficulty=9', 'Invalid difficulty'],
    ['difficulty=1.5', 'Invalid difficulty'],
    ['joined=yes', 'Invalid joined filter'],
    ['tag=a&tag=b', 'Invalid filter'],
  ];
  for (const [qs, error] of cases) {
    const res = await get(`/challenges?${qs}`, me.cookie);
    assert.equal(res.status, 400, qs);
    assert.deepEqual(await res.json(), { error }, qs);
  }
});

test('an empty filter value is ignored', async () => {
  const { me, other, a } = await setUp();
  await insertChallenge(other.userId, [a[0]]);
  assert.equal((await browse('?tag=&difficulty=', me.cookie)).length, 1);
});

test('counts are not multiplied', async () => {
  const { me, other, a } = await setUp();
  const beta = await insertGame(20, 'Beta');
  const b = [await insertAchievement(beta, 'b0'), await insertAchievement(beta, 'b1')];
  const c = await insertChallenge(other.userId, [a[0], a[1], b[0], b[1]], { tags: ['one', 'two', 'three'] });
  await addParticipant(c, me.userId);
  await addParticipant(c, other.userId);
  const [entry] = await browse('', me.cookie);
  assert.equal(entry.itemCount, 4);
  assert.equal(entry.participantCount, 2);
  assert.deepEqual(entry.gameNames, ['Alpha', 'Beta']);
  assert.equal(entry.tags.length, 3);
});

test("unlockedCount, joined and completedAt are mine, not another user's", async () => {
  const { me, other, a } = await setUp();
  const c = await insertChallenge(other.userId, [a[0], a[1]]);
  await addParticipant(c, other.userId);
  await unlock(other.userId, a[0]);
  await unlock(other.userId, a[1]);
  await pool.query('UPDATE challenge_participants SET completed_at = now() WHERE user_id = $1', [other.userId]);
  await unlock(me.userId, a[0]);

  const [mine] = await browse('', me.cookie);
  assert.equal(mine.unlockedCount, 1);
  assert.equal(mine.joined, false);
  assert.equal(mine.completedAt, null);
  assert.equal(mine.isOwner, false);
  const [theirs] = await browse('', other.cookie);
  assert.equal(theirs.unlockedCount, 2);
  assert.equal(theirs.joined, true);
  assert.equal(theirs.isOwner, true);
  assert.ok(!Number.isNaN(Date.parse(theirs.completedAt)));
});

test('joined=1 lists what I joined, including a challenge made private afterwards, and nothing else', async () => {
  const { me, other, a } = await setUp();
  const joinedPublic = await insertChallenge(other.userId, [a[0]]);
  const joinedLater = await insertChallenge(other.userId, [a[0]]);
  const joinedEmpty = await insertChallenge(other.userId, []);
  await insertChallenge(other.userId, [a[0]]); // public, not joined
  await insertChallenge(me.userId, [a[0]], { isPublic: false }); // mine, not joined
  for (const id of [joinedPublic, joinedLater, joinedEmpty]) await addParticipant(id, me.userId);
  await pool.query('UPDATE challenges SET is_public = false WHERE id = $1', [joinedLater]);
  const list = await browse('?joined=1', me.cookie);
  assert.deepEqual(list.map((c) => c.id).sort(), [joinedPublic, joinedLater, joinedEmpty].sort());
  assert.ok(list.every((c) => c.joined));
  // the other filters still apply
  assert.deepEqual((await browse('?joined=1&appId=10', me.cookie)).map((c) => c.id).sort(), [joinedPublic, joinedLater].sort());
});

test('at most 100 are returned', async () => {
  const { me, other, a } = await setUp();
  await pool.query(
    `INSERT INTO challenges (creator_id, name, is_public) SELECT $1, 'C' || n, true FROM generate_series(1, 101) AS n`, [other.userId]);
  await pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position) SELECT id, $1, 0 FROM challenges', [a[0]]);
  assert.equal((await browse('', me.cookie)).length, 100);
});

test('filters lists tags and games of public non-empty challenges with counts', async () => {
  const { me, other, a } = await setUp();
  const beta = await insertAchievement(await insertGame(20, 'Beta'), 'b0');
  // two achievements from Alpha in ONE challenge: Alpha counts that challenge once
  await insertChallenge(other.userId, [a[0], a[1]], { tags: ['speedrun', 'co-op'] });
  await insertChallenge(other.userId, [a[2], beta], { tags: ['speedrun'] });
  await insertChallenge(other.userId, [a[0]], { isPublic: false, tags: ['secret'] });
  await insertChallenge(other.userId, [], { tags: ['empty'] });

  const res = await get('/challenges/filters', me.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    tags: [{ tag: 'speedrun', count: 2 }, { tag: 'co-op', count: 1 }],
    games: [{ appId: 10, name: 'Alpha', count: 2 }, { appId: 20, name: 'Beta', count: 1 }],
  });
});

test('a game used only by a private challenge is absent from the filters', async () => {
  const { me, other, a } = await setUp();
  const beta = await insertAchievement(await insertGame(20, 'Beta'), 'b0');
  await insertChallenge(other.userId, [a[0]]);
  await insertChallenge(other.userId, [beta], { isPublic: false });
  const body = await (await get('/challenges/filters', me.cookie)).json();
  assert.deepEqual(body.games, [{ appId: 10, name: 'Alpha', count: 1 }]);
});

test('the browse route is not swallowed by /:id', async () => {
  const { me } = await setUp();
  assert.equal((await get('/challenges', me.cookie)).status, 200);
  assert.equal((await get('/challenges/filters', me.cookie)).status, 200);
});

// A mod of Alpha (app 10) with one achievement: the mod has its own games row whose parent is the Steam game.
async function insertModAchievement(parentGameId) {
  const { rows: [modGame] } = await pool.query(
    `INSERT INTO games (kind, parent_game_id, name) VALUES ('mod', $1, 'Alpha mod') RETURNING id`, [parentGameId]);
  const { rows: [ach] } = await pool.query(
    `INSERT INTO achievements (game_id, source, api_name, name) VALUES ($1, 'mod', 'm0', 'M') RETURNING id`, [modGame.id]);
  return ach.id;
}

test('a challenge made only of a mod achievement is found under the parent game', async () => {
  const { me, other, game } = await setUp();
  const challenge = await insertChallenge(other.userId, [await insertModAchievement(game)]);
  assert.deepEqual((await browse('?appId=10', me.cookie)).map((c) => c.id), [challenge]);
});

test('the parent game is in the filters for a mod-only challenge, counted once even with a Steam achievement too', async () => {
  const { me, other, game, a } = await setUp();
  const mod = await insertModAchievement(game);
  await insertChallenge(other.userId, [mod]);
  let body = await (await get('/challenges/filters', me.cookie)).json();
  assert.deepEqual(body.games, [{ appId: 10, name: 'Alpha', count: 1 }]);
  await pool.query('DELETE FROM challenges');
  await insertChallenge(other.userId, [a[0], mod]);
  body = await (await get('/challenges/filters', me.cookie)).json();
  assert.deepEqual(body.games, [{ appId: 10, name: 'Alpha', count: 1 }]);
});
