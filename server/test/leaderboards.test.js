// Route tests for GET /api/leaderboards (rarest collections and fastest completions).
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

const getBoards = (cookie) => fetch(`${server.url}/api/leaderboards`, { headers: cookie ? { cookie } : {} });
const boards = async (cookie) => (await getBoards(cookie)).json();

let steamCounter = 0;
// A user with a session; steam ids only need to be unique.
const makeUser = (name) => createSteamUserSession(`7656119800${String(++steamCounter).padStart(7, '0')}`, name);

// A Steam game with one achievement per given global percentage (null = unknown); returns the achievement ids.
async function makeAchievements(pcts) {
  const game = (await pool.query(
    `INSERT INTO games (kind, steam_appid, name) VALUES ('steam', 10, 'Big Game') RETURNING id`)).rows[0].id;
  const ids = [];
  for (const [i, pct] of pcts.entries()) {
    const { rows } = await pool.query(
      `INSERT INTO achievements (game_id, source, api_name, name, global_pct)
       VALUES ($1, 'steam', $2, $3, $4) RETURNING id`, [game, `A${i}`, `N${i}`, pct]);
    ids.push(rows[0].id);
  }
  return ids;
}
const unlock = (userId, achievementId) =>
  pool.query('INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)', [userId, achievementId]);

async function insertChallenge(creatorId, { name = 'Run', isPublic = true } = {}) {
  const { rows } = await pool.query(
    'INSERT INTO challenges (creator_id, name, is_public) VALUES ($1, $2, $3) RETURNING id', [creatorId, name, isPublic]);
  return rows[0].id;
}
const addItem = (challengeId, achievementId) =>
  pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position) VALUES ($1, $2, 0)', [challengeId, achievementId]);
// Joined at a fixed time; completed `seconds` later (null = never completed).
const joinAndFinish = (challengeId, userId, seconds, joinedAt = '2026-01-01T00:00:00Z') =>
  pool.query(
    `INSERT INTO challenge_participants (challenge_id, user_id, joined_at, completed_at)
     VALUES ($1, $2, $3::timestamptz, CASE WHEN $4::int IS NULL THEN NULL ELSE $3::timestamptz + make_interval(secs => $4::int) END)`,
    [challengeId, userId, joinedAt, seconds]);

test('signed out is 401', async () => {
  assert.equal((await getBoards()).status, 401);
});

test('with no data both boards are empty and you is null', async () => {
  const me = await makeUser('Me');
  assert.deepEqual(await boards(me.cookie), { rarity: { top: [], you: null }, fastest: [] });
});

test('rarity score: sum of 100 - pct, rounded once at the end; unknown rarity adds nothing', async () => {
  const me = await makeUser('Me');
  const ann = await makeUser('Ann');
  const bob = await makeUser('Bob');
  const [a, b, c, unknown] = await makeAchievements([3, 80, 12.5, null]);
  await unlock(me.userId, a); // 97
  await unlock(me.userId, c); // 87.5 -> 97 + 87.5 = 184.5, rounds to 185
  await unlock(me.userId, unknown); // adds nothing, not even to unlockedCount
  await unlock(ann.userId, b); // 20
  await unlock(bob.userId, unknown); // only unknown: not ranked at all

  const body = await boards(me.cookie);
  assert.deepEqual(body.rarity.top, [
    { rank: 1, userId: me.userId, displayName: 'Me', avatarUrl: null, isYou: true, score: 185, unlockedCount: 2 },
    { rank: 2, userId: ann.userId, displayName: 'Ann', avatarUrl: null, isYou: false, score: 20, unlockedCount: 1 },
  ]);
  assert.deepEqual(body.rarity.you, { rank: 1, score: 185, unlockedCount: 2 });
  // numbers, not strings (pg returns NUMERIC and bigint as strings unless cast)
  assert.equal(typeof body.rarity.top[0].score, 'number');
  assert.equal(typeof body.rarity.top[0].rank, 'number');
});

test('rarity score rounds the sum, not each term', async () => {
  const me = await makeUser('Me');
  const [a, b] = await makeAchievements([12.6, 12.6]);
  await unlock(me.userId, a); // 87.4
  await unlock(me.userId, b); // 87.4; the sum is 174.8, so 175 (rounding each term first would give 87 + 87 = 174)
  const body = await boards(me.cookie);
  assert.equal(body.rarity.top[0].score, 175);
});

