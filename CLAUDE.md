# CLAUDE.md

Achievement challenge platform for CS 2610. **PROPOSAL.md is the approved spec. Never edit it.** README.md is the living doc; update it whenever features, setup, or the schema change.

## Stack (fixed; do not swap anything)
- `client/`: React + Vite + React Router. SPA only, client-side routing, no full-page reloads. Plain CSS (CSS modules or one global stylesheet); no UI framework unless I approve it.
- `server/`: Express, JSON only. The server never renders pages.
- PostgreSQL through `pg` with raw parameterized SQL. No ORM: the SQL is part of what's being graded.
- Hosting: Vercel (Express as a serverless function) + Neon Postgres. Check Vercel's current docs for how to deploy Express rather than guessing.

## Scripts (root package.json)
`npm install` · `npm run migrate` · `npm run client-dev` · `npm run server-dev` · `npm run seed`

## Database
- Migrations: numbered plain `.sql` files in `server/migrations/`, applied by a small runner that records each one in a `schema_migrations` table. Never edit a migration after it has run; add a new one instead.
- Use foreign keys, `NOT NULL`, `UNIQUE`, and `CHECK` constraints. Let Postgres enforce the rules.
- One `achievements` table for both Steam and mod achievements (`source` column, `CHECK (source IN ('steam','mod'))`).
- `user_achievements` is unique on (user, achievement); mod unlocks use `INSERT ... ON CONFLICT DO NOTHING`, so repeat calls change nothing.
- Sessions are stored in a `sessions` table, because serverless functions can't keep sessions in memory. The cookie holds only a random session id: httpOnly, secure, sameSite=lax.
- Neon in serverless: use the pooled connection string and keep a single `pg` Pool at module level.

## Auth
- Steam sign-in is OpenID 2.0, implemented by hand (no passport-steam). Verify every login by POSTing the returned params to Steam with `openid.mode=check_authentication`, then pull the SteamID from `claimed_id` with a strict regex. Never trust a SteamID sent by the client.
- Demo login (`POST /api/auth/demo`) signs in as the seeded demo user.
- Mod API keys and player link tokens: generate with `crypto.randomBytes`, store only a SHA-256 hash, show the plaintext once. Keys can be revoked (`revoked_at`).
- Every route that edits a mod or challenge checks that the signed-in user owns it.

## Steam Web API
- Server-side only. The key lives in the `STEAM_API_KEY` env var and never reaches the client.
- `GetOwnedGames` (with `include_appinfo`), `GetSchemaForGame`, `GetPlayerAchievements`, `GetGlobalAchievementPercentagesForApp`.
- Sync one game per request (serverless time limits). A private profile returns empty or error responses: show a clear message, don't crash.

## Env vars
`DATABASE_URL`, `STEAM_API_KEY`, `SESSION_SECRET`, `APP_URL`. Keep `.env.example` current; never commit `.env`.

## Build order (one week)
1. Scaffold, migration runner, full schema (mod tables included), Steam login and demo login, deployed to Vercel
2. Steam sync + Library view
3. Game Detail view + Challenge Editor
4. Challenge Browse / Detail / join / progress
5. Mod Dashboard, API keys, link tokens
6. `/api/v1/unlock` + `/api/v1/status`, Mod Test Console, seed data
7. Polish, error states, README

## How to work with me
- I have to explain every line of this project, so after each feature, briefly explain the key decisions and any concepts I might not know.
- Keep changes small and focused. Tell me what to run to verify each one (curl commands, psql queries, pages to click through).
- Ask before adding a dependency or changing the schema in a way that goes past PROPOSAL.md.
- Stretch features (ratings/comments, leaderboards, AI suggestions) come only after the core is deployed and working.
