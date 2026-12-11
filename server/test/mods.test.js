// Route tests for mods: create, list, read, update and delete (/api/mods).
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

// body: undefined sends no body at all; anything else is sent as JSON.
function call(method, path, cookie, body) {
  const headers = cookie ? { cookie } : {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  return fetch(`${server.url}/api/mods${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const count = async (table) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

// A Steam game that this user owns.
async function ownGame(userId, appId, name = `Game ${appId}`) {
  const { rows } = await pool.query(
    `INSERT INTO games (kind, steam_appid, name, icon_url) VALUES ('steam', $1, $2, 'g.png') RETURNING id`, [appId, name]);
  await pool.query('INSERT INTO user_games (user_id, game_id) VALUES ($1, $2)', [userId, rows[0].id]);
  return rows[0].id;
}
const createMod = async (cookie, body) => (await (await call('POST', '', cookie, body)).json()).mod;

test('signed out is 401 on every route', async () => {
  const routes = [['POST', ''], ['GET', ''], ['GET', '/1'], ['PATCH', '/1'], ['DELETE', '/1'],
    ['POST', '/1/achievements'], ['PATCH', '/1/achievements/1'], ['DELETE', '/1/achievements/1']];
  for (const [method, path] of routes) {
    const res = await call(method, path, null, method === 'GET' || method === 'DELETE' ? undefined : {});
    assert.equal(res.status, 401, `${method} ${path}`);
  }
});

test('create returns the full shape and stores a mod game row pointing at the parent', async () => {
  const me = await createSteamUserSession('76561198000000001', 'Ada');
  const parentId = await ownGame(me.userId, 570, 'Dota');
  const res = await call('POST', '', me.cookie, { name: '  Cool Mod ', parentAppId: 570 });
  assert.equal(res.status, 201);
  const { mod } = await res.json();
  const { id, createdAt, ...rest } = mod;
  assert.equal(typeof id, 'number');
  assert.ok(!Number.isNaN(Date.parse(createdAt)));
  assert.deepEqual(rest, {
    name: 'Cool Mod', description: '', authorName: 'Ada', isOwner: true,
    parentGame: { appId: 570, name: 'Dota', iconUrl: 'g.png' }, parentInLibrary: true, achievements: [], linkToken: null, keys: [],
  });
  const { rows } = await pool.query(
    `SELECT g.kind, g.name, g.parent_game_id, m.author_id FROM mods m JOIN games g ON g.id = m.game_id WHERE m.id = $1`, [id]);
  assert.deepEqual(rows, [{ kind: 'mod', name: 'Cool Mod', parent_game_id: parentId, author_id: me.userId }]);
});

test('create refuses a game that is not in my library, creating nothing', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const other = await createSteamUserSession('76561198000000002');
  await ownGame(other.userId, 570);
  for (const parentAppId of [999, 570]) {
    const res = await call('POST', '', me.cookie, { name: 'x', parentAppId });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'Pick a game from your library');
  }
  assert.equal(await count('mods'), 0);
  assert.equal(await count('games'), 1);
});

test('create refuses a mod game row as the parent', async () => {
  const me = await createSteamUserSession('76561198000000001');
  await ownGame(me.userId, 570);
  const first = await createMod(me.cookie, { name: 'First', parentAppId: 570 });
  const { rows } = await pool.query('SELECT id, steam_appid FROM games WHERE id = (SELECT game_id FROM mods WHERE id = $1)', [first.id]);
  await pool.query('INSERT INTO user_games (user_id, game_id) VALUES ($1, $2)', [me.userId, rows[0].id]);
  // The schema CHECK (a mod's games row has no steam_appid) is the real guard; this shows the lookup cannot match it.
  assert.equal(rows[0].steam_appid, null);
  const res = await call('POST', '', me.cookie, { name: 'Second', parentAppId: rows[0].id });
  assert.equal(res.status, 400);
  assert.equal(await count('mods'), 1);
});

test('create refuses a bad parentAppId and a missing name', async () => {
  const me = await createSteamUserSession('76561198000000001');
  for (const body of [{ name: 'x', parentAppId: 2147483648 }, { name: 'x', parentAppId: '570' }, { name: 'x' }]) {
    const res = await call('POST', '', me.cookie, body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal((await res.json()).error, 'Pick a game from your library');
  }
  const res = await call('POST', '', me.cookie, { parentAppId: 570 });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Name must be 1 to 100 characters');
});

test('the 11th mod is refused', async () => {
  const me = await createSteamUserSession('76561198000000001');
  await ownGame(me.userId, 570);
  for (let i = 1; i <= 10; i++) assert.equal((await call('POST', '', me.cookie, { name: `M${i}`, parentAppId: 570 })).status, 201);
  const res = await call('POST', '', me.cookie, { name: 'M11', parentAppId: 570 });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'You can have at most 10 mods');
  assert.equal(await count('mods'), 10);
});

test('list puts my mods first and reports achievementCount', async () => {
  const me = await createSteamUserSession('76561198000000001', 'Ada');
  const other = await createSteamUserSession('76561198000000002', 'Bob');
  await ownGame(me.userId, 570, 'Dota');
  await ownGame(other.userId, 730, 'CS');
  await createMod(other.cookie, { name: 'Alpha', parentAppId: 730 });
  const zed = await createMod(me.cookie, { name: 'Zed', parentAppId: 570 });
  await createMod(me.cookie, { name: 'beta', parentAppId: 570 });
  await call('POST', `/${zed.id}/achievements`, me.cookie, { apiName: 'A', name: 'A' });
  const res = await call('GET', '', me.cookie);
  assert.equal(res.status, 200);
  const { mods } = await res.json();
  assert.deepEqual(mods.map((m) => [m.name, m.isOwner, m.achievementCount]), [
    ['beta', true, 0], ['Zed', true, 1], ['Alpha', false, 0],
  ]);
  assert.deepEqual(Object.keys(mods[0]).sort(), ['achievementCount', 'authorName', 'createdAt', 'description', 'id', 'isOwner', 'linked', 'name', 'parentGame']);
  assert.deepEqual(mods[2].parentGame, { appId: 730, name: 'CS' });
  assert.equal(mods[2].authorName, 'Bob');
});

test('another user can read my mod', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const other = await createSteamUserSession('76561198000000002');
  await ownGame(me.userId, 570);
  const mod = await createMod(me.cookie, { name: 'Mine', parentAppId: 570 });
  const res = await call('GET', `/${mod.id}`, other.cookie);
  assert.equal(res.status, 200);
  const body = (await res.json()).mod;
  assert.equal(body.isOwner, false);
  assert.equal(body.parentInLibrary, false);
  assert.equal(body.name, 'Mine');
});

test('PATCH renames the games row and edits the description', async () => {
  const me = await createSteamUserSession('76561198000000001');
  await ownGame(me.userId, 570);
  const mod = await createMod(me.cookie, { name: 'Old', parentAppId: 570 });
  const res = await call('PATCH', `/${mod.id}`, me.cookie, { name: 'New', description: 'About it' });
  assert.equal(res.status, 200);
  const body = (await res.json()).mod;
  assert.equal(body.name, 'New');
  assert.equal(body.description, 'About it');
  const { rows } = await pool.query(`SELECT g.name FROM games g JOIN mods m ON m.game_id = g.id WHERE m.id = $1`, [mod.id]);
  assert.equal(rows[0].name, 'New');
  // only the sent key changes
  const again = (await (await call('PATCH', `/${mod.id}`, me.cookie, { description: '' })).json()).mod;
  assert.deepEqual([again.name, again.description], ['New', '']);
});

test('PATCH with parentAppId or a bad name is 400 and changes nothing', async () => {
  const me = await createSteamUserSession('76561198000000001');
  await ownGame(me.userId, 570);
  await ownGame(me.userId, 730);
  const mod = await createMod(me.cookie, { name: 'Keep', parentAppId: 570 });
  let res = await call('PATCH', `/${mod.id}`, me.cookie, { parentAppId: 730, name: 'Changed' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, "A mod's game cannot be changed");
  res = await call('PATCH', `/${mod.id}`, me.cookie, { name: '' });
  assert.equal(res.status, 400);
  assert.equal((await (await call('GET', `/${mod.id}`, me.cookie)).json()).mod.name, 'Keep');
});

test('PATCH and DELETE by another user are 403 and change nothing', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const other = await createSteamUserSession('76561198000000002');
  await ownGame(me.userId, 570);
  const mod = await createMod(me.cookie, { name: 'Mine', parentAppId: 570 });
  let res = await call('PATCH', `/${mod.id}`, other.cookie, { name: 'Stolen' });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'You can only change your own mods');
  res = await call('DELETE', `/${mod.id}`, other.cookie);
  assert.equal(res.status, 403);
  const { rows } = await pool.query(`SELECT g.name FROM games g JOIN mods m ON m.game_id = g.id WHERE m.id = $1`, [mod.id]);
  assert.equal(rows[0].name, 'Mine');
});

test('DELETE removes the games, mods and achievements rows', async () => {
  const me = await createSteamUserSession('76561198000000001');
  await ownGame(me.userId, 570);
  const mod = await createMod(me.cookie, { name: 'Gone', parentAppId: 570 });
  await call('POST', `/${mod.id}/achievements`, me.cookie, { apiName: 'A', name: 'A' });
  const res = await call('DELETE', `/${mod.id}`, me.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(await count('mods'), 0);
  assert.equal(await count('achievements'), 0);
  assert.equal(await count('games'), 1); // only the Steam game is left
  assert.equal((await call('GET', `/${mod.id}`, me.cookie)).status, 404);
});

test('DELETE while a challenge uses a mod achievement is 409 and deletes nothing', async () => {
  const me = await createSteamUserSession('76561198000000001');
  await ownGame(me.userId, 570);
  const mod = await createMod(me.cookie, { name: 'Used', parentAppId: 570 });
  const a = (await (await call('POST', `/${mod.id}/achievements`, me.cookie, { apiName: 'A', name: 'A' })).json()).achievement;
  const b = (await (await call('POST', `/${mod.id}/achievements`, me.cookie, { apiName: 'B', name: 'B' })).json()).achievement;
  const { rows } = await pool.query(`INSERT INTO challenges (creator_id, name) VALUES ($1, 'C') RETURNING id`, [me.userId]);
  await pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position) VALUES ($1, $2, 0), ($1, $3, 1)', [rows[0].id, a.id, b.id]);
  const res = await call('DELETE', `/${mod.id}`, me.cookie);
  assert.equal(res.status, 409);
  // two items of one challenge count as one challenge
  assert.equal((await res.json()).error, "This mod's achievements are used in 1 challenge(s), which may belong to other players, so it cannot be deleted. Revoke its keys to retire it.");
  assert.equal(await count('mods'), 1);
  assert.equal(await count('achievements'), 2);
});

test('bad and unknown ids', async () => {
  const me = await createSteamUserSession('76561198000000001');
  for (const id of ['abc', '99999999999']) {
    for (const method of ['GET', 'PATCH', 'DELETE']) {
      const res = await call(method, `/${id}`, me.cookie, method === 'PATCH' ? {} : undefined);
      assert.equal(res.status, 400, `${method} ${id}`);
      assert.equal((await res.json()).error, 'Invalid mod id');
    }
  }
  for (const method of ['GET', 'PATCH', 'DELETE']) {
    const res = await call(method, '/12345', me.cookie, method === 'PATCH' ? {} : undefined);
    assert.equal(res.status, 404, method);
    assert.equal((await res.json()).error, 'Mod not found');
  }
});
