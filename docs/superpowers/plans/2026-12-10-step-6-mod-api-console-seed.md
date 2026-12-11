# Step 6: Mod Achievement API, Test Console, Seed Data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A mod can unlock its achievements for a player and read that player's status through a public API authenticated by a mod API key plus the player's link token; a Test Console page simulates a mod calling that API; `npm run seed` fills the demo account with sample games, achievements, challenges and a sample mod so every feature can be used without Steam.

**Architecture:** `/api/v1/*` is the only part of the API that does not use the session cookie: each request carries the key and the token in headers, both are looked up by their SHA-256 hash, and an unlock is one `INSERT … ON CONFLICT DO NOTHING` followed by the shared completion stamp in the same transaction. Rate limiting is a fixed-window counter per key stored in a new `api_rate_limits` table (migration 003, approved by the author), because serverless instances share no memory. The seed is one re-runnable script that removes its own earlier data and inserts everything again in one transaction.

**Tech Stack:** as Steps 1-5 (Node 26 ESM, Express 5, `pg`, React 19, React Router 7, Vite, `node:test`, `node:crypto`). No new dependencies.

**Spec:** `PROPOSAL.md` (approved, never edit) and `CLAUDE.md`. Schema: `server/migrations/001_initial_schema.sql`, `002_source_integrity_and_sync_columns.sql`.

## Global Constraints

- Stack is fixed. Allowed dependencies: server `express`, `pg`; client `react`, `react-dom`, `react-router-dom`, dev `vite`, `@vitejs/plugin-react`. Anything else: stop and report NEEDS_CONTEXT.
- ESM everywhere, plain `.js` on the server, `.jsx` on the client, no TypeScript. One global stylesheet (`client/src/styles.css`; new classes go at the end and every class used in JSX must exist), no UI framework. SPA only: navigation uses React Router, never a full-page reload.
- Every SQL statement uses `$1`-style parameters and is a fixed string. No ORM.
- Never edit `PROPOSAL.md`, `CLAUDE.md`, or an existing migration file. The only schema change in this step is the new migration `003_api_rate_limits.sql` in Task 1 (approved by the author); if you think another is needed, stop and report NEEDS_CONTEXT.
- `/api/v1/*` never reads the session cookie or `req.user`: the caller is identified only by the key and the token. A presented key or token is never logged, never echoed in a response, and never placed in a URL. It is type- and format-checked before it is hashed.
- Mod unlocks use `INSERT ... ON CONFLICT DO NOTHING`, so repeat calls change nothing (CLAUDE.md).
- API errors are `{ "error": "<human readable message>" }` with the right status; never an HTML page, never a raw database message.
- The author must explain every line: short, obvious code; a 1-3 line header comment per file; comment the why of anything non-obvious (especially in SQL).
- Server tests use `node:test` + `node:assert/strict` against the real local Postgres through `startTestServer(app)`; client logic tests are plain `node:test` files in `client/test/`. `npm test` at the repo root runs both. Test output must be pristine. No test prints a plaintext key or token.
- `README.md` is the living doc: update the API table, setup and feature notes in the task that changes them.
- Commit after each task with a conventional message, directly on `main`, ending with the two attribution lines given in the dispatch. Do not push.

## Decisions this plan makes

- **Headers:** `Authorization: Bearer <mod key>` and `X-Link-Token: <link token>` on both endpoints.
- **One message per failed credential,** whatever the reason (missing, malformed, unknown, revoked, token of another mod): `Missing or invalid API key` / `Missing or invalid link token`, both 401. The key is checked first.
- **An unlock does not require the player to own the parent game** (unlocks are trust-based, as PROPOSAL says; the player linked the mod on purpose).
- **`/status` returns `apiName`, `name`, `unlocked`, `unlockedAt` only**: never a description (a key can be extracted from a mod, so descriptions of hidden achievements would leak).
- **Rate limit: 60 requests per minute per API key, counted in Postgres** (`api_rate_limits`, one row per key, fixed window). One atomic upsert both counts the request and decides, so simultaneous requests and separate serverless instances all share the same count.
- **Sample data is fictional**: sample games use Steam app ids from 2000000001 upward (far above real ids) and names that do not claim to be real games, with no icons. Sample users have 17-digit SteamIDs starting with zeros, which Steam never issues.
- **The seed resets the demo account**: it deletes every challenge created by the demo and sample users and every mod they authored, then recreates the sample set. Data of real Steam users is not touched, except that challenge items pointing at a deleted sample achievement are removed.
- **No secret is seeded in plaintext.** The Test Console creates a fresh key and token through the signed-in routes and keeps them in React state.

