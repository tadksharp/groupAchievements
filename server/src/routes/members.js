// GET /api/challenges/:id/members: who joined a group challenge and how far each member has got.
// Visible only to the creator and current members (progress is shared inside the group, not with the public).
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { query } from '../db.js';
import { MEMBERS_SQL } from '../challengeQueries.js';
import { findChallengeFor } from './challenges.js';
import { parseId } from '../ids.js';

const router = Router();

router.get('/challenges/:id/members', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid challenge id' });
  // Handles "cannot see it at all" (404), including a member who left a private challenge.
  const found = await findChallengeFor(id, req.user.id, { forWrite: false });
  if (found.error) return res.status(found.status).json({ error: found.error });
  const { row } = found;
  if (!row.is_group) return res.status(404).json({ error: 'Challenge not found' });
  // A public group can be seen by anyone, but its members only by the creator and people who joined.
  if (row.creator_id !== req.user.id && row.joined_at == null) {
    return res.status(403).json({ error: 'Join this challenge to see its members' });
  }

  const [items, members] = await Promise.all([
    query('SELECT count(*)::int AS n FROM challenge_items WHERE challenge_id = $1', [id]),
    query(MEMBERS_SQL, [id, req.user.id]),
  ]);
  res.json({
    itemCount: items.rows[0].n,
    members: members.rows.map((m) => ({
      userId: m.user_id,
      displayName: m.display_name,
      avatarUrl: m.avatar_url,
      isCreator: m.is_creator,
      isYou: m.is_you,
      joinedAt: m.joined_at,
      completedAt: m.completed_at,
      unlockedCount: m.unlocked_count,
    })),
  });
});

export default router;
