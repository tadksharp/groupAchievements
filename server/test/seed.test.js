// Tests for runSeed: the sample world is visible through the real API, the seed can run again, and it leaves real users alone.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { pool } from '../src/db.js';
import { runSeed, SEED_LOCK_ID } from '../src/seed.js';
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
  assert.deepEqual(await runSeed(pool), { games: 4, achievements: 34, challenges: 7, mods: 2 });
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

test('the demo mod has 4 achievements and 2 keys, one revoked; the other mod has 3, one hidden', async () => {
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
  const other = mods.find((m) => !m.isOwner);
  assert.equal(other.achievementCount, 3);
  // A hidden mod achievement of someone else's mod shows its name but not its description until unlocked.
  const hidden = (await get(`/mods/${other.id}`)).mod.achievements.find((a) => a.hidden);
  assert.deepEqual([hidden.unlocked, hidden.description], [false, '']);
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM link_tokens WHERE user_id = $1', [userId]);
  assert.equal(rows[0].n, 0);
});

test('the seed stamps the demo user library_synced_at with the current time (the reset cooldown starts there)', async () => {
  await runSeed(pool);
  const { rows } = await pool.query(
    `SELECT extract(epoch FROM now() - library_synced_at) AS age FROM users WHERE is_demo`);
  assert.ok(Number(rows[0].age) >= 0 && Number(rows[0].age) < 30);
});

test('running the seed twice gives the same counts and no duplicates', async () => {
  await runSeed(pool);
  const first = await rowCounts();
  assert.deepEqual(await runSeed(pool), { games: 4, achievements: 34, challenges: 7, mods: 2 });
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
  const finished = (await get('/challenges?joined=1')).challenges.find((c) => c.id === e.id);
  assert.ok(finished.completedAt);
});

test('a real user complete in a challenge of only sample achievements is no longer complete after a re-seed', async () => {
  await runSeed(pool);
  const real = await createSteamUserSession('76561198000000001', 'Real Player');
  const { rows: [first] } = await pool.query(`SELECT id FROM achievements WHERE api_name = 'ACH_FIRST_LIGHT'`);
  const own = (await pool.query(`INSERT INTO challenges (creator_id, name) VALUES ($1, 'Only samples') RETURNING id`, [real.userId])).rows[0].id;
  await pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position) VALUES ($1, $2, 0)', [own, first.id]);
  await pool.query('INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)', [real.userId, first.id]);
  await pool.query('INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2)', [own, real.userId]);
  await stampCompletions(pool, {});
  const completedAt = async () => (await pool.query(
    'SELECT completed_at FROM challenge_participants WHERE challenge_id = $1 AND user_id = $2', [own, real.userId])).rows[0].completed_at;
  assert.ok(await completedAt(), 'complete before the re-seed');

  await runSeed(pool);

  assert.equal((await pool.query('SELECT count(*)::int AS n FROM challenge_items WHERE challenge_id = $1', [own])).rows[0].n, 0);
  assert.equal(await completedAt(), null, 'an empty challenge is never complete');
});

test('a seed waits while another seed holds the seed lock', async () => {
  const holder = await pool.connect();
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT pg_advisory_xact_lock($1)', [SEED_LOCK_ID]);
    const pending = runSeed(pool);
    const early = await Promise.race([pending, new Promise((resolve) => setTimeout(() => resolve('waiting'), 500))]);
    assert.equal(early, 'waiting');
    await holder.query('COMMIT'); // releases the lock
    assert.equal((await pending).games, 4);
  } finally {
    await holder.query('ROLLBACK').catch(() => {}); // a no-op after COMMIT; ends the transaction (and its lock) if an assert failed first
    holder.release();
  }
});

test('the sample data covers rare, hidden and per-player library cases', async () => {
  await runSeed(pool);
  const one = async (sql) => (await pool.query(sql)).rows[0].n;
  assert.ok(await one(`SELECT count(*)::int AS n FROM achievements WHERE source = 'steam' AND global_pct < 0.1`) >= 1);
  // The game only the author owns has a hidden achievement with no description.
  assert.equal(await one(`SELECT count(*)::int AS n FROM achievements a JOIN games g ON g.id = a.game_id
                          WHERE g.steam_appid = 2000000004 AND a.hidden AND a.description = ''`), 1);
  // Everyone who has unlocked something in a Steam game also owns that game.
  assert.equal(await one(`SELECT count(*)::int AS n FROM user_achievements ua
                            JOIN achievements a ON a.id = ua.achievement_id AND a.source = 'steam'
                           WHERE NOT EXISTS (SELECT 1 FROM user_games ug WHERE ug.user_id = ua.user_id AND ug.game_id = a.game_id)`), 0);
});

