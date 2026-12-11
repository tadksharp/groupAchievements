// Route tests for mod API keys: POST /api/mods/:id/keys and DELETE /api/mods/:id/keys/:keyId.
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

function call(method, path, cookie, body) {
  const headers = cookie ? { cookie } : {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  return fetch(`${server.url}/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

// A signed-in author with one mod; returns { me, modId }.
async function authorWithMod(steamId = '76561198000000001') {
  const me = await createSteamUserSession(steamId, 'Ada');
  const { rows } = await pool.query(
    `INSERT INTO games (kind, steam_appid, name) VALUES ('steam', $1, 'Dota') RETURNING id`, [Number(steamId.slice(-6))]);
  await pool.query('INSERT INTO user_games (user_id, game_id) VALUES ($1, $2)', [me.userId, rows[0].id]);
  const res = await call('POST', '/mods', me.cookie, { name: 'Mod', parentAppId: Number(steamId.slice(-6)) });
  return { me, modId: (await res.json()).mod.id };
}
const addKey = async (me, modId, body = {}) => (await call('POST', `/mods/${modId}/keys`, me.cookie, body)).json();

test('signed out is 401', async () => {
  assert.equal((await call('POST', '/mods/1/keys', null, {})).status, 401);
  assert.equal((await call('DELETE', '/mods/1/keys/1', null)).status, 401);
});

test('create returns the plaintext once and stores only its hash', async () => {
  const { me, modId } = await authorWithMod();
  const res = await call('POST', `/mods/${modId}/keys`, me.cookie, { label: ' build ' });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.match(body.plaintext, /^modkey_[A-Za-z0-9_-]{32}$/);
  assert.deepEqual(Object.keys(body.key).sort(), ['createdAt', 'id', 'label', 'lastUsedAt', 'prefix', 'revokedAt']);
  assert.equal(body.key.label, 'build');
  assert.equal(body.key.prefix, body.plaintext.slice(0, 13));
  assert.equal(body.key.revokedAt, null);
  assert.equal(JSON.stringify(body).includes('hash'), false);

  const { rows } = await pool.query('SELECT * FROM api_keys');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].key_hash, hashSecret(body.plaintext));
  // no column holds the plaintext
  assert.equal(JSON.stringify(rows[0]).includes(body.plaintext), false);
});

test('the owner sees keys newest first, never a hash; another user sees no keys property', async () => {
  const { me, modId } = await authorWithMod();
  const other = await createSteamUserSession('76561198000000002', 'Bob');
  const first = await addKey(me, modId, { label: 'first' });
  const second = await addKey(me, modId, { label: 'second' });
  const text = await (await call('GET', `/mods/${modId}`, me.cookie)).text();
  assert.equal(text.includes('hash'), false);
  assert.equal(text.includes(first.plaintext), false);
  const { mod } = JSON.parse(text);
  assert.deepEqual(mod.keys.map((k) => k.id), [second.key.id, first.key.id]);
  const seen = (await (await call('GET', `/mods/${modId}`, other.cookie)).json()).mod;
  assert.equal('keys' in seen, false);
});

test('a label over 50 characters is 400', async () => {
  const { me, modId } = await authorWithMod();
  const res = await call('POST', `/mods/${modId}/keys`, me.cookie, { label: 'x'.repeat(51) });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Label must be 50 characters or fewer');
  assert.equal((await pool.query('SELECT 1 FROM api_keys')).rowCount, 0);
});

test('create works with no body at all', async () => {
  const { me, modId } = await authorWithMod();
  const res = await call('POST', `/mods/${modId}/keys`, me.cookie);
  assert.equal(res.status, 201);
  assert.equal((await res.json()).key.label, '');
});

test('the 6th active key is 409; revoking one makes room', async () => {
  const { me, modId } = await authorWithMod();
  const keys = [];
  for (let i = 0; i < 5; i++) keys.push((await addKey(me, modId)).key);
  const res = await call('POST', `/mods/${modId}/keys`, me.cookie, {});
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'A mod can have at most 5 active keys. Revoke one first.');
  assert.equal((await call('DELETE', `/mods/${modId}/keys/${keys[0].id}`, me.cookie)).status, 200);
  assert.equal((await call('POST', `/mods/${modId}/keys`, me.cookie, {})).status, 201);
});

test('revoke sets revokedAt and a second revoke keeps the first time', async () => {
  const { me, modId } = await authorWithMod();
  const { key } = await addKey(me, modId);
  const first = await call('DELETE', `/mods/${modId}/keys/${key.id}`, me.cookie);
  assert.equal(first.status, 200);
  const revoked = (await first.json()).key;
  assert.ok(revoked.revokedAt);
  assert.equal(JSON.stringify(revoked).includes('hash'), false);
  const again = (await (await call('DELETE', `/mods/${modId}/keys/${key.id}`, me.cookie)).json()).key;
  assert.equal(again.revokedAt, revoked.revokedAt);
});

test('a key of another mod under my mod URL is 404 and stays active', async () => {
  const mine = await authorWithMod('76561198000000001');
  const theirs = await authorWithMod('76561198000000002');
  const { key } = await addKey(theirs.me, theirs.modId);
  const res = await call('DELETE', `/mods/${mine.modId}/keys/${key.id}`, mine.me.cookie);
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'Key not found');
  assert.equal((await pool.query('SELECT revoked_at FROM api_keys WHERE id = $1', [key.id])).rows[0].revoked_at, null);
});

test('another user gets 403 on create and revoke, and nothing changes', async () => {
  const { me, modId } = await authorWithMod();
  const other = await createSteamUserSession('76561198000000002', 'Bob');
  const { key } = await addKey(me, modId);
  assert.equal((await call('POST', `/mods/${modId}/keys`, other.cookie, {})).status, 403);
  assert.equal((await call('DELETE', `/mods/${modId}/keys/${key.id}`, other.cookie)).status, 403);
  const { rows } = await pool.query('SELECT revoked_at FROM api_keys');
  assert.deepEqual(rows, [{ revoked_at: null }]);
});

test('bad ids and unknown mods', async () => {
  const { me, modId } = await authorWithMod();
  assert.equal((await call('POST', '/mods/abc/keys', me.cookie, {})).status, 400);
  assert.equal((await call('POST', '/mods/999/keys', me.cookie, {})).status, 404);
  const bad = await call('DELETE', `/mods/${modId}/keys/abc`, me.cookie);
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, 'Invalid key id');
  assert.equal((await call('DELETE', `/mods/${modId}/keys/999`, me.cookie)).status, 404);
});

test('two key requests at the same moment at four active keys leave five', async () => {
  const { me, modId } = await authorWithMod();
  for (let round = 0; round < 5; round++) {
    await pool.query('DELETE FROM api_keys');
    for (let i = 0; i < 4; i++) await addKey(me, modId);
    const results = await Promise.all([
      call('POST', `/mods/${modId}/keys`, me.cookie, {}),
      call('POST', `/mods/${modId}/keys`, me.cookie, {}),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409], `round ${round}`);
    assert.equal((await pool.query('SELECT 1 FROM api_keys WHERE revoked_at IS NULL')).rowCount, 5);
  }
});
