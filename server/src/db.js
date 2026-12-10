// The one shared pg connection pool, plus a small query helper.
import pg from 'pg';
import { config } from './env.js';

// Failing at startup with a clear message beats a confusing connection error later.
if (!config.databaseUrl) throw new Error('DATABASE_URL is not set');

// A pg Pool opens no connection until the first query, so creating it at import is cheap.
// Small max: each serverless instance gets its own pool, and Neon's pooler fans them in.
export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 5 });

export function query(text, params) {
  return pool.query(text, params);
}
