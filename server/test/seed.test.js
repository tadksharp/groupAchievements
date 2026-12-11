// Tests for runSeed: the sample world is visible through the real API, the seed can run again, and it leaves real users alone.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { pool } from '../src/db.js';
import { runSeed } from '../src/seed.js';
import { newSecret } from '../src/secrets.js';
import { stampCompletions } from '../src/completions.js';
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

// Sign in as the demo user and return the cookie plus a small GET helper.
async function demoSession() {
  const res = await fetch(`${server.url}/api/auth/demo`, { method: 'POST' });
  const cookie = cookieFrom(res);
  const get = async (path) => (await fetch(`${server.url}/api${path}`, { headers: { cookie } })).json();
  return { cookie, get, userId: (await res.json()).user.id };
}
const rowCounts = async () => (await pool.query(
  `SELECT (SELECT count(*) FROM games)::int AS games, (SELECT count(*) FROM achievements)::int AS achievements,
          (SELECT count(*) FROM challenges)::int AS challenges, (SELECT count(*) FROM challenge_items)::int AS items,
          (SELECT count(*) FROM user_achievements)::int AS unlocks, (SELECT count(*) FROM mods)::int AS mods,
          (SELECT count(*) FROM api_keys)::int AS keys, (SELECT count(*) FROM users)::int AS users`)).rows[0];

test('runSeed returns the counts it inserted', async () => {
  assert.deepEqual(await runSeed(pool), { games: 4, achievements: 32, challenges: 7, mods: 2 });
});

test('the demo library has three games with different unlock shares', async () => {
  await runSeed(pool);
  const { get } = await demoSession();
  const { games, librarySyncedAt } = await get('/games');
  assert.ok(librarySyncedAt);
  assert.deepEqual(games.map((g) => [g.name, g.unlockedCount, g.achievementCount]), [
    ['Emberfall', 6, 6], ['Lanternwood', 0, 6], ['Tidewrack Station', 4, 8],
  ]);
  assert.ok(games.every((g) => g.lastSyncedAt && g.iconUrl === null));
  assert.equal(new Set(games.map((g) => g.playtimeMinutes)).size, 3);
  const detail = await get('/games/2000000001');
  assert.ok(detail.achievements.some((a) => a.hidden && a.description === ''));
  assert.ok(detail.achievements.some((a) => a.unlocked && a.unlockedAt === null));
  assert.ok(detail.modAchievements.length === 4);
});

test('browse lists A-F, not the private G or an empty challenge, and the joined list shows B, C, E', async () => {
  await runSeed(pool);
  const { get } = await demoSession();
  const { challenges } = await get('/challenges');
  assert.deepEqual(challenges.map((c) => c.name).sort(), [
    'Cinder Crawl', 'Deep Embers Run', 'Ember Ascent', 'Ember and Tide Sampler', 'Lantern Walk', 'Tide Tamer',
  ]);
  assert.ok(challenges.every((c) => c.itemCount > 0));
  assert.deepEqual([...new Set(challenges.map((c) => c.difficulty))].sort(), [1, 2, 3, 4, 5]);
  const joined = (await get('/challenges?joined=1')).challenges;
  assert.deepEqual(joined.map((c) => c.name).sort(), ['Deep Embers Run', 'Ember Ascent', 'Tide Tamer']);
  const by = Object.fromEntries(joined.map((c) => [c.name, c]));
  assert.ok(by['Ember Ascent'].completedAt);
  assert.equal(by['Deep Embers Run'].completedAt, null);
  assert.equal(by['Tide Tamer'].unlockedCount, 2);
  assert.equal(challenges.find((c) => c.name === 'Ember and Tide Sampler').participantCount, 2);
  assert.ok((await get('/challenges/filters')).tags.some((t) => t.count >= 2));
  const mine = (await get('/challenges/mine')).challenges;
  assert.deepEqual(mine.map((c) => c.name).sort(), ['Lantern Walk', 'My Private Picks']);
});

test('challenge D has an item from a game outside the demo library', async () => {
  await runSeed(pool);
  const { get } = await demoSession();
  const d = (await get('/challenges')).challenges.find((c) => c.name === 'Cinder Crawl');
  const { challenge } = await get(`/challenges/${d.id}`);
  assert.ok(challenge.items.some((i) => i.inLibrary === false));
  assert.ok(challenge.items.some((i) => i.inLibrary === true));
});

