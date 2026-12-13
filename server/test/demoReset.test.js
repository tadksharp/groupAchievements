// Route tests for POST /api/demo/reset: who may call it, the two-minute cooldown, and the race between two calls.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { pool } from '../src/db.js';
import { SAMPLE_APP_ID_MIN } from '../src/seedData.js';
import { runSeed } from '../src/seed.js';
import { startTestServer, resetDatabase, cookieFrom, createSteamUserSession } from './helpers.js';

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

const reset = (cookie) =>
  fetch(`${server.url}/api/demo/reset`, { method: 'POST', headers: cookie ? { cookie } : {} });
const demoCookie = async () => cookieFrom(await fetch(`${server.url}/api/auth/demo`, { method: 'POST' }));
const sampleGames = async () =>
  (await pool.query('SELECT count(*)::int AS n FROM games WHERE steam_appid >= $1', [SAMPLE_APP_ID_MIN])).rows[0].n;
// Pretend the last reset happened this many seconds ago (no real waiting in tests).
const ageReset = (seconds) =>
  pool.query('UPDATE users SET library_synced_at = now() - make_interval(secs => $1) WHERE is_demo', [seconds]);

test('signed out is 401', async () => {
  const res = await reset();
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: 'Sign in required' });
});

test('a normal user is 403 and the sample world is untouched', async () => {
  const { cookie } = await createSteamUserSession('76561198000000001');
  const res = await reset(cookie);
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: 'Only the demo account can reset the sample data' });
  assert.equal(await sampleGames(), 0);
});

test('the demo user gets 200, the sample world, and keeps their session', async () => {
  const cookie = await demoCookie();
  const res = await reset(cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(await sampleGames(), 4);
  const me = await (await fetch(`${server.url}/api/me`, { headers: { cookie } })).json();
  assert.equal(me.user.isDemo, true);
});

test('a second reset straight away is 429 with Retry-After', async () => {
  const cookie = await demoCookie();
  assert.equal((await reset(cookie)).status, 200);
  const res = await reset(cookie);
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { error: 'The sample data was reset less than two minutes ago. Try again shortly.' });
  const wait = Number(res.headers.get('retry-after'));
  assert.ok(wait >= 1 && wait <= 120, `Retry-After was ${wait}`);
});

test('after the cooldown has passed a reset works again', async () => {
  const cookie = await demoCookie();
  await reset(cookie);
  await ageReset(121);
  assert.equal((await reset(cookie)).status, 200);
  await ageReset(119);
  assert.equal((await reset(cookie)).status, 429);
});

test('two resets at once give exactly one 200 and one 429', async () => {
  const cookie = await demoCookie();
  const statuses = (await Promise.all([reset(cookie), reset(cookie)])).map((r) => r.status).sort();
  assert.deepEqual(statuses, [200, 429]);
});

test('a reset signs nobody out and removes changes the demo user made', async () => {
  const cookie = await demoCookie();
  const other = await demoCookie(); // a second visitor with their own session
  await reset(cookie);
  await pool.query(`INSERT INTO challenges (creator_id, name) SELECT id, 'Scratch' FROM users WHERE is_demo`);
  await ageReset(121);
  await reset(other);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM challenges WHERE name = 'Scratch'`)).rows[0].n, 0);
  for (const c of [cookie, other]) {
    const me = await (await fetch(`${server.url}/api/me`, { headers: { cookie: c } })).json();
    assert.equal(me.user.isDemo, true);
  }
});

test('a sample player is 403 and the sample world is untouched', async () => {
  await runSeed(pool);
  const login = await fetch(`${server.url}/api/auth/demo`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ persona: 'author' }),
  });
  const res = await reset(cookieFrom(login));
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: 'Only the demo account can reset the sample data' });
  assert.equal(await sampleGames(), 4);
});
