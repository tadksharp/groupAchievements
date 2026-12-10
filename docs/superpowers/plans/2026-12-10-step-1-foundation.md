# Step 1: Foundation (Scaffold, Schema, Auth, Deploy) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deployed skeleton of the Achievement Challenge Platform: React SPA + Express JSON API + Postgres with the full schema, where a visitor can sign in with Steam or as the demo user and sign out.

**Architecture:** npm workspaces monorepo with `client/` (Vite + React Router SPA) and `server/` (Express, JSON only). The server talks to Postgres through one module-level `pg` Pool with raw parameterized SQL. Sessions live in a `sessions` table; the browser holds only a random id in an httpOnly cookie. On Vercel the two workspaces deploy as two Services in one project: `/api/*` goes to Express, everything else to the SPA.

**Tech Stack:** Node 26 (ESM, `node:test`, `node --watch`, `process.loadEnvFile`), Express 5, `pg`, React 19, React Router 7, Vite. No other runtime dependencies.

**Spec:** `PROPOSAL.md` (approved, never edit) and `CLAUDE.md` (project rules). Read both.

## Global Constraints

- Stack is fixed: React + Vite + React Router, Express (JSON only, never renders pages), PostgreSQL via `pg` with raw parameterized SQL. No ORM. No UI framework. Plain CSS in one global stylesheet.
- Allowed dependencies, complete list. Server: `express`, `pg`. Client: `react`, `react-dom`, `react-router-dom`, dev `vite`, `@vitejs/plugin-react`. Anything else: stop and report NEEDS_CONTEXT. No `dotenv`, `cookie-parser`, `nodemon`, `supertest`, `passport-steam`, `express-session`.
- All packages are ESM (`"type": "module"`). Server code is plain `.js`, client is `.jsx`. No TypeScript.
- Every SQL statement uses `$1`-style parameters. Never build SQL by string concatenation with request data.
- Never edit `PROPOSAL.md`. Never edit a migration file after it is committed; add a new numbered one.
- Env vars: `DATABASE_URL`, `STEAM_API_KEY`, `SESSION_SECRET`, `APP_URL`, plus test-only `TEST_DATABASE_URL`. `.env` is never committed; `.env.example` stays current.
- Never trust a SteamID sent by the client. The only source of a SteamID is a `claimed_id` that Steam confirmed with `check_authentication`.
- API errors are JSON: `{ "error": "<human readable message>" }` with a fitting status code. No HTML error pages from `/api`.
- The code is graded and the author must explain every line: prefer short, obvious code. Each file starts with a 1-3 line comment saying what it is for. Comment the *why* of anything non-obvious (security checks especially).
- Tests use `node:test` + `node:assert/strict` against a real local Postgres named by `TEST_DATABASE_URL`. HTTP tests start the app with `app.listen(0)` and call it with global `fetch`.
- Commit after each task with a conventional message (`feat:`, `chore:`, `test:`). Work directly on `main`.

## Review Focus

1. Forged Steam return (bad `claimed_id`, wrong `op_endpoint`, wrong `return_to`, Steam says `is_valid:false`): no session is created, user lands on `/?error=steam_login_failed`. → Task 4 tests.
2. Steam unreachable or slow during verification: same failure redirect, no crash, no hung request (5 s timeout). → Task 4 tests.
3. Garbage, unknown, or expired session cookie: treated as signed out (`{ user: null }`), never a 500. → Task 3 tests.
4. A migration that fails halfway: its changes roll back, it is not recorded, earlier migrations stay applied, the runner exits non-zero. → Task 2 tests.
5. Malformed JSON body or unknown `/api` path: JSON 400 / JSON 404, not Express's HTML page. → Task 1 tests.

---

## File Structure

```
package.json                 workspaces + the five root scripts
.gitignore  .env.example  README.md  vercel.json (Task 6)
server/
  package.json
  index.js                   Vercel entry: export default app
  dev.js                     local entry: app.listen(PORT || 3000)
  src/env.js                 loads ../.env, exports config values
  src/app.js                 builds the Express app (no listen)
  src/db.js                  the single Pool + query()
  src/migrate.js             runMigrations(pool, dir)
  src/cookies.js             parse / serialize the session cookie
  src/sessions.js            create / look up / delete sessions
  src/middleware/auth.js     loadUser, requireUser
  src/steamOpenId.js         build login URL, verify assertion
  src/routes/auth.js         /api/auth/* and /api/me
  scripts/migrate.js         CLI for npm run migrate
  scripts/seed.js            stub until Step 6
  migrations/001_initial_schema.sql
  test/setup.js  test/helpers.js  test/*.test.js
client/
  package.json  vite.config.js  index.html
  src/main.jsx  src/App.jsx  src/api.js  src/styles.css
  src/auth/AuthContext.jsx  src/auth/RequireAuth.jsx
  src/components/Layout.jsx
  src/pages/Landing.jsx  src/pages/Library.jsx  src/pages/NotFound.jsx
```

