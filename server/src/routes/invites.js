// Invite links for group challenges. Creator: POST/DELETE /challenges/:id/invite (the plaintext link is returned once).
// Anyone signed in: POST /invites/preview and /invites/accept. The token travels in the POST body, never in a URL.
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { query, inTransaction } from '../db.js';
import { LOCK_SQL } from '../challengeQueries.js';
import { REVOKE_ACTIVE_SQL, INSERT_INVITE_SQL, FIND_BY_TOKEN_SQL } from '../inviteQueries.js';
import { findChallengeFor } from './challenges.js';
import { stampCompletions } from '../completions.js';
import { newSecret, hashSecret } from '../secrets.js';
import { config } from '../env.js';
import { parseId } from '../ids.js';

const router = Router();

const GONE = { error: 'This invite link is no longer valid' };
// Checked before any query: anything that is not shaped like one of our tokens is the same 404 as an unknown token.
const TOKEN_SHAPE = /^inv_[A-Za-z0-9_-]{32}$/;

// Returns the invite lookup row for the token in the request body, or null (the caller then answers 404 GONE).
// The token is never logged or put in an error message.
async function findInvite(req) {
  const token = req.body?.token;
  if (typeof token !== 'string' || !TOKEN_SHAPE.test(token)) return null;
  const { rows } = await query(FIND_BY_TOKEN_SQL, [hashSecret(token), req.user.id]);
  return rows[0] ?? null;
}

router.post('/challenges/:id/invite', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid challenge id' });
  const found = await findChallengeFor(id, req.user.id, { forWrite: true });
  if (found.error) return res.status(found.status).json({ error: found.error });
  if (!found.row.is_group) return res.status(400).json({ error: 'Turn on Group challenge to create an invite link' });

  const secret = newSecret('inv');
  const created = await inTransaction(async (client) => {
    // The lock makes simultaneous requests run one after the other, so the one-active-link index is never hit.
    const locked = await client.query(LOCK_SQL, [id, req.user.id]);
    if (locked.rowCount === 0) return null; // deleted since the check above
    // Group may have been turned off between the check above and the lock; an invite must never be active on a non-group challenge.
    if (!locked.rows[0].is_group) return 'not-group'; // leaving the callback normally commits, but nothing was written
    await client.query(REVOKE_ACTIVE_SQL, [id]);
    const inserted = await client.query(INSERT_INVITE_SQL, [id, secret.hash]);
    return inserted.rows[0].created_at;
  });
  if (created === null) return res.status(404).json({ error: 'Challenge not found' });
  if (created === 'not-group') return res.status(400).json({ error: 'Turn on Group challenge to create an invite link' });
  // The plaintext exists only in this response; no-store keeps browsers and proxies from caching it.
  res.set('Cache-Control', 'no-store');
  res.status(201).json({ url: `${config.appUrl}/invite#${secret.plaintext}`, createdAt: created });
});

router.delete('/challenges/:id/invite', requireUser, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ error: 'Invalid challenge id' });
  const found = await findChallengeFor(id, req.user.id, { forWrite: true });
  if (found.error) return res.status(found.status).json({ error: found.error });
  // Nothing to revoke is fine: the answer is the same.
  await query(REVOKE_ACTIVE_SQL, [id]);
  res.json({ ok: true });
});

// Changes nothing: lets a friend see what they are joining before they press the button.
router.post('/invites/preview', requireUser, async (req, res) => {
  const invite = await findInvite(req);
  if (!invite) return res.status(404).json(GONE);
  res.set('Cache-Control', 'no-store');
  res.json({
    challenge: {
      id: invite.id,
      name: invite.name,
      quote: invite.quote,
      creatorName: invite.creator_name,
      itemCount: invite.item_count,
      participantCount: invite.participant_count,
    },
    alreadyJoined: invite.already_joined,
  });
});

router.post('/invites/accept', requireUser, async (req, res) => {
  const invite = await findInvite(req);
  if (!invite) return res.status(404).json(GONE);
  try {
    await inTransaction(async (client) => {
      // Same insert as the Join route: joining twice keeps the first row (and its joined_at).
      await client.query(
        'INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [invite.id, req.user.id]);
      await stampCompletions(client, { userId: req.user.id, challengeId: invite.id });
    });
  } catch (err) {
    // 23503 = foreign key violation: the challenge was deleted after the lookup.
    if (err.code === '23503') return res.status(404).json(GONE);
    throw err;
  }
  res.set('Cache-Control', 'no-store');
  res.json({ challengeId: invite.id });
});

export default router;
