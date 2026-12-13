// Server-side sessions stored in Postgres (serverless functions cannot keep them in memory).
import crypto from 'node:crypto';
import { query } from './db.js';
import { config } from './env.js';
import { SAMPLE_STEAM_IDS } from './seedData.js';

export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

// The cookie holds a random 256-bit token; the table stores only an HMAC of it keyed with
// SESSION_SECRET. Reading the table does not reveal usable cookies, and someone who can write
// to the table still cannot forge a session without the secret. Rotating the secret signs everyone out.
function hashToken(token) {
  if (!config.sessionSecret) throw new Error('SESSION_SECRET is not set');
  return crypto.createHmac('sha256', config.sessionSecret).update(token).digest('hex');
}

// Returns the plaintext token; it goes into the cookie and is never stored.
export async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  // Cheap housekeeping on login instead of a cron job, which serverless does not have: only this user's
  // dead sessions (the sessions_user_id index finds them), so one login never scans or locks other users' rows.
  await query('DELETE FROM sessions WHERE user_id = $1 AND expires_at <= now()', [userId]);
  await query(
    `INSERT INTO sessions (id_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(secs => $3))`,
    [hashToken(token), userId, SESSION_TTL_SECONDS],
  );
  return token;
}

// One JOIN finds the user for a live session; expired or unknown tokens give null.
export async function getSessionUser(token) {
  const { rows } = await query(
    `SELECT u.id, u.steam_id, u.display_name, u.avatar_url, u.is_demo
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  const u = rows[0];
  if (!u) return null;
  return toUser(u);
}

// Database row (snake_case) -> the User JSON shape the client uses.
export function toUser(row) {
  return {
    id: row.id,
    steamId: row.steam_id,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    isDemo: row.is_demo,
    isSample: SAMPLE_STEAM_IDS.includes(row.steam_id), // one of the three seeded sample players
  };
}

export async function deleteSession(token) {
  await query('DELETE FROM sessions WHERE id_hash = $1', [hashToken(token)]);
}
