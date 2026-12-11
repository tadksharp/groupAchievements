// /api/mods/:id/keys: create and revoke a mod's API keys. Author only; the plaintext key is returned once, on create.
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { inTransaction, query } from '../db.js';
import { COUNT_ACTIVE_KEYS_SQL, LOCK_OWN_MOD_SQL, INSERT_KEY_SQL, REVOKE_KEY_SQL, toKey } from '../modQueries.js';
import { ownedMod } from './mods.js';
import { parseId } from '../ids.js';
import { parseKeyLabel } from '../modInput.js';
import { newSecret } from '../secrets.js';

const router = Router();

router.post('/mods/:id/keys', requireUser, async (req, res) => {
  const mod = await ownedMod(req, res);
  if (!mod) return;
  // A request with no body leaves req.body undefined: treat it as an empty object (no label).
  const { label, error } = parseKeyLabel(req.body ?? {});
  if (error) return res.status(400).json({ error });
  const secret = newSecret('modkey');
  const key = await inTransaction(async (client) => {
    // The lock makes simultaneous requests for this mod run one after the other, so the limit of 5 is exact.
    const locked = await client.query(LOCK_OWN_MOD_SQL, [mod.id, req.user.id]);
    if (locked.rowCount === 0) return undefined;
    const { rows: [{ n }] } = await client.query(COUNT_ACTIVE_KEYS_SQL, [mod.id]);
    if (n >= 5) return null;
    const inserted = await client.query(INSERT_KEY_SQL, [mod.id, secret.hash, secret.prefix, label]);
    return inserted.rows[0];
  });
  if (key === undefined) return res.status(404).json({ error: 'Mod not found' });
  if (!key) return res.status(409).json({ error: 'A mod can have at most 5 active keys. Revoke one first.' });
  // The plaintext exists only in this response; no-store keeps browsers and proxies from caching it.
  res.set('Cache-Control', 'no-store');
  res.status(201).json({ key: toKey(key), plaintext: secret.plaintext });
});

router.delete('/mods/:id/keys/:keyId', requireUser, async (req, res) => {
  const keyId = parseId(req.params.keyId);
  if (keyId === null) return res.status(400).json({ error: 'Invalid key id' });
  const mod = await ownedMod(req, res);
  if (!mod) return;
  const { rows } = await query(REVOKE_KEY_SQL, [keyId, mod.id, req.user.id]);
  if (rows.length === 0) return res.status(404).json({ error: 'Key not found' });
  res.json({ key: toKey(rows[0]) });
});

export default router;
