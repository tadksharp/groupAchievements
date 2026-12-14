// Route tests for GET /api/dashboard (the signed-in Home page: groups, activity, in progress, stats).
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

const getDashboard = (cookie) => fetch(`${server.url}/api/dashboard`, { headers: cookie ? { cookie } : {} });

async function insertChallenge(creatorId, { name = 'Squad goals', isPublic = false, isGroup = true } = {}) {
  const { rows } = await pool.query(
    'INSERT INTO challenges (creator_id, name, quote, is_public, is_group) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [creatorId, name, 'Together', isPublic, isGroup],
  );
  return rows[0].id;
}
// Creates a game with `count` Steam achievements named N0, N1, ...; returns their ids.
async function makeAchievements(count) {
  const game = (await pool.query(
    `INSERT INTO games (kind, steam_appid, name, icon_url) VALUES ('steam', 10, 'Big Game', 'g.png') RETURNING id`)).rows[0].id;
  const ids = [];
  for (let i = 0; i < count; i++) {
    const { rows } = await pool.query(
      `INSERT INTO achievements (game_id, source, api_name, name, description, icon_url, hidden)
       VALUES ($1, 'steam', $2, $3, 'desc', 'a.png', false) RETURNING id`, [game, `A${i}`, `N${i}`]);
    ids.push(rows[0].id);
  }
  return ids;
}
const addItem = (challengeId, achievementId, position) =>
  pool.query('INSERT INTO challenge_items (challenge_id, achievement_id, position, note) VALUES ($1, $2, $3, $4)',
    [challengeId, achievementId, position, '']);
const join = (challengeId, userId, joinedAt = '2026-01-01T00:00:00Z', completedAt = null) =>
  pool.query('INSERT INTO challenge_participants (challenge_id, user_id, joined_at, completed_at) VALUES ($1, $2, $3, $4)',
    [challengeId, userId, joinedAt, completedAt]);
const unlock = (userId, achievementId, at) =>
  pool.query('INSERT INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES ($1, $2, $3)',
    [userId, achievementId, at]);

async function setup() {
  const owner = await createSteamUserSession('76561198000000001', 'Owner');
  const ann = await createSteamUserSession('76561198000000002', 'Ann');
  const bob = await createSteamUserSession('76561198000000003', 'Bob');
  const stranger = await createSteamUserSession('76561198000000004', 'Stranger');
  return { owner, ann, bob, stranger };
}

test('a user with nothing gets empty lists and zero stats', async () => {
  const { stranger } = await setup();
  const res = await getDashboard(stranger.cookie);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    groups: [], activity: [], inProgress: [], stats: { groupCount: 0, joinedCount: 0, completedCount: 0 },
  });
});

test('signed out is 401', async () => {
  assert.equal((await getDashboard()).status, 401);
});

test('groups: rank ties share a rank, the leader is the earliest-joined of the tied, counts are right', async () => {
  const { owner, ann, bob } = await setup();
  const id = await insertChallenge(owner.userId, { name: 'Trio' });
  const [x, y, z] = await makeAchievements(3);
  for (const [i, a] of [x, y, z].entries()) await addItem(id, a, i);
  // Ann joins before Owner although she has the higher user id, so a tie-break that fell back to id order would pick Owner and fail.
  await join(id, ann.userId, '2026-01-01T00:00:00Z', '2026-03-01T00:00:00Z');
  await join(id, owner.userId, '2026-01-02T00:00:00Z');
  await join(id, bob.userId, '2026-01-03T00:00:00Z');
  await unlock(owner.userId, x, '2026-02-01T00:00:00Z');
  await unlock(owner.userId, y, '2026-02-02T00:00:00Z');
  await unlock(ann.userId, x, '2026-02-03T00:00:00Z');
  await unlock(ann.userId, z, '2026-02-04T00:00:00Z');

  const asOwner = (await (await getDashboard(owner.cookie)).json()).groups;
  assert.equal(asOwner.length, 1);
  assert.deepEqual(asOwner[0], {
    id, name: 'Trio', isOwner: true, itemCount: 3, unlockedCount: 2, memberCount: 3,
    rank: 1, leaderName: 'Ann', leaderUnlockedCount: 2, completedAt: null, // tied at 2: Ann joined first
  });
  const asAnn = (await (await getDashboard(ann.cookie)).json()).groups[0];
  assert.equal(asAnn.rank, 1);
  assert.equal(asAnn.isOwner, false);
  assert.equal(asAnn.leaderName, 'Ann');
  assert.ok(asAnn.completedAt);
  const asBob = (await (await getDashboard(bob.cookie)).json()).groups[0];
  assert.equal(asBob.rank, 3);
  assert.equal(asBob.unlockedCount, 0);
  assert.equal(asBob.leaderUnlockedCount, 2);
});

