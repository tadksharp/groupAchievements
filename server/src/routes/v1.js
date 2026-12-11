// The public mod API: POST /api/v1/unlock and GET /api/v1/status.
// Callers are identified only by two headers (mod API key + player link token), never by the session cookie.
import { Router } from 'express';
import { query, inTransaction } from '../db.js';
import { hashSecret } from '../secrets.js';
import { countRequest } from '../rateLimit.js';
import { stampCompletions } from '../completions.js';

export const RATE_LIMIT = { limit: 60, windowSeconds: 60 };

const KEY_FORMAT = /^modkey_[A-Za-z0-9_-]{32}$/;
const TOKEN_FORMAT = /^link_[A-Za-z0-9_-]{32}$/;

const router = Router();

// The credentials are secrets: they are format-checked before hashing and never logged or echoed.
// Returns { keyId, modId, userId }, or null after sending the error response.
async function authenticate(req, res) {
  // Order matters: key, then rate limit (so guessing tokens is limited too), then token.
  const header = req.get('authorization');
  const key = header?.startsWith('Bearer ') ? header.slice(7) : '';
  if (!KEY_FORMAT.test(key)) {
    res.status(401).json({ error: 'Missing or invalid API key' });
    return null;
  }
  // One statement both authenticates (unrevoked key) and records the use.
  const keyRow = (await query(
    'UPDATE api_keys SET last_used_at = now() WHERE key_hash = $1 AND revoked_at IS NULL RETURNING id, mod_id',
    [hashSecret(key)],
  )).rows[0];
  if (!keyRow) {
    res.status(401).json({ error: 'Missing or invalid API key' });
    return null;
  }

  const { allowed, retryAfterSeconds } = await countRequest(
    { query }, keyRow.id, req.app.get('v1RateLimit') ?? RATE_LIMIT);
  if (!allowed) {
    res.set('Retry-After', String(retryAfterSeconds));
    res.status(429).json({ error: `Too many requests. Try again in ${retryAfterSeconds} seconds.` });
    return null;
  }

  const token = req.get('x-link-token') ?? '';
  // Bound to the key's mod: a token issued for another mod must not work here.
  const tokenRow = TOKEN_FORMAT.test(token) && (await query(
    'SELECT user_id FROM link_tokens WHERE token_hash = $1 AND mod_id = $2 AND revoked_at IS NULL',
    [hashSecret(token), keyRow.mod_id],
  )).rows[0];
  if (!tokenRow) {
    res.status(401).json({ error: 'Missing or invalid link token' });
    return null;
  }
  return { keyId: keyRow.id, modId: keyRow.mod_id, userId: tokenRow.user_id };
}

router.post('/v1/unlock', async (req, res) => {
  const caller = await authenticate(req, res);
  if (!caller) return;

  const name = req.body?.achievement;
  if (typeof name !== 'string' || name.length < 1 || name.length > 64) {
    return res.status(400).json({ error: 'Send { "achievement": "<API name>" }' });
  }

  const result = await inTransaction(async (client) => {
    // Only achievements of this mod's own game with source 'mod': other mods' and Steam achievements stay unreachable.
    const ach = (await client.query(
      `SELECT a.id, a.api_name, a.name
         FROM achievements a
         JOIN mods m ON m.game_id = a.game_id
        WHERE m.id = $1 AND a.source = 'mod' AND a.api_name = $2`,
      [caller.modId, name],
    )).rows[0];
    if (!ach) return null;

    // A repeat (or simultaneous) call inserts nothing: the primary key makes the second insert a no-op.
    const inserted = await client.query(
      `INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING RETURNING unlocked_at`,
      [caller.userId, ach.id],
    );
    let unlockedAt;
    if (inserted.rowCount === 1) {
      unlockedAt = inserted.rows[0].unlocked_at;
      // New unlock: a challenge may now be complete. Same transaction, so both happen or neither.
      await stampCompletions(client, { userId: caller.userId });
    } else {
      // Already unlocked: report the original time.
      unlockedAt = (await client.query(
        'SELECT unlocked_at FROM user_achievements WHERE user_id = $1 AND achievement_id = $2',
        [caller.userId, ach.id],
      )).rows[0].unlocked_at;
    }
    return { achievement: { apiName: ach.api_name, name: ach.name }, newlyUnlocked: inserted.rowCount === 1, unlockedAt };
  });

  if (!result) return res.status(404).json({ error: 'This mod has no achievement with that API name' });
  res.set('Cache-Control', 'no-store').json(result);
});

router.get('/v1/status', async (req, res) => {
  const caller = await authenticate(req, res);
  if (!caller) return;

  // The mod's name is its game's name; the player's name comes from users.
  const info = (await query(
    `SELECT g.name AS mod_name, u.display_name
       FROM mods m
       JOIN games g ON g.id = m.game_id
       JOIN users u ON u.id = $2
      WHERE m.id = $1`,
    [caller.modId, caller.userId],
  )).rows[0];

  // LEFT JOIN keeps locked achievements; the join is on this player only, so other players' unlocks never show.
  // Descriptions are deliberately not selected: a key can be extracted from a mod, and they may spoil hidden achievements.
  const { rows } = await query(
    `SELECT a.api_name, a.name, (ua.user_id IS NOT NULL) AS unlocked, ua.unlocked_at
       FROM achievements a
       JOIN mods m ON m.game_id = a.game_id
       LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = $2
      WHERE m.id = $1 AND a.source = 'mod'
      ORDER BY a.id`,
    [caller.modId, caller.userId],
  );

  res.set('Cache-Control', 'no-store').json({
    mod: { id: caller.modId, name: info.mod_name },
    player: { displayName: info.display_name },
    achievements: rows.map((r) => ({ apiName: r.api_name, name: r.name, unlocked: r.unlocked, unlockedAt: r.unlocked_at })),
  });
});

export default router;
