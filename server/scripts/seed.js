// CLI for `npm run seed`: resets and refills the demo account's sample data in DATABASE_URL. Safe to run again.
// It prints only the database name and host, never the user, password or the full URL.
import { config } from '../src/env.js';
import { checkSeedTarget } from '../src/seedTarget.js';

const check = checkSeedTarget(config.databaseUrl, process.env.SEED_ALLOW_REMOTE);
if (check.target) console.log(`Seeding ${check.target}…`);
if (!check.allowed) {
  console.error(check.message);
  process.exit(1); // before db.js is loaded, so nothing connects
}

// Imported only now: db.js throws without DATABASE_URL and creates the pool.
const { pool } = await import('../src/db.js');
const { runSeed } = await import('../src/seed.js');

try {
  const n = await runSeed(pool);
  console.log(`Seeded ${n.games} games, ${n.achievements} achievements, ${n.challenges} challenges, ${n.mods} mods in ${check.target}.`);
  await pool.end();
} catch (err) {
  console.error(err.message);
  await pool.end().catch(() => {});
  process.exit(1);
}
