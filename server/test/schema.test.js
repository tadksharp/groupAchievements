// Tests that Postgres itself enforces the schema's rules (constraints, cascades, deferral).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { resetDatabase } from './helpers.js';

before(resetDatabase);
after(() => pool.end());

const q = (text, params) => pool.query(text, params);
const code = (c) => (err) => err.code === c;

async function makeUser(steamId = '76561198000000001') {
  const { rows } = await q("INSERT INTO users (steam_id, display_name) VALUES ($1, 'Tester') RETURNING id", [steamId]);
  return rows[0].id;
}
async function makeGame(appid = 10) {
  const { rows } = await q("INSERT INTO games (kind, steam_appid, name) VALUES ('steam', $1, 'G') RETURNING id", [appid]);
  return rows[0].id;
}
async function makeAchievement(gameId, apiName = 'ACH_1') {
  const { rows } = await q(
    "INSERT INTO achievements (game_id, source, api_name, name) VALUES ($1, 'steam', $2, 'A') RETURNING id",
    [gameId, apiName],
  );
  return rows[0].id;
}

test('all 17 app tables (plus schema_migrations) exist', async () => {
  const { rows } = await q("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name");
  assert.deepEqual(rows.map((r) => r.table_name), [
    'achievements', 'api_keys', 'api_rate_limits', 'challenge_comments', 'challenge_invites', 'challenge_items',
    'challenge_participants', 'challenge_ratings', 'challenge_tags', 'challenges', 'games', 'link_tokens', 'mods', 'schema_migrations', 'sessions',
    'user_achievements', 'user_games', 'users',
  ]);
});

test('achievements.source rejects anything but steam/mod', async () => {
  const gameId = await makeGame(20);
  await assert.rejects(
    q("INSERT INTO achievements (game_id, source, api_name, name) VALUES ($1, 'epic', 'X', 'X')", [gameId]),
    code('23514'),
  );
});

test('user_achievements: second unlock with ON CONFLICT DO NOTHING inserts 0 rows', async () => {
  const userId = await makeUser('76561198000000002');
  const achId = await makeAchievement(await makeGame(30));
  const sql = 'INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2) ON CONFLICT DO NOTHING';
  assert.equal((await q(sql, [userId, achId])).rowCount, 1);
  assert.equal((await q(sql, [userId, achId])).rowCount, 0);
});

test('user_achievements: plain duplicate insert is rejected', async () => {
  const userId = await makeUser('76561198000000003');
  const achId = await makeAchievement(await makeGame(40));
  const sql = 'INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)';
  await q(sql, [userId, achId]);
  await assert.rejects(q(sql, [userId, achId]), code('23505'));
});

test('a steam game needs an appid; a mod game needs a parent', async () => {
  await assert.rejects(q("INSERT INTO games (kind, name) VALUES ('steam', 'No appid')"), code('23514'));
  await assert.rejects(q("INSERT INTO games (kind, name) VALUES ('mod', 'No parent')"), code('23514'));
});

test('a non-demo user needs a steam_id; steam_id must be 17 digits', async () => {
  await assert.rejects(q("INSERT INTO users (display_name) VALUES ('No steam')"), code('23514'));
  await assert.rejects(q("INSERT INTO users (steam_id, display_name) VALUES ('123', 'Short')"), code('23514'));
});

test('only one demo user can exist', async () => {
  await q("INSERT INTO users (display_name, is_demo) VALUES ('Demo', true)");
  await assert.rejects(q("INSERT INTO users (display_name, is_demo) VALUES ('Demo 2', true)"), code('23505'));
});

test('challenge_items positions can be swapped inside a transaction', async () => {
  const userId = await makeUser('76561198000000004');
  const gameId = await makeGame(50);
  const a1 = await makeAchievement(gameId, 'A1');
  const a2 = await makeAchievement(gameId, 'A2');
  const { rows } = await q("INSERT INTO challenges (creator_id, name) VALUES ($1, 'C') RETURNING id", [userId]);
  const cid = rows[0].id;
  await q('INSERT INTO challenge_items (challenge_id, achievement_id, position) VALUES ($1, $2, 0), ($1, $3, 1)', [cid, a1, a2]);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Mid-transaction the positions collide; the deferred UNIQUE only checks at COMMIT.
    await client.query('UPDATE challenge_items SET position = 1 WHERE challenge_id = $1 AND achievement_id = $2', [cid, a1]);
    await client.query('UPDATE challenge_items SET position = 0 WHERE challenge_id = $1 AND achievement_id = $2', [cid, a2]);
    await client.query('COMMIT');
  } finally {
    client.release();
  }
  const res = await q('SELECT achievement_id FROM challenge_items WHERE challenge_id = $1 ORDER BY position', [cid]);
  assert.deepEqual(res.rows.map((r) => r.achievement_id), [a2, a1]);
});

