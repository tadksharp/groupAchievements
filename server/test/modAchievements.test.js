// Route tests for a mod's custom achievements (/api/mods/:id/achievements).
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
  return fetch(`${server.url}/api/mods${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const count = async (table) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

// A user who owns Steam game 570 and one mod of it.
async function setup(steamId = '76561198000000001') {
  const me = await createSteamUserSession(steamId);
  const { rows } = await pool.query(
    `INSERT INTO games (kind, steam_appid, name) VALUES ('steam', $1, 'Dota') ON CONFLICT (steam_appid) DO UPDATE SET name = 'Dota' RETURNING id`, [570]);
  await pool.query('INSERT INTO user_games (user_id, game_id) VALUES ($1, $2)', [me.userId, rows[0].id]);
  const mod = (await (await call('POST', '', me.cookie, { name: 'Mod', parentAppId: 570 })).json()).mod;
  return { ...me, mod };
}
const addAchievement = async (user, body = {}) =>
  (await (await call('POST', `/${user.mod.id}/achievements`, user.cookie, { apiName: 'A', name: 'A', ...body })).json()).achievement;

test('create returns the shape and stores source mod', async () => {
  const me = await setup();
  const res = await call('POST', `/${me.mod.id}/achievements`, me.cookie, { apiName: 'FIRST', name: ' First ' });
  assert.equal(res.status, 201);
  const { achievement } = await res.json();
  assert.deepEqual(achievement, {
    id: achievement.id, apiName: 'FIRST', name: 'First', description: '', hidden: false, unlocked: false, unlockedAt: null,
  });
  const { rows } = await pool.query('SELECT source FROM achievements WHERE id = $1', [achievement.id]);
  assert.equal(rows[0].source, 'mod');
});

test('bad bodies are 400', async () => {
  const me = await setup();
  const path = `/${me.mod.id}/achievements`;
  for (const body of [{ name: 'x' }, { apiName: 'has space', name: 'x' }, { apiName: 'a', name: '' }, { apiName: 'a', name: 'x', hidden: 'no' }]) {
    assert.equal((await call('POST', path, me.cookie, body)).status, 400, JSON.stringify(body));
  }
  assert.equal(await count('achievements'), 0);
});

test('a duplicate apiName in one mod is 409; the same apiName in another mod is fine', async () => {
  const me = await setup();
  await addAchievement(me);
  const res = await call('POST', `/${me.mod.id}/achievements`, me.cookie, { apiName: 'A', name: 'Again' });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'This mod already has an achievement with that API name');
  const second = (await (await call('POST', '', me.cookie, { name: 'Second', parentAppId: 570 })).json()).mod;
  assert.equal((await call('POST', `/${second.id}/achievements`, me.cookie, { apiName: 'A', name: 'A' })).status, 201);
});

test('the 101st achievement is 409', async () => {
  const me = await setup();
  const { rows } = await pool.query('SELECT game_id FROM mods WHERE id = $1', [me.mod.id]);
  await pool.query(
    `INSERT INTO achievements (game_id, source, api_name, name) SELECT $1, 'mod', 'A' || n, 'N' FROM generate_series(1, 100) n`, [rows[0].game_id]);
  const res = await call('POST', `/${me.mod.id}/achievements`, me.cookie, { apiName: 'extra', name: 'x' });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'A mod can have at most 100 achievements');
  assert.equal(await count('achievements'), 100);
});

test('PATCH changes name, description and hidden; apiName is refused', async () => {
  const me = await setup();
  const a = await addAchievement(me);
  const path = `/${me.mod.id}/achievements/${a.id}`;
  const res = await call('PATCH', path, me.cookie, { name: 'New', description: 'Desc', hidden: true });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).achievement, { ...a, name: 'New', description: 'Desc', hidden: true });
  // only sent keys change
  assert.equal((await (await call('PATCH', path, me.cookie, { hidden: false })).json()).achievement.name, 'New');
  const bad = await call('PATCH', path, me.cookie, { apiName: 'other' });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, "An achievement's API name cannot be changed");
  assert.equal((await pool.query('SELECT api_name FROM achievements WHERE id = $1', [a.id])).rows[0].api_name, 'A');
});

test('an achievement id of another mod or a Steam game is 404 under this mod URL', async () => {
  const me = await setup();
  const mine = await addAchievement(me);
  const second = (await (await call('POST', '', me.cookie, { name: 'Second', parentAppId: 570 })).json()).mod;
  const theirs = (await (await call('POST', `/${second.id}/achievements`, me.cookie, { apiName: 'B', name: 'B' })).json()).achievement;
  const steam = (await pool.query(
    `INSERT INTO achievements (game_id, source, api_name, name)
     SELECT id, 'steam', 'S', 'Steam one' FROM games WHERE steam_appid = 570 RETURNING id`)).rows[0].id;
  for (const id of [theirs.id, steam, 99999]) {
    const path = `/${me.mod.id}/achievements/${id}`;
    let res = await call('PATCH', path, me.cookie, { name: 'Hacked' });
    assert.equal(res.status, 404, `PATCH ${id}`);
    assert.equal((await res.json()).error, 'Achievement not found');
    res = await call('DELETE', path, me.cookie);
    assert.equal(res.status, 404, `DELETE ${id}`);
  }
  const { rows } = await pool.query('SELECT name FROM achievements WHERE id = ANY($1) ORDER BY id', [[mine.id, theirs.id, steam]]);
  assert.deepEqual(rows.map((r) => r.name), ['A', 'B', 'Steam one']);
});

test('another user gets 403 on create, PATCH and DELETE and nothing changes', async () => {
  const me = await setup();
  const other = await createSteamUserSession('76561198000000002');
  const a = await addAchievement(me);
  let res = await call('POST', `/${me.mod.id}/achievements`, other.cookie, { apiName: 'X', name: 'X' });
  assert.equal(res.status, 403);
  res = await call('PATCH', `/${me.mod.id}/achievements/${a.id}`, other.cookie, { name: 'Stolen' });
  assert.equal(res.status, 403);
  res = await call('DELETE', `/${me.mod.id}/achievements/${a.id}`, other.cookie);
  assert.equal(res.status, 403);
  const { rows } = await pool.query('SELECT name FROM achievements');
  assert.deepEqual(rows, [{ name: 'A' }]);
});

test('bad ids and unknown mods', async () => {
  const me = await setup();
  let res = await call('PATCH', `/${me.mod.id}/achievements/abc`, me.cookie, {});
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Invalid achievement id');
  res = await call('DELETE', `/${me.mod.id}/achievements/99999999999`, me.cookie);
  assert.equal(res.status, 400);
  res = await call('POST', '/12345/achievements', me.cookie, { apiName: 'A', name: 'A' });
  assert.equal(res.status, 404);
});

test('DELETE removes the achievement and its unlocks', async () => {
  const me = await setup();
  const a = await addAchievement(me);
  await pool.query('INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)', [me.userId, a.id]);
  const res = await call('DELETE', `/${me.mod.id}/achievements/${a.id}`, me.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(await count('achievements'), 0);
  assert.equal(await count('user_achievements'), 0);
});

test('DELETE while a challenge uses it is 409 and the achievement stays', async () => {
  const me = await setup();
  const a = await addAchievement(me);
  const { rows } = await pool.query(`INSERT INTO challenges (creator_id, name) VALUES ($1, 'C') RETURNING id`, [me.userId]);
  await pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position) VALUES ($1, $2, 0)', [rows[0].id, a.id]);
  const res = await call('DELETE', `/${me.mod.id}/achievements/${a.id}`, me.cookie);
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'This achievement is used in 1 challenge(s), which may belong to other players, so it cannot be deleted.');
  assert.equal(await count('achievements'), 1);
});

test('a hidden description is secret until the viewer unlocks it', async () => {
  const me = await setup();
  const other = await createSteamUserSession('76561198000000002');
  const a = await addAchievement(me, { description: 'The secret', hidden: true });
  const read = async (user) => (await (await call('GET', `/${me.mod.id}`, user.cookie)).json()).mod.achievements[0];
  assert.equal((await read(me)).description, 'The secret');
  assert.equal((await read(other)).description, '');
  await pool.query('INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)', [other.userId, a.id]);
  assert.equal((await read(other)).description, 'The secret');
});

test('unlocked and unlockedAt are the viewer\'s own', async () => {
  const me = await setup();
  const other = await createSteamUserSession('76561198000000002');
  const a = await addAchievement(me);
  await pool.query(`INSERT INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES ($1, $2, '2026-01-02T03:04:05Z')`, [other.userId, a.id]);
  const read = async (user) => (await (await call('GET', `/${me.mod.id}`, user.cookie)).json()).mod.achievements[0];
  assert.deepEqual([(await read(me)).unlocked, (await read(me)).unlockedAt], [false, null]);
  const theirs = await read(other);
  assert.equal(theirs.unlocked, true);
  assert.equal(new Date(theirs.unlockedAt).toISOString(), '2026-01-02T03:04:05.000Z');
});

test('PATCH with an empty description overwrites it', async () => {
  const me = await setup();
  const a = await addAchievement(me, { description: 'Old' });
  const res = await call('PATCH', `/${me.mod.id}/achievements/${a.id}`, me.cookie, { description: '' });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).achievement.description, '');
  assert.equal((await pool.query('SELECT description FROM achievements WHERE id = $1', [a.id])).rows[0].description, '');
});

test('a bad mod id is 400 on all three achievement routes, even with a bad achievement id', async () => {
  const me = await setup();
  for (const [method, path] of [['POST', '/abc/achievements'], ['PATCH', '/abc/achievements/abc'], ['DELETE', '/abc/achievements/abc']]) {
    const res = await call(method, path, me.cookie, method === 'DELETE' ? undefined : {});
    assert.equal(res.status, 400, `${method} ${path}`);
    assert.equal((await res.json()).error, 'Invalid mod id');
  }
});
