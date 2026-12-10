// CLI for `npm run migrate`: applies any pending migrations to DATABASE_URL.
import { pool } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';

try {
  const applied = await runMigrations(pool);
  if (applied.length === 0) console.log('Nothing to migrate.');
  for (const name of applied) console.log(`Applied: ${name}`);
  await pool.end();
} catch (err) {
  console.error(err.message);
  await pool.end().catch(() => {});
  process.exit(1);
}
