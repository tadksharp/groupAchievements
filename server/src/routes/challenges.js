// /api/challenges: create, list mine, read, update and delete a challenge. PUT items replaces the ordered achievement list.
// POST/DELETE :id/join add and remove the signed-in user's participation.
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { query, inTransaction } from '../db.js';
import {
  MINE_SQL, CHALLENGE_SQL, INSERT_SQL, UPDATE_SQL, DELETE_SQL, INSERT_TAGS_SQL, LOCK_SQL, ALLOWED_SQL, INSERT_ITEMS_SQL, toChallenge,
} from '../challengeQueries.js';
import { stampCompletions, clearStaleCompletions } from '../completions.js';
import { parseId } from '../ids.js';
import { parseChallengeFields, parseItems } from '../challengeInput.js';

const router = Router();

// The one visibility rule, used by every route in this file that reads or changes a challenge (leaving a challenge only touches the caller's own row).
// Returns { row } (the challenge, with creator_id) when the viewer may proceed, else { status, error }.
//   - missing, or private and neither the viewer's nor joined by them -> 404 (a private challenge must look like it does not exist)
//   - public but not the viewer's, and forWrite -> 403
export async function findChallengeFor(id, viewerId, { forWrite }) {
  const { rows } = await query(CHALLENGE_SQL, [id, viewerId]);
  const row = rows[0];
  const isOwner = row?.creator_id === viewerId;
  // someone who joined before it was made private keeps read access
  const hasJoined = row?.joined_at != null;
  if (!row || (!row.is_public && !isOwner && !hasJoined)) return { status: 404, error: 'Challenge not found' };
  if (forWrite && !isOwner) return { status: 403, error: 'You can only change your own challenges' };
  return { row };
}

// Thrown inside the transaction so it rolls back; the route turns it into a JSON error.
class SaveRefused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Re-reads a challenge after a write so the response has exactly the same shape as GET.
async function sendChallenge(res, status, id, viewerId) {
  const { rows } = await query(CHALLENGE_SQL, [id, viewerId]);
  // The challenge may have been deleted by another request since the write.
  if (rows.length === 0) return res.status(404).json({ error: 'Challenge not found' });
  res.status(status).json({ challenge: await toChallenge(rows[0], viewerId) });
}

// Adds the creator as a participant (a second call changes nothing) and stamps them complete if they already own every item.
async function joinCreator(client, userId, challengeId) {
  await client.query(
    'INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [challengeId, userId]);
  await stampCompletions(client, { userId, challengeId });
}

router.post('/challenges', requireUser, async (req, res) => {
  const { fields, error } = parseChallengeFields(req.body, { partial: false });
  if (error) return res.status(400).json({ error });

  // The challenge row and its tags are saved together or not at all.
  const id = await inTransaction(async (client) => {
    const { rows } = await client.query(INSERT_SQL, [
      req.user.id, fields.name, fields.quote, fields.difficulty, fields.isPublic, fields.isGroup,
    ]);
    await client.query(INSERT_TAGS_SQL, [rows[0].id, fields.tags]);
    // A group always starts with its creator in it.
    if (fields.isGroup) await joinCreator(client, req.user.id, rows[0].id);
    return rows[0].id;
  });
  await sendChallenge(res, 201, id, req.user.id);
});

// Must be registered before '/challenges/:id', or "mine" would be read as an id.
router.get('/challenges/mine', requireUser, async (req, res) => {
  const { rows } = await query(MINE_SQL, [req.user.id]);
  res.json({
    challenges: rows.map((r) => ({
      id: r.id,
      name: r.name,
      quote: r.quote,
      difficulty: r.difficulty,
      isPublic: r.is_public,
      isGroup: r.is_group,
      tags: r.tags,
      itemCount: r.item_count,
      updatedAt: r.updated_at,
    })),
  });
});

router.get('/challenges/:id', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid challenge id' });
  const found = await findChallengeFor(id, req.user.id, { forWrite: false });
  if (found.error) return res.status(found.status).json({ error: found.error });
  res.json({ challenge: await toChallenge(found.row, req.user.id) });
});

