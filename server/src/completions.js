// Stamps completed_at on challenge participants who have unlocked every item of a challenge.
// One shared statement, used after a game sync, after a join and after a challenge's item list changes.

// client: anything with .query (a transaction client or the pool). null means "any user" / "any challenge".
// Returns how many rows were stamped.
export async function stampCompletions(client, { userId = null, challengeId = null }) {
  const result = await client.query(
    `UPDATE challenge_participants cp
        SET completed_at = now()
      WHERE cp.completed_at IS NULL
        AND ($1::int IS NULL OR cp.user_id = $1)
        AND ($2::int IS NULL OR cp.challenge_id = $2)
        -- an empty challenge is never complete
        AND EXISTS (SELECT 1 FROM challenge_items ci WHERE ci.challenge_id = cp.challenge_id)
        -- complete means: there is no item that this participant has not unlocked
        AND NOT EXISTS (
              SELECT 1
                FROM challenge_items ci
                LEFT JOIN user_achievements ua
                       ON ua.achievement_id = ci.achievement_id AND ua.user_id = cp.user_id
               WHERE ci.challenge_id = cp.challenge_id AND ua.user_id IS NULL)`,
    [userId, challengeId],
  );
  return result.rowCount;
}
