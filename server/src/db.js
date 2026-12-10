// The one shared pg connection pool, plus a small query helper.
import pg from 'pg';
import { config } from './env.js';

let pool;

// Created lazily so importing this file never fails when DATABASE_URL is unset.
function getPool() {
  if (!pool) {
    if (!config.databaseUrl) throw new Error('DATABASE_URL is not set');
    // Small max: each serverless instance gets its own pool, and Neon's pooler fans them in.
    pool = new pg.Pool({ connectionString: config.databaseUrl, max: 5 });
  }
  return pool;
}

// `pool` is a proxy so callers can write pool.query / pool.connect / pool.end directly
// while the real Pool is still only created on first use.
const poolProxy = new Proxy({}, {
  get: (_, prop) => {
    const real = getPool();
    const value = real[prop];
    return typeof value === 'function' ? value.bind(real) : value;
  },
});

export { poolProxy as pool };

export function query(text, params) {
  return getPool().query(text, params);
}
