// Route tests for player link tokens: /api/link-tokens, plus what mod detail and list report about them.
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

// An author with one mod named "Mod"; returns the mod id.
async function modBy(author) {
  const { rows } = await pool.query(`INSERT INTO games (kind, steam_appid, name) VALUES ('steam', 570, 'Dota') RETURNING id`);
  await pool.query('INSERT INTO user_games (user_id, game_id) VALUES ($1, $2)', [author.userId, rows[0].id]);
  const res = await call('POST', '/mods', author.cookie, { name: 'Mod', parentAppId: 570 });
  return (await res.json()).mod.id;
}
const link = async (user, modId) => (await call('POST', '/link-tokens', user.cookie, { modId })).json();
const activeCount = async () => (await pool.query('SELECT count(*)::int AS n FROM link_tokens WHERE revoked_at IS NULL')).rows[0].n;

test('signed out is 401', async () => {
  for (const [method, path] of [['POST', '/link-tokens'], ['GET', '/link-tokens'], ['DELETE', '/link-tokens/1']]) {
    assert.equal((await call(method, path, null, method === 'POST' ? {} : undefined)).status, 401, `${method} ${path}`);
  }
});

test('any player can create a token for a mod they do not own', async () => {
  const author = await createSteamUserSession('76561198000000001', 'Ada');
  const player = await createSteamUserSession('76561198000000002', 'Bob');
  const modId = await modBy(author);
  const res = await call('POST', '/link-tokens', player.cookie, { modId });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.match(body.plaintext, /^link_[A-Za-z0-9_-]{32}$/);
  assert.deepEqual(Object.keys(body.linkToken).sort(), ['createdAt', 'id', 'modId', 'modName']);
  assert.equal(body.linkToken.modName, 'Mod');
  assert.equal(JSON.stringify(body).includes('hash'), false);
  const { rows } = await pool.query('SELECT user_id, mod_id, token_hash FROM link_tokens');
  assert.deepEqual(rows, [{ user_id: player.userId, mod_id: modId, token_hash: hashSecret(body.plaintext) }]);
});

test('creating again revokes my first token and never touches another player', async () => {
  const author = await createSteamUserSession('76561198000000001', 'Ada');
  const player = await createSteamUserSession('76561198000000002', 'Bob');
  const third = await createSteamUserSession('76561198000000003', 'Cy');
  const modId = await modBy(author);
  const theirs = await link(third, modId);
  const first = await link(player, modId);
  const second = await link(player, modId);
  const { rows } = await pool.query('SELECT id, user_id, revoked_at FROM link_tokens WHERE user_id = $1 ORDER BY id', [player.userId]);
  assert.equal(rows.length, 2);
  assert.ok(rows[0].revoked_at);
  assert.equal(rows[0].id, first.linkToken.id);
  assert.equal(rows[1].revoked_at, null);
  assert.equal(rows[1].id, second.linkToken.id);
  assert.equal((await pool.query('SELECT revoked_at FROM link_tokens WHERE id = $1', [theirs.linkToken.id])).rows[0].revoked_at, null);
});

test('GET lists only my active tokens, newest first', async () => {
  const author = await createSteamUserSession('76561198000000001', 'Ada');
  const player = await createSteamUserSession('76561198000000002', 'Bob');
  const modId = await modBy(author);
  await link(author, modId);
  const mine = await link(player, modId);
  const list = await (await call('GET', '/link-tokens', player.cookie)).json();
  assert.deepEqual(list.linkTokens.map((t) => [t.id, t.modId, t.modName]), [[mine.linkToken.id, modId, 'Mod']]);
  assert.equal(JSON.stringify(list).includes('hash'), false);
});

test('GET lists my tokens for two mods, newest first', async () => {
  const author = await createSteamUserSession('76561198000000001', 'Ada');
  const player = await createSteamUserSession('76561198000000002', 'Bob');
  const first = await modBy(author);
  const second = (await (await call('POST', '/mods', author.cookie, { name: 'Second', parentAppId: 570 })).json()).mod.id;
  await link(player, first);
  await link(player, second);
  const list = await (await call('GET', '/link-tokens', player.cookie)).json();
  assert.deepEqual(list.linkTokens.map((t) => t.modId), [second, first]);
});

