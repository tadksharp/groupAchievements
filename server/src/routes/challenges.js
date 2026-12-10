// /api/challenges: create, list mine, read, update and delete a challenge. Items are replaced elsewhere (PUT items).
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { query, inTransaction } from '../db.js';
import { parseId } from '../ids.js';
import { parseChallengeFields } from '../challengeInput.js';

const router = Router();

const MINE_SQL = `
SELECT c.id, c.name, c.quote, c.difficulty, c.is_public, c.updated_at,
       -- subqueries instead of two JOINs: joining tags AND items would repeat every item once per tag
       (SELECT count(*)::int FROM challenge_items ci WHERE ci.challenge_id = c.id) AS item_count,
       ARRAY(SELECT t.tag FROM challenge_tags t WHERE t.challenge_id = c.id ORDER BY t.tag) AS tags
  FROM challenges c
 WHERE c.creator_id = $1
 ORDER BY c.updated_at DESC, c.id DESC`;

const CHALLENGE_SQL = `
SELECT c.id, c.creator_id, c.name, c.quote, c.difficulty, c.is_public, c.created_at, c.updated_at,
       u.display_name AS creator_name,
       ARRAY(SELECT t.tag FROM challenge_tags t WHERE t.challenge_id = c.id ORDER BY t.tag) AS tags
  FROM challenges c
  JOIN users u ON u.id = c.creator_id
 WHERE c.id = $1`;

const ITEMS_SQL = `
SELECT ci.achievement_id, ci.position, ci.note,
       a.name, a.description, a.icon_url, a.hidden, a.global_pct,
       (ua.user_id IS NOT NULL) AS unlocked,
       g.name AS game_name, g.steam_appid AS game_appid, g.icon_url AS game_icon_url
  FROM challenge_items ci
  JOIN achievements a ON a.id = ci.achievement_id
  JOIN games g ON g.id = a.game_id
  -- the viewer's id is in the ON clause so achievements they have not unlocked keep their row
  LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = $2
 WHERE ci.challenge_id = $1
 ORDER BY ci.position`;

// A new row gets every field (the defaults were filled in by parseChallengeFields).
const INSERT_SQL = `
INSERT INTO challenges (creator_id, name, quote, difficulty, is_public)
VALUES ($1, $2, $3, $4, $5) RETURNING id`;

// COALESCE($n, column): a field the client did not send is passed as null and keeps its stored value.
// (false and '' are not null, so they still overwrite.) updated_at always moves forward.
const UPDATE_SQL = `
UPDATE challenges
   SET name = COALESCE($2, name), quote = COALESCE($3, quote), difficulty = COALESCE($4, difficulty),
       is_public = COALESCE($5, is_public), updated_at = now()
 WHERE id = $1`;

// unnest turns the tag array into one row per tag.
const INSERT_TAGS_SQL = 'INSERT INTO challenge_tags (challenge_id, tag) SELECT $1, unnest($2::text[])';

// The one visibility rule, used by every route with a challenge id (and by the items route).
// Returns { row } (the challenge, with creator_id) when the viewer may proceed, else { status, error }.
//   - missing, or private and not the viewer's -> 404 (a private challenge must look like it does not exist)
//   - public but not the viewer's, and forWrite -> 403
export async function findChallengeFor(id, viewerId, { forWrite }) {
  const { rows } = await query(CHALLENGE_SQL, [id]);
  const row = rows[0];
  const isOwner = row?.creator_id === viewerId;
  if (!row || (!row.is_public && !isOwner)) return { status: 404, error: 'Challenge not found' };
  if (forWrite && !isOwner) return { status: 403, error: 'You can only change your own challenges' };
  return { row };
}

// Database row -> response shape (snake_case to camelCase), shared by GET, POST and PATCH.
async function toChallenge(row, viewerId) {
  const items = await query(ITEMS_SQL, [row.id, viewerId]);
  return {
    id: row.id,
    name: row.name,
    quote: row.quote,
    difficulty: row.difficulty,
    isPublic: row.is_public,
    tags: row.tags,
    creatorName: row.creator_name,
    isOwner: row.creator_id === viewerId,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    items: items.rows.map((i) => ({
      achievementId: i.achievement_id,
      position: i.position,
      note: i.note,
      name: i.name,
      description: i.description,
      iconUrl: i.icon_url,
      hidden: i.hidden,
      // pg returns NUMERIC as a string, so convert; keep null when the rarity is unknown
      globalPct: i.global_pct === null ? null : Number(i.global_pct),
      unlocked: i.unlocked,
      gameName: i.game_name,
      gameAppId: i.game_appid,
      gameIconUrl: i.game_icon_url,
    })),
  };
}

// Re-reads a challenge after a write so the response has exactly the same shape as GET.
async function sendChallenge(res, status, id, viewerId) {
  const { rows } = await query(CHALLENGE_SQL, [id]);
  res.status(status).json({ challenge: await toChallenge(rows[0], viewerId) });
}

router.post('/challenges', requireUser, async (req, res) => {
  const { fields, error } = parseChallengeFields(req.body, { partial: false });
  if (error) return res.status(400).json({ error });

  // The challenge row and its tags are saved together or not at all.
  const id = await inTransaction(async (client) => {
    const { rows } = await client.query(INSERT_SQL, [req.user.id, fields.name, fields.quote, fields.difficulty, fields.isPublic]);
    await client.query(INSERT_TAGS_SQL, [rows[0].id, fields.tags]);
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

  await inTransaction(async (client) => {
    await client.query(UPDATE_SQL, [id, fields.name ?? null, fields.quote ?? null, fields.difficulty ?? null, fields.isPublic ?? null]);
    if (fields.tags !== undefined) {
      await client.query('DELETE FROM challenge_tags WHERE challenge_id = $1', [id]);
      await client.query(INSERT_TAGS_SQL, [id, fields.tags]);
    }
  });
  await sendChallenge(res, 200, id, req.user.id);
});

router.delete('/challenges/:id', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid challenge id' });
  const found = await findChallengeFor(id, req.user.id, { forWrite: true });
  if (found.error) return res.status(found.status).json({ error: found.error });
  // ON DELETE CASCADE removes the items, tags and participants with it.
  await query('DELETE FROM challenges WHERE id = $1', [id]);
  res.json({ ok: true });
});

export default router;