test('deleting a user cascades to their sessions', async () => {
  const userId = await makeUser('76561198000000005');
  await q("INSERT INTO sessions (id_hash, user_id, expires_at) VALUES ('h', $1, now() + interval '1 day')", [userId]);
  await q('DELETE FROM users WHERE id = $1', [userId]);
  assert.equal((await q("SELECT 1 FROM sessions WHERE id_hash = 'h'")).rowCount, 0);
});

test('challenge_tags rejects uppercase tags', async () => {
  const userId = await makeUser('76561198000000006');
  const { rows } = await q("INSERT INTO challenges (creator_id, name) VALUES ($1, 'C') RETURNING id", [userId]);
  await assert.rejects(q("INSERT INTO challenge_tags (challenge_id, tag) VALUES ($1, 'Speedrun')", [rows[0].id]), code('23514'));
});

test('an achievement source must match its game kind', async () => {
  const steamGame = await makeGame(60);
  const { rows } = await q("INSERT INTO games (kind, parent_game_id, name) VALUES ('mod', $1, 'M') RETURNING id", [steamGame]);
  const modGame = rows[0].id;
  const sql = "INSERT INTO achievements (game_id, source, api_name, name) VALUES ($1, $2, 'MATCH', 'A')";
  await assert.rejects(q(sql, [steamGame, 'mod']), code('23503'));
  await assert.rejects(q(sql, [modGame, 'steam']), code('23503'));
  await q(sql, [steamGame, 'steam']);
  await q(sql, [modGame, 'mod']);
});

test('user_achievements.unlocked_at may be NULL (unlocked, time unknown)', async () => {
  const userId = await makeUser('76561198000000007');
  const gameId = await makeGame(70);
  const a1 = await makeAchievement(gameId, 'N1');
  const a2 = await makeAchievement(gameId, 'N2');
  await q('INSERT INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES ($1, $2, NULL)', [userId, a1]);
  await q('INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)', [userId, a2]);
  const { rows } = await q('SELECT achievement_id, unlocked_at FROM user_achievements WHERE user_id = $1', [userId]);
  const byId = Object.fromEntries(rows.map((r) => [r.achievement_id, r.unlocked_at]));
  assert.equal(byId[a1], null);
  assert.ok(byId[a2] instanceof Date);
});

test('global_pct keeps three decimals', async () => {
  const gameId = await makeGame(80);
  const { rows } = await q(
    "INSERT INTO achievements (game_id, source, api_name, name, global_pct) VALUES ($1, 'steam', 'P1', 'A', 0.004) RETURNING global_pct",
    [gameId],
  );
  assert.equal(rows[0].global_pct, '0.004');
  await assert.rejects(
    q("INSERT INTO achievements (game_id, source, api_name, name, global_pct) VALUES ($1, 'steam', 'P2', 'A', 100.001)", [gameId]),
    code('23514'),
  );
});

test('users.library_synced_at exists and defaults to NULL', async () => {
  const userId = await makeUser('76561198000000008');
  const { rows } = await q('SELECT library_synced_at FROM users WHERE id = $1', [userId]);
  assert.equal(rows[0].library_synced_at, null);
});

test('challenges.is_group defaults to false', async () => {
  const userId = await makeUser('76561198000000009');
  const { rows } = await q("INSERT INTO challenges (creator_id, name) VALUES ($1, 'C') RETURNING is_group", [userId]);
  assert.equal(rows[0].is_group, false);
});

test('challenge_invites: only one un-revoked link per challenge; deleting the challenge deletes its links', async () => {
  const userId = await makeUser('76561198000000010');
  const { rows } = await q("INSERT INTO challenges (creator_id, name) VALUES ($1, 'C') RETURNING id", [userId]);
  const id = rows[0].id;
  const add = (hash) => q('INSERT INTO challenge_invites (challenge_id, token_hash) VALUES ($1, $2)', [id, hash]);
  await add('hash-1');
  await assert.rejects(add('hash-2'), (err) => err.code === '23505' && err.constraint === 'challenge_invites_one_active');
  // a revoked link does not count, so a new one is allowed
  await q("UPDATE challenge_invites SET revoked_at = now() WHERE token_hash = 'hash-1'");
  await add('hash-2');
  await q('DELETE FROM challenges WHERE id = $1', [id]);
  assert.equal((await q('SELECT count(*)::int AS n FROM challenge_invites')).rows[0].n, 0);
});