test('mod detail linkToken is null after revoke and has the new id after regenerate', async () => {
  const author = await createSteamUserSession('76561198000000001', 'Ada');
  const modId = await modBy(author);
  const detail = async () => (await (await call('GET', `/mods/${modId}`, author.cookie)).json()).mod.linkToken;
  const first = await link(author, modId);
  await call('DELETE', `/link-tokens/${first.linkToken.id}`, author.cookie);
  assert.equal(await detail(), null);
  const second = await link(author, modId);
  assert.equal((await detail()).id, second.linkToken.id);
});

test('the mod list never contains a hash', async () => {
  const author = await createSteamUserSession('76561198000000001', 'Ada');
  const modId = await modBy(author);
  await link(author, modId);
  assert.equal((await (await call('GET', '/mods', author.cookie)).text()).includes('hash'), false);
});

test('mod detail linkToken and list linked depend on the viewer', async () => {
  const author = await createSteamUserSession('76561198000000001', 'Ada');
  const player = await createSteamUserSession('76561198000000002', 'Bob');
  const modId = await modBy(author);
  const { linkToken } = await link(player, modId);
  const mineDetail = (await (await call('GET', `/mods/${modId}`, player.cookie)).json()).mod;
  assert.deepEqual(mineDetail.linkToken, { id: linkToken.id, createdAt: linkToken.createdAt });
  assert.equal('keys' in mineDetail, false);
  assert.equal((await (await call('GET', `/mods/${modId}`, author.cookie)).json()).mod.linkToken, null);
  assert.equal((await (await call('GET', '/mods', player.cookie)).json()).mods[0].linked, true);
  assert.equal((await (await call('GET', '/mods', author.cookie)).json()).mods[0].linked, false);
});

test('revoke answers 200 twice, and the token leaves the list', async () => {
  const author = await createSteamUserSession('76561198000000001', 'Ada');
  const modId = await modBy(author);
  const { linkToken } = await link(author, modId);
  for (let i = 0; i < 2; i++) {
    const res = await call('DELETE', `/link-tokens/${linkToken.id}`, author.cookie);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  }
  assert.deepEqual((await (await call('GET', '/link-tokens', author.cookie)).json()).linkTokens, []);
});

test("another player's token id is 404 and stays active", async () => {
  const author = await createSteamUserSession('76561198000000001', 'Ada');
  const player = await createSteamUserSession('76561198000000002', 'Bob');
  const modId = await modBy(author);
  const { linkToken } = await link(player, modId);
  const res = await call('DELETE', `/link-tokens/${linkToken.id}`, author.cookie);
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'Link token not found');
  assert.equal(await activeCount(), 1);
  const bad = await call('DELETE', '/link-tokens/abc', author.cookie);
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, 'Invalid link token id');
});

test('a bad modId is 400, an unknown mod is 404 and revokes nothing', async () => {
  const author = await createSteamUserSession('76561198000000001', 'Ada');
  const modId = await modBy(author);
  await link(author, modId);
  for (const body of [{}, { modId: '1' }, { modId: 0 }, { modId: 2147483648 }, { modId: 1.5 }, []]) {
    const res = await call('POST', '/link-tokens', author.cookie, body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal((await res.json()).error, 'Invalid mod id');
  }
  const res = await call('POST', '/link-tokens', author.cookie, { modId: 999 });
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, 'Mod not found');
  assert.equal(await activeCount(), 1);
});

test('deleting the mod removes its tokens', async () => {
  const author = await createSteamUserSession('76561198000000001', 'Ada');
  const modId = await modBy(author);
  await link(author, modId);
  assert.equal((await call('DELETE', `/mods/${modId}`, author.cookie)).status, 200);
  assert.equal((await pool.query('SELECT 1 FROM link_tokens')).rowCount, 0);
});

test('two link-token requests at the same moment leave one active token', async () => {
  const author = await createSteamUserSession('76561198000000001', 'Ada');
  const player = await createSteamUserSession('76561198000000002', 'Bob');
  const modId = await modBy(author);
  for (let round = 0; round < 5; round++) {
    await pool.query('DELETE FROM link_tokens');
    const [a, b] = await Promise.all([
      call('POST', '/link-tokens', player.cookie, { modId }),
      call('POST', '/link-tokens', player.cookie, { modId }),
    ]);
    assert.equal(a.status, 201);
    assert.equal(b.status, 201);
    assert.equal(await activeCount(), 1, `round ${round}`);
    assert.equal((await pool.query('SELECT 1 FROM link_tokens')).rowCount, 2);
  }
});
