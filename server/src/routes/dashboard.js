// GET /api/dashboard: everything the signed-in Home page shows, in one response.
// Only challenges the viewer is a member of are ever returned (see dashboardQueries.js).
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { query } from '../db.js';
import { GROUPS_SQL, ACTIVITY_SQL, IN_PROGRESS_SQL, STATS_SQL } from '../dashboardQueries.js';

const router = Router();

router.get('/dashboard', requireUser, async (req, res) => {
  const viewer = [req.user.id];
  // The four statements do not depend on each other, so they run at the same time.
  const [groups, activity, inProgress, stats] = await Promise.all([
    query(GROUPS_SQL, viewer),
    query(ACTIVITY_SQL, viewer),
    query(IN_PROGRESS_SQL, viewer),
    query(STATS_SQL, viewer),
  ]);
  res.json({
    groups: groups.rows.map((r) => ({
      id: r.id,
      name: r.name,
      isOwner: r.is_owner,
      itemCount: r.item_count,
      unlockedCount: r.unlocked_count,
      memberCount: r.member_count,
      rank: r.rank,
      leaderName: r.leader_name,
      leaderUnlockedCount: r.leader_unlocked_count,
      completedAt: r.completed_at,
    })),
    activity: activity.rows.map((r) => ({
      challengeId: r.challenge_id,
      challengeName: r.challenge_name,
      userId: r.user_id,
      displayName: r.display_name,
      avatarUrl: r.avatar_url,
      isYou: r.is_you,
      achievementName: r.achievement_name,
      unlockedAt: r.unlocked_at,
    })),
    inProgress: inProgress.rows.map((r) => ({
      id: r.id,
      name: r.name,
      itemCount: r.item_count,
      unlockedCount: r.unlocked_count,
    })),
    // count(*) always returns exactly one row, even for a user with no participant rows
    stats: {
      groupCount: stats.rows[0].group_count,
      joinedCount: stats.rows[0].joined_count,
      completedCount: stats.rows[0].completed_count,
    },
  });
});

export default router;
