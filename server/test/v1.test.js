// Route tests for the public mod API: POST /api/v1/unlock and GET /api/v1/status.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { pool } from '../src/db.js';
import { newSecret } from '../src/secrets.js';
import { startTestServer, resetDatabase, createSteamUserSession } from './helpers.js';

let server;
before(async () => {
  await resetDatabase();
  server = await startTestServer(app);
});
beforeEach(() => {
  app.set('v1RateLimit', undefined); // each test starts with the default limit
  return pool.query('TRUNCATE users, games RESTART IDENTITY CASCADE');
});
after(async () => {
  await server.close();
  await pool.end();
});

// Send a request with explicit headers. extra can carry a cookie, a raw body, anything.
function call(method, path, headers, body) {
  const h = { ...headers };
  if (body !== undefined) h['content-type'] = 'application/json';
  return fetch(`${server.url}/api/v1${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
}
const auth = (c) => ({ authorization: `Bearer ${c.key}`, 'x-link-token': c.token });
const unlock = (c, achievement = 'JUMP') => call('POST', '/unlock', auth(c), { achievement });

// A Steam game, a mod on it with two achievements (JUMP, RUN), a key, and a player with a link token.
async function makeWorld(steamAppId = 570, playerSteamId = '76561198000000002') {
  const author = await createSteamUserSession('76561198000000001', 'Ada');
  const player = await createSteamUserSession(playerSteamId, 'Bob');
  const steam = await pool.query(`INSERT INTO games (kind, steam_appid, name) VALUES ('steam', $1, 'Dota') RETURNING id`, [steamAppId]);
  const modGame = await pool.query(
    `INSERT INTO games (kind, parent_game_id, name) VALUES ('mod', $1, 'Cool Mod') RETURNING id`, [steam.rows[0].id]);
  const mod = await pool.query('INSERT INTO mods (author_id, game_id) VALUES ($1, $2) RETURNING id', [author.userId, modGame.rows[0].id]);
  const modId = mod.rows[0].id;
  const ach = async (apiName, name, source, gameId) => (await pool.query(
    `INSERT INTO achievements (game_id, source, api_name, name, description) VALUES ($1, $2, $3, $4, 'secret text') RETURNING id`,
    [gameId, source, apiName, name])).rows[0].id;
  const jump = await ach('JUMP', 'Jump', 'mod', modGame.rows[0].id);
  const run = await ach('RUN', 'Run', 'mod', modGame.rows[0].id);
  const steamAch = await ach('STEAM_ONE', 'Steam One', 'steam', steam.rows[0].id);
  const key = newSecret('modkey');
  const keyRow = await pool.query('INSERT INTO api_keys (mod_id, key_hash, key_prefix) VALUES ($1, $2, $3) RETURNING id', [modId, key.hash, key.prefix]);
  const token = newSecret('link');
  await pool.query('INSERT INTO link_tokens (user_id, mod_id, token_hash) VALUES ($1, $2, $3)', [player.userId, modId, token.hash]);
  return {
    key: key.plaintext, token: token.plaintext, keyId: keyRow.rows[0].id, modId, modGameId: modGame.rows[0].id,
    player, author, jump, run, steamAch,
  };
}
const unlockCount = async () => (await pool.query('SELECT count(*)::int AS n FROM user_achievements')).rows[0].n;

test('unlock answers 200 newlyUnlocked, then false with the same time', async () => {
  const w = await makeWorld();
  const first = await unlock(w);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  const a = await first.json();
  assert.deepEqual(a.achievement, { apiName: 'JUMP', name: 'Jump' });
  assert.equal(a.newlyUnlocked, true);
  assert.ok(a.unlockedAt);
  const { rows } = await pool.query('SELECT user_id, achievement_id FROM user_achievements');
  assert.deepEqual(rows, [{ user_id: w.player.userId, achievement_id: w.jump }]);
  const second = await unlock(w);
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('cache-control'), 'no-store');
  const b = await second.json();
  assert.equal(b.newlyUnlocked, false);
  assert.equal(b.unlockedAt, a.unlockedAt);
  assert.equal(await unlockCount(), 1);
});

test('two unlocks at the same moment leave one row and both answer 200', async () => {
  const w = await makeWorld();
  const [a, b] = await Promise.all([unlock(w), unlock(w)]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  const flags = [(await a.json()).newlyUnlocked, (await b.json()).newlyUnlocked].sort();
  assert.deepEqual(flags, [false, true]);
  assert.equal(await unlockCount(), 1);
});

// A challenge with JUMP and RUN that the player has joined; returns a function that reads their completed_at.
async function joinChallengeWithBoth(w) {
  const cid = (await pool.query(`INSERT INTO challenges (creator_id, name) VALUES ($1, 'C') RETURNING id`, [w.author.userId])).rows[0].id;
  await pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position) VALUES ($1, $2, 0), ($1, $3, 1)', [cid, w.jump, w.run]);
  await pool.query('INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2)', [cid, w.player.userId]);
  return async () => (await pool.query(
    'SELECT completed_at FROM challenge_participants WHERE challenge_id = $1 AND user_id = $2', [cid, w.player.userId])).rows[0].completed_at;
}

test('the last two unlocks of a challenge sent at the same moment still complete it', async () => {
  for (let round = 0; round < 5; round++) {
    await pool.query('TRUNCATE users, games RESTART IDENTITY CASCADE'); // fresh data each round
    const w = await makeWorld();
    const completedAt = await joinChallengeWithBoth(w);
    const [a, b] = await Promise.all([unlock(w, 'JUMP'), unlock(w, 'RUN')]);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.ok(await completedAt(), `round ${round}`);
  }
});

test('an unlock waits while another transaction holds the player', async () => {
  // Deterministic version of the race above: holding the user's row must make the unlock wait its turn.
  // (NO KEY UPDATE, because the foreign key from user_achievements already waits for a plain FOR UPDATE.)
  const w = await makeWorld();
  const holder = await pool.connect();
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [w.player.userId]);
    const pending = unlock(w);
    const early = await Promise.race([pending, new Promise((resolve) => setTimeout(() => resolve('waiting'), 500))]);
    assert.equal(early, 'waiting');
    await holder.query('COMMIT');
    assert.equal((await pending).status, 200);
  } finally {
    await holder.query('ROLLBACK').catch(() => {}); // a no-op after COMMIT; ends the transaction (and its lock) if an assert failed first
    holder.release();
  }
});

test('a successful call records last_used_at on the key', async () => {
  const w = await makeWorld();
  assert.equal((await pool.query('SELECT last_used_at FROM api_keys WHERE id = $1', [w.keyId])).rows[0].last_used_at, null);
  await unlock(w);
  assert.ok((await pool.query('SELECT last_used_at FROM api_keys WHERE id = $1', [w.keyId])).rows[0].last_used_at);
});

test('unknown, other-mod and Steam apiNames are 404', async () => {
  const w = await makeWorld();
  // A second mod on the same Steam game with its own achievement.
  const other = await pool.query(`INSERT INTO games (kind, parent_game_id, name) VALUES ('mod', (SELECT id FROM games WHERE kind = 'steam'), 'Other') RETURNING id`);
  await pool.query('INSERT INTO mods (author_id, game_id) VALUES ($1, $2)', [w.author.userId, other.rows[0].id]);
  await pool.query(`INSERT INTO achievements (game_id, source, api_name, name) VALUES ($1, 'mod', 'THEIRS', 'Theirs')`, [other.rows[0].id]);
  for (const name of ['NOPE', 'THEIRS', 'STEAM_ONE', 'jump']) {
    const res = await unlock(w, name);
    assert.equal(res.status, 404, name);
    assert.equal((await res.json()).error, 'This mod has no achievement with that API name');
  }
  assert.equal(await unlockCount(), 0);
});

test('a bad body is 400', async () => {
  const w = await makeWorld();
  for (const body of [[], {}, { achievement: 5 }, { achievement: '' }, { achievement: 'x'.repeat(65) }, { achievement: ['JUMP'] },
    // Not matching the API-name pattern: a NUL character (Postgres text cannot hold it) and a space.
    { achievement: 'A\u0000' }, { achievement: 'Two words' }]) {
    const res = await call('POST', '/unlock', auth(w), body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal((await res.json()).error, 'Send { "achievement": "<API name>" }');
  }
  // No JSON body at all, and a bare `null` (rejected earlier by express.json as invalid JSON): still 400.
  assert.equal((await call('POST', '/unlock', auth(w))).status, 400);
  assert.equal((await call('POST', '/unlock', auth(w), null)).status, 400);
  assert.equal(await unlockCount(), 0);
});

// Every way of failing a credential, as [label, function that turns a world into headers].
async function credentialCases(w) {
  const revokedKey = newSecret('modkey');
  await pool.query(`INSERT INTO api_keys (mod_id, key_hash, key_prefix, revoked_at) VALUES ($1, $2, 'modkey_x', now())`, [w.modId, revokedKey.hash]);
  const revokedToken = newSecret('link');
  await pool.query(`INSERT INTO link_tokens (user_id, mod_id, token_hash, revoked_at) VALUES ($1, $2, $3, now())`, [w.player.userId, w.modId, revokedToken.hash]);
  // A second mod with its own key and token.
  const game2 = await pool.query(`INSERT INTO games (kind, parent_game_id, name) VALUES ('mod', (SELECT id FROM games WHERE kind = 'steam'), 'Other') RETURNING id`);
  const mod2 = await pool.query('INSERT INTO mods (author_id, game_id) VALUES ($1, $2) RETURNING id', [w.author.userId, game2.rows[0].id]);
  const key2 = newSecret('modkey');
  await pool.query('INSERT INTO api_keys (mod_id, key_hash, key_prefix) VALUES ($1, $2, $3)', [mod2.rows[0].id, key2.hash, key2.prefix]);
  const token2 = newSecret('link');
  await pool.query('INSERT INTO link_tokens (user_id, mod_id, token_hash) VALUES ($1, $2, $3)', [w.player.userId, mod2.rows[0].id, token2.hash]);
  const unknownKey = newSecret('modkey').plaintext;
  const bearer = (k) => `Bearer ${k}`;
  const KEY = 'Missing or invalid API key';
  const TOKEN = 'Missing or invalid link token';
  return {
    cases: [
      ['no Authorization', { 'x-link-token': w.token }, KEY],
      ['Bearer garbage', { authorization: 'Bearer garbage', 'x-link-token': w.token }, KEY],
      ['unknown key', { authorization: bearer(unknownKey), 'x-link-token': w.token }, KEY],
      ['revoked key', { authorization: bearer(revokedKey.plaintext), 'x-link-token': w.token }, KEY],
      ['Basic scheme', { authorization: `Basic ${w.key}`, 'x-link-token': w.token }, KEY],
      ['key sent twice', { authorization: `${bearer(w.key)}, ${bearer(w.key)}`, 'x-link-token': w.token }, KEY],
      ['no token', { authorization: bearer(w.key) }, TOKEN],
      ['garbage token', { authorization: bearer(w.key), 'x-link-token': 'nope' }, TOKEN],
      ['revoked token', { authorization: bearer(w.key), 'x-link-token': revokedToken.plaintext }, TOKEN],
      ['token for a different mod', { authorization: bearer(w.key), 'x-link-token': token2.plaintext }, TOKEN],
      ['key of a different mod', { authorization: bearer(key2.plaintext), 'x-link-token': w.token }, TOKEN],
    ],
  };
}

test('bad credentials are 401 with the exact message on both routes and unlock nothing', async () => {
  const { cases } = await credentialCases(await makeWorld());
  for (const [label, headers, message] of cases) {
    for (const [method, path, body] of [['POST', '/unlock', { achievement: 'JUMP' }], ['GET', '/status', undefined]]) {
      const res = await call(method, path, headers, body);
      assert.equal(res.status, 401, `${label} ${path}`);
      assert.deepEqual(await res.json(), { error: message }, `${label} ${path}`);
    }
  }
  assert.equal(await unlockCount(), 0);
});

test('the session cookie of a signed-in user is ignored', async () => {
  const w = await makeWorld();
  for (const [method, path, body] of [['POST', '/unlock', { achievement: 'JUMP' }], ['GET', '/status', undefined]]) {
    const res = await call(method, path, { cookie: w.player.cookie }, body);
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error, 'Missing or invalid API key');
  }
  assert.equal(await unlockCount(), 0);
});

test('an unlock that finishes a challenge completes it for that player only', async () => {
  const w = await makeWorld();
  const other = await createSteamUserSession('76561198000000003', 'Cy');
  const ch = await pool.query(`INSERT INTO challenges (creator_id, name) VALUES ($1, 'C') RETURNING id`, [w.author.userId]);
  const cid = ch.rows[0].id;
  await pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position) VALUES ($1, $2, 0), ($1, $3, 1)', [cid, w.jump, w.run]);
  await pool.query('INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2), ($1, $3)', [cid, w.player.userId, other.userId]);
  const completed = async (userId) => (await pool.query(
    'SELECT completed_at FROM challenge_participants WHERE challenge_id = $1 AND user_id = $2', [cid, userId])).rows[0].completed_at;
  await unlock(w, 'JUMP');
  assert.equal(await completed(w.player.userId), null, 'one of two items is not complete');
  await unlock(w, 'RUN');
  assert.ok(await completed(w.player.userId));
  assert.equal(await completed(other.userId), null);
});

test('status lists the achievements with my own unlocks, without descriptions', async () => {
  const w = await makeWorld();
  const other = await createSteamUserSession('76561198000000003', 'Cy');
  await pool.query('INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)', [other.userId, w.run]);
  await unlock(w, 'JUMP');
  const res = await call('GET', '/status', auth(w));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const text = await res.text();
  assert.equal(text.includes('description'), false);
  assert.equal(text.includes('secret text'), false);
  const body = JSON.parse(text);
  assert.deepEqual(body.mod, { id: w.modId, name: 'Cool Mod' });
  assert.deepEqual(body.player, { displayName: 'Bob' });
  assert.deepEqual(body.achievements.map((a) => [a.apiName, a.name, a.unlocked, a.unlockedAt === null]), [
    ['JUMP', 'Jump', true, false],
    ['RUN', 'Run', false, true],
  ]);
});

test('the rate limit answers 429 with Retry-After, per key', async () => {
  const w = await makeWorld();
  app.set('v1RateLimit', { limit: 2, windowSeconds: 60 });
  assert.equal((await call('GET', '/status', auth(w))).status, 200);
  assert.equal((await unlock(w)).status, 200);
  const res = await call('GET', '/status', auth(w));
  assert.equal(res.status, 429);
  const retry = Number(res.headers.get('retry-after'));
  assert.ok(retry >= 1 && retry <= 60);
  assert.equal((await res.json()).error, `Too many requests. Try again in ${retry} seconds.`);
  // A failed request that presented a valid key still counts, and a different key is unaffected.
  const key2 = newSecret('modkey');
  await pool.query('INSERT INTO api_keys (mod_id, key_hash, key_prefix) VALUES ($1, $2, $3)', [w.modId, key2.hash, key2.prefix]);
  assert.equal((await call('GET', '/status', { authorization: `Bearer ${key2.plaintext}`, 'x-link-token': w.token })).status, 200);
});

test('requests with a valid key and a bad token count toward the limit', async () => {
  const w = await makeWorld();
  app.set('v1RateLimit', { limit: 2, windowSeconds: 60 });
  const bad = { authorization: `Bearer ${w.key}`, 'x-link-token': 'nope' };
  assert.equal((await call('GET', '/status', bad)).status, 401);
  assert.equal((await call('GET', '/status', bad)).status, 401);
  assert.equal((await call('GET', '/status', auth(w))).status, 429); // the limit is checked before the token
});

test('a refused unlock inserts nothing', async () => {
  const w = await makeWorld();
  app.set('v1RateLimit', { limit: 1, windowSeconds: 60 });
  assert.equal((await call('GET', '/status', auth(w))).status, 200);
  assert.equal((await unlock(w)).status, 429);
  assert.equal(await unlockCount(), 0);
});

test('every response, errors included, is no-store', async () => {
  const w = await makeWorld();
  const responses = [
    await call('GET', '/status'), // 401 no key
    await call('GET', '/status', { authorization: `Bearer ${w.key}`, 'x-link-token': 'nope' }), // 401 token
    await call('POST', '/unlock', auth(w), {}), // 400
  ];
  responses.push(await unlock(w, 'NOPE')); // 404
  app.set('v1RateLimit', { limit: 1, windowSeconds: 60 }); // 3 requests were counted, so the next one is refused
  responses.push(await call('GET', '/status', auth(w))); // 429
  assert.deepEqual(responses.map((r) => r.status), [401, 401, 400, 404, 429]);
  for (const res of responses) assert.equal(res.headers.get('cache-control'), 'no-store', String(res.status));
});

test('no response contains the key, the token or a hash', async () => {
  const w = await makeWorld();
  const { cases } = await credentialCases(w);
  const texts = [await (await unlock(w)).text(), await (await call('GET', '/status', auth(w))).text()];
  for (const [, headers] of cases) texts.push(await (await call('GET', '/status', headers)).text());
  texts.push(await (await call('POST', '/unlock', auth(w), {})).text()); // 400
  texts.push(await (await unlock(w, 'NOPE')).text()); // 404
  app.set('v1RateLimit', { limit: 1, windowSeconds: 60 });
  texts.push(await (await call('GET', '/status', auth(w))).text()); // 429
  for (const text of texts) {
    assert.equal(text.includes(w.key), false);
    assert.equal(text.includes(w.token), false);
    assert.equal(/hash|modkey_|link_/.test(text), false);
  }
});

test('wrong methods on the two paths are 405 with Allow, before any credentials are checked', async () => {
  const cases = [['GET', '/unlock', 'POST'], ['PUT', '/unlock', 'POST'], ['DELETE', '/unlock', 'POST'],
    ['POST', '/status', 'GET'], ['PUT', '/status', 'GET'], ['DELETE', '/status', 'GET']];
  for (const [method, path, allow] of cases) {
    const res = await call(method, path, {});
    assert.equal(res.status, 405, `${method} ${path}`);
    assert.equal(res.headers.get('allow'), allow);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), { error: 'Method not allowed' });
  }
});

test('a body that is not JSON or is too large is an error that is not cached either', async () => {
  const bad = await fetch(`${server.url}/api/v1/unlock`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' });
  assert.equal(bad.status, 400);
  assert.equal(bad.headers.get('cache-control'), 'no-store');
  const big = await fetch(`${server.url}/api/v1/unlock`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ achievement: 'x'.repeat(1100000) }) });
  assert.equal(big.status, 413);
  assert.equal(big.headers.get('cache-control'), 'no-store');
});

test('the no-store header is only for /api/v1: a broken JSON body elsewhere does not carry it', async () => {
  const { cookie } = await createSteamUserSession('76561198000000009', 'Eve');
  const res = await fetch(`${server.url}/api/challenges`, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: '{oops' });
  assert.equal(res.status, 400);
  assert.equal(res.headers.get('cache-control'), null);
});
