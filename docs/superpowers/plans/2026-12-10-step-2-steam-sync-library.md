# Step 2: Steam Sync + Library View Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in Steam user can copy their owned games and achievement progress from the Steam Web API into Postgres, one game per request, and see their library with playtime and completion percentages.

**Architecture:** `steamApi.js` is the only file that talks to Steam (server-side, key from `STEAM_API_KEY`); it turns Steam's JSON into small plain objects and its failures into one `SteamApiError` type. `sync.js` writes those objects to Postgres with bulk `unnest` upserts inside a transaction. Two thin routers expose `POST /api/sync`, `POST /api/sync/:appId`, and `GET /api/games`. The React Library page reads `/api/games` and drives syncing one request at a time.

**Tech Stack:** as Step 1 (Node 26 ESM, Express 5, `pg`, React 19, React Router 7, Vite, `node:test`). No new dependencies.

**Spec:** `PROPOSAL.md` (approved, never edit) and `CLAUDE.md`. Schema: `server/migrations/001_initial_schema.sql` and `002_source_integrity_and_sync_columns.sql`.

## Global Constraints

- Stack is fixed. Allowed dependencies: server `express`, `pg`; client `react`, `react-dom`, `react-router-dom`, dev `vite`, `@vitejs/plugin-react`. Anything else: stop and report NEEDS_CONTEXT.
- ESM everywhere, plain `.js` on the server, `.jsx` on the client, no TypeScript. One global stylesheet, no UI framework.
- Every SQL statement uses `$1`-style parameters. Never build SQL by concatenating request or Steam data. No ORM.
- Never edit `PROPOSAL.md`, `CLAUDE.md`, or an existing migration file. This step needs no schema change; if you think it does, stop and report NEEDS_CONTEXT.
- The Steam Web API is called server-side only. `STEAM_API_KEY` never appears in a response, a log line, an error message, or client code.
- Sync one game per request (serverless time limits). No endpoint may loop over a user's whole library calling Steam.
- A private profile or a Steam failure produces a clear JSON message, never a crash or an HTML page. API errors are `{ "error": "<human readable message>" }`.
- Every sync route requires a signed-in user and acts only on `req.user`; never accept a SteamID or user id from the request.
- The author must explain every line: short, obvious code; a 1-3 line header comment per file; comment the why of anything non-obvious.
- Tests use `node:test` + `node:assert/strict` against the real local Postgres (`TEST_DATABASE_URL`), with HTTP tests through `startTestServer(app)`. Tests never call the real Steam: unit tests pass `fetchImpl`, route tests use `app.set('steamFetch', fake)` and reset it afterwards. Test output must be pristine.
- Commit after each task with a conventional message, directly on `main`, ending with the two attribution lines given in the dispatch. Do not push.

## Review Focus

1. Private profile (owned games hidden, or achievements hidden): sync answers 200 with `isPrivate: true` and the page explains how to fix it; nothing is deleted. → Tasks 1, 2, 4.
2. Steam down, slow, rate limiting, or rejecting the key: a JSON error with a specific message and status; the database is left unchanged (transaction). → Tasks 1, 2.
3. A game with no achievements, or one Steam has no stats for: sync succeeds with zero achievements and the card says "No achievements". → Tasks 1, 2, 4.
4. Syncing twice: no duplicate rows, counts unchanged, changed names/percentages updated. → Task 2.
5. A user asking to sync a game they do not own, a non-numeric app id, or the demo user syncing: 404 / 400 / 400 with clear messages, and Steam is never called. → Task 2.

---

## File Structure

```
server/src/steamApi.js          talks to Steam; returns plain objects; throws SteamApiError
server/src/sync.js              syncLibrary, syncGame: Steam objects -> Postgres
server/src/routes/sync.js       POST /api/sync, POST /api/sync/:appId
server/src/routes/games.js      GET /api/games
server/src/app.js               (modify) mount routers; error handler keeps 4xx statuses
server/test/steamFixtures.js    sample Steam JSON + fakeSteam() helper
server/test/steamApi.test.js  sync.test.js  games.test.js
client/src/lib/format.js        formatPlaytime, completionPercent
client/src/components/GameCard.jsx  ProgressBar.jsx
client/src/pages/Library.jsx    (rewrite)
client/src/auth/AuthContext.jsx (modify) expose refresh()
client/src/styles.css           (extend)
```