---

### Task 1: Scaffold the monorepo, Express app shell, and Vite SPA shell

**Files:**
- Create: `package.json`, `.gitignore`, `.env.example`, `README.md`
- Create: `server/package.json`, `server/index.js`, `server/dev.js`, `server/src/env.js`, `server/src/app.js`, `server/scripts/seed.js`
- Create: `server/test/setup.js`, `server/test/helpers.js`, `server/test/app.test.js`
- Create: `client/package.json`, `client/vite.config.js`, `client/index.html`, `client/src/main.jsx`, `client/src/App.jsx`, `client/src/styles.css`, `client/src/components/Layout.jsx`, `client/src/pages/Landing.jsx`, `client/src/pages/Library.jsx`, `client/src/pages/NotFound.jsx`

**Interfaces:**
- Produces: `server/src/app.js` default-exports the Express `app` (never calls `listen`). `server/src/env.js` exports `config = { databaseUrl, steamApiKey, sessionSecret, appUrl, isProduction }`. `server/test/helpers.js` exports `startTestServer(app) → Promise<{ url, close }>` (listens on port 0; `url` like `http://127.0.0.1:54321`).
- Produces: root scripts `client-dev`, `server-dev`, `migrate`, `seed`, `test`, `build`.

- [ ] **Step 1: Root files**

`package.json`: `"private": true`, `"workspaces": ["client", "server"]`, scripts:
```json
{
  "client-dev": "npm run dev -w client",
  "server-dev": "npm run dev -w server",
  "migrate": "npm run migrate -w server",
  "seed": "npm run seed -w server",
  "test": "npm test -w server",
  "build": "npm run build -w client"
}
```
`.gitignore`: `node_modules`, `.env`, `.env.*` with `!.env.example`, `dist`, `.vercel`, `.superpowers`.
`.env.example` (comment each line with what it is for):
```
DATABASE_URL=postgres://postgres@localhost:5432/groupachievements
TEST_DATABASE_URL=postgres://postgres@localhost:5432/groupachievements_test
STEAM_API_KEY=
SESSION_SECRET=change-me-to-a-long-random-string
APP_URL=http://localhost:5173
```

- [ ] **Step 2: Server package and env**

`server/package.json` scripts: `"dev": "node --watch dev.js"`, `"migrate": "node scripts/migrate.js"`, `"seed": "node scripts/seed.js"`, `"test": "node --import ./test/setup.js --test --test-concurrency=1"`. Dependencies: `express` (^5), `pg`.

`server/src/env.js`: call `process.loadEnvFile(<repo root>/.env)` inside try/catch (the file does not exist on Vercel; real env vars win over the file). Export `config`. `appUrl` defaults to `http://localhost:5173` with any trailing slash removed. `isProduction` is `appUrl.startsWith('https://')`. Do not throw for missing vars here; modules that need one throw when used, with a message naming the variable.

`server/test/setup.js`: load the root `.env` the same way, then throw `Error('TEST_DATABASE_URL is not set')` if missing, throw if its database name does not end in `_test`, then set `process.env.DATABASE_URL = process.env.TEST_DATABASE_URL`. This guarantees tests can never touch the dev database.

`server/scripts/seed.js`: prints `Seed data arrives in build step 6.` and exits 0.

- [ ] **Step 3: Write the failing tests** in `server/test/app.test.js`

```js
test('GET /api/health returns ok', ...)            // 200, body { ok: true }
test('unknown /api path returns JSON 404', ...)    // GET /api/nope → 404, body { error: 'Not found' }, content-type json
test('malformed JSON body returns JSON 400', ...)  // POST /api/health, content-type application/json, body '{oops' → 400, body.error is a string
```
Run `npm test` from the repo root. Expected: FAIL (cannot find `../src/app.js`).

- [ ] **Step 4: Implement `server/src/app.js`, `server/index.js`, `server/dev.js`**

`app.js`: `express()`, `app.disable('x-powered-by')`, `express.json()`, `GET /api/health → { ok: true }`, then a catch-all for anything else under `/api` returning 404 `{ error: 'Not found' }`, then a 4-argument error handler: if `err.type === 'entity.parse.failed'` → 400 `{ error: 'Request body is not valid JSON' }`; otherwise log the error and send 500 `{ error: 'Something went wrong' }` (never leak `err.message` on a 500). Leave a clearly marked spot above the 404 handler where routers get mounted.
`index.js`: `import app from './src/app.js'; export default app;`
`dev.js`: imports app, listens on `process.env.PORT || 3000`, logs the URL.

