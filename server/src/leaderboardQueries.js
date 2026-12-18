// The SQL behind GET /api/leaderboards. Nothing here depends on the viewer except the "you" flags and row.

// A CTE (WITH ... AS) is a named subquery that the statement after it can read like a table.
// This one builds the whole rarity ranking once; both statements below start with it.
//   scored: one row per user = the sum of (100 - global_pct) over their unlocks that have a known rarity,
//           rounded to a whole number. Unlocks with global_pct NULL (all mod achievements, and Steam ones with
//           no figure) are filtered out, so they add nothing and a user with only those has no row.
//   ranked: adds the rank. RANK() gives ties the same number and skips the numbers after them
//           (1, 1, 3), the project's tie rule.
// The ::int casts matter: pg hands NUMERIC and bigint columns to JavaScript as strings, which would reach
// the client as "185" instead of 185.
const RARITY_RANKED_CTE = `
WITH scored AS (
  SELECT u.id AS user_id, u.display_name, u.avatar_url,
         round(sum(100 - a.global_pct))::int AS score,
         count(*)::int AS unlocked_count
    FROM user_achievements ua
    JOIN achievements a ON a.id = ua.achievement_id
    JOIN users u ON u.id = ua.user_id
   WHERE a.global_pct IS NOT NULL
   GROUP BY u.id
), ranked AS (
  SELECT scored.*, RANK() OVER (ORDER BY score DESC)::int AS rank
    FROM scored
)`;

// The top 25 of the ranking ($1 = viewer id, only used to mark the viewer's own row).
export const RARITY_TOP_SQL = `${RARITY_RANKED_CTE}
SELECT rank, user_id, display_name, avatar_url, (user_id = $1) AS is_you, score, unlocked_count
  FROM ranked
 ORDER BY rank, display_name, user_id
 LIMIT 25`;

// The viewer's own row of the same ranking (no row at all when they have no counted unlock), even when it
// is outside the top 25.
export const RARITY_YOU_SQL = `${RARITY_RANKED_CTE}
SELECT rank, score, unlocked_count
  FROM ranked
 WHERE user_id = $1`;

// The 25 fastest finished runs. One row per (user, challenge): the time from joining to completing a
// public challenge that has at least one item. Runs of under 60 seconds are left out: joining a challenge
// you have already finished stamps it complete in the same request, which is not a fast run.
// Private challenges are left out so their names cannot leak. $1 = viewer id.
export const FASTEST_SQL = `
SELECT u.id AS user_id, u.display_name, u.avatar_url, (u.id = $1) AS is_you,
       c.id AS challenge_id, c.name AS challenge_name,
       -- subtracting two timestamps gives an interval; epoch turns it into seconds (NUMERIC), floor + ::int into a whole number
       floor(extract(epoch FROM p.completed_at - p.joined_at))::int AS seconds,
       p.completed_at
  FROM challenge_participants p
  JOIN challenges c ON c.id = p.challenge_id
  JOIN users u ON u.id = p.user_id
 WHERE p.completed_at IS NOT NULL
   AND c.is_public
   -- an empty challenge is never complete, but check anyway: the board must not depend on that
   AND EXISTS (SELECT 1 FROM challenge_items ci WHERE ci.challenge_id = c.id)
   AND p.completed_at - p.joined_at >= interval '60 seconds'
 ORDER BY p.completed_at - p.joined_at ASC, p.completed_at ASC, u.id ASC, c.id ASC
 LIMIT 25`;
