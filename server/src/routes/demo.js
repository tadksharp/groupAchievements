// POST /api/demo/reset: lets the demo account put the sample world back as the seed made it.
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { inTransaction } from '../db.js';
import { SEED_LOCK_ID, seedWorld } from '../seed.js';

export const RESET_COOLDOWN_SECONDS = 120;

const router = Router();

router.post('/demo/reset', requireUser, async (req, res) => {
  if (!req.user.isDemo) return res.status(403).json({ error: 'Only the demo account can reset the sample data' });

  // One transaction does the check and the seed. The advisory lock (the same one runSeed takes) makes a second
  // caller wait here until the first has committed, so it then sees the new timestamp and is refused: no race.
  const wait = await inTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [SEED_LOCK_ID]);
    // The seed stamps the demo user's library_synced_at with now(); that is the time of the last reset.
    // clock_timestamp() is the real time (now() would be this transaction's start, before the lock wait).
    const { rows } = await client.query(
      `SELECT ceil(extract(epoch FROM library_synced_at + make_interval(secs => $1) - clock_timestamp()))::int AS wait
         FROM users WHERE is_demo`,
      [RESET_COOLDOWN_SECONDS]);
    if (rows[0]?.wait > 0) return rows[0].wait;
    await seedWorld(client);
    return 0;
  });

  if (wait > 0) {
    res.set('Retry-After', String(wait));
    return res.status(429).json({ error: 'The sample data was reset less than two minutes ago. Try again shortly.' });
  }
  res.json({ ok: true });
});

export default router;