test('Tide Tamer is a group with its four participants and no invite link', async () => {
  const bGroup = async () => (await pool.query(
    `SELECT c.is_group, array_agg(u.display_name ORDER BY u.display_name) AS names,
            (SELECT count(*)::int FROM challenge_invites) AS invites
       FROM challenges c JOIN challenge_participants p ON p.challenge_id = c.id JOIN users u ON u.id = p.user_id
      WHERE c.name = 'Tide Tamer' GROUP BY c.id`)).rows[0];
  const expected = { is_group: true, names: ['Demo Player', 'Sample Author', 'Sample Player', 'Sample Rival'], invites: 0 };
  await runSeed(pool);
  assert.deepEqual(await bGroup(), expected);
  await runSeed(pool); // twice gives the same result
  assert.deepEqual(await bGroup(), expected);
  assert.equal((await pool.query(`SELECT count(*)::int AS n FROM challenges WHERE is_group`)).rows[0].n, 1);
});

test('Tide Tamer members have unlocked 4, 2, 1 and 0 of its five achievements', async () => {
  await runSeed(pool);
  const { rows } = await pool.query(
    `SELECT count(ua.user_id)::int AS unlocked
       FROM challenges c
       JOIN challenge_participants p ON p.challenge_id = c.id
       LEFT JOIN user_achievements ua ON ua.user_id = p.user_id
            AND ua.achievement_id IN (SELECT achievement_id FROM challenge_items WHERE challenge_id = c.id)
      WHERE c.name = 'Tide Tamer'
      GROUP BY p.user_id ORDER BY unlocked DESC`);
  assert.deepEqual(rows.map((r) => r.unlocked), [4, 2, 1, 0]);
});

test('the seed adds ratings (never on one own challenge) and comments, and a second seed keeps the same counts', async () => {
  const feedbackCounts = async () => (await pool.query(
    `SELECT (SELECT count(*) FROM challenge_ratings)::int AS ratings, (SELECT count(*) FROM challenge_comments)::int AS comments`)).rows[0];
  await runSeed(pool);
  const first = await feedbackCounts();
  assert.ok(first.ratings > 0 && first.comments >= 5 && first.comments <= 6);
  assert.equal((await pool.query(
    `SELECT count(*)::int AS n FROM challenge_ratings r JOIN challenges c ON c.id = r.challenge_id WHERE c.creator_id = r.user_id`)).rows[0].n, 0);
  // at least three challenges have an average, and one has three different values from three users
  const stats = (await pool.query(
    `SELECT count(*)::int AS n, count(DISTINCT rating)::int AS distinct_values FROM challenge_ratings GROUP BY challenge_id`)).rows;
  assert.ok(stats.length >= 3);
  assert.ok(stats.some((s) => s.n >= 3 && s.distinct_values === 3));
  // comments on at least two challenges, at least one by Demo Player, each with its own time
  const spread = (await pool.query(
    `SELECT count(DISTINCT challenge_id)::int AS challenges, count(DISTINCT created_at)::int AS times,
            count(*) FILTER (WHERE user_id IN (SELECT id FROM users WHERE is_demo))::int AS by_demo
       FROM challenge_comments`)).rows[0];
  assert.ok(spread.challenges >= 2 && spread.by_demo >= 1);
  assert.equal(spread.times, first.comments);
  await runSeed(pool);
  assert.deepEqual(await feedbackCounts(), first);
});

test('a re-seed removes Demo Player ratings and comments on a real user challenge but keeps the real users own', async () => {
  await runSeed(pool);
  const real = await createSteamUserSession('76561198000000001', 'Real Player');
  const other = await createSteamUserSession('76561198000000002', 'Other Real');
  const demo = await demoSession();
  const makeChallenge = async (userId, name) => (await pool.query(
    `INSERT INTO challenges (creator_id, name, is_public) VALUES ($1, $2, true) RETURNING id`, [userId, name])).rows[0].id;
  const realChallenge = await makeChallenge(real.userId, 'Real one');
  const otherChallenge = await makeChallenge(other.userId, 'Other one');
  const rate = (c, u) => pool.query('INSERT INTO challenge_ratings (challenge_id, user_id, rating) VALUES ($1, $2, 4)', [c, u]);
  const say = (c, u) => pool.query(`INSERT INTO challenge_comments (challenge_id, user_id, body) VALUES ($1, $2, 'hi')`, [c, u]);
  await rate(realChallenge, demo.userId); await say(realChallenge, demo.userId); // Demo Player's: must go
  await rate(otherChallenge, real.userId); await say(otherChallenge, real.userId); // real user on another real user's challenge: stays
  await say(realChallenge, real.userId); // real user on their own challenge: stays

  await runSeed(pool);

  const left = async (table) => (await pool.query(
    `SELECT challenge_id, user_id FROM ${table} WHERE challenge_id = ANY($1) ORDER BY challenge_id, user_id`, [[realChallenge, otherChallenge]])).rows;
  assert.deepEqual(await left('challenge_ratings'), [{ challenge_id: otherChallenge, user_id: real.userId }]);
  assert.deepEqual(await left('challenge_comments'), [
    { challenge_id: realChallenge, user_id: real.userId }, { challenge_id: otherChallenge, user_id: real.userId },
  ]);
});

test('after a seed the leaderboards show at least three ranked users and two fastest runs for Demo Player', async () => {
  await runSeed(pool);
  const { get } = await demoSession();
  const { rarity, fastest } = await get('/leaderboards');
  assert.ok(rarity.top.length >= 3);
  assert.ok(rarity.you && rarity.top.some((r) => r.isYou));
  assert.ok(fastest.length >= 2);
});
