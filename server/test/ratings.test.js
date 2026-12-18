// Route tests for PUT/DELETE /api/challenges/:id/rating and the rating fields on the challenge and browse responses.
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

const send = (method, id, cookie, body) =>
  fetch(`${server.url}/api/challenges/${id}/rating`, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const rate = (id, cookie, rating) => send('PUT', id, cookie, { rating });

async function insertChallenge(creatorId, { isPublic = true } = {}) {
  const { rows } = await pool.query(
    'INSERT INTO challenges (creator_id, name, quote, is_public) VALUES ($1, $2, $3, $4) RETURNING id',
    [creatorId, 'Rated', 'Q', isPublic]);
  return rows[0].id;
}
// Gives a challenge one item so it shows up in browse.
async function addOneItem(challengeId) {
  const game = (await pool.query(`INSERT INTO games (kind, steam_appid, name) VALUES ('steam', 10, 'G') RETURNING id`)).rows[0].id;
  const ach = (await pool.query(
    `INSERT INTO achievements (game_id, source, api_name, name) VALUES ($1, 'steam', 'A', 'A') RETURNING id`, [game])).rows[0].id;
  await pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position) VALUES ($1, $2, 0)', [challengeId, ach]);
}
async function users(n) {
  const out = [];
  for (let i = 1; i <= n; i++) out.push(await createSteamUserSession(`7656119800000000${i}`, `User ${i}`));
  return out;
}
const getChallenge = async (id, cookie) =>
  (await (await fetch(`${server.url}/api/challenges/${id}`, { headers: { cookie } })).json()).challenge;

test('rating needs a signed-in user', async () => {
  assert.equal((await rate(1, null, 3)).status, 401);
  assert.equal((await send('DELETE', 1, null)).status, 401);
});

test('a bad challenge id is 400', async () => {
  const [u] = await users(1);
  for (const bad of ['abc', '0', '01', '99999999999']) {
    const res = await rate(bad, u.cookie, 3);
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'Invalid challenge id' });
    assert.equal((await send('DELETE', bad, u.cookie)).status, 400);
  }
});

test('a missing body, a string, 0, 6 and 2.5 are all 400 and store nothing', async () => {
  const [owner, u] = await users(2);
  const id = await insertChallenge(owner.userId);
  const noBody = await send('PUT', id, u.cookie);
  assert.equal(noBody.status, 400);
  const notObject = await send('PUT', id, u.cookie, [4]);
  assert.deepEqual(await notObject.json(), { error: 'Request body must be a JSON object' });
  for (const bad of ['4', 0, 6, 2.5, null, true]) {
    const res = await rate(id, u.cookie, bad);
    assert.equal(res.status, 400, `rating ${JSON.stringify(bad)}`);
    assert.deepEqual(await res.json(), { error: 'Rating must be a whole number from 1 to 5' });
  }
  assert.equal((await pool.query('SELECT 1 FROM challenge_ratings')).rowCount, 0);
});

test('the creator cannot rate their own challenge (403)', async () => {
  const [owner] = await users(1);
  const id = await insertChallenge(owner.userId);
  const res = await rate(id, owner.cookie, 5);
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: 'You cannot rate your own challenge' });
});

test('a private challenge the viewer cannot see is 404', async () => {
  const [owner, stranger] = await users(2);
  const id = await insertChallenge(owner.userId, { isPublic: false });
  for (const res of [await rate(id, stranger.cookie, 3), await send('DELETE', id, stranger.cookie), await rate(999, stranger.cookie, 3)]) {
    assert.equal(res.status, 404);
    assert.deepEqual(await res.json(), { error: 'Challenge not found' });
  }
});

test('a first rating gives the summary, and rating again replaces it in the same row', async () => {
  const [owner, u] = await users(2);
  const id = await insertChallenge(owner.userId);
  const first = await rate(id, u.cookie, 4);
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { rating: { average: 4, count: 1, mine: 4 } });
  const before = (await pool.query('SELECT created_at, updated_at FROM challenge_ratings')).rows[0];

  await new Promise((r) => setTimeout(r, 20));
  const second = await rate(id, u.cookie, 2);
  assert.deepEqual(await second.json(), { rating: { average: 2, count: 1, mine: 2 } });
  const rows = (await pool.query('SELECT rating, created_at, updated_at FROM challenge_ratings')).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].rating, 2);
  assert.equal(rows[0].created_at.getTime(), before.created_at.getTime());
  assert.ok(rows[0].updated_at > before.updated_at, 'updated_at moved');
});

test('the average of several users is rounded to one decimal and mine is the viewer\'s own', async () => {
  const [owner, a, b, c] = await users(4);
  const id = await insertChallenge(owner.userId);
  await rate(id, a.cookie, 5);
  await rate(id, b.cookie, 4);
  const res = await rate(id, c.cookie, 4); // (5 + 4 + 4) / 3 = 4.333...
  const { rating } = await res.json();
  assert.deepEqual(rating, { average: 4.3, count: 3, mine: 4 });
  assert.equal(typeof rating.average, 'number');
  // the creator never rated: mine is null for them, the average is the same
  assert.deepEqual((await getChallenge(id, owner.cookie)).rating, { average: 4.3, count: 3, mine: null });
  assert.equal((await getChallenge(id, a.cookie)).rating.mine, 5);
});

test('DELETE removes the viewer\'s rating, and is fine when there is none', async () => {
  const [owner, a, b] = await users(3);
  const id = await insertChallenge(owner.userId);
  await rate(id, a.cookie, 5);
  await rate(id, b.cookie, 3);
  const removed = await send('DELETE', id, a.cookie);
  assert.equal(removed.status, 200);
  assert.deepEqual(await removed.json(), { rating: { average: 3, count: 1, mine: null } });
  const again = await send('DELETE', id, a.cookie);
  assert.equal(again.status, 200);
  assert.deepEqual(await again.json(), { rating: { average: 3, count: 1, mine: null } });
  assert.equal((await pool.query('SELECT 1 FROM challenge_ratings')).rowCount, 1);
});

test('an unrated challenge has a null average and zero count', async () => {
  const [owner, u] = await users(2);
  const id = await insertChallenge(owner.userId);
  assert.deepEqual((await getChallenge(id, u.cookie)).rating, { average: null, count: 0, mine: null });
  assert.deepEqual(await (await send('DELETE', id, u.cookie)).json(), { rating: { average: null, count: 0, mine: null } });
});

test('browse rows carry ratingAverage and ratingCount (null and 0 when unrated)', async () => {
  const [owner, a, b] = await users(3);
  const rated = await insertChallenge(owner.userId);
  const unrated = await insertChallenge(owner.userId);
  await addOneItem(rated);
  await pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position) SELECT $1, achievement_id, 0 FROM challenge_items WHERE challenge_id = $2', [unrated, rated]);
  await rate(rated, a.cookie, 5);
  await rate(rated, b.cookie, 4);
  const { challenges } = await (await fetch(`${server.url}/api/challenges`, { headers: { cookie: a.cookie } })).json();
  const byId = Object.fromEntries(challenges.map((c) => [c.id, c]));
  assert.equal(byId[rated].ratingAverage, 4.5);
  assert.equal(byId[rated].ratingCount, 2);
  assert.equal(byId[unrated].ratingAverage, null);
  assert.equal(byId[unrated].ratingCount, 0);
});
