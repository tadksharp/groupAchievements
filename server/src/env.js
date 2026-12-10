// Loads the repo-root .env (if present) and exposes settings as one `config` object.
// Missing vars do not throw here; the module that needs one throws when it is used.
import { fileURLToPath } from 'node:url';

try {
  // On Vercel there is no .env file; real environment variables always win over the file.
  process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url)));
} catch {
  // No .env file: fine.
}

// Remove a trailing slash so we can safely append paths like `${appUrl}/api/...`.
const appUrl = (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');

export const config = {
  databaseUrl: process.env.DATABASE_URL,
  steamApiKey: process.env.STEAM_API_KEY,
  sessionSecret: process.env.SESSION_SECRET,
  appUrl,
  // https means we are deployed, which is when cookies must be marked secure.
  isProduction: appUrl.startsWith('https://'),
};
