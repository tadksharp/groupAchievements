// The one shared pg connection pool, plus a small query helper.
import pg from 'pg';
import { config } from './env.js';

// Failing at startup with a clear message beats a confusing connection error later.
if (!config.databaseUrl) throw new Error('DATABASE_URL is not set');

// A pg Pool opens no connection until the first query, so creating it at import is cheap.
// Small max: each serverless instance gets its own pool, and Neon's pooler fans them in.
export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 5,
  connectionTimeoutMillis: 10000, // fail fast with an error instead of hanging when the database is unreachable
});

// Neon closes idle connections; without this listener pg's 'error' event would crash the process.
pool.on('error', (err) => console.error('Idle database connection failed:', err.message));

export function query(text, params) {
  return pool.query(text, params);
}

// Run fn(client) as one transaction on one connection: everything commits together or not at all.
// Keep slow outside calls out of the transaction: it holds a connection and row locks until it ends.
export async function inTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    // If the connection already dropped, ROLLBACK fails too; that must not hide the original error.
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