test('groups are newest joined first, and a group the viewer is not in never appears (even public)', async () => {
  const { owner, ann, stranger } = await setup();
  const older = await insertChallenge(owner.userId, { name: 'Older' });
  const newer = await insertChallenge(owner.userId, { name: 'Newer' });
  const hidden = await insertChallenge(owner.userId, { name: 'Public one', isPublic: true });
  const [x] = await makeAchievements(1);
  for (const c of [older, newer, hidden]) await addItem(c, x, 0);
  await join(older, ann.userId, '2026-01-01T00:00:00Z');
  await join(newer, ann.userId, '2026-02-01T00:00:00Z');
  await join(hidden, owner.userId);
  await unlock(owner.userId, x, '2026-03-01T00:00:00Z');

  const body = await (await getDashboard(ann.cookie)).json();
  assert.deepEqual(body.groups.map((g) => g.name), ['Newer', 'Older']);
  assert.deepEqual(body.activity, []); // the only unlock is by Owner, who is not a member of Ann's groups
  assert.equal(body.stats.groupCount, 2);
  const none = await (await getDashboard(stranger.cookie)).json();
  assert.deepEqual(none.groups, []);
  assert.deepEqual(none.activity, []);
});

test('activity: member unlocks of items only, newest first, isYou, once per group, max 15', async () => {
  const { owner, ann, bob } = await setup();
  const g1 = await insertChallenge(owner.userId, { name: 'G1' });
  const g2 = await insertChallenge(owner.userId, { name: 'G2' });
  const [x, y, outside] = await makeAchievements(3);
  await addItem(g1, x, 0);
  await addItem(g1, y, 1);
  await addItem(g2, x, 0);
  await join(g1, owner.userId);
  await join(g1, ann.userId);
  await join(g2, ann.userId);
  await unlock(ann.userId, x, '2026-02-01T00:00:00Z'); // counts for both of Ann's groups
  await unlock(owner.userId, y, '2026-03-01T00:00:00Z');
  await unlock(ann.userId, outside, '2026-04-01T00:00:00Z'); // not an item
  await unlock(bob.userId, x, '2026-05-01T00:00:00Z'); // Bob is not a member
  await unlock(owner.userId, x, null); // unknown time: left out

  const { activity } = await (await getDashboard(ann.cookie)).json();
  assert.deepEqual(activity.map((r) => [r.challengeName, r.displayName, r.achievementName, r.isYou]), [
    ['G1', 'Owner', 'N1', false],
    ['G2', 'Ann', 'N0', true], // same unlock, same time: the newer challenge id sorts first
    ['G1', 'Ann', 'N0', true],
  ]);
  assert.deepEqual(Object.keys(activity[0]).sort(), [
    'achievementName', 'avatarUrl', 'challengeId', 'challengeName', 'displayName', 'isYou', 'unlockedAt', 'userId',
  ]);
  assert.equal(activity[0].challengeId, g1);
  assert.equal(activity[0].userId, owner.userId);
});

test('activity is limited to the 15 newest', async () => {
  const { owner } = await setup();
  const id = await insertChallenge(owner.userId);
  const ids = await makeAchievements(17);
  await join(id, owner.userId);
  for (let i = 0; i < ids.length; i++) {
    await addItem(id, ids[i], i);
    await unlock(owner.userId, ids[i], new Date(Date.UTC(2026, 0, 1 + i)).toISOString());
  }
  const { activity } = await (await getDashboard(owner.cookie)).json();
  assert.equal(activity.length, 15);
  assert.equal(activity[0].achievementName, 'N16');
});

test('inProgress: only joined, not completed, non-group challenges, newest joined first, max 6', async () => {
  const { owner, ann } = await setup();
  const [x, y] = await makeAchievements(2);
  const solo = await insertChallenge(owner.userId, { name: 'Solo', isGroup: false, isPublic: true });
  await addItem(solo, x, 0);
  await addItem(solo, y, 1);
  const done = await insertChallenge(owner.userId, { name: 'Done', isGroup: false, isPublic: true });
  await addItem(done, x, 0);
  const group = await insertChallenge(owner.userId, { name: 'Group' });
  await addItem(group, x, 0);
  const notJoined = await insertChallenge(owner.userId, { name: 'Not joined', isGroup: false, isPublic: true });
  await addItem(notJoined, x, 0);
  await join(solo, ann.userId, '2026-01-01T00:00:00Z');
  await join(done, ann.userId, '2026-01-02T00:00:00Z', '2026-02-01T00:00:00Z');
  await join(group, ann.userId, '2026-01-03T00:00:00Z');
  await unlock(ann.userId, x, '2026-02-01T00:00:00Z');

  const body = await (await getDashboard(ann.cookie)).json();
  assert.deepEqual(body.inProgress, [{ id: solo, name: 'Solo', itemCount: 2, unlockedCount: 1 }]);
  assert.deepEqual(body.stats, { groupCount: 1, joinedCount: 3, completedCount: 1 });

  // seven more in-progress challenges: only 6 come back, newest joined first
  for (let i = 0; i < 7; i++) {
    const c = await insertChallenge(owner.userId, { name: `Extra ${i}`, isGroup: false, isPublic: true });
    await addItem(c, x, 0);
    await join(c, ann.userId, new Date(Date.UTC(2026, 5, 1 + i)).toISOString());
  }
  const more = (await (await getDashboard(ann.cookie)).json()).inProgress;
  assert.equal(more.length, 6);
  assert.equal(more[0].name, 'Extra 6');
});