- [ ] **Step 5: Run `npm test`.** Expected: 3 passing.

- [ ] **Step 6: Client shell**

`vite.config.js`: react plugin; `server.proxy = { '/api': 'http://localhost:3000' }` (so the browser sees one origin in dev and cookies just work).
`main.jsx`: `createRoot` + `<BrowserRouter><App /></BrowserRouter>`, imports `styles.css`.
`App.jsx` routes, all inside `<Layout>` (which renders a header with the app name "Achievement Challenges", a nav, and `<Outlet />`): `/` → `Landing`, `/library` → `Library`, `*` → `NotFound`. Navigation uses `<Link>`/`<NavLink>` only (no full-page reloads).
`Landing.jsx`: heading, one-paragraph pitch taken from PROPOSAL.md's overview, two disabled placeholder buttons "Sign in with Steam" and "Try the demo account" (Task 5 wires them).
`Library.jsx`: heading "Library" and the text "Your games will appear here after the first sync."
`styles.css`: one global stylesheet, dark theme using CSS custom properties on `:root` (`--bg`, `--surface`, `--text`, `--muted`, `--accent`, `--danger`), system font stack, responsive single column with `max-width: 1100px`. Keep it under ~120 lines; polish is Step 7.

- [ ] **Step 7: Verify the client.** Run `npm run build`. Expected: Vite build succeeds and writes `client/dist/index.html`.

