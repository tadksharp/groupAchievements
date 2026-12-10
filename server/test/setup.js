// Runs before every test file. Points DATABASE_URL at the test database and refuses
// to continue unless that database name ends in _test, so tests can never touch dev data.
import { fileURLToPath } from 'node:url';

try {
  process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url)));
} catch {
  // No .env file: the variables may come from the real environment.
}

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl) {
  throw new Error('TEST_DATABASE_URL is not set');
}
const dbName = new URL(testUrl).pathname.slice(1);
if (!dbName.endsWith('_test')) {
  throw new Error(`Refusing to run tests: database "${dbName}" does not end in _test`);
}
process.env.DATABASE_URL = testUrl;
