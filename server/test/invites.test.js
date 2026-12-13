// Route tests for invite links: create/revoke (creator) and preview/accept (anyone signed in).
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { pool } from '../src/db.js';
import { hashSecret } from '../src/secrets.js';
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

const GONE = 'This invite link is no longer valid';

const call = (method, path, cookie, body) =>
  fetch(`${server.url}/api${path}`, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
const createInvite = (id, cookie) => call('POST', `/challenges/${id}/invite`, cookie);
const preview = (token, cookie) => call('POST', '/invites/preview', cookie, { token });
const accept = (token, cookie) => call('POST', '/invites/accept', cookie, { token });
const tokenOf = (url) => url.split('#')[1];

async function insertChallenge(creatorId, { isPublic = false, isGroup = true } = {}) {
  const { rows } = await pool.query(
    'INSERT INTO challenges (creator_id, name, quote, is_public, is_group) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [creatorId, 'Squad goals', 'Together', isPublic, isGroup],
  );
  return rows[0].id;
}
// Adds one Steam achievement as the challenge's only item; returns its id.
async function addItem(challengeId) {
  const game = (await pool.query(
    `INSERT INTO games (kind, steam_appid, name, icon_url) VALUES ('steam', 10, 'G', 'g.png') RETURNING id`)).rows[0].id;
  const ach = (await pool.query(
    `INSERT INTO achievements (game_id, source, api_name, name, description, icon_url, hidden)
     VALUES ($1, 'steam', 'A1', 'Name', 'desc', 'a.png', false) RETURNING id`, [game])).rows[0].id;
  await pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position, note) VALUES ($1, $2, 0, $3)', [challengeId, ach, '']);
  return ach;
}
const activeRows = async (id) =>
  (await pool.query('SELECT * FROM challenge_invites WHERE challenge_id = $1 AND revoked_at IS NULL', [id])).rows;
const members = async (id) =>
  (await pool.query('SELECT user_id, joined_at, completed_at FROM challenge_participants WHERE challenge_id = $1 ORDER BY user_id', [id])).rows;

async function setup() {
  const owner = await createSteamUserSession('76561198000000001', 'Owner');
  const other = await createSteamUserSession('76561198000000002', 'Other');
  return { owner, other };
}

test('creator creates a link: url shape, only the hash is stored, detail shows invite.createdAt', async () => {
  const { owner } = await setup();
  const id = await insertChallenge(owner.userId);
  const res = await createInvite(id, owner.cookie);
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.match(body.url, /\/invite#inv_[A-Za-z0-9_-]{32}$/);
  assert.ok(body.createdAt);
  const rows = await activeRows(id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].token_hash, hashSecret(tokenOf(body.url)));
  assert.notEqual(rows[0].token_hash, tokenOf(body.url));
  const detail = await (await call('GET', `/challenges/${id}`, owner.cookie)).json();
  assert.ok(detail.challenge.invite.createdAt);
});

test('the detail has invite: null before any link, and no invite key for a non-creator', async () => {
  const { owner, other } = await setup();
  const id = await insertChallenge(owner.userId, { isPublic: true });
  let detail = await (await call('GET', `/challenges/${id}`, owner.cookie)).json();
  assert.equal(detail.challenge.invite, null);
  await createInvite(id, owner.cookie);
  detail = await (await call('GET', `/challenges/${id}`, other.cookie)).json();
  assert.equal('invite' in detail.challenge, false);
  // a non-group challenge has no invite key even for its creator
  const plain = await insertChallenge(owner.userId, { isGroup: false });
  detail = await (await call('GET', `/challenges/${plain}`, owner.cookie)).json();
  assert.equal('invite' in detail.challenge, false);
});

test('creating again revokes the first link', async () => {
  const { owner, other } = await setup();
  const id = await insertChallenge(owner.userId);
  const first = tokenOf((await (await createInvite(id, owner.cookie)).json()).url);
  const second = tokenOf((await (await createInvite(id, owner.cookie)).json()).url);
  assert.equal((await preview(first, other.cookie)).status, 404);
  assert.equal((await preview(second, other.cookie)).status, 200);
  assert.equal((await activeRows(id)).length, 1);
});

test('two simultaneous creates never give a 500 and leave one active link', async () => {
  const { owner } = await setup();
  const id = await insertChallenge(owner.userId);
  const results = await Promise.all([createInvite(id, owner.cookie), createInvite(id, owner.cookie)]);
  for (const r of results) assert.ok([201, 409].includes(r.status), `status ${r.status}`);
  assert.ok(results.some((r) => r.status === 201));
  assert.equal((await activeRows(id)).length, 1);
});

test('create: non-group 400, non-creator 403, invisible 404, signed out 401', async () => {
  const { owner, other } = await setup();
  const plain = await insertChallenge(owner.userId, { isGroup: false });
  const res = await createInvite(plain, owner.cookie);
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Turn on Group challenge to create an invite link');
  const pub = await insertChallenge(owner.userId, { isPublic: true });
  assert.equal((await createInvite(pub, other.cookie)).status, 403);
  const priv = await insertChallenge(owner.userId);
  assert.equal((await createInvite(priv, other.cookie)).status, 404);
  assert.equal((await createInvite(priv)).status, 401);
});

