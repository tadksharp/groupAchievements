// /api/mods: create, list, read, update and delete a mod; /api/mods/:id/achievements manages its custom achievements.
// Anyone signed in may read a mod; only its author may change it.
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { query, inTransaction } from '../db.js';
import {
  MOD_SQL, LIST_SQL, PARENT_SQL, COUNT_MODS_SQL, INSERT_GAME_SQL, INSERT_MOD_SQL, UPDATE_MOD_SQL, UPDATE_MOD_NAME_SQL,
  MOD_USE_SQL, DELETE_MOD_SQL, COUNT_ACHIEVEMENTS_SQL, LOCK_OWN_MOD_SQL, INSERT_ACHIEVEMENT_SQL, UPDATE_ACHIEVEMENT_SQL, ACHIEVEMENT_USE_SQL,
  DELETE_ACHIEVEMENT_SQL, loadAchievements, toMod,
} from '../modQueries.js';
import { parseId } from '../ids.js';
import { parseModFields, parseAchievementFields } from '../modInput.js';

const router = Router();

// Returns { row } (the mod, with author_id and game_id) when the viewer may proceed, else { status, error }.
export async function findModFor(id, userId, { forWrite }) {
  const { rows } = await query(MOD_SQL, [id, userId]);
  if (rows.length === 0) return { status: 404, error: 'Mod not found' };
  if (forWrite && rows[0].author_id !== userId) return { status: 403, error: 'You can only change your own mods' };
  return { row: rows[0] };
}

// Thrown inside the transaction so it rolls back; the route turns it into a JSON error.
class SaveRefused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Re-reads a mod after a write so the response has exactly the same shape as GET.
async function sendMod(res, status, id, viewerId) {
  const found = await findModFor(id, viewerId, { forWrite: false });
  // The mod may have been deleted by another request since the write.
  if (found.error) return res.status(found.status).json({ error: found.error });
  res.status(status).json({ mod: await toMod(found.row, viewerId) });
}

// Postgres 18 and later report an ON DELETE RESTRICT violation as 23001, older versions as 23503.
// Here only challenge_items can raise it; everything else cascades. Catch both.
const isStillReferenced = (err) => err.code === '23503' || err.code === '23001';

// The mod owner's check shared by the routes with ids: parses ids, then ownership, so a stranger learns nothing from body errors.
export async function ownedMod(req, res) {
  const id = parseId(req.params.id);
  if (id === null) return void res.status(400).json({ error: 'Invalid mod id' });
  const found = await findModFor(id, req.user.id, { forWrite: true });
  if (found.error) return void res.status(found.status).json({ error: found.error });
  return found.row;
}

router.post('/mods', requireUser, async (req, res) => {
  const { fields, error } = parseModFields(req.body, { partial: false });
  if (error) return res.status(400).json({ error });
  let id;
  try {
    // The games row and the mods row are saved together or not at all.
    id = await inTransaction(async (client) => {
      const parent = await client.query(PARENT_SQL, [req.user.id, fields.parentAppId]);
      if (parent.rowCount === 0) throw new SaveRefused(400, 'Pick a game from your library');
      // No lock here: simultaneous requests can exceed the limit; harmless.
      const { rows: [{ n }] } = await client.query(COUNT_MODS_SQL, [req.user.id]);
      if (n >= 10) throw new SaveRefused(409, 'You can have at most 10 mods');
      const game = await client.query(INSERT_GAME_SQL, [parent.rows[0].id, fields.name]);
      const mod = await client.query(INSERT_MOD_SQL, [req.user.id, game.rows[0].id, fields.description]);
      return mod.rows[0].id;
    });
  } catch (err) {
    if (err instanceof SaveRefused) return res.status(err.status).json({ error: err.message });
    throw err;
  }
  await sendMod(res, 201, id, req.user.id);
});

router.get('/mods', requireUser, async (req, res) => {
  const { rows } = await query(LIST_SQL, [req.user.id]);
  res.json({
    mods: rows.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      authorName: r.author_name,
      isOwner: r.is_owner,
      linked: r.linked,
      parentGame: { appId: r.parent_appid, name: r.parent_name },
      achievementCount: r.achievement_count,
      createdAt: r.created_at,
    })),
  });
});

router.get('/mods/:id', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid mod id' });
  const found = await findModFor(id, req.user.id, { forWrite: false });
  if (found.error) return res.status(found.status).json({ error: found.error });
  res.json({ mod: await toMod(found.row, req.user.id) });
});

router.patch('/mods/:id', requireUser, async (req, res) => {
  const mod = await ownedMod(req, res);
  if (!mod) return;
  const { fields, error } = parseModFields(req.body, { partial: true });
  if (error) return res.status(400).json({ error });
  try {
    // Name (games row) and description (mods row) change together or not at all.
    await inTransaction(async (client) => {
      const args = [mod.id, fields.description ?? null, req.user.id];
      const updated = await client.query(UPDATE_MOD_SQL, args);
      // Gone (or no longer mine) since the check above.
      if (updated.rowCount === 0) throw new SaveRefused(404, 'Mod not found');
      await client.query(UPDATE_MOD_NAME_SQL, [mod.id, fields.name ?? null, req.user.id]);
    });
  } catch (err) {
    if (err instanceof SaveRefused) return res.status(err.status).json({ error: err.message });
    throw err;
  }
  await sendMod(res, 200, mod.id, req.user.id);
});

