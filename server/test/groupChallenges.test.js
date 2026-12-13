// Route tests for the isGroup flag on /api/challenges: create, switch on and off, and the lists.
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

function call(method, path, cookie, body) {
  const headers = cookie ? { cookie } : {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  return fetch(`${server.url}/api/challenges${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function insertChallenge(creatorId, { isPublic = false, isGroup = false } = {}) {
  const { rows } = await pool.query(
    'INSERT INTO challenges (creator_id, name, is_public, is_group) VALUES ($1, $2, $3, $4) RETURNING id',
    [creatorId, 'C', isPublic, isGroup],
  );
  return rows[0].id;
}
// One challenge with one Steam achievement; the user (if given) has unlocked it.
async function insertChallengeWithItem(creatorId, unlockedBy = null) {
  const game = (await pool.query(
    `INSERT INTO games (kind, steam_appid, name, icon_url) VALUES ('steam', 10, 'G', 'g.png') RETURNING id`)).rows[0].id;
  const ach = (await pool.query(
    `INSERT INTO achievements (game_id, source, api_name, name, description, icon_url, hidden)
     VALUES ($1, 'steam', 'A1', 'Name', 'desc', 'a.png', false) RETURNING id`, [game])).rows[0].id;
  const id = await insertChallenge(creatorId);
  await pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position, note) VALUES ($1, $2, 0, $3)', [id, ach, '']);
  if (unlockedBy) {
    await pool.query('INSERT INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES ($1, $2, now())', [unlockedBy, ach]);
  }
  return id;
}
const participants = async (challengeId) =>
  (await pool.query('SELECT user_id, completed_at FROM challenge_participants WHERE challenge_id = $1', [challengeId])).rows;

test('create with isGroup: true joins the creator', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const res = await call('POST', '', me.cookie, { name: 'Squad', isGroup: true });
  assert.equal(res.status, 201);
  const { challenge } = await res.json();
  assert.equal(challenge.isGroup, true);
  assert.equal(challenge.joined, true);
  assert.equal(challenge.participantCount, 1);
});

test('create without isGroup is not a group and does not join the creator', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const { challenge } = await (await call('POST', '', me.cookie, { name: 'Solo' })).json();
  assert.equal(challenge.isGroup, false);
  assert.equal(challenge.joined, false);
  assert.equal(challenge.participantCount, 0);
});

test('PATCH isGroup: true on a non-group joins the creator', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const id = await insertChallenge(me.userId);
  const res = await call('PATCH', `/${id}`, me.cookie, { isGroup: true });
  assert.equal(res.status, 200);
  const { challenge } = await res.json();
  assert.equal(challenge.isGroup, true);
  assert.equal(challenge.joined, true);
  assert.equal(challenge.completedAt, null);
});

test('turning group on stamps completedAt when the creator already unlocked every item', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const id = await insertChallengeWithItem(me.userId, me.userId);
  const { challenge } = await (await call('PATCH', `/${id}`, me.cookie, { isGroup: true })).json();
  assert.equal(challenge.joined, true);
  assert.ok(!Number.isNaN(Date.parse(challenge.completedAt)));
});

test('PATCH isGroup: true on a challenge that is already a group does not re-join a creator who left', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const id = await insertChallenge(me.userId, { isGroup: true });
  // the creator is not a participant (they left)
  const res = await call('PATCH', `/${id}`, me.cookie, { isGroup: true, name: 'Renamed' });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).challenge.joined, false);
  assert.deepEqual(await participants(id), []);
});

test('PATCH isGroup: false keeps members and revokes the active invite', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const friend = await createSteamUserSession('76561198000000002');
  const id = await insertChallenge(me.userId, { isGroup: true });
  await pool.query('INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2), ($1, $3)', [id, me.userId, friend.userId]);
  await pool.query("INSERT INTO challenge_invites (challenge_id, token_hash) VALUES ($1, 'hash-a')", [id]);

  const res = await call('PATCH', `/${id}`, me.cookie, { isGroup: false });
  assert.equal(res.status, 200);
  const { challenge } = await res.json();
  assert.equal(challenge.isGroup, false);
  assert.equal(challenge.participantCount, 2);
  const invites = (await pool.query('SELECT revoked_at FROM challenge_invites WHERE challenge_id = $1', [id])).rows;
  assert.equal(invites.length, 1);
  assert.ok(invites[0].revoked_at instanceof Date);
});

test('a non-creator cannot change isGroup on a public challenge (403)', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const other = await createSteamUserSession('76561198000000002');
  const id = await insertChallenge(other.userId, { isPublic: true });
  const res = await call('PATCH', `/${id}`, me.cookie, { isGroup: true });
  assert.equal(res.status, 403);
  assert.equal((await pool.query('SELECT is_group FROM challenges WHERE id = $1', [id])).rows[0].is_group, false);
});

test('isGroup must be a boolean on PATCH too', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const id = await insertChallenge(me.userId);
  const res = await call('PATCH', `/${id}`, me.cookie, { isGroup: 'yes' });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'isGroup must be true or false' });
});

test('browse, joined and mine lists include isGroup', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const other = await createSteamUserSession('76561198000000002');
  const game = (await pool.query(
    `INSERT INTO games (kind, steam_appid, name, icon_url) VALUES ('steam', 10, 'G', 'g.png') RETURNING id`)).rows[0].id;
  const ach = (await pool.query(
    `INSERT INTO achievements (game_id, source, api_name, name) VALUES ($1, 'steam', 'A1', 'N') RETURNING id`, [game])).rows[0].id;
  const id = await insertChallenge(other.userId, { isPublic: true, isGroup: true });
  await pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position) VALUES ($1, $2, 0)', [id, ach]);
  await pool.query('INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2)', [id, me.userId]);
  const mine = await insertChallenge(me.userId, { isGroup: true });

  const browse = (await (await call('GET', '', me.cookie)).json()).challenges;
  assert.deepEqual(browse.map((c) => [c.id, c.isGroup]), [[id, true]]);
  const joined = (await (await call('GET', '?joined=1', me.cookie)).json()).challenges;
  assert.deepEqual(joined.map((c) => [c.id, c.isGroup]), [[id, true]]);
  const list = (await (await call('GET', '/mine', me.cookie)).json()).challenges;
  assert.deepEqual(list.map((c) => [c.id, c.isGroup]), [[mine, true]]);
  assert.equal((await (await call('GET', `/${id}`, me.cookie)).json()).challenge.isGroup, true);
});
