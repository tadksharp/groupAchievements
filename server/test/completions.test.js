// Unit tests for stampCompletions, called directly with the pool on rows inserted with SQL.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { stampCompletions, clearStaleCompletions } from '../src/completions.js';
import { resetDatabase, createSteamUserSession } from './helpers.js';

before(resetDatabase);
beforeEach(() => pool.query('TRUNCATE users, games RESTART IDENTITY CASCADE'));
after(() => pool.end());

async function makeAchievements(n) {
  const { rows } = await pool.query(`INSERT INTO games (kind, steam_appid, name) VALUES ('steam', 10, 'G') RETURNING id`);
  const ids = [];
  for (let i = 0; i < n; i++) {
    const a = await pool.query(
      `INSERT INTO achievements (game_id, source, api_name, name) VALUES ($1, 'steam', $2, 'A') RETURNING id`,
      [rows[0].id, `ach${i}`],
    );
    ids.push(a.rows[0].id);
  }
  return ids;
}
async function makeChallenge(creatorId, achievementIds) {
  const { rows } = await pool.query(`INSERT INTO challenges (creator_id, name, is_public) VALUES ($1, 'C', true) RETURNING id`, [creatorId]);
  for (const [position, achievementId] of achievementIds.entries()) {
    await pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position) VALUES ($1, $2, $3)', [rows[0].id, achievementId, position]);
  }
  return rows[0].id;
}
const join = (challengeId, userId) =>
  pool.query('INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2)', [challengeId, userId]);
const unlock = (userId, achievementId) =>
  pool.query('INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)', [userId, achievementId]);
const completedAt = async (challengeId, userId) =>
  (await pool.query('SELECT completed_at FROM challenge_participants WHERE challenge_id = $1 AND user_id = $2', [challengeId, userId]))
    .rows[0].completed_at;

test('stamps a participant who has unlocked every item', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const [a, b] = await makeAchievements(2);
  const c = await makeChallenge(me.userId, [a, b]);
  await join(c, me.userId);
  await unlock(me.userId, a);
  await unlock(me.userId, b);
  await stampCompletions(pool, { userId: me.userId });
  assert.notEqual(await completedAt(c, me.userId), null);
});

test('does not stamp when one item is still locked', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const [a, b] = await makeAchievements(2);
  const c = await makeChallenge(me.userId, [a, b]);
  await join(c, me.userId);
  await unlock(me.userId, a);
  assert.equal(await stampCompletions(pool, { userId: me.userId }), 0);
  assert.equal(await completedAt(c, me.userId), null);
});

test('never stamps an empty challenge', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const c = await makeChallenge(me.userId, []);
  await join(c, me.userId);
  assert.equal(await stampCompletions(pool, {}), 0);
  assert.equal(await completedAt(c, me.userId), null);
});

test("another user's unlocks do not complete my challenge", async () => {
  const me = await createSteamUserSession('76561198000000001');
  const other = await createSteamUserSession('76561198000000002');
  const [a] = await makeAchievements(1);
  const c = await makeChallenge(me.userId, [a]);
  await join(c, me.userId);
  await unlock(other.userId, a);
  assert.equal(await stampCompletions(pool, {}), 0);
  assert.equal(await completedAt(c, me.userId), null);
});

test('an already completed row keeps its original time', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const [a] = await makeAchievements(1);
  const c = await makeChallenge(me.userId, [a]);
  await join(c, me.userId);
  await unlock(me.userId, a);
  await pool.query(`UPDATE challenge_participants SET completed_at = '2020-01-01T00:00:00Z'`);
  assert.equal(await stampCompletions(pool, {}), 0);
  assert.equal((await completedAt(c, me.userId)).toISOString(), '2020-01-01T00:00:00.000Z');
});

