// Tiny cookie helpers: read the Cookie header and build the Set-Cookie strings for our session cookie.
import { config } from './env.js';

export const SESSION_COOKIE = 'sid';
export const STATE_COOKIE = 'steam_state';

// "a=1; sid=abc" -> { a: '1', sid: 'abc' }. Never throws, whatever the browser (or an attacker) sends.
export function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    const name = part.slice(0, eq).trim();
    if (eq === -1 || !name) continue; // skip pieces like "novalue" or "=x"
    const raw = part.slice(eq + 1).trim();
    try {
      cookies[name] = decodeURIComponent(raw);
    } catch {
      cookies[name] = raw; // malformed %-escape: keep the raw text instead of crashing
    }
  }
  return cookies;
}

// HttpOnly: page JavaScript cannot read the cookie, so an XSS bug cannot steal the session.
// SameSite=Lax: the browser does not send it on cross-site POSTs, which blocks most CSRF
//   while still allowing the redirect back from Steam to log in.
// Secure follows APP_URL: browsers refuse Secure cookies on plain http (except localhost),
//   so we only set it when the app is served over https.
function build(name, value, maxAgeSeconds) {
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (config.isProduction) parts.push('Secure');
  return parts.join('; ');
}

export const sessionCookie = (token, maxAgeSeconds) => build(SESSION_COOKIE, token, maxAgeSeconds);

// Max-Age=0 tells the browser to delete the cookie.
export const clearedSessionCookie = () => build(SESSION_COOKIE, '', 0);

// Short-lived (10 minutes) cookie that remembers which browser started a Steam login.
export const stateCookie = (value) => build(STATE_COOKIE, value, 600);
export const clearedStateCookie = () => build(STATE_COOKIE, '', 0);