router.patch('/challenges/:id', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid challenge id' });
  // Ownership first, so a stranger learns nothing about a challenge from body errors.
  const found = await findChallengeFor(id, req.user.id, { forWrite: true });
  if (found.error) return res.status(found.status).json({ error: found.error });
  const { fields, error } = parseChallengeFields(req.body, { partial: true });
  if (error) return res.status(400).json({ error });

  try {
    await inTransaction(async (client) => {
      // Lock the row and read the stored flag first, so we can tell an off-to-on change from a repeat save.
      const current = await client.query(
        'SELECT is_group FROM challenges WHERE id = $1 AND creator_id = $2 FOR UPDATE', [id, req.user.id]);
      if (current.rowCount === 0) throw new SaveRefused(404, 'Challenge not found');
      const wasGroup = current.rows[0].is_group;
      const updated = await client.query(UPDATE_SQL, [
        id, fields.name ?? null, fields.quote ?? null, fields.difficulty ?? null, fields.isPublic ?? null, req.user.id,
        fields.isGroup ?? null,
      ]);
      // Gone (or no longer mine) since the check above: stop and roll back before the tag insert hits a foreign key.
      if (updated.rowCount === 0) throw new SaveRefused(404, 'Challenge not found');
      if (fields.tags !== undefined) {
        await client.query('DELETE FROM challenge_tags WHERE challenge_id = $1', [id]);
        await client.query(INSERT_TAGS_SQL, [id, fields.tags]);
      }
      // Off to on: the creator joins. On to off: the invite link stops working (members stay joined).
      if (fields.isGroup === true && !wasGroup) await joinCreator(client, req.user.id, id);
      if (fields.isGroup === false && wasGroup) {
        await client.query('UPDATE challenge_invites SET revoked_at = now() WHERE challenge_id = $1 AND revoked_at IS NULL', [id]);
      }
    });
  } catch (err) {
    if (err instanceof SaveRefused) return res.status(err.status).json({ error: err.message });
    throw err;
  }
  await sendChallenge(res, 200, id, req.user.id);
});

router.put('/challenges/:id/items', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid challenge id' });
  // Ownership first (as in PATCH), so a stranger learns nothing about a challenge from body errors.
  const found = await findChallengeFor(id, req.user.id, { forWrite: true });
  if (found.error) return res.status(found.status).json({ error: found.error });
  const { items, error } = parseItems(req.body);
  if (error) return res.status(400).json({ error });

  const achievementIds = items.map((i) => i.achievementId);
  const notes = items.map((i) => i.note);
  try {
    // The whole list is replaced in one transaction: it is saved completely or not at all.
    await inTransaction(async (client) => {
      const locked = await client.query(LOCK_SQL, [id, req.user.id]);
      // The challenge may have been deleted by another request since the ownership check.
      if (locked.rowCount === 0) throw new SaveRefused(404, 'Challenge not found');
      const allowed = await client.query(ALLOWED_SQL, [req.user.id, achievementIds]);
      if (allowed.rowCount !== achievementIds.length) {
        throw new SaveRefused(400, 'Every achievement must come from a game in your library');
      }
      await client.query('DELETE FROM challenge_items WHERE challenge_id = $1', [id]);
      await client.query(INSERT_ITEMS_SQL, [id, achievementIds, notes]);
      await client.query('UPDATE challenges SET updated_at = now() WHERE id = $1', [id]);
      // Completion follows the current list: clear only those no longer complete (a note-only save keeps every time), then stamp the newly complete.
      await clearStaleCompletions(client, id);
      await stampCompletions(client, { challengeId: id });
    });
  } catch (err) {
    if (err instanceof SaveRefused) return res.status(err.status).json({ error: err.message });
    // 23503 = foreign key violation: a mod achievement was deleted after the allowed check.
    if (err.code === '23503') return res.status(400).json({ error: 'Every achievement must come from a game in your library' });
    throw err;
  }
  await sendChallenge(res, 200, id, req.user.id);
});

router.post('/challenges/:id/join', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid challenge id' });
  const found = await findChallengeFor(id, req.user.id, { forWrite: false });
  if (found.error) return res.status(found.status).json({ error: found.error });
  try {
    await inTransaction(async (client) => {
      // ON CONFLICT DO NOTHING: joining twice keeps the first row (and its joined_at).
      await client.query(
        'INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, req.user.id]);
      // They may already own every achievement, so completion is checked at once.
      await stampCompletions(client, { userId: req.user.id, challengeId: id });
    });
  } catch (err) {
    // 23503 = foreign key violation: the challenge was deleted after the visibility check.
    if (err.code === '23503') return res.status(404).json({ error: 'Challenge not found' });
    throw err;
  }
  await sendChallenge(res, 200, id, req.user.id);
});

// Only the signed-in user's own row can match, so no visibility check is needed.
router.delete('/challenges/:id/join', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid challenge id' });
  await query('DELETE FROM challenge_participants WHERE challenge_id = $1 AND user_id = $2', [id, req.user.id]);
  res.json({ ok: true });
});

router.delete('/challenges/:id', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid challenge id' });
  const found = await findChallengeFor(id, req.user.id, { forWrite: true });
  if (found.error) return res.status(found.status).json({ error: found.error });
  // ON DELETE CASCADE removes the items, tags and participants with it.
  const deleted = await query(DELETE_SQL, [id, req.user.id]);
  if (deleted.rowCount === 0) return res.status(404).json({ error: 'Challenge not found' });
  res.json({ ok: true });
});

export default router;
