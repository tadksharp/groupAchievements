// Sync routes: copy the signed-in user's Steam library, or one game's achievements, into Postgres.
import { Router } from 'express';
import { query } from '../db.js';
import { requireUser } from '../middleware/auth.js';
import { SteamApiError } from '../steamApi.js';
import { syncLibrary, syncGame } from '../sync.js';
import { parseId } from '../ids.js';

const router = Router();

// Steam failures become a JSON status and message; anything else goes to the app's error handler.
const STEAM_ERRORS = {
  not_configured: [503, 'Steam sync is not set up on this server yet'],
  bad_key: [502, "Steam rejected this server's API key"],
  rate_limited: [503, 'Steam is rate limiting requests. Wait a minute and try again.'],
  unavailable: [502, 'Steam did not respond. Try again in a moment.'],
};
function steamErrorToJson(err, res) {
  const known = err instanceof SteamApiError && STEAM_ERRORS[err.kind];
  if (!known) throw err;
  res.status(known[0]).json({ error: known[1] });
}

// The demo account has no SteamID and the sample players' SteamIDs are fake, so neither can sync.
// Checked first, before any Steam call.
function rejectDemo(req, res, next) {
  if (req.user.isDemo || req.user.isSample) {
    return res.status(400).json({ error: 'The demo account uses sample data and cannot sync with Steam' });
  }
  next();
}

export const LIBRARY_COOLDOWN_SECONDS = 60;
export const GAME_COOLDOWN_SECONDS = 30;

// Answers 429 with Retry-After when `wait` (seconds left, or null/<= 0 for none) says it is too soon. Returns true if it answered.
function tooSoon(res, wait) {
  if (!(wait > 0)) return false;
  res.set('Retry-After', String(wait));
  res.status(429).json({ error: `Synced a moment ago. Try again in ${wait} ${wait === 1 ? 'second' : 'seconds'}.` });
  return true;
}

// The database's clock decides, not Node's. A NULL timestamp (never synced) gives a NULL wait, so it is never blocked.
// A sync that fails (Steam error) writes no timestamp, so it can be retried at once. A private profile is not a failure:
// that sync does stamp library_synced_at, so it starts the 60-second cooldown too (this avoids hammering Steam).
// The check is check-then-act: two simultaneous requests can both pass, so this is a courtesy limit, not a lock.
router.post('/sync', requireUser, rejectDemo, async (req, res) => {
  const { rows } = await query(
    'SELECT ceil(extract(epoch FROM library_synced_at + make_interval(secs => $2) - now()))::int AS wait FROM users WHERE id = $1',
    [req.user.id, LIBRARY_COOLDOWN_SECONDS]);
  if (tooSoon(res, rows[0]?.wait)) return;
  try {
    res.json(await syncLibrary(req.user, req.app.get('steamFetch') ?? fetch));
  } catch (err) {
    steamErrorToJson(err, res);
  }
});

router.post('/sync/:appId', requireUser, rejectDemo, async (req, res) => {
  const appId = parseId(req.params.appId);
  if (appId === null) return res.status(400).json({ error: 'Invalid app id' });
  // Per game: syncing a different game right after is fine. No row (game not owned) gives no wait; syncGame answers 404.
  const { rows } = await query(
    `SELECT ceil(extract(epoch FROM ug.last_synced_at + make_interval(secs => $3) - now()))::int AS wait
       FROM user_games ug JOIN games g ON g.id = ug.game_id
      WHERE ug.user_id = $1 AND g.steam_appid = $2 AND g.kind = 'steam'`,
    [req.user.id, appId, GAME_COOLDOWN_SECONDS]);
  if (tooSoon(res, rows[0]?.wait)) return;
  try {
    const result = await syncGame(req.user, appId, req.app.get('steamFetch') ?? fetch);
    if (!result) return res.status(404).json({ error: 'That game is not in your library. Sync your library first.' });
    res.json(result);
  } catch (err) {
    steamErrorToJson(err, res);
  }
});

export default router;
