// GET and POST /api/challenges/:id/comments, DELETE /api/challenges/:id/comments/:commentId.
// Anyone who can see a challenge can read and post; the author and the challenge's creator can delete.
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { query } from '../db.js';
import { COMMENTS_SQL, INSERT_COMMENT_SQL, COMMENT_AUTHOR_SQL, DELETE_COMMENT_SQL } from '../feedbackQueries.js';
import { findChallengeFor } from './challenges.js';
import { parseId } from '../ids.js';
import { parseComment } from '../feedbackInput.js';

const router = Router();

// Database row -> response shape.
const toComment = (r) => ({
  id: r.id,
  userId: r.user_id,
  displayName: r.display_name,
  avatarUrl: r.avatar_url,
  body: r.body,
  createdAt: r.created_at,
  isYou: r.is_you,
  canDelete: r.can_delete,
});

router.get('/challenges/:id/comments', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid challenge id' });
  const found = await findChallengeFor(id, req.user.id, { forWrite: false });
  if (found.error) return res.status(found.status).json({ error: found.error });

  const { rows } = await query(COMMENTS_SQL, [id, req.user.id]);
  res.json({ comments: rows.map(toComment) });
});

router.post('/challenges/:id/comments', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid challenge id' });
  const found = await findChallengeFor(id, req.user.id, { forWrite: false });
  if (found.error) return res.status(found.status).json({ error: found.error });
  const { body, error } = parseComment(req.body);
  if (error) return res.status(400).json({ error });

  const { rows } = await query(INSERT_COMMENT_SQL, [id, req.user.id, body]);
  res.status(201).json({ comment: toComment(rows[0]) });
});

router.delete('/challenges/:id/comments/:commentId', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid challenge id' });
  const commentId = parseId(req.params.commentId);
  if (commentId === null) return res.status(400).json({ error: 'Invalid comment id' });
  const found = await findChallengeFor(id, req.user.id, { forWrite: false });
  if (found.error) return res.status(found.status).json({ error: found.error });

  // The comment must belong to this challenge, or the id in the URL could reach another challenge's comment.
  const comment = (await query(COMMENT_AUTHOR_SQL, [commentId, id])).rows[0];
  if (!comment) return res.status(404).json({ error: 'Comment not found' });
  if (comment.user_id !== req.user.id && found.row.creator_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only delete your own comments' });
  }

  // The same rule is in the SQL; no row back means the comment vanished since the check above.
  const deleted = await query(DELETE_COMMENT_SQL, [commentId, id, req.user.id]);
  if (deleted.rowCount === 0) return res.status(404).json({ error: 'Comment not found' });
  res.json({ ok: true });
});

export default router;
