// Route tests for challenge create / read / update / delete (/api/challenges).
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
  return fetch(`${server.url}/api/challenges${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const count = async (table) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;

async function insertGame(appId, name) {
  const { rows } = await pool.query(
    `INSERT INTO games (kind, steam_appid, name, icon_url) VALUES ('steam', $1, $2, 'g.png') RETURNING id`,
    [appId, name],
  );
  return rows[0].id;
}
async function insertAchievement(gameId, apiName, globalPct = null) {
  const { rows } = await pool.query(
    `INSERT INTO achievements (game_id, source, api_name, name, description, icon_url, hidden, global_pct)
     VALUES ($1, 'steam', $2, $3, 'desc', 'a.png', false, $4) RETURNING id`,
    [gameId, apiName, `Name ${apiName}`, globalPct],
  );
  return rows[0].id;
}
async function insertChallenge(creatorId, name, { isPublic = false, tags = [] } = {}) {
  const { rows } = await pool.query(
    `INSERT INTO challenges (creator_id, name, is_public) VALUES ($1, $2, $3) RETURNING id`,
    [creatorId, name, isPublic],
  );
  for (const tag of tags) {
    await pool.query('INSERT INTO challenge_tags (challenge_id, tag) VALUES ($1, $2)', [rows[0].id, tag]);
  }
  return rows[0].id;
}
const addItem = (challengeId, achievementId, position, note = '') =>
  pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position, note) VALUES ($1, $2, $3, $4)', [
    challengeId, achievementId, position, note,
  ]);
const unlock = (userId, achievementId) =>
  pool.query('INSERT INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES ($1, $2, now())', [userId, achievementId]);

test('signed out is 401 on every route', async () => {
  for (const [method, path] of [['POST', ''], ['GET', '/mine'], ['GET', '/1'], ['PATCH', '/1'], ['DELETE', '/1']]) {
    const res = await call(method, path, null, method === 'GET' || method === 'DELETE' ? undefined : {});
    assert.equal(res.status, 401, `${method} ${path}`);
  }
});

test('create with only a name uses the defaults', async () => {
  const me = await createSteamUserSession('76561198000000001', 'Ada');
  const res = await call('POST', '', me.cookie, { name: '  Speedrun  ' });
  assert.equal(res.status, 201);
  const { challenge } = await res.json();
  const { createdAt, updatedAt, id, ...rest } = challenge;
  assert.equal(typeof id, 'number');
  assert.ok(!Number.isNaN(Date.parse(createdAt)) && !Number.isNaN(Date.parse(updatedAt)));
  assert.deepEqual(rest, {
    name: 'Speedrun', quote: '', difficulty: 3, isPublic: false, isGroup: false, tags: [], items: [], creatorName: 'Ada', isOwner: true,
    joined: false, joinedAt: null, completedAt: null, participantCount: 0, rating: { average: null, count: 0, mine: null }, itemCount: 0, unlockedCount: 0,
  });
});

test('create stores tags lowercased, de-duplicated and sorted', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const res = await call('POST', '', me.cookie, { name: 'A', tags: ['Zeta', 'alpha', 'ALPHA', 'Mid'] });
  assert.deepEqual((await res.json()).challenge.tags, ['alpha', 'mid', 'zeta']);
  assert.equal(await count('challenge_tags'), 3);
});

test('create rejects bad input with 400 and stores nothing', async () => {
  const me = await createSteamUserSession('76561198000000001');
  for (const body of [{}, { name: '' }, { name: 'A', difficulty: 9 }, { name: 'A', tags: ['ok', 'bad tag'] }]) {
    const res = await call('POST', '', me.cookie, body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(typeof (await res.json()).error, 'string');
  }
  assert.equal(await count('challenges'), 0);
  assert.equal(await count('challenge_tags'), 0);
});

test('mine lists only my challenges, newest update first', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const other = await createSteamUserSession('76561198000000002');
  const first = await insertChallenge(me.userId, 'First');
  const second = await insertChallenge(me.userId, 'Second', { isPublic: true, tags: ['b', 'a'] });
  await insertChallenge(other.userId, 'Not mine', { isPublic: true });
  await pool.query(`UPDATE challenges SET updated_at = now() - interval '1 day' WHERE id = $1`, [first]);

  const res = await call('GET', '/mine', me.cookie);
  assert.equal(res.status, 200);
  const { challenges } = await res.json();
  assert.deepEqual(challenges.map(({ updatedAt, ...c }) => c), [
    { id: second, name: 'Second', quote: '', difficulty: 3, isPublic: true, isGroup: false, tags: ['a', 'b'], itemCount: 0 },
    { id: first, name: 'First', quote: '', difficulty: 3, isPublic: false, isGroup: false, tags: [], itemCount: 0 },
  ]);
});

test('itemCount and tags are not multiplied', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const game = await insertGame(620, 'Portal 2');
  const id = await insertChallenge(me.userId, 'Mix', { tags: ['a', 'b', 'c'] });
  for (let i = 0; i < 4; i++) await addItem(id, await insertAchievement(game, `ACH_${i}`), i);

  const { challenges } = await (await call('GET', '/mine', me.cookie)).json();
  assert.equal(challenges[0].itemCount, 4);
  assert.deepEqual(challenges[0].tags, ['a', 'b', 'c']);
});

test('get returns items in position order with the game and my unlock state', async () => {
  const me = await createSteamUserSession('76561198000000001', 'Ada');
  const other = await createSteamUserSession('76561198000000002');
  const game = await insertGame(620, 'Portal 2');
  const a1 = await insertAchievement(game, 'ACH_1', '12.5');
  const a2 = await insertAchievement(game, 'ACH_2');
  const a3 = await insertAchievement(game, 'ACH_3');
  const id = await insertChallenge(me.userId, 'Order', { tags: ['z', 'a'] });
  // inserted out of order on purpose
  await addItem(id, a3, 2, 'last');
  await addItem(id, a1, 0, 'first');
  await addItem(id, a2, 1);
  await unlock(me.userId, a1);
  await unlock(other.userId, a2); // someone else's unlock must not count

  const res = await call('GET', `/${id}`, me.cookie);
  assert.equal(res.status, 200);
  const { challenge } = await res.json();
  assert.deepEqual(challenge.tags, ['a', 'z']);
  assert.equal(challenge.isOwner, true);
  assert.equal(challenge.creatorName, 'Ada');
  const game_ = { gameName: 'Portal 2', gameAppId: 620, gameIconUrl: 'g.png' };
  assert.deepEqual(challenge.items, [
    { achievementId: a1, position: 0, note: 'first', name: 'Name ACH_1', description: 'desc', iconUrl: 'a.png', hidden: false, globalPct: 12.5, unlocked: true, inLibrary: false, ...game_ },
    { achievementId: a2, position: 1, note: '', name: 'Name ACH_2', description: 'desc', iconUrl: 'a.png', hidden: false, globalPct: null, unlocked: false, inLibrary: false, ...game_ },
    { achievementId: a3, position: 2, note: 'last', name: 'Name ACH_3', description: 'desc', iconUrl: 'a.png', hidden: false, globalPct: null, unlocked: false, inLibrary: false, ...game_ },
  ]);
});

test('a private challenge of someone else is 404 for get, patch and delete', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const other = await createSteamUserSession('76561198000000002');
  const id = await insertChallenge(other.userId, 'Secret');
  for (const [method, body] of [['GET'], ['PATCH', { name: 'Mine now' }], ['DELETE']]) {
    const res = await call(method, `/${id}`, me.cookie, body);
    assert.equal(res.status, 404, method);
    assert.deepEqual(await res.json(), { error: 'Challenge not found' });
  }
  assert.equal((await pool.query('SELECT name FROM challenges WHERE id = $1', [id])).rows[0].name, 'Secret');
  assert.equal((await call('GET', '/99999', me.cookie)).status, 404);
});

test('a public challenge of someone else can be read (isOwner false) but patch and delete are 403 and change nothing', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const other = await createSteamUserSession('76561198000000002');
  const id = await insertChallenge(other.userId, 'Shared', { isPublic: true, tags: ['x'] });

  const read = await call('GET', `/${id}`, me.cookie);
  assert.equal(read.status, 200);
  assert.equal((await read.json()).challenge.isOwner, false);

  for (const [method, body] of [['PATCH', { name: 'Hijack', tags: [] }], ['DELETE']]) {
    const res = await call(method, `/${id}`, me.cookie, body);
    assert.equal(res.status, 403, method);
    assert.deepEqual(await res.json(), { error: 'You can only change your own challenges' });
  }
  const { rows } = await pool.query('SELECT name FROM challenges WHERE id = $1', [id]);
  assert.equal(rows[0].name, 'Shared');
  assert.equal(await count('challenge_tags'), 1);
});

test('patch changes only the fields sent and bumps updatedAt', async () => {
  const me = await createSteamUserSession('76561198000000001', 'Ada');
  const created = (await (await call('POST', '', me.cookie, { name: 'Old', quote: 'keep', difficulty: 4 })).json()).challenge;
  await pool.query(`UPDATE challenges SET updated_at = now() - interval '1 day' WHERE id = $1`, [created.id]);

  const res = await call('PATCH', `/${created.id}`, me.cookie, { name: ' New ', isPublic: true });
  assert.equal(res.status, 200);
  const { challenge } = await res.json();
  assert.equal(challenge.name, 'New');
  assert.equal(challenge.isPublic, true);
  assert.equal(challenge.quote, 'keep');
  assert.equal(challenge.difficulty, 4);
  assert.ok(Date.parse(challenge.updatedAt) > Date.now() - 60000, 'updatedAt was bumped');
  assert.equal(challenge.createdAt, created.createdAt);
});

test('patch can set a field to a falsy value', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const id = (await (await call('POST', '', me.cookie, { name: 'F', quote: 'words', isPublic: true })).json()).challenge.id;
  const { challenge } = await (await call('PATCH', `/${id}`, me.cookie, { isPublic: false, quote: '' })).json();
  assert.equal(challenge.isPublic, false);
  assert.equal(challenge.quote, '');
  const row = (await pool.query('SELECT is_public, quote FROM challenges WHERE id = $1', [id])).rows[0];
  assert.deepEqual(row, { is_public: false, quote: '' });
});

test('patch with tags replaces the tag list; patch without tags leaves it alone', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const id = (await (await call('POST', '', me.cookie, { name: 'T', tags: ['one', 'two'] })).json()).challenge.id;

  const same = await (await call('PATCH', `/${id}`, me.cookie, { difficulty: 2 })).json();
  assert.deepEqual(same.challenge.tags, ['one', 'two']);

  const replaced = await (await call('PATCH', `/${id}`, me.cookie, { tags: ['Three'] })).json();
  assert.deepEqual(replaced.challenge.tags, ['three']);
  assert.equal(await count('challenge_tags'), 1);

  const cleared = await (await call('PATCH', `/${id}`, me.cookie, { tags: [] })).json();
  assert.deepEqual(cleared.challenge.tags, []);
});

test('patch with an empty body is 400 Nothing to update', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const id = await insertChallenge(me.userId, 'X');
  const res = await call('PATCH', `/${id}`, me.cookie, {});
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'Nothing to update' });
});

test('delete removes the challenge with its items and tags', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const game = await insertGame(620, 'Portal 2');
  const id = await insertChallenge(me.userId, 'Gone', { tags: ['a', 'b'] });
  await addItem(id, await insertAchievement(game, 'ACH_1'), 0);
  await pool.query('INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2)', [id, me.userId]);

  const res = await call('DELETE', `/${id}`, me.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  for (const table of ['challenges', 'challenge_items', 'challenge_tags', 'challenge_participants']) {
    assert.equal(await count(table), 0, table);
  }
  assert.equal(await count('achievements'), 1);
});

test('a bad id is 400', async () => {
  const me = await createSteamUserSession('76561198000000001');
  for (const bad of ['abc', '0']) {
    for (const method of ['GET', 'PATCH', 'DELETE']) {
      const res = await call(method, `/${bad}`, me.cookie, method === 'PATCH' ? { name: 'x' } : undefined);
      assert.equal(res.status, 400, `${method} ${bad}`);
      assert.deepEqual(await res.json(), { error: 'Invalid challenge id' });
    }
  }
});

test('a body that is not an object is 400', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const id = await insertChallenge(me.userId, 'X');
  for (const [method, path] of [['POST', ''], ['PATCH', `/${id}`]]) {
    const res = await call(method, path, me.cookie, []);
    assert.equal(res.status, 400, method);
    assert.deepEqual(await res.json(), { error: 'Request body must be a JSON object' });
    // express.json() itself refuses a bare string ("x") as invalid JSON
    assert.equal((await call(method, path, me.cookie, 'x')).status, 400, `${method} string`);
  }
  // no body at all
  assert.equal((await call('POST', '', me.cookie)).status, 400);
  assert.equal(await count('challenges'), 1);
});
