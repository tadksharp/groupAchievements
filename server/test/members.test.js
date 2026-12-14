// Route tests for GET /api/challenges/:id/members (creator and current members of a group challenge only).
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

const getMembers = (id, cookie) =>
  fetch(`${server.url}/api/challenges/${id}/members`, { headers: cookie ? { cookie } : {} });

async function insertChallenge(creatorId, { isPublic = false, isGroup = true } = {}) {
  const { rows } = await pool.query(
    'INSERT INTO challenges (creator_id, name, quote, is_public, is_group) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [creatorId, 'Squad goals', 'Together', isPublic, isGroup],
  );
  return rows[0].id;
}
// Creates a game with `count` Steam achievements; returns their ids.
async function makeAchievements(count) {
  const game = (await pool.query(
    `INSERT INTO games (kind, steam_appid, name, icon_url) VALUES ('steam', 10, 'G', 'g.png') RETURNING id`)).rows[0].id;
  const ids = [];
  for (let i = 0; i < count; i++) {
    const { rows } = await pool.query(
      `INSERT INTO achievements (game_id, source, api_name, name, description, icon_url, hidden)
       VALUES ($1, 'steam', $2, 'Name', 'desc', 'a.png', false) RETURNING id`, [game, `A${i}`]);
    ids.push(rows[0].id);
  }
  return ids;
}
const addItem = (challengeId, achievementId, position) =>
  pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position, note) VALUES ($1, $2, $3, $4)',
    [challengeId, achievementId, position, '']);
const join = (challengeId, userId, joinedAt, completedAt = null) =>
  pool.query('INSERT INTO challenge_participants (challenge_id, user_id, joined_at, completed_at) VALUES ($1, $2, $3, $4)',
    [challengeId, userId, joinedAt, completedAt]);
const unlock = (userId, achievementId) =>
  pool.query('INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)', [userId, achievementId]);

async function setup() {
  const owner = await createSteamUserSession('76561198000000001', 'Owner');
  const a = await createSteamUserSession('76561198000000002', 'Ann');
  const b = await createSteamUserSession('76561198000000003', 'Bob');
  const stranger = await createSteamUserSession('76561198000000004', 'Stranger');
  return { owner, a, b, stranger };
}

test('members come back most unlocked first, with counts and flags', async () => {
  const { owner, a, b } = await setup();
  const id = await insertChallenge(owner.userId);
  const [x, y, outside] = await makeAchievements(3);
  await addItem(id, x, 0);
  await addItem(id, y, 1);
  await join(id, owner.userId, '2026-01-01T00:00:00Z');
  await join(id, a.userId, '2026-01-02T00:00:00Z');
  await join(id, b.userId, '2026-01-03T00:00:00Z', '2026-01-04T00:00:00Z');
  await unlock(a.userId, x); // one of two
  await unlock(b.userId, x);
  await unlock(b.userId, y); // two of two
  await unlock(owner.userId, outside); // not in the challenge: not counted

  const res = await getMembers(id, a.cookie);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.itemCount, 2);
  assert.deepEqual(body.members.map((m) => [m.displayName, m.unlockedCount]), [['Bob', 2], ['Ann', 1], ['Owner', 0]]);
  const [bob, ann, own] = body.members;
  assert.equal(bob.userId, b.userId);
  assert.equal(bob.isCreator, false);
  assert.equal(bob.isYou, false);
  assert.ok(bob.completedAt);
  assert.ok(bob.joinedAt);
  assert.ok('avatarUrl' in bob);
  assert.equal(ann.isYou, true);
  assert.equal(ann.completedAt, null);
  assert.equal(own.isCreator, true);
  assert.equal(own.completedAt, null);
});

test('a creator who left can still read the list and is not in it', async () => {
  const { owner, a } = await setup();
  const id = await insertChallenge(owner.userId, { isPublic: true });
  await join(id, a.userId, '2026-01-02T00:00:00Z');
  const res = await getMembers(id, owner.cookie);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.itemCount, 0);
  assert.deepEqual(body.members.map((m) => [m.displayName, m.unlockedCount]), [['Ann', 0]]);
});

test('a member of a private group can read it', async () => {
  const { owner, a } = await setup();
  const id = await insertChallenge(owner.userId, { isPublic: false });
  await join(id, owner.userId, '2026-01-01T00:00:00Z');
  await join(id, a.userId, '2026-01-02T00:00:00Z');
  const res = await getMembers(id, a.cookie);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).members.length, 2);
});

test('a non-member of a public group gets 403', async () => {
  const { owner, stranger } = await setup();
  const id = await insertChallenge(owner.userId, { isPublic: true });
  const res = await getMembers(id, stranger.cookie);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'Join this challenge to see its members');
});

test('a stranger on a private group gets 404', async () => {
  const { owner, stranger } = await setup();
  const id = await insertChallenge(owner.userId, { isPublic: false });
  const res = await getMembers(id, stranger.cookie);
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'Challenge not found');
});

test('a challenge that is not a group answers 404, even for its creator', async () => {
  const { owner } = await setup();
  const id = await insertChallenge(owner.userId, { isPublic: true, isGroup: false });
  const res = await getMembers(id, owner.cookie);
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'Challenge not found');
});