test('ties share a rank and the next rank is skipped; a tie is ordered by name then user id', async () => {
  const viewer = await makeUser('Viewer');
  const zed = await makeUser('Zed');
  const amy = await makeUser('Amy');
  const amy2 = await makeUser('Amy'); // same name: the lower user id comes first
  const [a, b, c] = await makeAchievements([10, 50, 90]);
  await unlock(zed.userId, a); // 90
  await unlock(amy.userId, a); // 90
  await unlock(amy2.userId, a); // 90
  await unlock(viewer.userId, b); // 50
  await unlock(viewer.userId, c); // +10 = 60

  const { top } = (await boards(viewer.cookie)).rarity;
  assert.deepEqual(top.map((r) => [r.rank, r.displayName, r.userId]), [
    [1, 'Amy', amy.userId], [1, 'Amy', amy2.userId], [1, 'Zed', zed.userId],
    [4, 'Viewer', viewer.userId], // three share rank 1, so the next rank is 4
  ]);
  assert.deepEqual(top.map((r) => r.isYou), [false, false, false, true]);
});

test('the board shows 25 rows; you is still your own row when you are below the top', async () => {
  const me = await makeUser('Me');
  const [rare, common] = await makeAchievements([1, 95]);
  for (let i = 0; i < 26; i++) await unlock((await makeUser(`Rival ${String(i).padStart(2, '0')}`)).userId, rare);
  await unlock(me.userId, common); // 5 points: last of 27

  const body = await boards(me.cookie);
  assert.equal(body.rarity.top.length, 25);
  assert.ok(body.rarity.top.every((r) => r.isYou === false && r.rank === 1));
  assert.deepEqual(body.rarity.you, { rank: 27, score: 5, unlockedCount: 1 });
});

test('you is null when the viewer has no unlock with a known rarity', async () => {
  const me = await makeUser('Me');
  const other = await makeUser('Other');
  const [a, unknown] = await makeAchievements([40, null]);
  await unlock(other.userId, a);
  await unlock(me.userId, unknown);
  const body = await boards(me.cookie);
  assert.equal(body.rarity.you, null);
  assert.equal(body.rarity.top.length, 1);
});

test('fastest: private, empty, unfinished and under-60-second runs are left out; exactly 60 counts', async () => {
  const me = await makeUser('Me');
  const ann = await makeUser('Ann');
  const bob = await makeUser('Bob');
  const [x] = await makeAchievements([50]);
  const open = await insertChallenge(ann.userId, { name: 'Open' });
  const secret = await insertChallenge(ann.userId, { name: 'Secret', isPublic: false });
  const empty = await insertChallenge(ann.userId, { name: 'Empty' });
  const fast = await insertChallenge(ann.userId, { name: 'Too fast' });
  for (const c of [open, secret, fast]) await addItem(c, x);

  await joinAndFinish(open, me.userId, 60); // exactly 60: counts
  await joinAndFinish(open, bob.userId, 3600);
  await joinAndFinish(open, ann.userId, null); // never finished
  await joinAndFinish(secret, me.userId, 120); // private
  await joinAndFinish(empty, me.userId, 120); // no items
  await joinAndFinish(fast, me.userId, 59); // under the floor

  const { fastest } = await boards(me.cookie);
  assert.deepEqual(fastest.map((r) => [r.displayName, r.challengeName, r.seconds, r.isYou]), [
    ['Me', 'Open', 60, true],
    ['Bob', 'Open', 3600, false],
  ]);
  assert.deepEqual(Object.keys(fastest[0]).sort(), [
    'avatarUrl', 'challengeId', 'challengeName', 'completedAt', 'displayName', 'isYou', 'seconds', 'userId',
  ]);
  assert.equal(fastest[0].challengeId, open);
  assert.equal(fastest[0].userId, me.userId);
  assert.equal(typeof fastest[0].seconds, 'number');
});

test('fastest: fewest seconds first, then the earlier finish; at most 25', async () => {
  const me = await makeUser('Me');
  const [x] = await makeAchievements([50]);
  const c = await insertChallenge(me.userId, { name: 'Race' });
  await addItem(c, x);
  // Two runs of 300 s: the one that finished earlier (joined earlier) ranks first.
  const early = await makeUser('Early');
  const late = await makeUser('Late');
  await joinAndFinish(c, late.userId, 300, '2026-02-01T00:00:00Z');
  await joinAndFinish(c, early.userId, 300, '2026-01-01T00:00:00Z');
  await joinAndFinish(c, me.userId, 100, '2026-03-01T00:00:00Z');
  const { fastest } = await boards(me.cookie);
  assert.deepEqual(fastest.map((r) => r.displayName), ['Me', 'Early', 'Late']);

  for (let i = 0; i < 25; i++) await joinAndFinish(c, (await makeUser(`Runner ${i}`)).userId, 1000 + i);
  const capped = (await boards(me.cookie)).fastest;
  assert.equal(capped.length, 25);
  assert.equal(capped[0].displayName, 'Me');
});
