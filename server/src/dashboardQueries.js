// The four SQL statements behind GET /api/dashboard. Every one takes the viewer's user id as $1,
// and every one is restricted to the viewer's own challenge_participants rows, so a challenge the viewer
// has not joined can never show up (public or not).

// The viewer's group challenges (newest joined first, 50 at most) with their standing in each.
export const GROUPS_SQL = `
WITH member_progress AS (
  -- one row per (challenge, member) for the viewer's group challenges, with how many of that
  -- challenge's current items the member has unlocked
  SELECT p.challenge_id, p.user_id, p.joined_at, u.display_name,
         -- correlated subquery: counts only achievements that are items of THIS challenge.
         -- An unlock with an unknown time (unlocked_at NULL) still counts; only the activity list leaves those out.
         (SELECT count(*)::int
            FROM challenge_items ci
            JOIN user_achievements ua ON ua.achievement_id = ci.achievement_id AND ua.user_id = p.user_id
           WHERE ci.challenge_id = p.challenge_id) AS unlocked_count
    FROM challenge_participants p
    JOIN users u ON u.id = p.user_id
   -- this IN (...) only limits the work to the viewer's groups; access is enforced by the me and mine joins below
   WHERE p.challenge_id IN (
           SELECT c2.id
             FROM challenge_participants me2
             JOIN challenges c2 ON c2.id = me2.challenge_id
            WHERE me2.user_id = $1 AND c2.is_group)
)
SELECT c.id, c.name,
       (c.creator_id = $1) AS is_owner,
       (SELECT count(*)::int FROM challenge_items ci WHERE ci.challenge_id = c.id) AS item_count,
       mine.unlocked_count,
       (SELECT count(*)::int FROM member_progress mp WHERE mp.challenge_id = c.id) AS member_count,
       -- rank: 1 + the members with strictly more unlocked items than the viewer, so ties share a rank
       1 + (SELECT count(*)::int FROM member_progress mp
             WHERE mp.challenge_id = c.id AND mp.unlocked_count > mine.unlocked_count) AS rank,
       leader.display_name AS leader_name,
       leader.unlocked_count AS leader_unlocked_count,
       me.completed_at
  FROM challenges c
  -- me: the viewer's own participant row (this is what limits the list to the viewer's challenges)
  JOIN challenge_participants me ON me.challenge_id = c.id AND me.user_id = $1
  -- mine: the viewer's row in member_progress, for their unlocked count
  JOIN member_progress mine ON mine.challenge_id = c.id AND mine.user_id = $1
  -- leader: most unlocked items, ties go to whoever joined first (user id keeps it stable).
  -- LATERAL = a subquery in FROM that may refer to the row beside it (here the challenge c),
  -- so one lookup gives both the leader's name and count.
  LEFT JOIN LATERAL (
    SELECT mp.display_name, mp.unlocked_count
      FROM member_progress mp
     WHERE mp.challenge_id = c.id
     ORDER BY mp.unlocked_count DESC, mp.joined_at ASC, mp.user_id ASC
     LIMIT 1) leader ON true
 WHERE c.is_group
 ORDER BY me.joined_at DESC, c.id DESC
 LIMIT 50`;

// The 15 newest unlocks by any member of any group the viewer is in. An unlock that counts for two of the
// viewer's groups comes back twice (once per group), because the rows are one per (group, member, item).
export const ACTIVITY_SQL = `
SELECT c.id AS challenge_id, c.name AS challenge_name,
       u.id AS user_id, u.display_name, u.avatar_url, (u.id = $1) AS is_you,
       a.name AS achievement_name, ua.unlocked_at
  FROM challenge_participants me
  JOIN challenges c ON c.id = me.challenge_id AND c.is_group
  JOIN challenge_items ci ON ci.challenge_id = c.id
  -- every current member of the group, the viewer included
  JOIN challenge_participants p ON p.challenge_id = c.id
  JOIN user_achievements ua ON ua.achievement_id = ci.achievement_id AND ua.user_id = p.user_id
  JOIN users u ON u.id = p.user_id
  JOIN achievements a ON a.id = ci.achievement_id
 WHERE me.user_id = $1
   -- unlocked_at may be NULL (time unknown); those cannot be placed in a "newest first" list
   AND ua.unlocked_at IS NOT NULL
 ORDER BY ua.unlocked_at DESC, c.id DESC, u.id ASC, a.id ASC
 LIMIT 15`;

// Non-group challenges the viewer joined and has not finished, most recently joined first, 6 at most.
export const IN_PROGRESS_SQL = `
SELECT c.id, c.name,
       (SELECT count(*)::int FROM challenge_items ci WHERE ci.challenge_id = c.id) AS item_count,
       (SELECT count(*)::int
          FROM challenge_items ci
          JOIN user_achievements ua ON ua.achievement_id = ci.achievement_id AND ua.user_id = $1
         WHERE ci.challenge_id = c.id) AS unlocked_count
  FROM challenge_participants me
  JOIN challenges c ON c.id = me.challenge_id
 WHERE me.user_id = $1 AND NOT c.is_group AND me.completed_at IS NULL
 ORDER BY me.joined_at DESC, c.id DESC
 LIMIT 6`;

// The three numbers in the stats row, counted from the viewer's participant rows (no LIMIT here).
export const STATS_SQL = `
SELECT count(*) FILTER (WHERE c.is_group)::int AS group_count,
       count(*)::int AS joined_count,
       -- count(column) skips NULLs, so this counts only the rows that have a completed_at
       count(me.completed_at)::int AS completed_count
  FROM challenge_participants me
  JOIN challenges c ON c.id = me.challenge_id
 WHERE me.user_id = $1`;