---

### Task 1: Steam Web API client

**Files:**
- Create: `server/src/steamApi.js`, `server/test/steamFixtures.js`, `server/test/steamApi.test.js`

**Interfaces:**
- Consumes: `config.steamApiKey` from `server/src/env.js`.
- Produces (all in `steamApi.js`; `fetchImpl` defaults to global `fetch`):
  - `class SteamApiError extends Error { kind }` with `kind` one of `'not_configured' | 'bad_key' | 'rate_limited' | 'unavailable'`.
  - `getPlayerSummary(steamId, fetchImpl) → Promise<{ displayName: string, avatarUrl: string | null } | null>` (`null` when Steam returns no player).
  - `getOwnedGames(steamId, fetchImpl) → Promise<Array<{ appId: number, name: string, iconUrl: string | null, playtimeMinutes: number }> | null>` (`null` when the games list is not visible).
  - `getGameSchema(appId, fetchImpl) → Promise<Array<{ apiName: string, name: string, description: string, hidden: boolean, iconUrl: string | null }>>` (`[]` when the game has no achievements).
  - `getGlobalPercentages(appId, fetchImpl) → Promise<Map<string, number>>` (api name → percent 0-100; empty Map when Steam has none).
  - `getPlayerAchievements(steamId, appId, fetchImpl) → Promise<Array<{ apiName: string, unlockedAt: Date | null }> | null>` (only unlocked ones; `[]` when the game has no stats; `null` when the profile hides them).
- Produces `steamFixtures.js`: the sample bodies below as named exports, and `fakeSteam(routes) → fetchImpl` where `routes` maps a URL substring (for example `'GetOwnedGames'`) to `{ status = 200, body }` or to a function `(url) => ({ status, body })`; the returned function has a `.calls` array of requested URL strings, answers unmatched URLs with status 404 and body `{}`, and its responses implement `status`, `ok`, `json()`, and `text()`.

Steam endpoints (all `GET` on `https://api.steampowered.com`, query string built with `URLSearchParams`, `key` added to every call):

| Function | Path | Params besides `key` |
|---|---|---|
| getPlayerSummary | `/ISteamUser/GetPlayerSummaries/v2/` | `steamids` |
| getOwnedGames | `/IPlayerService/GetOwnedGames/v1/` | `steamid`, `include_appinfo=1`, `include_played_free_games=1` |
| getGameSchema | `/ISteamUserStats/GetSchemaForGame/v2/` | `appid`, `l=english` |
| getGlobalPercentages | `/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/` | `gameid` |
| getPlayerAchievements | `/ISteamUserStats/GetPlayerAchievements/v1/` | `steamid`, `appid` |

Response shapes (use these as the fixtures):
```js
export const summaryBody = { response: { players: [{ steamid: '76561198000000001', personaname: 'Tad', avatarfull: 'https://avatars.steamstatic.com/abc_full.jpg' }] } };
export const ownedGamesBody = { response: { game_count: 2, games: [
  { appid: 620, name: 'Portal 2', playtime_forever: 754, img_icon_url: '2e478fc6874d06ae5baf0d147f6f21203291aa02' },
  { appid: 440, name: 'Team Fortress 2', playtime_forever: 0, img_icon_url: '' } ] } };
export const privateOwnedGamesBody = { response: {} };
export const schemaBody = { game: { gameName: 'Portal 2', availableGameStats: { achievements: [
  { name: 'ACH.SURVIVE_CONTAINER_RIDE', displayName: 'Wake Up Call', hidden: 0, description: 'Survive the manual override', icon: 'https://cdn.example/a.jpg', icongray: 'https://cdn.example/a_gray.jpg' },
  { name: 'ACH.SECRET', displayName: 'Secret', hidden: 1, icon: 'https://cdn.example/s.jpg', icongray: 'https://cdn.example/s_gray.jpg' } ] } } };
export const noAchievementsSchemaBody = { game: {} };
export const percentagesBody = { achievementpercentages: { achievements: [
  { name: 'ACH.SURVIVE_CONTAINER_RIDE', percent: '92.4' }, { name: 'ACH.SECRET', percent: 0.004 } ] } };
export const playerAchievementsBody = { playerstats: { steamID: '76561198000000001', gameName: 'Portal 2', success: true, achievements: [
  { apiname: 'ACH.SURVIVE_CONTAINER_RIDE', achieved: 1, unlocktime: 1300000000 },
  { apiname: 'ACH.SECRET', achieved: 0, unlocktime: 0 } ] } };
export const privateAchievementsBody = { playerstats: { error: 'Profile is not public', success: false } };  // HTTP 403
export const noStatsBody = { playerstats: { error: 'Requested app has no stats', success: false } };          // HTTP 400
```

