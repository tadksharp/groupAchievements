// Route tests for GET /api/challenges/:id/activity (recent unlocks inside a group challenge).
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

const getActivity = (id, cookie) =>
  fetch(`${server.url}/api/challenges/${id}/activity`, { headers: cookie ? { cookie } : {} });

async function insertChallenge(creatorId, { isPublic = false, isGroup = true } = {}) {
  const { rows } = await pool.query(
    'INSERT INTO challenges (creator_id, name, quote, is_public, is_group) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [creatorId, 'Squad goals', 'Together', isPublic, isGroup],
  );
  return rows[0].id;
}
// Creates a game with `count` Steam achievements named N0, N1, ...; returns their ids.
async function makeAchievements(count) {
  const game = (await pool.query(
    `INSERT INTO games (kind, steam_appid, name, icon_url) VALUES ('steam', 10, 'Big Game', 'g.png') RETURNING id`)).rows[0].id;
  const ids = [];
  for (let i = 0; i < count; i++) {
    const { rows } = await pool.query(
      `INSERT INTO achievements (game_id, source, api_name, name, description, icon_url, hidden)
       VALUES ($1, 'steam', $2, $3, 'desc', 'a.png', false) RETURNING id`, [game, `A${i}`, `N${i}`]);
    ids.push(rows[0].id);
  }
  return ids;
}
const addItem = (challengeId, achievementId, position) =>
  pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position, note) VALUES ($1, $2, $3, $4)',
    [challengeId, achievementId, position, '']);
const join = (challengeId, userId) =>
  pool.query('INSERT INTO challenge_participants (challenge_id, user_id, joined_at) VALUES ($1, $2, $3)',
    [challengeId, userId, '2026-01-01T00:00:00Z']);
const unlock = (userId, achievementId, at) =>
  pool.query('INSERT INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES ($1, $2, $3)',
    [userId, achievementId, at]);

async function setup() {
  const owner = await createSteamUserSession('76561198000000001', 'Owner');
  const a = await createSteamUserSession('76561198000000002', 'Ann');
  const b = await createSteamUserSession('76561198000000003', 'Bob');
  const stranger = await createSteamUserSession('76561198000000004', 'Stranger');
  return { owner, a, b, stranger };
}

test('activity lists member unlocks of challenge items, newest first, with the spec fields', async () => {
  const { owner, a, b } = await setup();
  const id = await insertChallenge(owner.userId);
  const [x, y, outside] = await makeAchievements(3);
  await addItem(id, x, 0);
  await addItem(id, y, 1);
  await join(id, owner.userId);
  await join(id, a.userId);
  await unlock(a.userId, x, '2026-02-01T00:00:00Z');
  await unlock(owner.userId, y, '2026-03-01T00:00:00Z');
  await unlock(a.userId, outside, '2026-04-01T00:00:00Z'); // not an item of this challenge
  await unlock(b.userId, x, '2026-05-01T00:00:00Z'); // Bob is not a member

  const res = await getActivity(id, a.cookie);
  assert.equal(res.status, 200);
  const { activity } = await res.json();
  assert.equal(activity.length, 2);
  assert.deepEqual(activity.map((r) => [r.displayName, r.achievementName]), [['Owner', 'N1'], ['Ann', 'N0']]);
  assert.deepEqual(Object.keys(activity[0]).sort(),
    ['achievementName', 'avatarUrl', 'displayName', 'gameName', 'unlockedAt', 'userId']);
  assert.equal(activity[0].userId, owner.userId);
  assert.equal(activity[0].gameName, 'Big Game');
  assert.ok(activity[0].unlockedAt);
});

test('activity is limited to the 20 newest', async () => {
  const { owner } = await setup();
  const id = await insertChallenge(owner.userId);
  const ids = await makeAchievements(22);
  await join(id, owner.userId);
  for (let i = 0; i < ids.length; i++) {
    await addItem(id, ids[i], i);
    await unlock(owner.userId, ids[i], new Date(Date.UTC(2026, 0, 1 + i)).toISOString());
  }
  const { activity } = await (await getActivity(id, owner.cookie)).json();
  assert.equal(activity.length, 20);
  assert.equal(activity[0].achievementName, 'N21');
});

test('an unlock with no time is left out', async () => {
  const { owner } = await setup();
  const id = await insertChallenge(owner.userId);
  const [x, y] = await makeAchievements(2);
  await addItem(id, x, 0);
  await addItem(id, y, 1);
  await join(id, owner.userId);
  await unlock(owner.userId, x, null);
  await unlock(owner.userId, y, '2026-02-01T00:00:00Z');
  const { activity } = await (await getActivity(id, owner.cookie)).json();
  assert.deepEqual(activity.map((r) => r.achievementName), ['N1']);
});

test('a non-member of a public group gets 403', async () => {
  const { owner, stranger } = await setup();
  const id = await insertChallenge(owner.userId, { isPublic: true });
  const res = await getActivity(id, stranger.cookie);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'Join this challenge to see its members');
});

test('a stranger on a private group gets 404', async () => {
  const { owner, stranger } = await setup();
  const id = await insertChallenge(owner.userId, { isPublic: false });
  const res = await getActivity(id, stranger.cookie);
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'Challenge not found');
});

test('a challenge that is not a group answers 404', async () => {
  const { owner } = await setup();
  const id = await insertChallenge(owner.userId, { isPublic: true, isGroup: false });
  const res = await getActivity(id, owner.cookie);
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'Challenge not found');
});

test('signed out is 401 and a bad id is 400', async () => {
  const { owner } = await setup();
  const id = await insertChallenge(owner.userId);
  assert.equal((await getActivity(id)).status, 401);
  const bad = await getActivity('abc', owner.cookie);
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, 'Invalid challenge id');
});
