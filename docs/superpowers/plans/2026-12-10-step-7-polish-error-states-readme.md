# Step 7: Polish, Error States, README — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the review backlog that affects a grader or a real user, add a demo-only "reset sample data" action, and make README.md a complete, accurate guide to the finished project.

**Architecture:** No new subsystems. Task 1 hardens the server (one new route, `POST /api/demo/reset`, that calls the existing `runSeed`). Task 2 fixes client error states and accessibility basics and adds the reset button. Task 3 rewrites the README against the finished code. Task 4 is the controller's verify/deploy.

**Tech Stack:** Express 5, `pg` (raw SQL), React 19, React Router 7, Vite, `node:test`. No new dependencies. No schema change (no new migration).

**Spec:** `PROPOSAL.md` (never edit) and `CLAUDE.md`.

## Global Constraints

- ESM everywhere; `.jsx` on the client; no TypeScript. One global stylesheet, no UI framework. SPA only.
- Allowed dependencies: server `express`, `pg`; client `react`, `react-dom`, `react-router-dom`, dev `vite`, `@vitejs/plugin-react`. Nothing else.
- Every SQL statement is a fixed parameterized string. Never edit a file in `server/migrations/`. No schema change in this step.
- Never edit `PROPOSAL.md` or `CLAUDE.md`. Never print or commit `.env` or any secret; a key or token is never logged, including by tests.
- `STEAM_API_KEY` stays server-side. Every route that edits a mod or challenge checks ownership.
- The author must explain every line: short, obvious code; a 1-3 line header comment per file; comment the why of anything non-obvious.
- Polish means small, local changes. Do not restructure working code, rename files, or convert pages to a different data-loading pattern. Nobody can open the UI in a browser, so every client change must be traceable by reading.
- Each backlog item below was written against older code. Before changing anything, check whether it is already fixed; if so, write "already fixed at <file:line>" in the report and move on.
- Tests: server tests use the local test database through the existing helpers; client logic tests are plain `node:test` files in `client/test/`. Test output must be pristine. `npm test` and `npm run build` from the repo root must pass with no warnings.

## Decisions this plan makes

- **Demo reset:** `POST /api/demo/reset`, session required, demo account only, calls `runSeed(pool)`. Cooldown 120 seconds measured from the demo user's `library_synced_at` (the seed is the only thing that sets it for the demo user; it must be set to the current time by the seed). No schema change.
- **Sync cooldown:** a library sync at most once every 60 seconds per user, a game sync at most once every 30 seconds per (user, game), answered with 429 and `Retry-After`. Measured from the existing `users.library_synced_at` and `user_games.last_synced_at`.
- **Sessions:** signing in deletes that user's expired sessions; nothing else is purged (no scheduled job).
- **Not done (dropped, with reason):** converting Library, GameDetail and the editor to `useApiLoad` (a blind refactor of pages nobody has seen in a browser); pagination; a login-CSRF state cookie for Steam OpenID (documented as a known limitation); leave-with-unsaved-changes guard; a smaller JSON body limit for `/api/v1`; per-(key, token) rate limiting.

## Review Focus

- A demo visitor pressing "Reset sample data" twice, or two visitors pressing it at once: one reset runs, the other gets a clear 429 or waits; nobody gets a 500.
- A non-demo user calling the reset route directly: 403, nothing changes.
- The sync cooldown must not break the Library's "sync all games" loop (it syncs different games one after another) and must not block the first sync of a new user.
- Steam returning odd shapes (non-array lists, duplicate entries, empty names): a clear error or a skipped entry, never a 500 from a raw `TypeError` or a constraint violation.
- README: a grader with a fresh clone and no Steam key reaches a working app with sample data using only the README.

---

### Task 1: Server hardening and the demo reset