Rules for `steamApi.js`:
- One internal helper `steamGet(path, params, fetchImpl) → Promise<{ status, body }>`. It throws `SteamApiError('not_configured')` before any request when `config.steamApiKey` is empty; uses `signal: AbortSignal.timeout(8000)`; throws `SteamApiError('unavailable')` when fetch rejects or the status is 500 or above; throws `SteamApiError('rate_limited')` on 429; parses the body as JSON and treats a non-JSON body as `{}`. It returns other statuses to the caller, because 403 and 400 mean different things per endpoint.
- A 401 or 403 that is not the "profile is not public" case below → `SteamApiError('bad_key')`.
- `getOwnedGames`: `response.games` missing → `null`. Icon URL is `https://media.steampowered.com/steamcommunity/public/images/apps/<appid>/<img_icon_url>.jpg`, or `null` when `img_icon_url` is empty. `playtime_forever` is already minutes.
- `getGameSchema`: read `game.availableGameStats.achievements`, default `[]`. `hidden` is `hidden === 1`; `description` defaults to `''` (Steam omits it for hidden achievements); `name` falls back to the api name when `displayName` is missing; `iconUrl` is `icon` or `null`.
- `getGlobalPercentages`: status other than 200 → empty Map (rarity is optional, do not fail the sync). `Number(percent)`; skip entries that are not finite; clamp to 0-100.
- `getPlayerAchievements`: status 403 with `playerstats.error` → `null`; status 400 → `[]`; status 200 → entries with `achieved === 1`, `unlockedAt` = `new Date(unlocktime * 1000)` or `null` when `unlocktime` is 0.
- Error messages must never contain the request URL (it holds the key).

- [ ] **Step 1: Write `steamFixtures.js` and the failing tests** in `steamApi.test.js`. Tests set `config.steamApiKey = 'test-key'` in `before` and restore the old value in `after` (`config` is a plain exported object).

```js
test('getOwnedGames maps appid, name, minutes and builds the icon URL', ...)       // exact objects for both games; empty icon hash → null
test('getOwnedGames sends key, steamid, include_appinfo and include_played_free_games', ...) // parse fake.calls[0] with new URL()
test('getOwnedGames returns null when the games list is hidden', ...)
test('getPlayerSummary returns name and avatar, or null when Steam knows no such player', ...) // players: [] → null
test('getGameSchema maps achievements; hidden ones get an empty description', ...)
test('getGameSchema returns [] for a game without achievements', ...)
test('getGlobalPercentages accepts string and number percents', ...)               // Map: 92.4 and 0.004
test('getGlobalPercentages returns an empty Map when Steam answers 403', ...)
test('getGlobalPercentages still rejects as unavailable on a 500', ...)
test('getPlayerAchievements returns only unlocked ones; unlocktime 0 gives null', ...) // add a fixture entry { achieved: 1, unlocktime: 0 }
test('getPlayerAchievements returns null for a private profile (403 + error)', ...)
test('getPlayerAchievements returns [] when the app has no stats (400)', ...)
test('a 403 without a playerstats error is a bad key', ...)                        // getOwnedGames with status 403 body {} → kind 'bad_key'
test('429 is reported as rate_limited', ...)
test('a network failure is reported as unavailable and the message hides the key', ...) // fetchImpl throws Error('connect ECONNREFUSED https://...key=test-key'); err.message must not include 'test-key'
test('a non-JSON body is treated as empty', ...)                                   // status 200, json() rejects → getOwnedGames null
test('with no STEAM_API_KEY every call rejects as not_configured without calling Steam', ...) // fake.calls.length === 0
```
Run `npm test`. Expected: FAIL (module not found).

- [ ] **Step 2: Implement `steamApi.js`.**
- [ ] **Step 3: Run `npm test`.** Expected: all pass (64 existing + the new ones).
- [ ] **Step 4: Commit** `feat: add Steam Web API client`

