// Route tests for GET/POST /api/challenges/:id/comments and DELETE .../comments/:commentId, plus the schema's own checks.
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

const call = (method, path, cookie, body) =>
  fetch(`${server.url}/api/challenges/${path}`, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const list = (id, cookie) => call('GET', `${id}/comments`, cookie);
const post = (id, cookie, body) => call('POST', `${id}/comments`, cookie, body);
const remove = (id, commentId, cookie) => call('DELETE', `${id}/comments/${commentId}`, cookie);

async function insertChallenge(creatorId, { isPublic = true } = {}) {
  const { rows } = await pool.query(
    'INSERT INTO challenges (creator_id, name, quote, is_public) VALUES ($1, $2, $3, $4) RETURNING id',
    [creatorId, 'Talked about', 'Q', isPublic]);
  return rows[0].id;
}
async function users(n) {
  const out = [];
  for (let i = 1; i <= n; i++) out.push(await createSteamUserSession(`7656119800000000${i}`, `User ${i}`));
  return out;
}
const insertComment = async (challengeId, userId, body, createdAt = new Date()) =>
  (await pool.query('INSERT INTO challenge_comments (challenge_id, user_id, body, created_at) VALUES ($1, $2, $3, $4) RETURNING id',
    [challengeId, userId, body, createdAt])).rows[0].id;

test('comments need a signed-in user', async () => {
  assert.equal((await list(1, null)).status, 401);
  assert.equal((await post(1, null, { body: 'hi' })).status, 401);
  assert.equal((await remove(1, 1, null)).status, 401);
});

test('bad ids are 400 with the right message', async () => {
  const [u] = await users(1);
  for (const res of [await list('abc', u.cookie), await post('0', u.cookie, { body: 'x' }), await remove('abc', 1, u.cookie)]) {
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'Invalid challenge id' });
  }
  const res = await remove(1, 'x', u.cookie);
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'Invalid comment id' });
});

test('POST refuses a missing body, a non-string, whitespace only, 1001 characters and a NUL', async () => {
  const [owner, u] = await users(2);
  const id = await insertChallenge(owner.userId);
  const noBody = await call('POST', `${id}/comments`, u.cookie);
  assert.equal(noBody.status, 400);
  assert.deepEqual(await (await post(id, u.cookie, [])).json(), { error: 'Request body must be a JSON object' });
  for (const bad of [undefined, 5, null, '   \n ', 'a'.repeat(1001), 'bad\0text']) {
    const res = await post(id, u.cookie, { body: bad });
    assert.equal(res.status, 400, JSON.stringify(bad)?.slice(0, 20));
    assert.deepEqual(await res.json(), { error: 'Comment must be 1 to 1000 characters' });
  }
  assert.equal((await pool.query('SELECT 1 FROM challenge_comments')).rowCount, 0);
});

test('1000 characters are accepted, and the body is trimmed', async () => {
  const [owner, u] = await users(2);
  const id = await insertChallenge(owner.userId);
  assert.equal((await post(id, u.cookie, { body: 'a'.repeat(1000) })).status, 201);
  const res = await post(id, u.cookie, { body: '  hello there \n' });
  assert.equal(res.status, 201);
  const { comment } = await res.json();
  assert.equal(comment.body, 'hello there');
  assert.equal(comment.userId, u.userId);
  assert.equal(comment.displayName, 'User 2');
  assert.deepEqual([comment.isYou, comment.canDelete], [true, true]);
  assert.equal(typeof comment.id, 'number');
  assert.ok(Date.parse(comment.createdAt) > Date.now() - 60000);
});

test('the list is newest first, with isYou and canDelete for author, creator and a third user', async () => {
  const [owner, a, b] = await users(3);
  const id = await insertChallenge(owner.userId);
  await insertComment(id, a.userId, 'oldest', '2026-01-01T00:00:00Z');
  await insertComment(id, b.userId, 'middle', '2026-01-02T00:00:00Z');
  await insertComment(id, owner.userId, 'newest', '2026-01-03T00:00:00Z');

  const flags = async (cookie) =>
    (await (await list(id, cookie)).json()).comments.map((c) => [c.body, c.isYou, c.canDelete]);
  const asA = await (await list(id, a.cookie)).json();
  assert.deepEqual(asA.comments.map((c) => c.body), ['newest', 'middle', 'oldest']);
  assert.deepEqual(Object.keys(asA.comments[0]).sort(),
    ['avatarUrl', 'body', 'canDelete', 'createdAt', 'displayName', 'id', 'isYou', 'userId']);
  assert.deepEqual(await flags(a.cookie), [['newest', false, false], ['middle', false, false], ['oldest', true, true]]);
  // the creator can delete everything on their challenge
  assert.deepEqual(await flags(owner.cookie), [['newest', true, true], ['middle', false, true], ['oldest', false, true]]);
  // a third user can delete only their own
  assert.deepEqual(await flags(b.cookie), [['newest', false, false], ['middle', true, true], ['oldest', false, false]]);
});

