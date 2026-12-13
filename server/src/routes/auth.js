// Session routes: demo login, Steam login, "who am I", and logout.
import crypto from 'node:crypto';
import { Router } from 'express';
import { config } from '../env.js';
import { buildLoginUrl, verifyAssertion } from '../steamOpenId.js';
import { query } from '../db.js';
import {
  clearedSessionCookie, clearedStateCookie, parseCookies, sessionCookie, stateCookie, STATE_COOKIE,
} from '../cookies.js';
import { createSession, deleteSession, toUser, SESSION_TTL_SECONDS } from '../sessions.js';
import { users as sampleUsers } from '../seedData.js';

const router = Router();

// Create a session for the user and set the cookie on the response.
// append (not setHeader) so other Set-Cookie headers on the same response survive.
export async function startSession(req, res, userId) {
  // Drop the session this browser already had, so an old cookie cannot stay valid after a new login.
  if (req.sessionToken) await deleteSession(req.sessionToken);
  const token = await createSession(userId);
  res.append('Set-Cookie', sessionCookie(token, SESSION_TTL_SECONDS));
}

// The unique partial index users_single_demo allows only one demo row, so this is an
// upsert: first call creates it, later calls hit ON CONFLICT and just return the row.
// An optional body { persona } signs in as one of the three seeded sample users instead. That branch only
// looks the user up by its fixed SteamID; it never creates one, so it cannot make a user the seed did not.
router.post('/auth/demo', async (req, res) => {
  const persona = req.body?.persona; // the body may be missing entirely
  if (persona !== undefined) {
    const sample = sampleUsers.find((u) => u.key === persona); // === so a non-string never matches
    if (!sample) return res.status(400).json({ error: 'Unknown sample player' });
    const found = await query(
      'SELECT id, steam_id, display_name, avatar_url, is_demo FROM users WHERE steam_id = $1', [sample.steamId]);
    if (!found.rows[0]) {
      return res.status(404).json({ error: 'Sample players are not set up. Run the seed first.' });
    }
    await startSession(req, res, found.rows[0].id);
    return res.json({ user: toUser(found.rows[0]) });
  }
  const { rows } = await query(
    `INSERT INTO users (display_name, is_demo) VALUES ('Demo Player', true)
     ON CONFLICT (is_demo) WHERE is_demo
     DO UPDATE SET display_name = users.display_name
     RETURNING id, steam_id, display_name, avatar_url, is_demo`,
  );
  await startSession(req, res, rows[0].id);
  res.json({ user: toUser(rows[0]) });
});

// The two Steam routes answer with redirects, not JSON: the browser navigates to them
// directly and Steam sends it back, which is how OpenID works (the one exception to "JSON only").
router.get('/auth/steam', (req, res) => {
  // Random per-login value, remembered in a cookie and echoed back inside Steam's signed return_to.
  const state = crypto.randomBytes(16).toString('hex');
  res.append('Set-Cookie', stateCookie(state));
  res.redirect(buildLoginUrl(config.appUrl, state));
});

router.get('/auth/steam/return', async (req, res) => {
  const fetchImpl = req.app.get('steamFetch') ?? fetch; // tests swap in a fake Steam
  // The state is single use: whatever the outcome, the cookie is cleared.
  const state = parseCookies(req.headers.cookie)[STATE_COOKIE];
  res.append('Set-Cookie', clearedStateCookie());
  const steamId = await verifyAssertion(req.query, { appUrl: config.appUrl, state, fetchImpl });
  if (!steamId) return res.redirect(`${config.appUrl}/?error=steam_login_failed`);

  // The no-op DO UPDATE makes RETURNING give back the id for an existing row too.
  const { rows } = await query(
    `INSERT INTO users (steam_id, display_name) VALUES ($1, $2)
     ON CONFLICT (steam_id) DO UPDATE SET steam_id = EXCLUDED.steam_id
     RETURNING id`,
    [steamId, `Steam user ${steamId.slice(-4)}`],
  );
  await startSession(req, res, rows[0].id);
  res.redirect(`${config.appUrl}/library`);
});

// Never 401: the SPA calls this on every load to find out whether anyone is signed in.
router.get('/me', (req, res) => {
  res.json({ user: req.user });
});

router.post('/auth/logout', async (req, res) => {
  if (req.sessionToken) await deleteSession(req.sessionToken);
  res.append('Set-Cookie', clearedSessionCookie()); // append, like startSession
  res.json({ ok: true });
});

export default router;