test('userId limits it to that user; challengeId limits it to that challenge', async () => {
  const u1 = await createSteamUserSession('76561198000000001');
  const u2 = await createSteamUserSession('76561198000000002');
  const [a] = await makeAchievements(1);
  const c1 = await makeChallenge(u1.userId, [a]);
  const c2 = await makeChallenge(u1.userId, [a]);
  for (const c of [c1, c2]) for (const u of [u1, u2]) await join(c, u.userId);
  await unlock(u1.userId, a);
  await unlock(u2.userId, a);

  // Which of the four (challenge, user) rows are stamped, as "c1u1" style labels.
  const stamped = async () =>
    (await pool.query('SELECT challenge_id, user_id FROM challenge_participants WHERE completed_at IS NOT NULL ORDER BY 1, 2'))
      .rows.map((r) => [r.challenge_id, r.user_id]);

  await stampCompletions(pool, { userId: u1.userId });
  assert.deepEqual(await stamped(), [[c1, u1.userId], [c2, u1.userId]]);

  await pool.query('UPDATE challenge_participants SET completed_at = NULL');
  await stampCompletions(pool, { challengeId: c2 });
  assert.deepEqual(await stamped(), [[c2, u1.userId], [c2, u2.userId]]);
});

test('returns the number of rows stamped', async () => {
  const u1 = await createSteamUserSession('76561198000000001');
  const u2 = await createSteamUserSession('76561198000000002');
  const [a] = await makeAchievements(1);
  const c = await makeChallenge(u1.userId, [a]);
  await join(c, u1.userId);
  await join(c, u2.userId);
  await unlock(u1.userId, a);
  await unlock(u2.userId, a);
  assert.equal(await stampCompletions(pool, {}), 2);
  assert.equal(await stampCompletions(pool, {}), 0);
});

// Marks every participant row as completed in 2020, so a test can see whether a later call changed it.
const markAllCompleted = () => pool.query(`UPDATE challenge_participants SET completed_at = '2020-01-01T00:00:00Z'`);

test('clearStaleCompletions clears a participant who is missing an item', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const [a, b] = await makeAchievements(2);
  const c = await makeChallenge(me.userId, [a, b]);
  await join(c, me.userId);
  await unlock(me.userId, a);
  await markAllCompleted();
  assert.equal(await clearStaleCompletions(pool, c), 1);
  assert.equal(await completedAt(c, me.userId), null);
});

test('clearStaleCompletions keeps a participant who has everything', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const [a, b] = await makeAchievements(2);
  const c = await makeChallenge(me.userId, [a, b]);
  await join(c, me.userId);
  await unlock(me.userId, a);
  await unlock(me.userId, b);
  await markAllCompleted();
  assert.equal(await clearStaleCompletions(pool, c), 0);
  assert.equal((await completedAt(c, me.userId)).toISOString(), '2020-01-01T00:00:00.000Z');
});

test('clearStaleCompletions clears everyone when the list is empty', async () => {
  const u1 = await createSteamUserSession('76561198000000001');
  const u2 = await createSteamUserSession('76561198000000002');
  const c = await makeChallenge(u1.userId, []);
  await join(c, u1.userId);
  await join(c, u2.userId);
  await markAllCompleted();
  assert.equal(await clearStaleCompletions(pool, c), 2);
  assert.equal(await completedAt(c, u1.userId), null);
  assert.equal(await completedAt(c, u2.userId), null);
});

test('clearStaleCompletions touches only the given challenge', async () => {
  const me = await createSteamUserSession('76561198000000001');
  const [a, b] = await makeAchievements(2);
  const c1 = await makeChallenge(me.userId, [a, b]);
  const c2 = await makeChallenge(me.userId, [a, b]);
  await join(c1, me.userId);
  await join(c2, me.userId);
  await markAllCompleted();
  await clearStaleCompletions(pool, c1);
  assert.equal(await completedAt(c1, me.userId), null);
  assert.notEqual(await completedAt(c2, me.userId), null);
});

test('clearStaleCompletions returns the number cleared', async () => {
  const u1 = await createSteamUserSession('76561198000000001');
  const u2 = await createSteamUserSession('76561198000000002');
  const u3 = await createSteamUserSession('76561198000000003');
  const [a] = await makeAchievements(1);
  const c = await makeChallenge(u1.userId, [a]);
  for (const u of [u1, u2, u3]) await join(c, u.userId);
  await unlock(u1.userId, a);
  await markAllCompleted();
  assert.equal(await clearStaleCompletions(pool, c), 2);
  assert.equal(await clearStaleCompletions(pool, c), 0);
});
