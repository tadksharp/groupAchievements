// Tests for sessions, demo login, /api/me and logout against the real test database.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import app from '../src/app.js';
import { pool } from '../src/db.js';
import { loadUser, requireUser } from '../src/middleware/auth.js';
import { startTestServer, resetDatabase, cookieFrom, createSteamUserSession } from './helpers.js';

let server;
before(async () => {
  await resetDatabase();
  server = await startTestServer(app);
});
after(async () => {
  await server.close();
  await pool.end();
});

const me = (cookie) =>
  fetch(`${server.url}/api/me`, { headers: cookie ? { cookie } : {} });
const demoLogin = () => fetch(`${server.url}/api/auth/demo`, { method: 'POST' });

test('GET /api/me without a cookie returns { user: null }', async () => {
  const res = await me();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { user: null });
});

test('POST /api/auth/demo signs in the demo user and sets an httpOnly cookie', async () => {
  const res = await demoLogin();
  assert.equal(res.status, 200);
  const { user } = await res.json();
  assert.equal(user.isDemo, true);
  assert.equal(user.displayName, 'Demo Player');
  assert.equal(user.steamId, null);
  const setCookie = res.headers.get('set-cookie');
  assert.match(setCookie, /^sid=[0-9a-f]{64};/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Lax/);
});

test('GET /api/me with the cookie returns the demo user', async () => {
  const cookie = cookieFrom(await demoLogin());
  const { user } = await (await me(cookie)).json();
  assert.equal(user.isDemo, true);
  assert.equal(user.displayName, 'Demo Player');
});

test('demo login twice reuses the same user row', async () => {
  const a = (await (await demoLogin()).json()).user;
  const b = (await (await demoLogin()).json()).user;
  assert.equal(a.id, b.id);
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM users');
  assert.equal(rows[0].n, 1);
});

test('the sessions table stores a hash, not the cookie value', async () => {
  const token = cookieFrom(await demoLogin()).slice('sid='.length);
  const { rows } = await pool.query('SELECT id_hash FROM sessions');
  assert.ok(rows.length > 0);
  assert.ok(rows.every((r) => r.id_hash !== token));
});

test('POST /api/auth/logout deletes the session; the old cookie stops working', async () => {
  const cookie = cookieFrom(await demoLogin());
  const res = await fetch(`${server.url}/api/auth/logout`, { method: 'POST', headers: { cookie } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.match(res.headers.get('set-cookie'), /Max-Age=0/);
  assert.deepEqual(await (await me(cookie)).json(), { user: null });
});

test('logout without a cookie still returns { ok: true }', async () => {
  const res = await fetch(`${server.url}/api/auth/logout`, { method: 'POST' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test('a garbage cookie is treated as signed out', async () => {
  for (const cookie of ['sid=not-a-real-token', 'sid=%E0%A4%A']) {
    const res = await me(cookie);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { user: null });
  }
});

test('an expired session is treated as signed out', async () => {
  const cookie = cookieFrom(await demoLogin());
  await pool.query("UPDATE sessions SET expires_at = now() - interval '1 second'");
  assert.deepEqual(await (await me(cookie)).json(), { user: null });
});

test('signing in again deletes the previous session', async () => {
  const first = cookieFrom(await demoLogin());
  const second = await fetch(`${server.url}/api/auth/demo`, { method: 'POST', headers: { cookie: first } });
  assert.equal(second.status, 200);
  assert.deepEqual(await (await me(first)).json(), { user: null });
  assert.equal((await (await me(cookieFrom(second))).json()).user.isDemo, true);
});

test("signing in removes that user's expired sessions and keeps live ones", async () => {
  await demoLogin(); // two sessions for the demo user (no cookie sent, so the first is not replaced)
  const live = cookieFrom(await demoLogin());
  const { rows: [{ id }] } = await pool.query('SELECT id_hash AS id FROM sessions ORDER BY created_at LIMIT 1');
  await pool.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE id_hash = $1", [id]);
  await demoLogin();
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM sessions WHERE expires_at <= now()');
  assert.equal(rows[0].n, 0);
  assert.equal((await (await me(live)).json()).user.isDemo, true); // the live one survived
});

test("signing in leaves another user's sessions alone", async () => {
  const { userId } = await createSteamUserSession('76561198000000009');
  await pool.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = $1", [userId]);
  await demoLogin();
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM sessions WHERE user_id = $1', [userId])).rows[0].n, 1);
});

test('login and logout set the session cookie the same way', async () => {
  const login = await demoLogin();
  const logout = await fetch(`${server.url}/api/auth/logout`, { method: 'POST' });
  const attrs = (res) => res.headers.get('set-cookie').split('; ').slice(1).filter((a) => !a.startsWith('Max-Age')).join('; ');
  assert.equal(attrs(logout), attrs(login));
});

test('requireUser answers 401 JSON when signed out', async () => {
  const tiny = express();
  tiny.use(loadUser);
  tiny.get('/private', requireUser, (req, res) => res.json({ id: req.user.id }));
  const tinyServer = await startTestServer(tiny);
  try {
    const res = await fetch(`${tinyServer.url}/private`);
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: 'Sign in required' });
    const cookie = cookieFrom(await demoLogin());
    const ok = await fetch(`${tinyServer.url}/private`, { headers: { cookie } });
    assert.equal(ok.status, 200);
  } finally {
    await tinyServer.close();
  }
});