---

### Task 2: Sync logic and sync routes

**Files:**
- Create: `server/src/sync.js`, `server/src/routes/sync.js`, `server/test/sync.test.js`
- Modify: `server/src/app.js` (mount the router; error handler), `server/test/app.test.js` (one test)

**Interfaces:**
- Consumes: the five functions and `SteamApiError` from Task 1; `fakeSteam` and fixtures from `server/test/steamFixtures.js`; `pool`, `query` from `db.js`; `requireUser` from `middleware/auth.js`; `startTestServer`, `resetDatabase`, `cookieFrom` from test helpers. `req.user` is `{ id, steamId, displayName, avatarUrl, isDemo }`.
- Produces `sync.js`:
  - `syncLibrary(user, fetchImpl) → Promise<{ isPrivate: boolean, gameCount: number }>`
  - `syncGame(user, appId: number, fetchImpl) → Promise<{ isPrivate: boolean, achievementCount: number, unlockedCount: number } | null>` (`null` when the user does not own that game).
- Produces routes (router default-exported from `routes/sync.js`, mounted at `/api`, both behind `requireUser`):
  - `POST /api/sync` → 200 `{ isPrivate, gameCount }`
  - `POST /api/sync/:appId` → 200 `{ isPrivate, achievementCount, unlockedCount }`

