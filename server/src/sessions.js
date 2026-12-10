// Server-side sessions stored in Postgres (serverless functions cannot keep them in memory).
import crypto from 'node:crypto';
import { query } from './db.js';
import { config } from './env.js';

export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

// The table stores HMAC(secret, token), not the token. Someone who reads the sessions
// table (backup, SQL injection) still cannot build a valid cookie without SESSION_SECRET.
function hashToken(token) {
  if (!config.sessionSecret) throw new Error('SESSION_SECRET is not set');
  return crypto.createHmac('sha256', config.sessionSecret).update(token).digest('hex');
}

// Returns the plaintext token; it goes into the cookie and is never stored.
export async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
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
  };
}

export async function deleteSession(token) {
  await query('DELETE FROM sessions WHERE id_hash = $1', [hashToken(token)]);
}
