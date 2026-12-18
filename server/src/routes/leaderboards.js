// GET /api/leaderboards: the rarest collections and the fastest completions (see leaderboardQueries.js).
// Read-only; any signed-in user sees the same boards, with their own rows marked.
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { query } from '../db.js';
import { RARITY_TOP_SQL, RARITY_YOU_SQL, FASTEST_SQL } from '../leaderboardQueries.js';

const router = Router();

router.get('/leaderboards', requireUser, async (req, res) => {
  const viewer = [req.user.id];
  // The three statements do not depend on each other, so they run at the same time.
  const [top, you, fastest] = await Promise.all([
    query(RARITY_TOP_SQL, viewer),
    query(RARITY_YOU_SQL, viewer),
    query(FASTEST_SQL, viewer),
  ]);
  res.json({
    rarity: {
      top: top.rows.map((r) => ({
        rank: r.rank,
        userId: r.user_id,
        displayName: r.display_name,
        avatarUrl: r.avatar_url,
        isYou: r.is_you,
        score: r.score,
        unlockedCount: r.unlocked_count,
      })),
      // null when the viewer has no unlock with a known rarity (the query returned no row)
      you: you.rows[0]
        ? { rank: you.rows[0].rank, score: you.rows[0].score, unlockedCount: you.rows[0].unlocked_count }
        : null,
    },
    fastest: fastest.rows.map((r) => ({
      userId: r.user_id,
      displayName: r.display_name,
      avatarUrl: r.avatar_url,
      isYou: r.is_you,
      challengeId: r.challenge_id,
      challengeName: r.challenge_name,
      seconds: r.seconds,
      completedAt: r.completed_at,
    })),
  });
});

export default router;
