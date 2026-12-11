// CLI for `npm run seed`: resets and refills the demo account's sample data in DATABASE_URL. Safe to run again.
import { pool } from '../src/db.js';
import { runSeed } from '../src/seed.js';

try {
  const n = await runSeed(pool);
  console.log(`Seeded ${n.games} games, ${n.achievements} achievements, ${n.challenges} challenges, ${n.mods} mods.`);
  await pool.end();
} catch (err) {
  console.error(err.message);
  await pool.end().catch(() => {});
  process.exit(1);
}