**Files:**
- Create: `server/src/routes/demo.js`, `server/test/demoReset.test.js`
- Modify: `server/src/app.js`, `server/src/seed.js` (only if the demo user's `library_synced_at` is not set to the current time), `server/src/seedTarget.js`, `server/src/routes/v1.js`, `server/src/routes/sync.js` (and the sync helpers it uses), `server/src/steamApi.js`, `server/src/routes/auth.js`, tests next to each

**Interfaces:**
- Produces: `POST /api/demo/reset` → 200 `{ ok: true }`; 401 when signed out (the app's usual 401); 403 `{ error: "Only the demo account can reset the sample data" }`; 429 `{ error: "The sample data was reset less than two minutes ago. Try again shortly." }` with a `Retry-After` header in seconds. Task 2 calls it.
- Produces: `POST /api/sync/library` and the per-game sync route answer 429 `{ error: "Synced a moment ago. Try again in <n> seconds." }` with `Retry-After` inside the cooldown.

- [ ] **Step 1: Demo reset.** Tests first (`demoReset.test.js`): signed out → 401; a normal user → 403 and the sample world is untouched; the demo user → 200, the sample world exists (use the counts `runSeed` returns or count games with the sample app ids), and the demo session still works afterwards; a second call straight away → 429 with `Retry-After` between 1 and 120; two calls at once → exactly one 200 and one 429 (the check and the seed must not race: take the same advisory lock the seed uses, or do the check inside the seed's transaction — choose the simpler one and explain it in a comment). Then implement `routes/demo.js` and mount it. If the seed backdates the demo user's `library_synced_at`, change it to the current time and adjust the seed tests.
- [ ] **Step 2: Sync cooldown.** Tests first, using the existing fake Steam helper: a second library sync inside 60 s → 429 and no Steam request made; a second sync of the same game inside 30 s → 429; a different game right after → 200; a first-ever sync is never blocked. Implement with fixed SQL against the existing timestamp columns. Constants named `LIBRARY_COOLDOWN_SECONDS = 60`, `GAME_COOLDOWN_SECONDS = 30`.
- [ ] **Step 3: Steam response guards** (`steamApi.js`, sync): a list that is not an array is treated as a Steam error (the existing `SteamApiError`), entries that are null or lack an app id / API name are skipped, duplicate app ids or API names inside one response are de-duplicated before the upsert (last one wins), games are upserted in app-id order (so two syncs lock rows in the same order), a missing persona name falls back to the stored display name. One test per guard using the fake Steam helper.
- [ ] **Step 4: Sessions.** Signing in (Steam and demo) deletes that user's sessions whose expiry has passed, in the same request, with one fixed DELETE. Logout sets its cookie the same way login does (consistent helper). Test: an expired session row for the user is gone after a new login; a live one is kept.
- [ ] **Step 5: Public API and seed leftovers.** `GET /api/v1/unlock`, `POST /api/v1/status` and other wrong methods on those two paths → 405 `{ error: "Method not allowed" }` with an `Allow` header; the `/api/v1` router is mounted before the session loader so a mod request never does a session lookup (JSON parsing still applies); the app-wide "not valid JSON" 400 and the 413 for `/api/v1` paths also carry `Cache-Control: no-store`; `checkSeedTarget` refuses a URL that has a `host` or `hostaddr` query parameter; in `v1.test.js` and `seed.test.js` the lock-holding tests run `ROLLBACK` on the holding connection before releasing it. Tests for the 405s, the header and the refused URL.
- [ ] **Step 6: Small backlog, each checked first** (see the "already fixed" rule): `api` error paths that can answer 500 when a row disappears between two statements in `routes/challenges.js` (answer 404); `completionPercent`-style rounding on the server if any; comments named in the ledgers as inaccurate (`challengeQueries.js` header, `routes/challenges.js` `findChallengeFor`, `db.js` `inTransaction`); test hooks shadowed by local names (`before`/`after`) renamed.
- [ ] **Step 7:** `npm test` from the repo root passes with clean output. Commit: `feat: add the demo reset, sync cooldown and server hardening`.

### Task 2: Client error states, accessibility basics and the reset button

**Files:**
- Create: `client/src/components/ResetSampleData.jsx`
- Modify: pages and components named below, `client/src/styles.css`, `client/src/lib/format.js` (or wherever the percentage is computed), tests in `client/test/`

**Interfaces:**
- Consumes: `POST /api/demo/reset` (Task 1), 429 with a message from the sync routes.

- [ ] **Step 1: Reset button.** `ResetSampleData` renders only for the demo user: a button "Reset sample data"; pressing it shows, in place, "This restores the sample games, challenges and mods for everyone using the demo account." with "Yes, reset" and "Cancel" (no browser dialog). On success it calls an `onDone` prop; an error (including the 429 text) shows with `role="alert"`; buttons are disabled while the request runs. Show it on the Library page (after a reset the page reloads its data) and on the Test Console (after a reset the mod list reloads and the selection clears). Any pure logic gets a `node:test` test.
- [ ] **Step 2: Error and loading states.** Each checked first:
  - `AuthContext`: a failed initial `/me` shows "Could not reach the server." with a "Try again" button instead of an endless or blank state; a signed-in visitor does not see the Landing page flash before `/me` resolves.
  - Sign out is disabled while its request runs.
  - Library: a 401 on the games load cannot leave "Loading…" forever; a synced but empty library says "No games found in your Steam library."; the private-profile text is not shown twice; "Sync achievements" is disabled when there is nothing to sync; pressing Stop shows "Stopping…" until the loop ends; a sync 429 shows the server's message; a 503 during the bulk sync still shows the progress counts.
  - Percentages use `Math.floor` so 199 of 200 is 99%, never 100%; a game with no achievements sorts last in "Lowest completion".
  - Game Detail: an invalid app id shows the back link, not "Try again"; no empty `<p>` for an empty description; one back link on the not-found state.
  - Challenge Detail: leaving does not flash "Loading challenge…"; a 404 on join replaces the stale challenge with the not-found state; the item list shows position numbers.
  - Pages built on `useApiLoad`: when a quiet reload fails, show "Could not refresh. The page may be out of date." with a "Try again" button (the data stays on screen).
  - Test Console: a mod that no longer exists shows "This mod no longer exists." and a button that clears the selection and reloads the mod list.
- [ ] **Step 3: Accessibility basics.** Loading and result-count lines get `role="status"`; heading levels go h1 → h2 → h3 without skipping on every page; `AchievementRow` omits "Rarity unknown" for mod achievements; `SecretBox` moves focus to the secret when it appears; hints are tied to their inputs with `aria-describedby`; `.visually-hidden` resets margin, padding and border; after removing or moving a challenge item, focus goes to a sensible neighbour (the moved row's button, or the list heading).
- [ ] **Step 4:** For every change, write a one-line hand trace in the report (what the user does, what renders). `npm test` and `npm run build` pass with no warnings. Commit: `feat: polish client error states and add the sample data reset`.

### Task 3: README

**Files:**
- Modify: `README.md`

- [ ] **Step 1:** Read `PROPOSAL.md`, `CLAUDE.md`, the whole README, the three migrations, `server/src/app.js` and every route file, `client/src/App.jsx`. Then restructure the README into this order, keeping accurate existing text and cutting repetition: what the project is (two sentences) and the live URL; feature tour by page (one short paragraph each, in the order a grader would click: Landing and sign-in, Library, Game Detail, Challenges browse/detail/join, My Challenges and the editor, Mods and the mod dashboard, Test Console); quick start from a fresh clone (prerequisites, install, create the databases, `.env`, migrate, seed, run both dev servers, sign in with the demo account; then the optional Steam key); scripts; environment variables; a "Try it in five minutes" walkthrough on the demo account including the reset button; the database schema (every table with its purpose, keys and the constraints that enforce rules, and the notable SQL: upserts, `ON CONFLICT DO NOTHING` unlocks, the completion query, the rate-limit upsert); the session and Steam OpenID design; the Steam sync design, its cooldowns and the private-profile behaviour; the JSON API reference (every route: method, path, auth, body, success shape, error statuses); the Mod Achievement API for mod authors with curl examples; sample data and the seed; testing (how to run, what is covered, what is not: no browser tests); deployment (Vercel + Neon, migrations, seeding production, deploying); design decisions and known limitations (one list: trust-based mod unlocks, shared rate-limit budget, shared demo account, completion follows the current item list, deleting a mod or achievement in use is refused, no login-CSRF state cookie, sync races, no pagination, real Steam sync not yet verified against a live key if that is still true in the README today).
- [ ] **Step 2:** Verify every route in the API reference against the route files (method, path, statuses, message texts) and every table against the migrations. Fix the lines the ledgers name: "three callers" of the completion stamp is now four; "direct URL only for migrations" also covers seeding; "Applied so far" says which database it means; the `no-store` sentence matches the code after Task 1.
- [ ] **Step 3:** No internal task or step numbers, no reviewer names, no claims that cannot be checked from the repository. Commit: `docs: rewrite the README for the finished project`.

### Task 4: Verify and deploy (controller)

- [ ] `npm test`, `npm run build`; whole-step review; one fix wave; scoped re-review.
- [ ] Deploy from a clean worktree; live checks as the demo user: reset → 200, again → 429; library, browse, unlock flow; push `main`.