## Review Focus

1. Credentials: a revoked key, a revoked token, a token issued for a different mod, a key for a different mod, a malformed or missing header, an array or object where a string is expected: 401 with the fixed message, nothing unlocked, never a 500. → Task 1.
2. Repeat and concurrent unlocks: the second call answers 200 with `newlyUnlocked: false` and the original `unlockedAt`; two simultaneous calls leave one row. → Task 1.
3. An unlock that completes a challenge stamps `completed_at` for that player in the same transaction, and only for that player. → Task 1.
4. A key can only unlock its own mod's achievements: an `apiName` that exists in another mod, or a Steam achievement's `apiName`, answers 404. → Task 1.
5. The seed can run twice in a row, and after real users have used the sample data (joined a sample challenge, put a sample mod achievement in their own challenge), without an error and without touching their other data. → Task 2.

---

## File Structure

```
server/migrations/003_api_rate_limits.sql
server/src/rateLimit.js          countRequest(db, keyId, { limit, windowSeconds }) (one upsert)
server/src/routes/v1.js          POST /api/v1/unlock, GET /api/v1/status
server/src/seedData.js           the sample data as plain objects
server/src/seed.js               runSeed(pool) (re-runnable)      server/scripts/seed.js   CLI wrapper
server/test/rateLimit.test.js  v1.test.js  seed.test.js
client/src/lib/modApi.js         callModApi({ method, path, key, token, body }) → { status, body }
client/src/pages/TestConsole.jsx client/src/components/ConsoleLog.jsx
```

---

### Task 1: `/api/v1/unlock`, `/api/v1/status`, rate limit

**Files:**
- Create: `server/migrations/003_api_rate_limits.sql`, `server/src/rateLimit.js`, `server/src/routes/v1.js`, `server/test/rateLimit.test.js`, `server/test/v1.test.js`
- Modify: `server/src/app.js`, `server/test/schema.test.js` / `migrate.test.js` where they list tables or migrations, `README.md` (schema section)

**Interfaces:**
- Consumes: `hashSecret` (`secrets.js`), `stampCompletions` (`completions.js`), `query`, `inTransaction` (`db.js`).
- Produces migration `003_api_rate_limits.sql` (comment every column):
```sql
CREATE TABLE api_rate_limits (
  key_id        INTEGER PRIMARY KEY REFERENCES api_keys(id) ON DELETE CASCADE,
  window_start  TIMESTAMPTZ NOT NULL DEFAULT now(),
  request_count INTEGER NOT NULL DEFAULT 1 CHECK (request_count >= 1)
);
```
- Produces `rateLimit.js`: `countRequest(db, keyId, { limit, windowSeconds }) → Promise<{ allowed: boolean, retryAfterSeconds: number }>` (`db` is anything with `.query`). One statement: `INSERT … VALUES ($1, now(), 1) ON CONFLICT (key_id) DO UPDATE` that, when the stored window is older than `windowSeconds`, starts a new window (`window_start = now()`, `request_count = 1`) and otherwise adds one, `RETURNING request_count` and the whole seconds left in the window (`ceil`, at least 1). `allowed = request_count <= limit`. Comment why one statement: the row lock taken by the upsert makes simultaneous requests count one after another.
- Produces `routes/v1.js`: the default router and `export const RATE_LIMIT = { limit: 60, windowSeconds: 60 }`. Tests may lower it through `app.set('v1RateLimit', { limit: 2, windowSeconds: 60 })` (the router uses `req.app.get('v1RateLimit') ?? RATE_LIMIT`), the same way `steamFetch` is injected.

**Authentication (one function used by both routes), in this order:**
1. Key: the `Authorization` header must be exactly `Bearer ` + a string matching `/^modkey_[A-Za-z0-9_-]{32}$/`; then `UPDATE api_keys SET last_used_at = now() WHERE key_hash = $1 AND revoked_at IS NULL RETURNING id, mod_id` (one statement both authenticates and records the use). No row → 401 `Missing or invalid API key`.
2. Rate limit on the key's id → 429 `Too many requests. Try again in N seconds.` with a `Retry-After: N` header.
3. Token: `X-Link-Token` must match `/^link_[A-Za-z0-9_-]{32}$/`; then a lookup by `token_hash` **and** `mod_id = <the key's mod>` and `revoked_at IS NULL`, returning the player's `user_id`. No row → 401 `Missing or invalid link token`.

