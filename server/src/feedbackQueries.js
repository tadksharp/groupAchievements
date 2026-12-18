// The SQL statements for challenge ratings and comments.

// The rating summary of challenge $1 as seen by viewer $2: one row, always (an aggregate over zero rows still gives a row).
export const RATING_SUMMARY_SQL = `
SELECT -- avg() is NUMERIC, which pg returns as a string; ::float8 makes it a JSON number. Rounded to one decimal first.
       -- avg() of no rows is NULL, and round(NULL) stays NULL, so an unrated challenge has no average.
       round(avg(rating), 1)::float8 AS average,
       count(*)::int AS count,
       -- FILTER keeps only the viewer's own row for max(); with no such row it is NULL
       max(rating) FILTER (WHERE user_id = $2) AS mine
  FROM challenge_ratings
 WHERE challenge_id = $1`;

// Insert the viewer's rating, or replace it if they already rated this challenge (the primary key is the conflict target).
// created_at keeps its first value; updated_at moves to now().
export const UPSERT_RATING_SQL = `
INSERT INTO challenge_ratings (challenge_id, user_id, rating)
VALUES ($1, $2, $3)
ON CONFLICT (challenge_id, user_id) DO UPDATE SET rating = EXCLUDED.rating, updated_at = now()`;

// Scoped by challenge and user, so it can only remove the caller's own rating; no row to remove is fine.
export const DELETE_RATING_SQL = 'DELETE FROM challenge_ratings WHERE challenge_id = $1 AND user_id = $2';

// The newest 100 comments of challenge $1. $2 is the viewer (for isYou and canDelete).
export const COMMENTS_SQL = `
SELECT cm.id, cm.user_id, u.display_name, u.avatar_url, cm.body, cm.created_at,
       (cm.user_id = $2) AS is_you,
       -- the author, or the creator of the challenge (who moderates it), may delete
       (cm.user_id = $2 OR c.creator_id = $2) AS can_delete
  FROM challenge_comments cm
  JOIN users u ON u.id = cm.user_id
  JOIN challenges c ON c.id = cm.challenge_id
 WHERE cm.challenge_id = $1
 -- id breaks a tie between comments with the same timestamp, so the order is stable
 ORDER BY cm.created_at DESC, cm.id DESC
 LIMIT 100`;

// Insert comment ($1 challenge, $2 author, $3 body) and return it in the same shape as COMMENTS_SQL.
// The CTE (WITH) runs the INSERT, then the SELECT reads the new row back with the author's name and the delete flags.
// The author is the viewer, so is_you is always true and can_delete too.
export const INSERT_COMMENT_SQL = `
WITH new_comment AS (
  INSERT INTO challenge_comments (challenge_id, user_id, body) VALUES ($1, $2, $3)
  RETURNING id, user_id, body, created_at
)
SELECT n.id, n.user_id, u.display_name, u.avatar_url, n.body, n.created_at, true AS is_you, true AS can_delete
  FROM new_comment n
  JOIN users u ON u.id = n.user_id`;

// Who wrote comment $1, if it belongs to challenge $2? No row means no such comment on that challenge.
export const COMMENT_AUTHOR_SQL = 'SELECT user_id FROM challenge_comments WHERE id = $1 AND challenge_id = $2';

// Delete comment $1 of challenge $2 only if $3 wrote it or created the challenge: the same rule as the route, repeated in SQL.
export const DELETE_COMMENT_SQL = `
DELETE FROM challenge_comments cm
 USING challenges c
 WHERE cm.id = $1 AND cm.challenge_id = $2 AND c.id = cm.challenge_id
   AND (cm.user_id = $3 OR c.creator_id = $3)
RETURNING cm.id`;
