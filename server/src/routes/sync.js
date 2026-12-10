// Sync routes: copy the signed-in user's Steam library, or one game's achievements, into Postgres.
import { Router } from 'express';
import { requireUser } from '../middleware/auth.js';
import { SteamApiError } from '../steamApi.js';
import { syncLibrary, syncGame } from '../sync.js';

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

// The demo account has no SteamID, so it can never sync. Checked first, before any Steam call.
function rejectDemo(req, res, next) {
  if (req.user.isDemo) {
    return res.status(400).json({ error: 'The demo account uses sample data and cannot sync with Steam' });
  }
  next();
}

router.post('/sync', requireUser, rejectDemo, async (req, res) => {
  try {
    res.json(await syncLibrary(req.user, req.app.get('steamFetch') ?? fetch));
  } catch (err) {
    steamErrorToJson(err, res);
  }
});

router.post('/sync/:appId', requireUser, rejectDemo, async (req, res) => {
  // Digits only, no leading zero, and small enough for Postgres's 4-byte integer column.
  const appId = /^[1-9]\d{0,9}$/.test(req.params.appId) ? Number(req.params.appId) : 0;
  if (appId === 0 || appId > 2147483647) return res.status(400).json({ error: 'Invalid app id' });
  try {
    const result = await syncGame(req.user, appId, req.app.get('steamFetch') ?? fetch);
    if (!result) return res.status(404).json({ error: 'That game is not in your library. Sync your library first.' });
    res.json(result);
  } catch (err) {
    steamErrorToJson(err, res);
  }
});

export default router;