**Routes:**
| Route | Success | Errors |
|---|---|---|
| `POST /api/v1/unlock` body `{ "achievement": "<apiName>" }` | 200 `{ achievement: { apiName, name }, newlyUnlocked: boolean, unlockedAt }` | 401 ×2; 429; 400 `Send { "achievement": "<API name>" }` when the body is not an object or `achievement` is not a non-empty string of at most 64 characters; 404 `This mod has no achievement with that API name` |
| `GET /api/v1/status` | 200 `{ mod: { id, name }, player: { displayName }, achievements: [{ apiName, name, unlocked, unlockedAt }] }` ordered by achievement id | 401 ×2; 429 |

Unlock, in one transaction: find the achievement by `(game_id = the mod's game, source = 'mod', api_name)`; `INSERT INTO user_achievements (user_id, achievement_id) VALUES … ON CONFLICT DO NOTHING RETURNING unlocked_at`; when a row came back it is new, so call `stampCompletions(client, { userId })`; otherwise read the existing `unlocked_at`. Both responses set `Cache-Control: no-store`.

- [ ] **Step 1: migration 003 and `rateLimit.test.js`** against the test database: allows `limit` requests then refuses; `retryAfterSeconds` is between 1 and `windowSeconds`; a window older than `windowSeconds` (move `window_start` back with an UPDATE in the test) starts again at 1; keys are independent; ten simultaneous calls with `limit: 5` allow exactly five; deleting the key removes its row (cascade). Update the schema/migration tests that enumerate tables. Fail, implement, pass.
- [ ] **Step 2: `v1.test.js`** (helpers: create a user, a Steam game, a mod with two achievements, a key and a token by inserting rows with `newSecret`/`hashSecret`). Unlock: 200 with `newlyUnlocked: true`, the row exists for the token's player; again → `newlyUnlocked: false` and the same `unlockedAt`; two at the same moment (`Promise.all`) → one row, both 200; `last_used_at` is set on the key; unknown `apiName` → 404; another mod's `apiName` → 404; a Steam achievement's `apiName` → 404; body `[]`, `{}`, `{ achievement: 5 }`, a 65-character name → 400. Credentials (each for both routes, asserting nothing was unlocked): no `Authorization`; `Bearer` + garbage; a well-formed unknown key; a revoked key; `Authorization` sent as `Basic …`; no token; a revoked token; a token for a different mod; a different mod's key with this mod's token → 401 with the exact message. The session cookie of a signed-in user is ignored (a request with only a cookie → 401). Completion: a challenge whose last missing item is the mod achievement gets `completed_at` for that player after the unlock, and another participant's row stays NULL. Status: lists both achievements with the player's own `unlocked`, no `description` key anywhere in the JSON text, another player's unlocks do not show. Rate limit: with `app.set('v1RateLimit', { limit: 2, windowSeconds: 60 })` the third call → 429 with `Retry-After`, and a different key is unaffected. No response body contains the key, the token or a hash.
- [ ] **Step 3: implement `routes/v1.js`**, mount at `/api` in `app.js` **before** the JSON 404; `npm test` passes.
- [ ] **Step 4: README** — a "Mod Achievement API" section for mod authors: the two endpoints, headers, bodies, every status and message, the rate limit (and that it is counted in the database so it holds across serverless instances), idempotency, and two copy-paste `curl` examples with placeholder secrets; the API table rows.
- [ ] **Step 5: Commit** `feat: add the public mod achievement API with rate limiting`.

---

### Task 2: Seed data

**Files:**
- Create: `server/src/seedData.js`, `server/src/seed.js`, `server/test/seed.test.js`
- Modify: `server/scripts/seed.js` (the existing stub or script: make it call `runSeed(pool)`, print one summary line, and end the pool), `client/src/lib/messages.js` and the pages that use `DEMO_LIBRARY_MESSAGE`, `README.md`

**Interfaces:**
- Produces `seed.js`: `runSeed(pool) → Promise<{ games, achievements, challenges, mods }>` (counts inserted). Everything runs in one transaction (`BEGIN`/`COMMIT` on one client; `ROLLBACK` on error).
- `seedData.js` exports plain arrays (no SQL): games, achievements per game, users, mods, challenges with items, joins and unlocks, written so a reader can see the whole sample world at a glance.