`syncLibrary` steps: call `getPlayerSummary` and `getOwnedGames` together (`Promise.all`). Then in ONE transaction (`pool.connect()`, `BEGIN` … `COMMIT`, `ROLLBACK` on error, release in `finally`):
1. `UPDATE users SET display_name = $2, avatar_url = $3, library_synced_at = now() WHERE id = $1` (when the summary is `null`, set only `library_synced_at`). Truncate the name to 64 characters; an empty name keeps the old one.
2. If games is `null`, commit and return `{ isPrivate: true, gameCount: 0 }` (existing rows are kept).
3. Upsert all games in one statement using `unnest` (a library can hold thousands of games; one round trip, not thousands):
```sql
INSERT INTO games (kind, steam_appid, name, icon_url)
SELECT 'steam', t.appid, t.name, t.icon_url
  FROM unnest($1::int[], $2::text[], $3::text[]) AS t(appid, name, icon_url)
ON CONFLICT (steam_appid) DO UPDATE SET name = EXCLUDED.name, icon_url = EXCLUDED.icon_url
```
4. Upsert the user's ownership and playtime in one statement:
```sql
INSERT INTO user_games (user_id, game_id, playtime_minutes)
SELECT $1, g.id, t.minutes
  FROM unnest($2::int[], $3::int[]) AS t(appid, minutes)
  JOIN games g ON g.steam_appid = t.appid
ON CONFLICT (user_id, game_id) DO UPDATE SET playtime_minutes = EXCLUDED.playtime_minutes
```
Game names are truncated to 200 characters and an empty name becomes `App <appid>` (the schema's CHECK would reject both). Games the user no longer owns are left in place.

`syncGame` steps: look up the game with `SELECT g.id FROM games g JOIN user_games ug ON ug.game_id = g.id WHERE g.steam_appid = $1 AND g.kind = 'steam' AND ug.user_id = $2`; no row → return `null` without calling Steam. Call `getGameSchema`, `getGlobalPercentages`, `getPlayerAchievements` together. Then in ONE transaction:
1. Upsert achievements with `unnest($2::text[], $3::text[], $4::text[], $5::bool[], $6::text[], $7::numeric[])`, `source` always `'steam'`, `ON CONFLICT (game_id, api_name) DO UPDATE SET name, description, icon_url, hidden, global_pct` (all from `EXCLUDED`). `global_pct` is the Map value or `NULL`. Truncate `api_name` to 128 and `name` to 200.
2. When player achievements is not `null`: insert unlocks with `unnest($3::text[], $4::timestamptz[])` joined to `achievements` on `(game_id, api_name)`, `ON CONFLICT (user_id, achievement_id) DO NOTHING` (an unlock never changes, so repeating a sync changes nothing).
3. `UPDATE user_games SET last_synced_at = now() WHERE user_id = $1 AND game_id = $2`.
4. Return counts read from the database after the writes: `achievementCount` = achievements of that game, `unlockedCount` = the user's unlocked ones for that game; `isPrivate` = player achievements was `null`.

Route rules:
- Demo user (`req.user.isDemo`) → 400 `{ error: 'The demo account uses sample data and cannot sync with Steam' }`, checked before anything else.
- `:appId` must match `/^[1-9]\d{0,9}$/` and be at most 2147483647, else 400 `{ error: 'Invalid app id' }`.
- `syncGame` returned `null` → 404 `{ error: 'That game is not in your library. Sync your library first.' }`.
- `fetchImpl` is `req.app.get('steamFetch') ?? fetch` (same convention as the auth routes).
- `SteamApiError` is turned into JSON by one small function in the router: `not_configured` → 503 `Steam sync is not set up on this server yet`; `bad_key` → 502 `Steam rejected this server's API key`; `rate_limited` → 503 `Steam is rate limiting requests. Wait a minute and try again.`; `unavailable` → 502 `Steam did not respond. Try again in a moment.` Any other error is rethrown to the app's error handler.

`app.js` changes: mount `syncRouter` at `/api` beside the auth router. In the error handler, before the 500 branch: when `err.status` is an integer from 400 to 499, respond with that status and `{ error: 'Bad request' }` (Express sets it for things like a malformed percent-escape in a URL or an oversized body), without logging a stack.

- [ ] **Step 1: Write the failing tests** in `sync.test.js` (`before(resetDatabase)`; a local `signInSteamUser()` helper inserts a user row with steam_id `76561198000000001`, then a session through `createSession(userId)` from `sessions.js`, and returns the `sid=<token>` cookie string; `signInDemo()` posts to `/api/auth/demo`; `afterEach` resets `steamFetch` to `undefined`).

```js
test('POST /api/sync without a session is 401', ...)
test('POST /api/sync as the demo user is 400 and never calls Steam', ...)
test('POST /api/sync stores games, playtime, profile name and avatar', ...) // 200 { isPrivate:false, gameCount:2 }; games rows kind 'steam' appids 440,620; user_games playtime 754 and 0; users.display_name 'Tad', avatar set, library_synced_at not null
test('syncing the library twice does not duplicate and updates playtime', ...) // second fake returns playtime 800 → still 2 games rows, playtime 800
test('a private library answers isPrivate and keeps existing games', ...)   // { isPrivate:true, gameCount:0 }; user_games still 2 rows; library_synced_at updated
test('POST /api/sync/620 stores achievements, rarity and unlocks', ...)     // { isPrivate:false, achievementCount:2, unlockedCount:1 }; achievements source 'steam', hidden flag, global_pct '92.400' and '0.004'; one user_achievements row with unlocked_at 2011-03-13T07:06:40Z
test('syncing a game twice changes nothing', ...)                           // same counts; row counts unchanged
test('a second sync picks up a renamed achievement and a new unlock', ...)  // schema displayName changed + ACH.SECRET achieved with unlocktime 0 → name updated, unlockedCount 2, unlocked_at NULL for it
test('a game with no achievements syncs to zero and is marked synced', ...) // noAchievementsSchemaBody + noStatsBody(400) → { achievementCount:0, unlockedCount:0, isPrivate:false }; user_games.last_synced_at not null
test('hidden achievement progress answers isPrivate but still stores the schema', ...) // 403 privateAchievementsBody → { isPrivate:true, achievementCount:2, unlockedCount:<unchanged> }
test('a game the user does not own is 404 and never calls Steam', ...)      // /api/sync/999999
test('a non-numeric or oversized app id is 400', ...)                       // /api/sync/abc, /api/sync/0, /api/sync/99999999999
test('Steam being down is a 502 with a message and leaves the database unchanged', ...) // fake 500 on GetSchemaForGame; achievements count unchanged
test('a rate limit is a 503 with a message', ...)
test('a missing STEAM_API_KEY is a 503 saying sync is not set up', ...)     // set config.steamApiKey = '' for this test, restore after
test('one user cannot see or change another user\'s sync', ...)             // second Steam user syncs library with a different games list; first user's user_games untouched
```
And in `app.test.js`: `test('a malformed percent-escape in a URL is a JSON 400', ...)` → `GET /api/sync/%E0%A4%A` (or any route with a param) answers 400 `{ error: 'Bad request' }`; if Express 5 does not raise for that URL, use a JSON body larger than 100kb posted to `/api/auth/demo` and expect 413 `{ error: 'Bad request' }`. Use whichever Express actually produces, and say which in the report.

Run `npm test`. Expected: FAIL.

- [ ] **Step 2: Implement** `sync.js`, `routes/sync.js`, and the `app.js` changes.
- [ ] **Step 3: Run `npm test`.** Expected: all pass, output pristine.
- [ ] **Step 4: Commit** `feat: sync Steam library and per-game achievements`

---

### Task 3: `GET /api/games` (library with completion)

**Files:**
- Create: `server/src/routes/games.js`, `server/test/games.test.js`
- Modify: `server/src/app.js` (mount), `README.md`

**Interfaces:**
- Consumes: `query`, `requireUser`, test helpers.
- Produces: `GET /api/games` (behind `requireUser`) → 200
```json
{ "librarySyncedAt": "2026-12-10T18:00:00.000Z" | null,
  "games": [ { "appId": 620, "name": "Portal 2", "iconUrl": "https://…" | null,
               "playtimeMinutes": 754, "lastSyncedAt": "…" | null,
               "achievementCount": 51, "unlockedCount": 12 } ] }
```
Games are ordered by name (case-insensitive), then app id. The whole list is one aggregate query; write it exactly like this (this join-and-count is the kind of SQL the project is graded on, so keep the comments):

```sql
SELECT g.steam_appid, g.name, g.icon_url, ug.playtime_minutes, ug.last_synced_at,
       count(a.id)::int              AS achievement_count,
       -- count(column) skips NULLs, so this counts only achievements the user has unlocked
       count(ua.achievement_id)::int AS unlocked_count
  FROM user_games ug
  JOIN games g ON g.id = ug.game_id
  -- LEFT JOINs keep games that have no achievements yet (count 0)
  LEFT JOIN achievements a ON a.game_id = g.id
  LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = ug.user_id
 WHERE ug.user_id = $1 AND g.kind = 'steam'
 GROUP BY g.id, ug.playtime_minutes, ug.last_synced_at
 ORDER BY lower(g.name), g.steam_appid
```
`librarySyncedAt` comes from `SELECT library_synced_at FROM users WHERE id = $1`.

- [ ] **Step 1: Write the failing tests** in `games.test.js` (`before(resetDatabase)`; insert rows directly with SQL: two users, games Portal 2 (appid 620, 3 achievements), "apple game" (appid 10, no achievements), and a game only the second user owns; first user has unlocked 2 of Portal 2's achievements, second user 1).

```js
test('GET /api/games without a session is 401', ...)
test('lists only my games, ordered by name ignoring case', ...)            // ['apple game', 'Portal 2']
test('counts achievements and my unlocks per game', ...)                   // Portal 2: 3 and 2; apple game: 0 and 0
test('another user\'s unlocks do not count for me', ...)                   // second user sees Portal 2: 3 and 1
test('returns playtime, icon, lastSyncedAt and librarySyncedAt', ...)      // null before, ISO strings after an UPDATE
test('a user with no games gets an empty list', ...)                       // { librarySyncedAt: null, games: [] }
```
Run `npm test`. Expected: FAIL.

- [ ] **Step 2: Implement** the router and mount it.
- [ ] **Step 3: Run `npm test`.** Expected: all pass.
- [ ] **Step 4: README**: add `POST /api/sync`, `POST /api/sync/:appId`, `GET /api/games` to the API table with one line each, and a "Steam sync" section (4-8 lines): what is copied from which Steam call, why it is one game per request, what a private profile does, that `STEAM_API_KEY` is required and server-side only.
- [ ] **Step 5: Commit** `feat: add library endpoint with completion counts`

---

### Task 4: Library view

**Files:**
- Create: `client/src/lib/format.js`, `client/src/components/GameCard.jsx`, `client/src/components/ProgressBar.jsx`
- Modify: `client/src/pages/Library.jsx` (rewrite), `client/src/auth/AuthContext.jsx`, `client/src/styles.css`, `README.md`

**Interfaces:**
- Consumes: `api(path, { method, body })` and `ApiError { status, message }` from `client/src/api.js`; `useAuth()` from `AuthContext.jsx`; the three endpoints above.
- Produces `format.js`: `formatPlaytime(minutes) → string` (`0` → `'Never played'`; under 60 → `'45 min'`; otherwise hours with one decimal, `'12.6 h'`); `completionPercent(unlocked, total) → number` (integer 0-100, `0` when total is 0).
- Produces `AuthContext`: adds `refresh()` to the `useAuth()` value: re-runs `GET /api/me` and updates `user` (used when an API call answers 401 because the session expired, so `RequireAuth` sends the visitor to `/`).

Behavior:
- On mount, `GET /api/games`. While loading show "Loading your library…". On `ApiError` with status 401 call `refresh()`; on other errors show the message in a `role="alert"` box with a "Try again" button.
- **Toolbar** (hidden for the demo user): "Sync library" → `POST /api/sync`, then reload the list. When the answer has `isPrivate: true` show: "Steam did not share your games list. In Steam, open Edit Profile → Privacy Settings and set Game details to Public, then sync again." "Sync achievements" → for each game with `playtimeMinutes > 0`, never-synced games first, call `POST /api/sync/:appId` one at a time (never in parallel); show "Syncing 3 of 41: Portal 2", update that card's counts from the response as each finishes, and offer a "Stop" button that ends the loop after the current request. A failed game is counted and skipped; a 503 stops the loop and shows its message. At the end show "Synced 39 games, 2 failed." (omit the failed part when zero), plus the private-achievements message when any answer had `isPrivate`: "Steam did not share your achievement progress. Set Game details to Public in your Steam privacy settings."
- **Demo user:** instead of the toolbar show "The demo account uses sample data. Sample games arrive with the seed data in a later build step."
- **Never synced** (`librarySyncedAt` null, not demo): show a first-run panel "Sync your Steam library to get started" with the Sync library button.
- **Controls** above the grid: a text filter on game name (case-insensitive substring) and a sort `<select>`: Name (default), Most played, Highest completion, Lowest completion. Unsynced games sort last in the completion sorts. Show "Showing 12 of 240 games".
- **GameCard:** icon (32px `<img>` with `alt=""`, `loading="lazy"`; a plain placeholder box when `iconUrl` is null), name, playtime, then one of: a `ProgressBar` with "12 / 51 (24%)"; "No achievements" when synced and the count is 0; "Not synced yet" when `lastSyncedAt` is null. A small per-card "Sync" button (not for the demo user) syncs that one game and shows its own error inline.
- **ProgressBar:** a `<div role="progressbar" aria-valuenow aria-valuemin="0" aria-valuemax="100" aria-label>` with an inner fill whose width is the percent.
- Derive the filtered and sorted list during render from state (no copies of derived data in state). Keep `Library.jsx` readable: if it passes ~180 lines, move the bulk-sync loop into a `useBulkSync` hook in `client/src/lib/useBulkSync.js` and say so in the report.
- Responsive grid of cards (`repeat(auto-fill, minmax(260px, 1fr))`), using the existing CSS custom properties; visible focus styles; buttons disabled while their request runs.

- [ ] **Step 1: Implement** `format.js`, `ProgressBar.jsx`, `GameCard.jsx`, the `refresh()` addition, and the new `Library.jsx`.
- [ ] **Step 2: Verify.** `npm run build` succeeds with no warnings. Start both dev servers and, with curl through the Vite proxy (`http://localhost:5173/api/...`), confirm `GET /api/games` answers 401 when signed out and `{ librarySyncedAt: null, games: [] }` for the demo user. To exercise the page with data, insert a few games/achievements for the demo user into the DEV database with SQL (document the statements in the report, and delete those rows afterwards). If a browser tool is available, load `/library` and check the grid, filter, sort, and demo note; otherwise mark those as "needs browser check" in the report. Stop both dev servers and confirm ports 3000 and 5173 are free.
- [ ] **Step 3: README**: describe the Library view (what it shows, the two sync buttons, the privacy message) in the features section.
- [ ] **Step 4: Commit** `feat: add Library view with sync and completion`

---

### Task 5: Deploy and verify

Run by the controller.

- [ ] `npm test`, `npm run build`; `npx --yes vercel@latest deploy --prod --yes`; verify on the live URL: `/api/games` 401 signed out and an empty list for the demo user; `POST /api/sync` as demo → 400; if `STEAM_API_KEY` is not set in Vercel yet, note that real syncing is unverified.
- [ ] Push `main`.
