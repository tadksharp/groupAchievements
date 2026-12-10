// Middleware: loadUser attaches the signed-in user (or null) to every request; requireUser guards routes.
import { parseCookies, SESSION_COOKIE } from '../cookies.js';
import { getSessionUser } from '../sessions.js';

export async function loadUser(req, res, next) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  req.sessionToken = token || null;
  req.user = token ? await getSessionUser(token) : null;
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sign in required' });
  next();
}
