// Tests for the database-backed fixed-window rate limit (src/rateLimit.js).
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { countRequest } from '../src/rateLimit.js';
import { resetDatabase } from './helpers.js';

before(resetDatabase);
beforeEach(() => pool.query('TRUNCATE users, games RESTART IDENTITY CASCADE'));
after(() => pool.end());

// Two keys on one mod; returns their ids.
async function makeKeys() {
  const user = await pool.query(`INSERT INTO users (steam_id, display_name) VALUES ('76561198000000001', 'Ada') RETURNING id`);
  const parent = await pool.query(`INSERT INTO games (kind, steam_appid, name) VALUES ('steam', 570, 'Dota') RETURNING id`);
  const game = await pool.query(
    `INSERT INTO games (kind, parent_game_id, name) VALUES ('mod', $1, 'Mod') RETURNING id`, [parent.rows[0].id]);
  const mod = await pool.query('INSERT INTO mods (author_id, game_id) VALUES ($1, $2) RETURNING id', [user.rows[0].id, game.rows[0].id]);
  const ids = [];
  for (const hash of ['h1', 'h2']) {
    const key = await pool.query(
      `INSERT INTO api_keys (mod_id, key_hash, key_prefix) VALUES ($1, $2, 'modkey_x') RETURNING id`, [mod.rows[0].id, hash]);
    ids.push(key.rows[0].id);
  }
  return ids;
}

const opts = { limit: 3, windowSeconds: 60 };

test('allows `limit` requests, then refuses with a retry time inside the window', async () => {
  const [keyId] = await makeKeys();
  for (let i = 0; i < 3; i++) assert.equal((await countRequest(pool, keyId, opts)).allowed, true, `request ${i + 1}`);
  const refused = await countRequest(pool, keyId, opts);
  assert.equal(refused.allowed, false);
  assert.ok(refused.retryAfterSeconds >= 1 && refused.retryAfterSeconds <= 60, String(refused.retryAfterSeconds));
});

test('a window older than windowSeconds starts again at 1', async () => {
  const [keyId] = await makeKeys();
  for (let i = 0; i < 4; i++) await countRequest(pool, keyId, opts);
  await pool.query(`UPDATE api_rate_limits SET window_start = now() - interval '61 seconds' WHERE key_id = $1`, [keyId]);
  assert.equal((await countRequest(pool, keyId, opts)).allowed, true);
  const { rows } = await pool.query('SELECT request_count FROM api_rate_limits WHERE key_id = $1', [keyId]);
  assert.equal(rows[0].request_count, 1);
});

test('keys are counted independently', async () => {
  const [a, b] = await makeKeys();
  for (let i = 0; i < 4; i++) await countRequest(pool, a, opts);
  assert.equal((await countRequest(pool, a, opts)).allowed, false);
  assert.equal((await countRequest(pool, b, opts)).allowed, true);
});

test('ten simultaneous calls with limit 5 allow exactly five', async () => {
  const [keyId] = await makeKeys();
  const results = await Promise.all(Array.from({ length: 10 }, () => countRequest(pool, keyId, { limit: 5, windowSeconds: 60 })));
  assert.equal(results.filter((r) => r.allowed).length, 5);
});

test('deleting the key removes its counter row', async () => {
  const [keyId] = await makeKeys();
  await countRequest(pool, keyId, opts);
  await pool.query('DELETE FROM api_keys WHERE id = $1', [keyId]);
  assert.equal((await pool.query('SELECT 1 FROM api_rate_limits')).rowCount, 0);
});
