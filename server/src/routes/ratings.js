// PUT /api/challenges/:id/rating (rate, or replace your rating) and DELETE (clear it). Anyone who can see a challenge
// may rate it, except its creator. Both answer with the new rating summary.
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { query } from '../db.js';
import { RATING_SUMMARY_SQL, UPSERT_RATING_SQL, DELETE_RATING_SQL } from '../feedbackQueries.js';
import { findChallengeFor } from './challenges.js';
import { parseId } from '../ids.js';
import { parseRating } from '../feedbackInput.js';

const router = Router();

router.put('/challenges/:id/rating', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid challenge id' });
  const found = await findChallengeFor(id, req.user.id, { forWrite: false });
  if (found.error) return res.status(found.status).json({ error: found.error });
  if (found.row.creator_id === req.user.id) return res.status(403).json({ error: 'You cannot rate your own challenge' });
  const { rating, error } = parseRating(req.body);
  if (error) return res.status(400).json({ error });

  await query(UPSERT_RATING_SQL, [id, req.user.id, rating]);
  const summary = (await query(RATING_SUMMARY_SQL, [id, req.user.id])).rows[0];
  res.json({ rating: summary });
});

router.delete('/challenges/:id/rating', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid challenge id' });
  const found = await findChallengeFor(id, req.user.id, { forWrite: false });
  if (found.error) return res.status(found.status).json({ error: found.error });

  await query(DELETE_RATING_SQL, [id, req.user.id]);
  const summary = (await query(RATING_SUMMARY_SQL, [id, req.user.id])).rows[0];
  res.json({ rating: summary });
});

export default router;