test('the list stops at the 100 newest comments', async () => {
  const [owner, u] = await users(2);
  const id = await insertChallenge(owner.userId);
  await pool.query(
    `INSERT INTO challenge_comments (challenge_id, user_id, body, created_at)
     SELECT $1, $2, 'c' || n, now() - n * interval '1 minute' FROM generate_series(1, 105) AS n`, [id, u.userId]);
  const { comments } = await (await list(id, u.cookie)).json();
  assert.equal(comments.length, 100);
  assert.equal(comments[0].body, 'c1');
  assert.equal(comments[99].body, 'c100');
});

test('delete: the author may, the creator may, a third user gets 403 and nothing changes', async () => {
  const [owner, a, b] = await users(3);
  const id = await insertChallenge(owner.userId);
  const byA = await insertComment(id, a.userId, 'mine');
  const byB = await insertComment(id, b.userId, 'other');

  const refused = await remove(id, byA, b.cookie);
  assert.equal(refused.status, 403);
  assert.deepEqual(await refused.json(), { error: 'You can only delete your own comments' });
  assert.equal((await pool.query('SELECT 1 FROM challenge_comments')).rowCount, 2);

  const own = await remove(id, byA, a.cookie);
  assert.equal(own.status, 200);
  assert.deepEqual(await own.json(), { ok: true });
  const moderated = await remove(id, byB, owner.cookie);
  assert.equal(moderated.status, 200);
  assert.equal((await pool.query('SELECT 1 FROM challenge_comments')).rowCount, 0);
});

test('delete with a comment id that is not on that challenge, or does not exist, is 404 Comment not found', async () => {
  const [owner, a] = await users(2);
  const one = await insertChallenge(owner.userId);
  const two = await insertChallenge(owner.userId);
  const onTwo = await insertComment(two, a.userId, 'elsewhere');
  for (const res of [await remove(one, onTwo, a.cookie), await remove(one, 99999, a.cookie)]) {
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'Comment not found' });
  }
  assert.equal((await pool.query('SELECT 1 FROM challenge_comments')).rowCount, 1);
});

test('a private challenge is 404 for a stranger on GET, POST and DELETE', async () => {
  const [owner, stranger] = await users(2);
  const id = await insertChallenge(owner.userId, { isPublic: false });
  const commentId = await insertComment(id, owner.userId, 'secret');
  for (const res of [await list(id, stranger.cookie), await post(id, stranger.cookie, { body: 'hi' }), await remove(id, commentId, stranger.cookie)]) {
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'Challenge not found' });
  }
  assert.equal((await pool.query('SELECT 1 FROM challenge_comments')).rowCount, 1);
  // the creator of a private challenge can use it
  assert.equal((await list(id, owner.cookie)).status, 200);
});

test('deleting a challenge removes its comments and ratings', async () => {
  const [owner, a] = await users(2);
  const id = await insertChallenge(owner.userId);
  await insertComment(id, a.userId, 'bye');
  await pool.query('INSERT INTO challenge_ratings (challenge_id, user_id, rating) VALUES ($1, $2, 4)', [id, a.userId]);
  const res = await call('DELETE', String(id), owner.cookie);
  assert.equal(res.status, 200);
  assert.equal((await pool.query('SELECT 1 FROM challenge_comments')).rowCount, 0);
  assert.equal((await pool.query('SELECT 1 FROM challenge_ratings')).rowCount, 0);
});

test('the database itself refuses rating 6 and an empty or 1001-character comment', async () => {
  const [owner, a] = await users(2);
  const id = await insertChallenge(owner.userId);
  const check = (err) => err.code === '23514';
  await assert.rejects(pool.query('INSERT INTO challenge_ratings (challenge_id, user_id, rating) VALUES ($1, $2, 6)', [id, a.userId]), check);
  await assert.rejects(pool.query('INSERT INTO challenge_ratings (challenge_id, user_id, rating) VALUES ($1, $2, 0)', [id, a.userId]), check);
  await assert.rejects(pool.query(`INSERT INTO challenge_comments (challenge_id, user_id, body) VALUES ($1, $2, '')`, [id, a.userId]), check);
  await assert.rejects(pool.query('INSERT INTO challenge_comments (challenge_id, user_id, body) VALUES ($1, $2, $3)', [id, a.userId, 'a'.repeat(1001)]), check);
});
