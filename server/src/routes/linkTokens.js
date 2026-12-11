// /api/link-tokens: a player creates, lists and revokes link tokens (they let a mod name this player). Own tokens only.
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { inTransaction, query } from '../db.js';
import { parseId, POSTGRES_INTEGER_MAX } from '../ids.js';
import { LOCK_MOD_SQL } from '../modQueries.js';
import { newSecret } from '../secrets.js';

const router = Router();

// A token joined to its mod's name (which lives on the mod's games row). Never selects token_hash.
const toLinkToken = (r) => ({ id: r.id, modId: r.mod_id, modName: r.mod_name, createdAt: r.created_at });

const REVOKE_ACTIVE_SQL = 'UPDATE link_tokens SET revoked_at = now() WHERE user_id = $1 AND mod_id = $2 AND revoked_at IS NULL';
// The mod name comes from a CTE around the INSERT so one statement returns the whole response row.
const INSERT_SQL = `
WITH new_token AS (
  INSERT INTO link_tokens (user_id, mod_id, token_hash) VALUES ($1, $2, $3)
  RETURNING id, mod_id, created_at
)
SELECT t.id, t.mod_id, t.created_at, g.name AS mod_name
  FROM new_token t JOIN mods m ON m.id = t.mod_id JOIN games g ON g.id = m.game_id`;
const LIST_SQL = `
SELECT t.id, t.mod_id, t.created_at, g.name AS mod_name
  FROM link_tokens t JOIN mods m ON m.id = t.mod_id JOIN games g ON g.id = m.game_id
 WHERE t.user_id = $1 AND t.revoked_at IS NULL
 ORDER BY t.created_at DESC, t.id DESC`;
// COALESCE keeps the first revocation time; user_id makes someone else's token match nothing.
const REVOKE_SQL = `
UPDATE link_tokens SET revoked_at = COALESCE(revoked_at, now())
 WHERE id = $1 AND user_id = $2
RETURNING id`;

router.post('/link-tokens', requireUser, async (req, res) => {
  const modId = req.body?.modId;
  if (!Number.isInteger(modId) || modId < 1 || modId > POSTGRES_INTEGER_MAX) return res.status(400).json({ error: 'Invalid mod id' });
  const secret = newSecret('link');
  // Revoke-then-insert in one transaction: a player never ends up with two active tokens, or with none.
  const row = await inTransaction(async (client) => {
    // The lock makes a second request for this mod wait until the first commits, so it sees and revokes the first one's token.
    const locked = await client.query(LOCK_MOD_SQL, [modId]);
    if (locked.rowCount === 0) return null;
    await client.query(REVOKE_ACTIVE_SQL, [req.user.id, modId]);
    return (await client.query(INSERT_SQL, [req.user.id, modId, secret.hash])).rows[0];
  });
  if (!row) return res.status(404).json({ error: 'Mod not found' });
  // The plaintext exists only in this response; no-store keeps browsers and proxies from caching it.
  res.set('Cache-Control', 'no-store');
  res.status(201).json({ linkToken: toLinkToken(row), plaintext: secret.plaintext });
});

router.get('/link-tokens', requireUser, async (req, res) => {
  const { rows } = await query(LIST_SQL, [req.user.id]);
  res.json({ linkTokens: rows.map(toLinkToken) });
});

router.delete('/link-tokens/:id', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid link token id' });
  const { rowCount } = await query(REVOKE_SQL, [id, req.user.id]);
  if (rowCount === 0) return res.status(404).json({ error: 'Link token not found' });
  res.json({ ok: true });
});

export default router;
