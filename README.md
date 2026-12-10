# Achievement Challenge Platform

A web app where players sync their Steam achievements and build shareable challenges that can span multiple games. Mod authors can also define custom achievements through a public API and reward players for finishing their content.

## Prerequisites

- Node 22 or newer (developed on Node 26)
- PostgreSQL

## Setup

1. `npm install`
2. Copy `.env.example` to `.env` and fill in the values.
3. Create two databases: `groupachievements` (dev) and `groupachievements_test` (tests).
4. `npm run migrate`
5. In two terminals, run `npm run server-dev` and `npm run client-dev`.
6. Open http://localhost:5173

## Scripts

| Script | What it does |
| --- | --- |
| `npm run client-dev` | Vite dev server for the React app (port 5173, proxies `/api` to the server) |
| `npm run server-dev` | Express API with auto-restart (port 3000) |
| `npm run migrate` | Applies new SQL files from `server/migrations/` |
| `npm run seed` | Loads demo data (arrives in build step 6) |
| `npm test` | Runs the server tests against the test database |
| `npm run build` | Builds the client into `client/dist/` |

## Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string (Neon pooled URL in production) |
| `TEST_DATABASE_URL` | Test database; its name must end in `_test` |
| `STEAM_API_KEY` | Steam Web API key (server-side only) |
| `SESSION_SECRET` | Long random string for session security |
| `APP_URL` | Public URL of the site, e.g. `http://localhost:5173` |

## Signing in

- **Steam**: the "Sign in with Steam" link goes to `/api/auth/steam`, which sends the browser to Steam's OpenID 2.0 page. Steam sends it back to `/api/auth/steam/return`; the server checks the response with Steam (`check_authentication`), creates a session, and redirects to `/library`. On failure you land on `/?error=steam_login_failed`.
- **Demo**: "Try the demo account" calls `POST /api/auth/demo` and signs in as "Demo Player" without Steam. That user is created on the first demo login (seed data arrives in build step 6).
- The session is an httpOnly cookie holding a random id; the client asks `GET /api/me` on page load to learn who is signed in. "Sign out" calls `POST /api/auth/logout`.

**Security notes**: sessions live in Postgres and only an HMAC of the cookie value is stored. The cookie is httpOnly and SameSite=Lax (Secure when `APP_URL` is https). Steam assertions are verified with `check_authentication`. A short-lived `steam_state` cookie ties the Steam return to the browser that started the login, so a captured return URL cannot sign someone else in.

## API

All responses are JSON, and errors look like `{ "error": "message" }`. The exceptions are `GET /api/auth/steam` and `GET /api/auth/steam/return`, which answer with redirects because the browser navigates to them.

| Route | What it does |
| --- | --- |
| `GET /api/health` | Server liveness check |
| `GET /api/auth/steam` | Redirects the browser to Steam to sign in |
| `GET /api/auth/steam/return` | Steam sends the browser back here; verifies, creates a session, redirects |
| `POST /api/auth/demo` | Signs in as the demo user; returns `{ user }` |
| `POST /api/auth/logout` | Ends the session; returns `{ ok: true }` |
| `GET /api/me` | Returns `{ user }`, or `{ user: null }` when signed out |

## Schema

Defined in `server/migrations/001_initial_schema.sql`, amended by `002_source_integrity_and_sync_columns.sql`.

- `users`: Steam accounts and the one demo account. `steam_id` unique, 17 digits; only the demo user may lack one. `library_synced_at` is when the owned-games list was last fetched from Steam (NULL = never).
- `sessions`: server-side login sessions. Primary key is a hash of the cookie id; cascades with the user.
- `games`: Steam games and mod games (`kind`). A steam game needs `steam_appid`; a mod game needs `parent_game_id`.
- `mods`: a mod and its author; one-to-one with its `games` row (`game_id` unique).
- `api_keys`: mod API keys, stored as a unique SHA-256 hash; `revoked_at` revokes.
- `link_tokens`: tokens linking a player to a mod, hashed and revocable.
- `achievements`: Steam and mod achievements together. `source` is `steam` or `mod`; unique on (`game_id`, `api_name`). `source` must match the game's `kind`, enforced by a composite foreign key (`game_id`, `source`) to `games (id, kind)`. `global_pct` has three decimals.
- `user_games`: games a user owns, with playtime (>= 0). Primary key (`user_id`, `game_id`).
- `user_achievements`: unlocks. Primary key (`user_id`, `achievement_id`), so repeat unlocks are no-ops with `ON CONFLICT DO NOTHING`. `unlocked_at` NULL means unlocked, time unknown.
- `challenges`: a user's challenge. Difficulty 1-5, quote up to 280 characters.
- `challenge_items`: achievements in a challenge, ordered by `position`. Unique per achievement and per position (position check is deferred so reorders can swap).
- `challenge_tags`: lowercase tags, 1-30 characters.
- `challenge_participants`: who joined a challenge; `completed_at` set on completion.

### Migrations

Migrations are numbered `.sql` files in `server/migrations/`. `npm run migrate` applies each new one in a transaction and records it in `schema_migrations`. Never edit a migration after it has run; add a new numbered file instead. Applied so far: 001 (initial schema), 002 (source integrity and sync columns).
