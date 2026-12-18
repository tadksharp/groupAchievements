// GET /api/challenges (browse and "joined" lists) and GET /api/challenges/filters (the tag and game choices).
// Mounted before the challenges router so "filters" is never read as a challenge id.
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { query } from '../db.js';
import { BROWSE_SQL, FILTER_TAGS_SQL, FILTER_GAMES_SQL } from '../challengeQueries.js';
import { parseBrowseQuery } from '../challengeInput.js';

const router = Router();

router.get('/challenges', requireUser, async (req, res) => {
  const { filters, error } = parseBrowseQuery(req.query);
  if (error) return res.status(400).json({ error });
  const { rows } = await query(BROWSE_SQL, [req.user.id, filters.tag, filters.appId, filters.difficulty, filters.joined]);
  res.json({
    challenges: rows.map((r) => ({
      id: r.id,
      name: r.name,
      quote: r.quote,
      difficulty: r.difficulty,
      isPublic: r.is_public,
      isGroup: r.is_group,
      tags: r.tags,
      gameNames: r.game_names,
      creatorName: r.creator_name,
      isOwner: r.is_owner,
      itemCount: r.item_count,
      unlockedCount: r.unlocked_count,
      participantCount: r.participant_count,
      ratingAverage: r.rating_average,
      ratingCount: r.rating_count,
      joined: r.joined,
      completedAt: r.completed_at,
      updatedAt: r.updated_at,
    })),
  });
});

router.get('/challenges/filters', requireUser, async (req, res) => {
  const [tags, games] = await Promise.all([query(FILTER_TAGS_SQL), query(FILTER_GAMES_SQL)]);
  res.json({
    tags: tags.rows,
    games: games.rows.map((r) => ({ appId: r.app_id, name: r.name, count: r.count })),
  });
});

export default router;