router.delete('/mods/:id', requireUser, async (req, res) => {
  const mod = await ownedMod(req, res);
  if (!mod) return;
  try {
    await inTransaction(async (client) => {
      // Achievement creation locks the mod row and then touches its games row; taking the same lock first here
      // gives both the same order, so they cannot deadlock.
      const locked = await client.query(LOCK_OWN_MOD_SQL, [mod.id, req.user.id]);
      if (locked.rowCount === 0) throw new SaveRefused(404, 'Mod not found');
      // challenge_items.achievement_id is ON DELETE RESTRICT: count first for a clear message.
      const { rows: [{ n }] } = await client.query(MOD_USE_SQL, [mod.id]);
      if (n > 0) {
        throw new SaveRefused(409, `This mod's achievements are used in ${n} challenge(s), which may belong to other players, so it cannot be deleted. Revoke its keys to retire it.`);
      }
      const deleted = await client.query(DELETE_MOD_SQL, [mod.id, req.user.id]);
      if (deleted.rowCount === 0) throw new SaveRefused(404, 'Mod not found');
    });
  } catch (err) {
    if (err instanceof SaveRefused) return res.status(err.status).json({ error: err.message });
    // A challenge started using an achievement between the count and the delete.
    if (isStillReferenced(err)) return res.status(409).json({ error: "This mod's achievements are used in a challenge, which may belong to another player, so it cannot be deleted. Revoke its keys to retire it." });
    throw err;
  }
  res.json({ ok: true });
});

router.post('/mods/:id/achievements', requireUser, async (req, res) => {
  const mod = await ownedMod(req, res);
  if (!mod) return;
  const { fields, error } = parseAchievementFields(req.body, { partial: false });
  if (error) return res.status(400).json({ error });
  let achievementId;
  try {
    achievementId = await inTransaction(async (client) => {
      // The lock makes simultaneous requests for this mod run one after the other, so the limit of 100 is exact.
      const locked = await client.query(LOCK_OWN_MOD_SQL, [mod.id, req.user.id]);
      if (locked.rowCount === 0) throw new SaveRefused(404, 'Mod not found');
      const { rows: [{ n }] } = await client.query(COUNT_ACHIEVEMENTS_SQL, [mod.game_id]);
      if (n >= 100) throw new SaveRefused(409, 'A mod can have at most 100 achievements');
      const inserted = await client.query(INSERT_ACHIEVEMENT_SQL, [
        mod.id, fields.apiName, fields.name, fields.description, fields.hidden, req.user.id,
      ]);
      return inserted.rows[0].id;
    });
  } catch (err) {
    if (err instanceof SaveRefused) return res.status(err.status).json({ error: err.message });
    // 23505 = unique violation on (game_id, api_name)
    if (err.code === '23505') return res.status(409).json({ error: 'This mod already has an achievement with that API name' });
    throw err;
  }
  const [achievement] = await loadAchievements(mod.game_id, req.user.id, true, achievementId);
  res.status(201).json({ achievement });
});

// Parses both ids and checks ownership; the achievement must belong to this very mod.
async function ownedAchievement(req, res) {
  const mod = await ownedMod(req, res);
  if (!mod) return null;
  const achievementId = parseId(req.params.achievementId);
  if (achievementId === null) return void res.status(400).json({ error: 'Invalid achievement id' });
  const [achievement] = await loadAchievements(mod.game_id, req.user.id, true, achievementId);
  if (!achievement) return void res.status(404).json({ error: 'Achievement not found' });
  return { mod, achievementId };
}

router.patch('/mods/:id/achievements/:achievementId', requireUser, async (req, res) => {
  const owned = await ownedAchievement(req, res);
  if (!owned) return;
  const { fields, error } = parseAchievementFields(req.body, { partial: true });
  if (error) return res.status(400).json({ error });
  const updated = await query(UPDATE_ACHIEVEMENT_SQL, [
    owned.achievementId, owned.mod.id, fields.name ?? null, fields.description ?? null, fields.hidden ?? null, req.user.id,
  ]);
  if (updated.rowCount === 0) return res.status(404).json({ error: 'Achievement not found' });
  const [achievement] = await loadAchievements(owned.mod.game_id, req.user.id, true, owned.achievementId);
  res.json({ achievement });
});

router.delete('/mods/:id/achievements/:achievementId', requireUser, async (req, res) => {
  const owned = await ownedAchievement(req, res);
  if (!owned) return;
  const { rows: [{ n }] } = await query(ACHIEVEMENT_USE_SQL, [owned.achievementId]);
  if (n > 0) return res.status(409).json({ error: `This achievement is used in ${n} challenge(s), which may belong to other players, so it cannot be deleted.` });
  try {
    // user_achievements rows go with it (ON DELETE CASCADE).
    const deleted = await query(DELETE_ACHIEVEMENT_SQL, [owned.achievementId, owned.mod.id, req.user.id]);
    if (deleted.rowCount === 0) return res.status(404).json({ error: 'Achievement not found' });
  } catch (err) {
    if (isStillReferenced(err)) return res.status(409).json({ error: 'This achievement is used in a challenge, which may belong to another player, so it cannot be deleted.' });
    throw err;
  }
  res.json({ ok: true });
});

export default router;