test('the demo mod has 4 achievements and 2 keys, one revoked; the other mod has 2 achievements', async () => {
  await runSeed(pool);
  const { get, userId } = await demoSession();
  const { mods } = await get('/mods');
  assert.equal(mods.length, 2);
  const own = mods.find((m) => m.isOwner);
  assert.equal(own.achievementCount, 4);
  const { mod } = await get(`/mods/${own.id}`);
  assert.equal(mod.keys.length, 2);
  assert.equal(mod.keys.filter((k) => k.revokedAt !== null).length, 1);
  assert.ok(mod.achievements.some((a) => a.hidden && a.description !== ''));
  assert.equal(mods.find((m) => !m.isOwner).achievementCount, 2);
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM link_tokens WHERE user_id = $1', [userId]);
  assert.equal(rows[0].n, 0);
});

test('running the seed twice gives the same counts and no duplicates', async () => {
  await runSeed(pool);
  const first = await rowCounts();
  assert.deepEqual(await runSeed(pool), { games: 4, achievements: 32, challenges: 7, mods: 2 });
  assert.deepEqual(await rowCounts(), first);
});

test('a second seed keeps a real user, their own game and their challenge, minus the removed items', async () => {
  await runSeed(pool);
  const real = await createSteamUserSession('76561198000000001', 'Real Player');
  const ids = async (sql, params) => (await pool.query(sql, params)).rows.map((r) => r.id);
  const [lava] = await ids(`SELECT id FROM achievements WHERE api_name = 'lava_walker'`);
  const [ember] = await ids(`SELECT id FROM achievements WHERE api_name = 'ACH_FIRST_LIGHT'`);
  const [bId] = await ids(`SELECT id FROM challenges WHERE name = 'Tide Tamer'`);
  const game = (await pool.query(`INSERT INTO games (kind, steam_appid, name) VALUES ('steam', 10, 'Real Game') RETURNING id`)).rows[0].id;
  const [mine] = await ids(`INSERT INTO achievements (game_id, source, api_name, name) VALUES ($1, 'steam', 'REAL', 'Real') RETURNING id`, [game]);
  await pool.query('INSERT INTO user_games (user_id, game_id) VALUES ($1, $2)', [real.userId, game]);
  await pool.query('INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2)', [bId, real.userId]);
  const own = (await pool.query(`INSERT INTO challenges (creator_id, name) VALUES ($1, 'Mine') RETURNING id`, [real.userId])).rows[0].id;
  for (const [position, id] of [lava, ember, mine].entries()) {
    await pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position) VALUES ($1, $2, $3)', [own, id, position]);
    await pool.query('INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)', [real.userId, id]);
  }
  await pool.query('INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2)', [own, real.userId]);
  await stampCompletions(pool, {});

  await runSeed(pool); // must not fail on the RESTRICT foreign key

  assert.equal((await pool.query('SELECT count(*)::int AS n FROM users WHERE id = $1', [real.userId])).rows[0].n, 1);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM games WHERE steam_appid = 10')).rows[0].n, 1);
  const items = await pool.query('SELECT achievement_id FROM challenge_items WHERE challenge_id = $1', [own]);
  assert.deepEqual(items.rows, [{ achievement_id: mine }]);
  const part = await pool.query('SELECT completed_at FROM challenge_participants WHERE challenge_id = $1 AND user_id = $2', [own, real.userId]);
  assert.ok(part.rows[0].completed_at, 'still complete: the one remaining item is unlocked');
});

test('one unlock through the mod API completes challenge E', async () => {
  await runSeed(pool);
  const { get, userId } = await demoSession();
  const e = (await get('/challenges?joined=1')).challenges.find((c) => c.name === 'Deep Embers Run');
  const { rows: [mod] } = await pool.query(`SELECT m.id FROM mods m WHERE m.author_id = $1`, [userId]);
  const key = newSecret('modkey');
  await pool.query('INSERT INTO api_keys (mod_id, key_hash, key_prefix) VALUES ($1, $2, $3)', [mod.id, key.hash, key.prefix]);
  const token = newSecret('link');
  await pool.query('INSERT INTO link_tokens (user_id, mod_id, token_hash) VALUES ($1, $2, $3)', [userId, mod.id, token.hash]);
  const res = await fetch(`${server.url}/api/v1/unlock`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key.plaintext}`, 'x-link-token': token.plaintext, 'content-type': 'application/json' },
    body: JSON.stringify({ achievement: 'lava_walker' }),
  });
  assert.equal(res.status, 200);
  const after = (await get('/challenges?joined=1')).challenges.find((c) => c.id === e.id);
  assert.ok(after.completedAt);
});