**The sample world (exact requirements; names are the implementer's choice but must read as fictional sample data):**
1. Users: the demo user (reuse the row with `is_demo`, creating it exactly as `POST /api/auth/demo` does if missing); "Sample Author" (`steam_id` `00000000000000001`); "Sample Player" (`00000000000000002`); "Sample Rival" (`00000000000000003`).
2. Four Steam-kind games with app ids 2000000001-2000000004, `icon_url` NULL. Three are in the demo library with `last_synced_at` set and different playtimes; the fourth is owned only by Sample Author. Each has 6-10 achievements with varied `global_pct` (some under 5, some over 60, at least one NULL), at least one `hidden` with an empty description, all `icon_url` NULL. `users.library_synced_at` is set for the demo user.
3. Demo unlocks: a different share of each library game (one game fully unlocked, one about half, one none), with `unlocked_at` values spread over past dates and one NULL (unknown time).
4. Mods: a sample mod **owned by the demo user** on demo game 1 with 4 achievements, one hidden with a description; a second mod owned by Sample Author on demo game 2 with 2 achievements. One API key row per mod created with `newSecret('modkey')` whose plaintext is discarded (the demo mod also gets one revoked key), so the dashboard has content; no link tokens.
5. Challenges (difficulties covering 1-5; at least two tags each used by two or more challenges; public unless stated):
   - A. by Sample Author, items from two demo-library games, demo **not** joined, demo has some of the items.
   - B. by Sample Author, demo joined, in progress (for example 2 of 5).
   - C. by Sample Author, demo joined and already complete.
   - D. by Sample Author, includes an item from game 4 (not in the demo library).
   - E. by Sample Author, mixed: Steam items the demo user has **plus** the demo mod's achievements, demo joined, with **exactly one** mod achievement not yet unlocked, so one Test Console unlock completes it.
   - F. by the demo user, public, with items.
   - G. by the demo user, private, with items.
   - Sample Player and Sample Rival join several of A-E (so "N joined" is above 1) with their own unlocks, one of them complete in one challenge.
6. Finish with `stampCompletions(client, {})`; never write `completed_at` by hand.

**Reset (start of the same transaction), in this order:** delete challenges created by the demo and sample users; delete `challenge_items` that point at achievements of games about to be deleted (other users' challenges), then for those challenges run `clearStaleCompletions`; delete the `games` rows of mods authored by the demo and sample users; delete the sample Steam games (app id ≥ 2000000001); delete the three sample users (not the demo user); delete the demo user's `user_games`, `user_achievements`, `challenge_participants`, `link_tokens`. Comment why each step is needed and why the order matters (`ON DELETE RESTRICT` on `challenge_items.achievement_id`).

- [ ] **Step 1: `seed.test.js`**: after `runSeed` — each numbered requirement above is asserted through the real API where possible (sign in with `POST /api/auth/demo`; `GET /api/games` shows three games with the expected unlocked counts; `GET /api/challenges` lists A-F but not G and no empty challenge; `GET /api/challenges?joined=1` shows B, C, E with C `completedAt` set and E not; `/filters` has a tag with count ≥ 2; the demo mod's detail has 4 achievements and 2 keys, one revoked; challenge D has an item with `inLibrary: false`). Running `runSeed` a second time succeeds and gives the same counts and no duplicates. Re-run safety: a real user (created in the test) who joined challenge B, made their own challenge containing a demo-mod achievement and a sample-game achievement, and owns an unrelated game: after a second `runSeed` their account, their unrelated game and their challenge still exist (the challenge without the removed items), and nothing errors. One unlock through `POST /api/v1/unlock` of E's missing achievement (create a key and token in the test) completes E. Fail, then implement.
- [ ] **Step 2: implement `seedData.js`, `seed.js`, the CLI**; tests pass; run `npm run seed` twice against the local dev database and record the summary lines.
- [ ] **Step 3: demo wording**: `DEMO_LIBRARY_MESSAGE` becomes "The demo account uses sample data and cannot sync with Steam. If the library is empty, the sample data has not been loaded yet." and is shown only where the demo library is actually empty; with games present the demo user sees the normal Library, Game Detail and picker (without sync buttons, as today).
- [ ] **Step 4: README** — setup step `npm run seed`, what it creates, that it is re-runnable and resets the demo account, the fictional-data note.
- [ ] **Step 5: Commit** `feat: add re-runnable seed data for the demo account`.

---

### Task 3: Mod Test Console

**Files:**
- Create: `client/src/lib/modApi.js`, `client/test/modApi.test.js`, `client/src/pages/TestConsole.jsx`, `client/src/components/ConsoleLog.jsx`
- Modify: `client/src/App.jsx`, `client/src/components/Layout.jsx`, `client/src/pages/ModDetail.jsx` (a link to the console for this mod), `client/src/pages/ChallengeDetail.jsx` (demo/mod wording of the sync help line), `client/src/styles.css`, `README.md`

**Interfaces:**
- Consumes: `/api/mods`, `/api/mods/:id`, `POST /api/mods/:id/keys`, `POST /api/link-tokens`, the Task 1 API; `useApiLoad`, `api`, `useAuth`.
- Produces `modApi.js`:
  - `callModApi({ method, path, key, token, body }) → Promise<{ status, body }>`: a plain `fetch` to `/api/v1` + `path` with the two headers (and JSON body for POST), **without** credentials (`credentials: 'omit'`, to show the API does not need the session); never throws for an HTTP error; a network failure resolves to `{ status: 0, body: { error: 'Could not reach the server' } }`.
  - `curlFor({ method, path, body, origin }) → string`: the equivalent `curl` command with the placeholders `$MOD_KEY` and `$LINK_TOKEN` in place of the secrets (pure; tested).
- Route `/console` → `TestConsole` (inside `RequireAuth`), optional `?mod=<id>` preselects a mod. Nav link "Test console" after "Mods".

**Behavior:**
- `<h1>Mod test console</h1>` and a short explanation: "This page plays the part of a game mod. It calls the public mod API with an API key and your link token, exactly as a real mod would."; for the demo user also: "The demo account is shared: if your key or token stops working, someone else replaced it. Create a new one."
- Step 1 "Mod": a select of all mods (own first). Changing it clears the key, token and log.
- Step 2 "API key": a password-type input to paste a key, and, when the chosen mod is the user's own, a "Create a key for me" button (`POST /api/mods/:id/keys` with label `Test console`) that fills the input; a 409 shows the server message with a link to the mod page. For someone else's mod: "Only the mod's author can create keys. Paste one if you have it."
- Step 3 "Link token": a password-type input and a "Generate a link token for me" button (`POST /api/link-tokens`), with the note "This replaces any link token you already have for this mod."
- Step 4 "Call the API": a select of the mod's achievements (name and `apiName`) plus an "other API name" text input for testing a 404; buttons "Send unlock" and "Get status", disabled until a key and a token are present or while a call runs.
- `ConsoleLog`: newest first, each entry: time, method and path, the `curlFor` command in a `<pre>`, the status with a plain-words label (200 OK, 401 Unauthorized, 404 Not found, 429 Too many requests, 0 No response), and the pretty-printed JSON body in a `<pre>`. A "Clear log" button. At most 20 entries are kept.
- After a successful unlock: a line "Unlocked. Open a challenge that uses this achievement to see your progress change." with a link to `/challenges/mine`.
- Secrets live only in component state: never in the URL, `localStorage`, the log, or the `curl` text.
- `ChallengeDetail` help line: for the demo user "The demo account cannot sync with Steam. Mod achievements unlock through the Test console."; for others append "Mod achievements unlock when the mod reports them."

- [ ] **Step 1: `modApi.test.js`** for `curlFor` (GET status; POST unlock with a JSON body and correct quoting; the placeholders appear and no secret parameter exists) and for `callModApi` with a stubbed `globalThis.fetch` (headers sent, `credentials: 'omit'`, HTTP error returned not thrown, network failure → status 0). Fail, implement, pass.
- [ ] **Step 2:** the page, the log component, routes, nav, the two wording changes, CSS.
- [ ] **Step 3:** hand-trace and record: no mods at all; a stranger's mod (no create-key button); create key at the 5-key limit; generate token; unlock 200 then again (newlyUnlocked false); unlock with the "other" name → 404 entry; status; a revoked key → 401 entry; switching mods clears secrets and log; 401 from the session routes → `refresh()`.
- [ ] **Step 4:** README — a "Mod Test Console" walkthrough for graders (demo login → Mods → sample mod → console → unlock the last achievement of challenge E → see it complete).
- [ ] **Step 5:** `npm test`, `npm run build` clean. **Commit** `feat: add the Mod Test Console`.

---

### Task 4 (controller): verify, deploy, seed production, push

- [ ] `npm test`, `npm run build`; run migration 003 against production; deploy; run the seed against production; on the live site as the demo user: library shows three games; browse lists the sample challenges; create a key and a token through the session routes, `POST /api/v1/unlock` for challenge E's missing achievement → 200 `newlyUnlocked: true`, again → `false`, `GET /api/v1/status` 200, challenge E `completedAt` set; bad key → 401; re-run the seed to restore. Push `main`.
