// Session routes: demo login, Steam login, "who am I", and logout.
import { Router } from 'express';
import { config } from '../env.js';
import { buildLoginUrl, verifyAssertion } from '../steamOpenId.js';
import { query } from '../db.js';
import { clearedSessionCookie, sessionCookie } from '../cookies.js';
import { createSession, deleteSession, toUser, SESSION_TTL_SECONDS } from '../sessions.js';

const router = Router();

// Create a session for the user and set the cookie on the response.
export async function startSession(res, userId) {
  const token = await createSession(userId);
  res.setHeader('Set-Cookie', sessionCookie(token, SESSION_TTL_SECONDS));
}

// The unique partial index users_single_demo allows only one demo row, so this is an
// upsert: first call creates it, later calls hit ON CONFLICT and just return the row.
router.post('/auth/demo', async (req, res) => {
  const { rows } = await query(
    `INSERT INTO users (display_name, is_demo) VALUES ('Demo Player', true)
     ON CONFLICT (is_demo) WHERE is_demo
     DO UPDATE SET display_name = users.display_name
     RETURNING id, steam_id, display_name, avatar_url, is_demo`,
  );
  await startSession(res, rows[0].id);
  res.json({ user: toUser(rows[0]) });
});

// The two Steam routes answer with redirects, not JSON: the browser navigates to them
// directly and Steam sends it back, which is how OpenID works (the one exception to "JSON only").
router.get('/auth/steam', (req, res) => {
  res.redirect(buildLoginUrl(config.appUrl));
});

router.get('/auth/steam/return', async (req, res) => {
  const fetchImpl = req.app.get('steamFetch') ?? fetch; // tests swap in a fake Steam
  const steamId = await verifyAssertion(req.query, { appUrl: config.appUrl, fetchImpl });
  if (!steamId) return res.redirect(`${config.appUrl}/?error=steam_login_failed`);

  // The no-op DO UPDATE makes RETURNING give back the id for an existing row too.
  const { rows } = await query(
    `INSERT INTO users (steam_id, display_name) VALUES ($1, $2)
     ON CONFLICT (steam_id) DO UPDATE SET steam_id = EXCLUDED.steam_id
     RETURNING id`,
    [steamId, `Steam user ${steamId.slice(-4)}`],
  );
  await startSession(res, rows[0].id);
  res.redirect(`${config.appUrl}/library`);
});

// Never 401: the SPA calls this on every load to find out whether anyone is signed in.
router.get('/me', (req, res) => {
  res.json({ user: req.user });
});

router.post('/auth/logout', async (req, res) => {
  if (req.sessionToken) await deleteSession(req.sessionToken);
  res.setHeader('Set-Cookie', clearedSessionCookie());
  res.json({ ok: true });
});

export default router;
