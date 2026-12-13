// The SQL statements for invite links on group challenges (routes/invites.js and toChallenge use them).

// Only the SHA-256 hash of a token is ever stored. The partial unique index allows one row with revoked_at IS NULL per challenge.
export const REVOKE_ACTIVE_SQL = `
UPDATE challenge_invites SET revoked_at = now() WHERE challenge_id = $1 AND revoked_at IS NULL`;

export const INSERT_INVITE_SQL = `
INSERT INTO challenge_invites (challenge_id, token_hash) VALUES ($1, $2) RETURNING created_at`;

// The creator's view of the current link: when it was made (never the token, which is not stored).
export const ACTIVE_INVITE_SQL = `
SELECT created_at FROM challenge_invites WHERE challenge_id = $1 AND revoked_at IS NULL`;

// Token hash -> the challenge it opens. No row means unknown, revoked, or group turned off: the caller cannot tell which.
// $2 is the viewer, so the LEFT JOIN says whether they are already a member.
export const FIND_BY_TOKEN_SQL = `
SELECT c.id, c.name, c.quote, u.display_name AS creator_name,
       (SELECT count(*)::int FROM challenge_items ci WHERE ci.challenge_id = c.id) AS item_count,
       (SELECT count(*)::int FROM challenge_participants p WHERE p.challenge_id = c.id) AS participant_count,
       (cp.user_id IS NOT NULL) AS already_joined
  FROM challenge_invites i
  JOIN challenges c ON c.id = i.challenge_id
  JOIN users u ON u.id = c.creator_id
  LEFT JOIN challenge_participants cp ON cp.challenge_id = c.id AND cp.user_id = $2
 WHERE i.token_hash = $1 AND i.revoked_at IS NULL AND c.is_group`;
