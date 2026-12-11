// The public mod API: POST /api/v1/unlock and GET /api/v1/status.
// Callers are identified only by two headers (mod API key + player link token), never by the session cookie.
import { Router } from 'express';
import { query, inTransaction } from '../db.js';
import { hashSecret } from '../secrets.js';
import { countRequest } from '../rateLimit.js';
import { stampCompletions } from '../completions.js';
import { API_NAME_PATTERN } from '../modInput.js';

export const RATE_LIMIT = { limit: 60, windowSeconds: 60 };

const KEY_FORMAT = /^modkey_[A-Za-z0-9_-]{32}$/;
const TOKEN_FORMAT = /^link_[A-Za-z0-9_-]{32}$/;

const router = Router();

// Every response, errors included, is private to the caller: nothing may be cached.
router.use('/v1', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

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

  let counted;
  try {
    counted = await countRequest({ query }, keyRow.id, req.app.get('v1RateLimit') ?? RATE_LIMIT);
  } catch (err) {
    // 23503: the key (or its mod) was deleted after the UPDATE above, so the counter row has no key to point at.
    if (err.code === '23503') {
      res.status(401).json({ error: 'Missing or invalid API key' });
      return null;
    }
    throw err;
  }
  const { allowed, retryAfterSeconds } = counted;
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
  // The same pattern API names are created with: a name it rejects can never exist (and a NUL would crash the query).
  if (typeof name !== 'string' || !API_NAME_PATTERN.test(name)) {
    return res.status(400).json({ error: 'Send { "achievement": "<API name>" }' });
  }

  const result = await inTransaction(async (client) => {
    // One unlock at a time per player, so the second one sees the first one's row when it checks completion.
    // NO KEY UPDATE (not UPDATE) so other tables' foreign-key checks on this user are not blocked.
    const player = await client.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [caller.userId]);
    if (player.rowCount === 0) return { status: 401, error: 'Missing or invalid link token' }; // player deleted meanwhile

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
    let inserted;
    try {
      inserted = await client.query(
        `INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)
         ON CONFLICT DO NOTHING RETURNING unlocked_at`,
        [caller.userId, ach.id],
      );
    } catch (err) {
      // 23503: the mod's owner deleted this achievement between the SELECT above and the insert.
      if (err.code === '23503') return null;
      throw err;
    }
    let unlockedAt;
    if (inserted.rowCount === 1) {
      unlockedAt = inserted.rows[0].unlocked_at;
      // New unlock: a challenge may now be complete. Same transaction, so both happen or neither.
      await stampCompletions(client, { userId: caller.userId });
    } else {
      // Already unlocked: report the original time.
      const existing = (await client.query(
        'SELECT unlocked_at FROM user_achievements WHERE user_id = $1 AND achievement_id = $2',
        [caller.userId, ach.id],
      )).rows[0];
      // No row: the achievement was deleted (its unlocks cascade) between the insert attempt and this read.
      if (!existing) return null;
      unlockedAt = existing.unlocked_at;
    }
    return { achievement: { apiName: ach.api_name, name: ach.name }, newlyUnlocked: inserted.rowCount === 1, unlockedAt };
  });

  if (!result) return res.status(404).json({ error: 'This mod has no achievement with that API name' });
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.json(result);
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
  // No row: the mod or the player was deleted after authenticating.
  if (!info) return res.status(401).json({ error: 'Missing or invalid link token' });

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

  res.json({
    mod: { id: caller.modId, name: info.mod_name },
    player: { displayName: info.display_name },
    achievements: rows.map((r) => ({ apiName: r.api_name, name: r.name, unlocked: r.unlocked, unlockedAt: r.unlocked_at })),
  });
});

// Any other method on these two paths: 405 with the one method that works (instead of falling through to a 404).
const methodNotAllowed = (allow) => (req, res) => {
  res.set('Allow', allow);
  res.status(405).json({ error: 'Method not allowed' });
};
router.all('/v1/unlock', methodNotAllowed('POST'));
router.all('/v1/status', methodNotAllowed('GET'));

export default router;