test('DELETE revokes the link; with no link or on a non-group it is still ok; non-creator 403', async () => {
  const { owner, other } = await setup();
  const id = await insertChallenge(owner.userId, { isPublic: true });
  const token = tokenOf((await (await createInvite(id, owner.cookie)).json()).url);
  assert.equal((await call('DELETE', `/challenges/${id}/invite`, other.cookie)).status, 403);
  assert.equal((await preview(token, other.cookie)).status, 200);
  const res = await call('DELETE', `/challenges/${id}/invite`, owner.cookie);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal((await preview(token, other.cookie)).status, 404);
  assert.deepEqual(await (await call('DELETE', `/challenges/${id}/invite`, owner.cookie)).json(), { ok: true });
  const plain = await insertChallenge(owner.userId, { isGroup: false });
  assert.deepEqual(await (await call('DELETE', `/challenges/${plain}/invite`, owner.cookie)).json(), { ok: true });
});

test('preview returns only the listed fields, works for a private group, and joins nobody', async () => {
  const { owner, other } = await setup();
  const id = await insertChallenge(owner.userId);
  await addItem(id);
  await pool.query('INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2)', [id, owner.userId]);
  const token = tokenOf((await (await createInvite(id, owner.cookie)).json()).url);
  const res = await preview(token, other.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    challenge: { id, name: 'Squad goals', quote: 'Together', creatorName: 'Owner', itemCount: 1, participantCount: 1 },
    alreadyJoined: false,
  });
  assert.equal((await members(id)).length, 1);
  // a member sees alreadyJoined
  assert.equal((await (await preview(token, owner.cookie)).json()).alreadyJoined, true);
});

test('accept joins a stranger to a private group; twice keeps the first joined_at', async () => {
  const { owner, other } = await setup();
  const id = await insertChallenge(owner.userId);
  const token = tokenOf((await (await createInvite(id, owner.cookie)).json()).url);
  assert.equal((await call('GET', `/challenges/${id}`, other.cookie)).status, 404);
  const res = await accept(token, other.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { challengeId: id });
  const detail = await (await call('GET', `/challenges/${id}`, other.cookie)).json();
  assert.equal(detail.challenge.joined, true);
  const first = (await members(id))[0].joined_at;
  assert.equal((await accept(token, other.cookie)).status, 200);
  const after = await members(id);
  assert.equal(after.length, 1);
  assert.deepEqual(after[0].joined_at, first);
});

test('accept stamps completed_at for a user who already owns every item', async () => {
  const { owner, other } = await setup();
  const id = await insertChallenge(owner.userId);
  const ach = await addItem(id);
  await pool.query('INSERT INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES ($1, $2, now())', [other.userId, ach]);
  const token = tokenOf((await (await createInvite(id, owner.cookie)).json()).url);
  await accept(token, other.cookie);
  const row = (await members(id))[0];
  assert.ok(row.completed_at);
});

test('every kind of bad token gets the same 404 message', async () => {
  const { owner, other } = await setup();
  const id = await insertChallenge(owner.userId);
  const token = tokenOf((await (await createInvite(id, owner.cookie)).json()).url);
  await call('DELETE', `/challenges/${id}/invite`, owner.cookie);
  const unknown = 'inv_' + 'A'.repeat(32);
  for (const bad of [unknown, 'x', 123, undefined, token]) {
    for (const route of [preview, accept]) {
      const res = await route(bad, other.cookie);
      assert.equal(res.status, 404, String(bad));
      assert.equal((await res.json()).error, GONE);
    }
  }
  // no body at all, and a non-object body
  for (const path of ['/invites/preview', '/invites/accept']) {
    const noBody = await call('POST', path, other.cookie);
    assert.equal(noBody.status, 404);
    const arr = await call('POST', path, other.cookie, ['x']);
    assert.equal(arr.status, 404);
    assert.equal((await arr.json()).error, GONE);
  }
  assert.equal((await members(id)).length, 0);
});

test('a link stops working when group is turned off', async () => {
  const { owner, other } = await setup();
  const id = await insertChallenge(owner.userId, { isPublic: true });
  const token = tokenOf((await (await createInvite(id, owner.cookie)).json()).url);
  // flip the flag directly, so this test covers the join with is_group, not the PATCH route's revoking
  await pool.query('UPDATE challenges SET is_group = false WHERE id = $1', [id]);
  for (const route of [preview, accept]) {
    const res = await route(token, other.cookie);
    assert.equal(res.status, 404);
    assert.equal((await res.json()).error, GONE);
  }
});

test('preview and accept need a signed-in user', async () => {
  const token = 'inv_' + 'A'.repeat(32);
  assert.equal((await preview(token)).status, 401);
  assert.equal((await accept(token)).status, 401);
});

test('creating a link for a challenge that is no longer a group answers 400 and leaves no active link', async () => {
  const { owner } = await setup();
  const id = await insertChallenge(owner.userId);
  await pool.query('UPDATE challenges SET is_group = false WHERE id = $1', [id]);
  const res = await createInvite(id, owner.cookie);
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Turn on Group challenge to create an invite link');
  assert.equal((await activeRows(id)).length, 0);
});