- [ ] **Step 8: README.md** with sections: what the app is (2 sentences), Prerequisites (Node 22+, PostgreSQL), Setup (`npm install`, copy `.env.example` to `.env`, create the two databases, `npm run migrate`, run `npm run server-dev` and `npm run client-dev` in two terminals, open http://localhost:5173), Scripts table, Env vars table, and a "Schema" heading with "See `server/migrations/`" (Task 2 fills it in).

- [ ] **Step 9: Commit** `chore: scaffold client, server, and root scripts`

---

### Task 2: Database pool, migration runner, full schema

**Files:**
- Create: `server/src/db.js`, `server/src/migrate.js`, `server/scripts/migrate.js`, `server/migrations/001_initial_schema.sql`
- Modify: `server/test/helpers.js` (add `resetDatabase`), `README.md` (Schema section)
- Test: `server/test/migrate.test.js`, `server/test/schema.test.js`

**Interfaces:**
- Consumes: `config.databaseUrl` from `server/src/env.js`.
- Produces: `server/src/db.js` exports `pool` (the single module-level `pg.Pool`) and `query(text, params) → Promise<pg.Result>`. The pool is created lazily on first use and throws `Error('DATABASE_URL is not set')` if the variable is missing. Use `max: 5`.
- Produces: `server/src/migrate.js` exports `runMigrations(pool, dir = <server/migrations>) → Promise<string[]>` returning the file names it applied this run, in order.
- Produces: `server/test/helpers.js` exports `resetDatabase() → Promise<void>`: runs `DROP SCHEMA public CASCADE; CREATE SCHEMA public;` then `runMigrations(pool)`. Test files that touch the DB call it in `before()` and call `pool.end()` in a top-level `after()`.

- [ ] **Step 1: Write the failing runner tests** in `server/test/migrate.test.js`. Each test first drops and recreates the `public` schema, and points the runner at a temp directory (`fs.mkdtemp`) holding fixture `.sql` files it writes itself.

```js
test('applies migrations in filename order and records them', ...)
// files 002_b.sql (ALTER TABLE t ADD COLUMN b int) and 001_a.sql (CREATE TABLE t (a int))
// → returns ['001_a.sql','002_b.sql']; schema_migrations has exactly those 2 names
test('second run applies nothing', ...)            // returns []
test('a failing migration rolls back and is not recorded', ...)
// 001_ok.sql creates table ok_t; 002_bad.sql is "CREATE TABLE half (id int); SELECT * FROM does_not_exist;"
// → runMigrations rejects; schema_migrations has only 001_ok.sql; table "half" does not exist
test('ignores files that do not end in .sql', ...)
```
Run `npm test`. Expected: FAIL (module not found).

- [ ] **Step 2: Implement `db.js`, `migrate.js`, `scripts/migrate.js`**

Runner algorithm: take one client from the pool; `CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`; read applied names; list `*.sql` in `dir` sorted by name; for each unapplied file run `BEGIN`, the file's SQL, `INSERT INTO schema_migrations (name) VALUES ($1)`, `COMMIT`; on error `ROLLBACK` and rethrow with the file name in the message; always release the client.
CLI: runs `runMigrations(pool)`, prints `Applied: <name>` per file or `Nothing to migrate.`, ends the pool, exits 1 with the error message on failure.

- [ ] **Step 3: Run `npm test`.** Expected: runner tests pass.

- [ ] **Step 4: Write `server/migrations/001_initial_schema.sql`** exactly as below (comments included; they are part of what gets graded).

```sql
-- 001_initial_schema.sql
-- Full schema for the Achievement Challenge Platform: the 12 tables from
-- PROPOSAL.md plus `sessions` (serverless functions cannot keep sessions in memory).

CREATE TABLE users (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- 64-bit SteamID kept as text: it does not fit in a JavaScript number.
  steam_id     TEXT UNIQUE CHECK (steam_id ~ '^[0-9]{17}$'),
  display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 1 AND 64),
  avatar_url   TEXT,
  is_demo      BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Every real account has a SteamID; only the demo account may lack one.
  CHECK (is_demo OR steam_id IS NOT NULL)
);
-- At most one demo user can ever exist.
CREATE UNIQUE INDEX users_single_demo ON users (is_demo) WHERE is_demo;

CREATE TABLE sessions (
  -- HMAC-SHA256 of the random id in the cookie, so a leaked table cannot be replayed.
  id_hash    TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX sessions_user_id ON sessions (user_id);

CREATE TABLE games (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind           TEXT NOT NULL CHECK (kind IN ('steam', 'mod')),
  steam_appid    INTEGER UNIQUE,
  -- A mod's game row points at the Steam game it modifies.
  parent_game_id INTEGER REFERENCES games(id) ON DELETE CASCADE,
  name           TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  icon_url       TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (kind = 'steam' AND steam_appid IS NOT NULL AND parent_game_id IS NULL) OR
    (kind = 'mod'   AND steam_appid IS NULL     AND parent_game_id IS NOT NULL)
  )
);
CREATE INDEX games_parent_game_id ON games (parent_game_id);

CREATE TABLE mods (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  author_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The mod's own row in `games` (kind = 'mod'); its achievements hang off that row.
  game_id     INTEGER NOT NULL UNIQUE REFERENCES games(id) ON DELETE CASCADE,
  description TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX mods_author_id ON mods (author_id);

CREATE TABLE api_keys (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mod_id       INTEGER NOT NULL REFERENCES mods(id) ON DELETE CASCADE,
  -- SHA-256 of the key. The plaintext is shown once and never stored.
  key_hash     TEXT NOT NULL UNIQUE,
  -- First characters of the key, so the owner can tell keys apart in the dashboard.
  key_prefix   TEXT NOT NULL,
  label        TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ
);
CREATE INDEX api_keys_mod_id ON api_keys (mod_id);

CREATE TABLE link_tokens (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mod_id     INTEGER NOT NULL REFERENCES mods(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ
);
CREATE INDEX link_tokens_user_mod ON link_tokens (user_id, mod_id);

CREATE TABLE achievements (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  game_id     INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  source      TEXT NOT NULL CHECK (source IN ('steam', 'mod')),
  api_name    TEXT NOT NULL CHECK (length(api_name) BETWEEN 1 AND 128),
  name        TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  description TEXT NOT NULL DEFAULT '',
  icon_url    TEXT,
  hidden      BOOLEAN NOT NULL DEFAULT false,
  -- Percent of all players who have it (from Steam). NULL when unknown.
  global_pct  NUMERIC(5,2) CHECK (global_pct BETWEEN 0 AND 100),
  UNIQUE (game_id, api_name)
);

CREATE TABLE user_games (
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id          INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  playtime_minutes INTEGER NOT NULL DEFAULT 0 CHECK (playtime_minutes >= 0),
  last_synced_at   TIMESTAMPTZ,
  PRIMARY KEY (user_id, game_id)
);
CREATE INDEX user_games_game_id ON user_games (game_id);

CREATE TABLE user_achievements (
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_id INTEGER NOT NULL REFERENCES achievements(id) ON DELETE CASCADE,
  unlocked_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- One row per user and achievement: unlocking twice changes nothing.
  PRIMARY KEY (user_id, achievement_id)
);
CREATE INDEX user_achievements_achievement_id ON user_achievements (achievement_id);

CREATE TABLE challenges (
  id         INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  quote      TEXT NOT NULL DEFAULT '' CHECK (length(quote) <= 280),
  difficulty SMALLINT NOT NULL DEFAULT 3 CHECK (difficulty BETWEEN 1 AND 5),
  is_public  BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX challenges_creator_id ON challenges (creator_id);

CREATE TABLE challenge_items (
  id             INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  challenge_id   INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  -- RESTRICT: an achievement used by a challenge cannot be deleted out from under it.
  achievement_id INTEGER NOT NULL REFERENCES achievements(id) ON DELETE RESTRICT,
  position       INTEGER NOT NULL CHECK (position >= 0),
  note           TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  UNIQUE (challenge_id, achievement_id),
  -- Deferred so a reorder can swap positions inside one transaction.
  UNIQUE (challenge_id, position) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX challenge_items_achievement_id ON challenge_items (achievement_id);

CREATE TABLE challenge_tags (
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  tag          TEXT NOT NULL CHECK (tag = lower(tag) AND length(tag) BETWEEN 1 AND 30),
  PRIMARY KEY (challenge_id, tag)
);
CREATE INDEX challenge_tags_tag ON challenge_tags (tag);

CREATE TABLE challenge_participants (
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  PRIMARY KEY (challenge_id, user_id)
);
CREATE INDEX challenge_participants_user_id ON challenge_participants (user_id);
```

- [ ] **Step 5: Write schema tests** in `server/test/schema.test.js` (`before(resetDatabase)`). Use `assert.rejects` and check `err.code` (`23514` check violation, `23505` unique violation, `23503` foreign key violation).

```js
test('all 13 app tables exist', ...)                      // information_schema.tables in public = the 13 names + schema_migrations
test('achievements.source rejects anything but steam/mod', ...)        // 23514
test('user_achievements: second unlock with ON CONFLICT DO NOTHING inserts 0 rows', ...) // rowCount 1 then 0
test('user_achievements: plain duplicate insert is rejected', ...)     // 23505
test('a steam game needs an appid; a mod game needs a parent', ...)    // both 23514
test('a non-demo user needs a steam_id; steam_id must be 17 digits', ...) // 23514 twice
test('only one demo user can exist', ...)                 // 23505
test('challenge_items positions can be swapped inside a transaction', ...) // BEGIN; two UPDATEs swapping 0 and 1; COMMIT succeeds
test('deleting a user cascades to their sessions', ...)
test('challenge_tags rejects uppercase tags', ...)        // 23514
```

- [ ] **Step 6: Run `npm test`.** Expected: all pass. Then run `npm run migrate` against the dev database. Expected: `Applied: 001_initial_schema.sql`; a second run prints `Nothing to migrate.`

- [ ] **Step 7: README Schema section**: one line per table (name, purpose, key constraints), and a short "Migrations" note (numbered files, recorded in `schema_migrations`, never edited after running).

- [ ] **Step 8: Commit** `feat: add pg pool, migration runner, and full schema`

---

### Task 3: Sessions, demo login, `/api/me`, logout

**Files:**
- Create: `server/src/cookies.js`, `server/src/sessions.js`, `server/src/middleware/auth.js`, `server/src/routes/auth.js`
- Modify: `server/src/app.js` (mount the router and `loadUser`)
- Test: `server/test/cookies.test.js`, `server/test/auth.test.js`

**Interfaces:**
- Consumes: `query`, `pool` from `db.js`; `config` from `env.js`; `startTestServer`, `resetDatabase` from test helpers.
- Produces `cookies.js`: `SESSION_COOKIE = 'sid'`; `parseCookies(header: string | undefined) → Record<string,string>`; `sessionCookie(token: string, maxAgeSeconds: number) → string`; `clearedSessionCookie() → string`. Cookie attributes: `Path=/; HttpOnly; SameSite=Lax; Max-Age=<n>` plus `Secure` when `config.isProduction` (browsers refuse Secure cookies on plain-http origins other than localhost, so it follows `APP_URL`).
- Produces `sessions.js`: `SESSION_TTL_SECONDS = 604800` (7 days); `createSession(userId: number) → Promise<string>` (returns the plaintext token: `crypto.randomBytes(32).toString('hex')`; stores `HMAC-SHA256(config.sessionSecret, token)` hex as `id_hash`; throws `Error('SESSION_SECRET is not set')` if missing); `getSessionUser(token: string) → Promise<User | null>` (one JOIN query; ignores rows with `expires_at <= now()`); `deleteSession(token: string) → Promise<void>`.
- Produces: the `User` JSON shape used everywhere: `{ id: number, steamId: string | null, displayName: string, avatarUrl: string | null, isDemo: boolean }`.
- Produces `middleware/auth.js`: `loadUser(req, res, next)` sets `req.user` to a `User` or `null` and `req.sessionToken`; `requireUser(req, res, next)` sends 401 `{ error: 'Sign in required' }` when `req.user` is null.
- Produces `routes/auth.js`: default-exports an Express `Router` mounted at `/api`, plus named export `startSession(res, userId) → Promise<void>` (creates a session and sets the cookie; Task 4 reuses it).

Routes:
- `POST /api/auth/demo` → upserts the demo user with `INSERT INTO users (display_name, is_demo) VALUES ('Demo Player', true) ON CONFLICT (is_demo) WHERE is_demo DO UPDATE SET display_name = users.display_name RETURNING ...`, starts a session, responds 200 `{ user }`.
- `GET /api/me` → 200 `{ user }` where user is the `User` or `null`. Never 401: the SPA calls it on every load to find out.
- `POST /api/auth/logout` → deletes the session row if there is one, clears the cookie, responds 200 `{ ok: true }`. Works when already signed out.

- [ ] **Step 1: Write the failing tests**

`cookies.test.js`:
```js
test('parseCookies reads multiple cookies and decodes values', ...) // 'a=1; sid=abc%20d' → { a: '1', sid: 'abc d' }
test('parseCookies returns {} for undefined, empty, and junk input', ...) // undefined, '', ';;; =x; novalue'
test('sessionCookie sets HttpOnly, SameSite=Lax, Path=/ and Max-Age', ...)
```
`auth.test.js` (`before(resetDatabase)`; a small local helper extracts `sid=...` from the `set-cookie` header and sends it back as `cookie`):
```js
test('GET /api/me without a cookie returns { user: null }', ...)
test('POST /api/auth/demo signs in the demo user and sets an httpOnly cookie', ...) // body.user.isDemo === true, displayName 'Demo Player'; set-cookie matches /^sid=[0-9a-f]{64};/ and /HttpOnly/ and /SameSite=Lax/
test('GET /api/me with the cookie returns the demo user', ...)
test('demo login twice reuses the same user row', ...)          // same user.id; SELECT count(*) FROM users = 1
test('the sessions table stores a hash, not the cookie value', ...) // no sessions row has id_hash === token
test('POST /api/auth/logout deletes the session; the old cookie stops working', ...)
test('logout without a cookie still returns { ok: true }', ...)
test('a garbage cookie is treated as signed out', ...)           // cookie 'sid=not-a-real-token' and 'sid=%E0%A4%A' → 200 { user: null }
test('an expired session is treated as signed out', ...)         // UPDATE sessions SET expires_at = now() - interval '1 second'
test('requireUser answers 401 JSON when signed out', ...)        // build a tiny express app: loadUser, requireUser, handler
```
Run `npm test`. Expected: FAIL.

- [ ] **Step 2: Implement** the four modules and mount in `app.js`: `app.use(loadUser)` after `express.json()`, then `app.use('/api', authRouter)` before the 404 handler. `parseCookies` must not throw on a malformed percent-escape (fall back to the raw value). Express 5 forwards rejected promises from async handlers to the error handler, so no try/catch wrappers are needed in routes.

- [ ] **Step 3: Run `npm test`.** Expected: all pass.

- [ ] **Step 4: Manual check** with the dev server running (`npm run server-dev`):
```
curl -i -X POST http://localhost:3000/api/auth/demo -c cookies.txt
curl http://localhost:3000/api/me -b cookies.txt
```
Expected: a `Set-Cookie: sid=...; HttpOnly` header, then `{"user":{...,"isDemo":true}}`. Delete `cookies.txt` afterwards.

- [ ] **Step 5: Commit** `feat: add sessions table auth, demo login, /api/me, logout`

---

### Task 4: Steam OpenID 2.0 sign-in, by hand

**Files:**
- Create: `server/src/steamOpenId.js`
- Modify: `server/src/routes/auth.js`
- Test: `server/test/steamOpenId.test.js`, `server/test/steamAuth.test.js`

**Interfaces:**
- Consumes: `startSession(res, userId)` from `routes/auth.js`; `config.appUrl`; `query`.
- Produces `steamOpenId.js`:
  - `STEAM_OPENID_URL = 'https://steamcommunity.com/openid/login'`
  - `returnToUrl(appUrl) → string` = `${appUrl}/api/auth/steam/return`
  - `buildLoginUrl(appUrl) → string`: `STEAM_OPENID_URL` with query params `openid.ns=http://specs.openid.net/auth/2.0`, `openid.mode=checkid_setup`, `openid.return_to=<returnToUrl>`, `openid.realm=<appUrl>`, `openid.identity` and `openid.claimed_id` both `http://specs.openid.net/auth/2.0/identifier_select`.
  - `verifyAssertion(params: Record<string,string>, { appUrl, fetchImpl = fetch }) → Promise<string | null>`: resolves to the 17-digit SteamID, or `null` for any failure. Never throws.

`verifyAssertion` checks, in this order, returning `null` at the first failure:
1. `params['openid.mode'] === 'id_res'`.
2. `params['openid.op_endpoint'] === STEAM_OPENID_URL`.
3. `params['openid.return_to'] === returnToUrl(appUrl)` (stops an assertion made for another site being replayed here).
4. `params['openid.claimed_id']` matches `/^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/`, and `openid.identity` equals `openid.claimed_id`.
5. `openid.signed` (a comma list) includes all of `claimed_id`, `identity`, `return_to`, `response_nonce`, `op_endpoint` (otherwise Steam's signature would not cover the values we rely on).
6. POST to `STEAM_OPENID_URL` with `Content-Type: application/x-www-form-urlencoded`, body = every received `openid.*` param unchanged except `openid.mode=check_authentication`, with `signal: AbortSignal.timeout(5000)`. The response is key:value lines; require HTTP 200 and a line exactly `is_valid:true`. A thrown fetch (network error, timeout) → `null`.

Only params whose value is a string are used (Express gives arrays for repeated query keys: treat any non-string as failure).

Routes added to `routes/auth.js`:
- `GET /api/auth/steam` → 302 to `buildLoginUrl(config.appUrl)`.
- `GET /api/auth/steam/return` → `verifyAssertion(req.query, …)`. On `null`: 302 to `${appUrl}/?error=steam_login_failed`. On a SteamID: `INSERT INTO users (steam_id, display_name) VALUES ($1, $2) ON CONFLICT (steam_id) DO UPDATE SET steam_id = EXCLUDED.steam_id RETURNING id` with display name `Steam user <last 4 digits>` (the real profile name arrives with sync in Step 2), then `startSession`, then 302 to `${appUrl}/library`.
- So tests can fake Steam, the router reads the fetch implementation from `req.app.get('steamFetch') ?? fetch`.

These two routes answer with redirects instead of JSON because the browser navigates to them directly; that is how OpenID works and is the one deliberate exception to "JSON only". Say so in a comment.

- [ ] **Step 1: Write the failing tests**

`steamOpenId.test.js` — a `validParams()` helper builds a complete correct assertion for SteamID `76561198000000001` and `appUrl` `http://localhost:5173`; a `fakeFetch(body, status = 200)` helper records its calls.
```js
test('buildLoginUrl points at Steam with return_to and realm for this app', ...)
test('a valid assertion returns the SteamID', ...)                 // '76561198000000001'
test('verification POSTs every param back with mode=check_authentication', ...) // inspect the recorded body with URLSearchParams
test('rejects when Steam answers is_valid:false', ...)
test('rejects when Steam answers with a non-200 status', ...)
test('rejects when fetch throws (Steam unreachable or timed out)', ...)
test('rejects a claimed_id on another host', ...)                  // https://evil.example/openid/id/76561198000000001
test('rejects a claimed_id with extra characters or the wrong length', ...) // trailing '/x', 16 digits, 18 digits, http:// scheme
test('rejects when identity differs from claimed_id', ...)
test('rejects a wrong op_endpoint without calling Steam', ...)     // fakeFetch call count 0
test('rejects a return_to for a different site without calling Steam', ...)
test('rejects when openid.signed does not cover claimed_id', ...)
test('rejects mode=cancel', ...)
test('rejects array-valued params', ...)                           // 'openid.claimed_id': [valid, valid]
```
`steamAuth.test.js` (`before(resetDatabase)`; set `app.set('steamFetch', fake)`; use `fetch(..., { redirect: 'manual' })`):
```js
test('GET /api/auth/steam redirects to steamcommunity.com', ...)   // 302, location starts with STEAM_OPENID_URL
test('a verified return creates the user, sets the cookie, redirects to /library', ...) // then GET /api/me with the cookie → steamId '76561198000000001', isDemo false
test('a second login for the same SteamID reuses the user row', ...)
test('a rejected return redirects to /?error=steam_login_failed with no cookie and no user row', ...)
test('a SteamID in the query string alone signs nobody in', ...)   // GET /api/auth/steam/return?steamid=7656...&openid.mode=id_res → failure redirect
```
Run `npm test`. Expected: FAIL.

- [ ] **Step 2: Implement** `steamOpenId.js` and the two routes.

- [ ] **Step 3: Run `npm test`.** Expected: all pass.

- [ ] **Step 4: Commit** `feat: add hand-rolled Steam OpenID 2.0 sign-in`

---

### Task 5: Client sign-in flow

**Files:**
- Create: `client/src/api.js`, `client/src/auth/AuthContext.jsx`, `client/src/auth/RequireAuth.jsx`
- Modify: `client/src/main.jsx`, `client/src/App.jsx`, `client/src/components/Layout.jsx`, `client/src/pages/Landing.jsx`, `client/src/pages/Library.jsx`, `client/src/styles.css`, `README.md`

**Interfaces:**
- Consumes the API from Tasks 3-4: `GET /api/me → { user }`, `POST /api/auth/demo → { user }`, `POST /api/auth/logout → { ok }`, `GET /api/auth/steam` (browser navigation). `User = { id, steamId, displayName, avatarUrl, isDemo }`.
- Produces `api.js`: `class ApiError extends Error { status }`; `api(path, { method = 'GET', body } = {}) → Promise<any>`: fetches `/api${path}` with `credentials: 'same-origin'`, JSON-encodes `body` when given, parses the JSON response, throws `ApiError(data.error ?? 'Request failed', status)` on non-2xx, and throws `ApiError('Could not reach the server', 0)` on a network failure. Every later view uses this one function.
- Produces `AuthContext.jsx`: `<AuthProvider>` and `useAuth() → { user, loading, error, loginDemo(), logout() }`. On mount it calls `api('/me')`. `loading` is true until that first call settles.
- Produces `RequireAuth.jsx`: renders `<Outlet />` when signed in, a "Loading…" line while `loading`, otherwise `<Navigate to="/" replace />`.

- [ ] **Step 1: Implement `api.js`, `AuthContext.jsx`, `RequireAuth.jsx`**; wrap `<App />` in `<AuthProvider>` in `main.jsx`; in `App.jsx` put `/library` inside a `<Route element={<RequireAuth />}>`.

- [ ] **Step 2: Landing page.** "Sign in with Steam" is a plain `<a href="/api/auth/steam">` styled as a button (the one intentional full-page navigation: OpenID has to leave the site). "Try the demo account" calls `loginDemo()` then `navigate('/library')`, is disabled while the request runs, and shows the `ApiError` message in an `role="alert"` element on failure. When the URL has `?error=steam_login_failed` show: "Steam sign-in did not complete. Please try again, or use the demo account." A signed-in visitor to `/` is redirected to `/library`.

- [ ] **Step 3: Layout and Library.** Header shows nav links only when signed in, the user's `displayName` (with a "Demo" badge when `isDemo`), and a "Sign out" button that calls `logout()` and navigates to `/`. Library greets the user by name above the placeholder text.

- [ ] **Step 4: Verify.** `npm run build` succeeds. Then with `npm run server-dev` and `npm run client-dev` both running, exercise in a browser at http://localhost:5173 and record each result in the report: (a) demo button lands on `/library` showing "Demo Player"; (b) refreshing `/library` stays signed in; (c) "Sign out" returns to `/` and visiting `/library` redirects to `/`; (d) `/?error=steam_login_failed` shows the message; (e) with the API server stopped, the demo button shows "Could not reach the server"; (f) the Steam link reaches Steam's sign-in page (do not sign in). If no browser tool is available, verify (a)-(c) through the Vite proxy with `curl` against `http://localhost:5173/api/...` and say so.

- [ ] **Step 5: README**: add "Signing in" (Steam and demo), and the API table so far (`/api/health`, `/api/auth/steam`, `/api/auth/steam/return`, `/api/auth/demo`, `/api/auth/logout`, `/api/me`).

- [ ] **Step 6: Commit** `feat: add client sign-in flow with Steam and demo login`

---

### Task 6: Deploy to Vercel + Neon

Run by the controller with the user, not handed to a fresh implementer: it needs the user's Vercel and Neon accounts and creates public infrastructure.

**Files:**
- Create: `vercel.json`
- Modify: `README.md` (Deployment section), possibly `server/index.js`

- [ ] **Step 1: Read Vercel's current docs** for Services (`https://vercel.com/docs/services`) and Express (`https://vercel.com/docs/frameworks/backend/express`) and confirm the config below against them. Services is in beta: if it does not work for an npm-workspaces repo, fall back to the documented single-project Express + static build setup and record why.

```json
{
  "services": {
    "client": { "root": "client", "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] },
    "server": { "root": "server" }
  },
  "rewrites": [
    { "source": "/api/(.*)", "destination": { "service": "server" } },
    { "source": "/(.*)", "destination": { "service": "client" } }
  ]
}
```

- [ ] **Step 2: Link the project and set env vars** on Vercel for Production and Preview: `DATABASE_URL` (Neon **pooled** connection string), `SESSION_SECRET` (new random 32 bytes hex), `APP_URL` (the production URL, https, no trailing slash), `STEAM_API_KEY` (empty until the user has one; not used in Step 1).
- [ ] **Step 3: Run the migration against Neon** from the local machine with `DATABASE_URL` set to the Neon string for that one command.
- [ ] **Step 4: Deploy**, then verify on the live URL: `/api/health` → `{ "ok": true }`; demo login from the landing page; refresh on `/library` (SPA deep link works); Steam sign-in round trip with the user's own account; sign out.
- [ ] **Step 5: README Deployment section** (what Services does, env vars, how migrations get run against Neon) and commit `chore: deploy to Vercel with Neon Postgres`.
