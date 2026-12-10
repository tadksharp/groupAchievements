// Test helper: start the Express app on a random free port so tests can call it with fetch.
import { pool } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';

export function startTestServer(app) {
  return new Promise((resolve) => {
    // Port 0 asks the OS for any free port.
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

// Turn a Set-Cookie response header into the `sid=...` pair a browser would send back.
export const cookieFrom = (res) => res.headers.get('set-cookie').split(';')[0];

// Wipe the test database and rebuild the full schema from the real migrations.
export async function resetDatabase() {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await runMigrations(pool);
}