test('a member who leaves gets 403 on a public group, 404 on a private one, and is gone from the list', async () => {
  const { owner, a } = await setup();
  const pub = await insertChallenge(owner.userId, { isPublic: true });
  const priv = await insertChallenge(owner.userId, { isPublic: false });
  await join(pub, owner.userId, '2026-01-01T00:00:00Z');
  await join(priv, owner.userId, '2026-01-01T00:00:00Z');
  await join(pub, a.userId, '2026-01-02T00:00:00Z');
  await join(priv, a.userId, '2026-01-02T00:00:00Z');
  await pool.query('DELETE FROM challenge_participants WHERE user_id = $1', [a.userId]);

  assert.equal((await getMembers(pub, a.cookie)).status, 403);
  assert.equal((await getMembers(priv, a.cookie)).status, 404);
  const list = await (await getMembers(pub, owner.cookie)).json();
  assert.deepEqual(list.members.map((m) => m.displayName), ['Owner']);
});

test('signed out is 401 and a bad id is 400', async () => {
  const { owner } = await setup();
  const id = await insertChallenge(owner.userId);
  assert.equal((await getMembers(id)).status, 401);
  const bad = await getMembers('abc', owner.cookie);
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, 'Invalid challenge id');
});

// ---- DELETE /api/challenges/:id/members/:userId (the creator removes a member) ----
const removeMember = (id, userId, cookie) =>
  fetch(`${server.url}/api/challenges/${id}/members/${userId}`, { method: 'DELETE', headers: cookie ? { cookie } : {} });
const memberRows = (id) =>
  pool.query('SELECT user_id FROM challenge_participants WHERE challenge_id = $1', [id]).then((r) => r.rows.map((x) => x.user_id));

test('the creator removes a member: ok, and the row is gone', async () => {
  const { owner, a, b } = await setup();
  const id = await insertChallenge(owner.userId);
  await join(id, owner.userId, '2026-01-01T00:00:00Z');
  await join(id, a.userId, '2026-01-02T00:00:00Z');
  await join(id, b.userId, '2026-01-03T00:00:00Z');
  const res = await removeMember(id, a.userId, owner.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.deepEqual((await memberRows(id)).sort(), [owner.userId, b.userId].sort());
});

test('removing someone who is not a member is still ok', async () => {
  const { owner, stranger } = await setup();
  const id = await insertChallenge(owner.userId);
  const res = await removeMember(id, stranger.userId, owner.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test('the creator cannot remove themselves', async () => {
  const { owner } = await setup();
  const id = await insertChallenge(owner.userId);
  await join(id, owner.userId, '2026-01-01T00:00:00Z');
  const res = await removeMember(id, owner.userId, owner.cookie);
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Use Leave challenge to remove yourself');
  assert.deepEqual(await memberRows(id), [owner.userId]);
});

test('a member who is not the creator gets 403 and nothing is removed', async () => {
  const { owner, a, b } = await setup();
  const id = await insertChallenge(owner.userId, { isPublic: true });
  await join(id, a.userId, '2026-01-02T00:00:00Z');
  await join(id, b.userId, '2026-01-03T00:00:00Z');
  const res = await removeMember(id, b.userId, a.cookie);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'You can only change your own challenges');
  assert.equal((await memberRows(id)).length, 2);
});

test('removal: stranger on a private group 404, non-group 404, bad ids 400, signed out 401', async () => {
  const { owner, a, stranger } = await setup();
  const priv = await insertChallenge(owner.userId, { isPublic: false });
  await join(priv, a.userId, '2026-01-02T00:00:00Z');
  assert.equal((await removeMember(priv, a.userId, stranger.cookie)).status, 404);

  const plain = await insertChallenge(owner.userId, { isPublic: true, isGroup: false });
  const notGroup = await removeMember(plain, a.userId, owner.cookie);
  assert.equal(notGroup.status, 404);
  assert.equal((await notGroup.json()).error, 'Challenge not found');

  const badUser = await removeMember(priv, 'abc', owner.cookie);
  assert.equal(badUser.status, 400);
  assert.equal((await badUser.json()).error, 'Invalid user id');
  const badChallenge = await removeMember('abc', a.userId, owner.cookie);
  assert.equal(badChallenge.status, 400);
  assert.equal((await badChallenge.json()).error, 'Invalid challenge id');
  assert.equal((await removeMember(priv, a.userId)).status, 401);
});

test('a removed member of a private group can no longer open the challenge', async () => {
  const { owner, a } = await setup();
  const id = await insertChallenge(owner.userId, { isPublic: false });
  await join(id, a.userId, '2026-01-02T00:00:00Z');
  assert.equal((await fetch(`${server.url}/api/challenges/${id}`, { headers: { cookie: a.cookie } })).status, 200);
  await removeMember(id, a.userId, owner.cookie);
  assert.equal((await fetch(`${server.url}/api/challenges/${id}`, { headers: { cookie: a.cookie } })).status, 404);
});

test('a removed member who rejoins and owns every item is completed again', async () => {
  const { owner, a } = await setup();
  const id = await insertChallenge(owner.userId, { isPublic: true });
  const [x] = await makeAchievements(1);
  await addItem(id, x, 0);
  await join(id, a.userId, '2026-01-02T00:00:00Z', '2026-01-03T00:00:00Z');
  await unlock(a.userId, x);
  await removeMember(id, a.userId, owner.cookie);
  assert.deepEqual(await memberRows(id), []);

  const res = await fetch(`${server.url}/api/challenges/${id}/join`, { method: 'POST', headers: { cookie: a.cookie } });
  assert.equal(res.status, 200);
  const { rows } = await pool.query('SELECT completed_at FROM challenge_participants WHERE challenge_id = $1 AND user_id = $2', [id, a.userId]);
  assert.ok(rows[0].completed_at);
});
