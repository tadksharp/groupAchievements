# Step 4: Challenge Browse / Detail / Join / Progress Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in user can browse public challenges by tag, game, or difficulty, open one to see their own progress through it, join or leave it, and see it marked complete once a sync shows every achievement unlocked.

**Architecture:** Progress is never stored: it is computed on read by joining a challenge's items with the viewer's unlocks. Only the completion moment is stored (`challenge_participants.completed_at`), stamped by one shared SQL statement (`completions.js`) that runs after a game sync, after a join, and after a challenge's item list changes. Browse is one static SQL statement with optional filters. Two new React pages (Browse, Detail) load data through a small shared `useApiLoad` hook.

**Tech Stack:** as Steps 1-3 (Node 26 ESM, Express 5, `pg`, React 19, React Router 7, Vite, `node:test`). No new dependencies.

**Spec:** `PROPOSAL.md` (approved, never edit) and `CLAUDE.md`. Schema: `server/migrations/001_initial_schema.sql` and `002_source_integrity_and_sync_columns.sql`.

## Global Constraints

- Stack is fixed. Allowed dependencies: server `express`, `pg`; client `react`, `react-dom`, `react-router-dom`, dev `vite`, `@vitejs/plugin-react`. Anything else: stop and report NEEDS_CONTEXT.
- ESM everywhere, plain `.js` on the server, `.jsx` on the client, no TypeScript. One global stylesheet (`client/src/styles.css`, existing CSS custom properties), no UI framework. SPA only: navigation uses React Router, never a full-page reload.
- Every SQL statement uses `$1`-style parameters and is a fixed string: never build SQL by concatenating request data or by assembling clauses at run time. No ORM.
- Never edit `PROPOSAL.md`, `CLAUDE.md`, or an existing migration file. This step needs no schema change; if you think it does, stop and report NEEDS_CONTEXT.
- Every route requires a signed-in user (`requireUser`) and uses only `req.user.id` as the user. Every route that edits a challenge checks that the signed-in user is its creator. Joining and leaving act only on the signed-in user's own participation.
- API errors are `{ "error": "<human readable message>" }` with the right status; never an HTML page, never a raw database message.
- The author must explain every line: short, obvious code; a 1-3 line header comment per file; comment the why of anything non-obvious (especially in SQL).
- Server tests use `node:test` + `node:assert/strict` against the real local Postgres through `startTestServer(app)`; client logic tests are plain `node:test` files in `client/test/`. `npm test` at the repo root runs both. Test output must be pristine.
- `README.md` is the living doc: update the API table and feature notes in the task that changes them.
- Commit after each task with a conventional message, directly on `main`, ending with the two attribution lines given in the dispatch. Do not push.

## Decisions this plan makes

- **A challenge is complete** for a participant when it has at least one item and the participant has unlocked every item. An empty challenge is never complete.
- **`completed_at` follows the current item list.** When the creator saves a new item list, every participant's `completed_at` is cleared and then re-stamped for those who are complete under the new list.
- **Participants keep read access.** A challenge that is made private after people joined stays readable to its participants (visible = public, or mine, or joined). It disappears from browse.
- **Anyone who can see a challenge can join it**, including its creator and the demo user. Joining twice changes nothing. A joiner does not need to own the games.
- **Browse never lists an empty challenge.**

## Review Focus

1. A participant whose last missing achievement is unlocked by a sync: `completed_at` is set by that sync, exactly once, and never set for a challenge with zero items or with one item still locked. → Task 1.
2. The creator changes the item list after people completed it: completion is cleared and recomputed in the same transaction; a participant who still has everything stays complete. → Task 1.
3. Another user's unlocks, joins and completion never count as mine: progress, `joined` and `completedAt` are the viewer's own in every response. → Tasks 1, 2.
4. A private challenge: invisible (404) to strangers in detail, join and browse, but still readable to people who joined before it was made private. → Tasks 1, 2.
5. Browse filters with odd input (unknown tag, a game nobody used, `difficulty=9`, a repeated parameter): an empty list or a 400 with a clear message, never a 500; counts are not multiplied by joins. → Task 2.

---

## File Structure

```
server/src/completions.js          stampCompletions(client, { userId, challengeId })
server/src/challengeQueries.js     (modify) viewer-aware CHALLENGE_SQL, ITEMS_SQL, toChallenge; BROWSE_SQL, FILTERS SQL
server/src/routes/challenges.js    (modify) join / leave, browse, filters, visibility for participants
server/src/sync.js                 (modify) stamp completions after a game sync
server/test/completions.test.js    server/test/challengeJoin.test.js    server/test/challengeBrowse.test.js
client/src/lib/useApiLoad.js       shared "load one API path" hook
client/src/components/ChallengeCard.jsx
client/src/pages/ChallengeBrowse.jsx   client/src/pages/ChallengeDetail.jsx
client/src/components/ChallengeItemRow.jsx
```

---

### Task 1: Join, leave, completion, and viewer-aware challenge detail

**Files:**
- Create: `server/src/completions.js`, `server/test/completions.test.js`, `server/test/challengeJoin.test.js`
- Modify: `server/src/challengeQueries.js`, `server/src/routes/challenges.js`, `server/src/sync.js`, `README.md`; existing tests in `server/test/challenges.test.js` / `challengeItems.test.js` only where a whole-object assertion must gain the new keys

**Interfaces:**
- Produces `completions.js`: `stampCompletions(client, { userId = null, challengeId = null }) → Promise<number>` (rows stamped). `client` is anything with `.query` (a transaction client). `null` means "any". The statement (keep the comments):
```sql
UPDATE challenge_participants cp
   SET completed_at = now()
 WHERE cp.completed_at IS NULL
   AND ($1::int IS NULL OR cp.user_id = $1)
   AND ($2::int IS NULL OR cp.challenge_id = $2)
   -- an empty challenge is never complete
   AND EXISTS (SELECT 1 FROM challenge_items ci WHERE ci.challenge_id = cp.challenge_id)
   -- complete means: there is no item that this participant has not unlocked
   AND NOT EXISTS (
         SELECT 1
           FROM challenge_items ci
           LEFT JOIN user_achievements ua
                  ON ua.achievement_id = ci.achievement_id AND ua.user_id = cp.user_id
          WHERE ci.challenge_id = cp.challenge_id AND ua.user_id IS NULL)
```
- Callers of `stampCompletions`, each inside the transaction that already exists there:
  - `syncGame` in `sync.js`: after the unlock insert, `stampCompletions(client, { userId: user.id })` (only when progress was readable, i.e. inside the `unlocks !== null` branch).
  - `PUT /api/challenges/:id/items`: after the insert, `UPDATE challenge_participants SET completed_at = NULL WHERE challenge_id = $1`, then `stampCompletions(client, { challengeId: id })`.
  - Join (below): `stampCompletions(client, { userId, challengeId })`.
- Changes `CHALLENGE_SQL` to take the viewer as `$2` and return, in addition to today's columns: `joined_at` and `completed_at` from `LEFT JOIN challenge_participants cp ON cp.challenge_id = c.id AND cp.user_id = $2`, and `participant_count` as a correlated subquery `(SELECT count(*)::int FROM challenge_participants p WHERE p.challenge_id = c.id)`. Every caller passes the viewer id.
- Changes `ITEMS_SQL` to also return `in_library`: `EXISTS (SELECT 1 FROM user_games ug WHERE ug.user_id = $2 AND ug.game_id = COALESCE(g.parent_game_id, g.id))`.
- Changes `toChallenge`: the challenge object gains `joined` (boolean), `joinedAt`, `completedAt` (ISO string or null), `participantCount`, `itemCount`, `unlockedCount` (the last two counted from the items array); each item gains `inLibrary` (boolean).
- Changes the visibility rule in `findChallengeFor`: visible when public, OR the viewer is the creator, OR the viewer has joined (`joined_at` not null). Writing rules are unchanged (creator only; 403 for a visible challenge that is not the viewer's).
- Produces routes (both `requireUser`; bad id → 400 `Invalid challenge id`; not visible → 404 `Challenge not found`):
  - `POST /api/challenges/:id/join` → 200 `{ challenge }` (GET shape, now `joined: true`). In one transaction: `INSERT INTO challenge_participants (challenge_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, then `stampCompletions`. Joining twice keeps the first `joined_at`. If the challenge was deleted in between, the foreign key error (Postgres code `23503`) becomes 404 `Challenge not found`.
  - `DELETE /api/challenges/:id/join` → 200 `{ ok: true }` (also when the user had not joined). Deletes only the viewer's own row.

- [ ] **Step 1: Write failing tests.**
  `completions.test.js` (call `stampCompletions(pool, …)` directly on rows inserted with SQL):
  - `stamps a participant who has unlocked every item`
  - `does not stamp when one item is still locked`
  - `never stamps an empty challenge`
  - `another user's unlocks do not complete my challenge`
  - `an already completed row keeps its original time`
  - `userId limits it to that user; challengeId limits it to that challenge` (two users, two challenges, all complete: check exactly which rows were stamped for each filter)
  - `returns the number of rows stamped`
  `challengeJoin.test.js` (HTTP):
  - `signed out → 401` for join and leave; `bad id → 400`
  - `joining a public challenge returns it with joined true and participantCount 1`
  - `joining twice keeps one row and the first joinedAt`
  - `joining a challenge I have already finished sets completedAt at once`
  - `a stranger cannot join a private challenge (404), and no row is created`
  - `the creator can join their own private challenge`
  - `leaving removes only my participation` (another participant remains; answer `{ ok: true }`)
  - `leaving a challenge I never joined is still 200`
  - `a participant can still read a challenge after it is made private; a stranger gets 404`
  - `detail shows my own joined, completedAt and unlockedCount, not another participant's`
  - `each item says whether its game is in my library` (viewer owns one of two games)
  - `a sync that unlocks my last missing achievement completes the challenge` (use the fake Steam helpers from `server/test/sync.test.js` / `steamFixtures.js`; assert `completed_at` was null before and set after `POST /api/sync/:appId`)
  - `a sync with hidden progress does not stamp anything`
  - `saving a new item list clears completion for those no longer complete and keeps it for those who still are` (two participants)
  - `saving an empty item list clears every completion`
- [ ] **Step 2: Run them, confirm they fail.**
- [ ] **Step 3: Implement.** Update existing whole-object assertions that now need the new keys; do not weaken any existing assertion.
- [ ] **Step 4: Run the full suite** (`npm test`): all pass, output pristine.
- [ ] **Step 5: README**: API table rows for join and leave; a "Progress and completion" paragraph (progress is computed on read; when `completed_at` is stamped; what happens when the item list changes; who can see and join a challenge).
- [ ] **Step 6: Commit** `feat: join challenges and record completion`

---

### Task 2: Browse and filter endpoints

**Files:**
- Create: `server/test/challengeBrowse.test.js`
- Modify: `server/src/challengeQueries.js`, `server/src/routes/challenges.js`, `README.md`

**Interfaces:**
- Consumes: `parseId`; the tag pattern in `challengeInput.js` (export it as `TAG_PATTERN` rather than copying it).
- Produces `GET /api/challenges` (registered before `/challenges/:id`) with optional query parameters:
  | parameter | rule | error (400) |
  | --- | --- | --- |
  | `tag` | lowercased and trimmed, must match `TAG_PATTERN` | `Invalid tag` |
  | `appId` | `parseId` | `Invalid app id` |
  | `difficulty` | one of `1`-`5` | `Invalid difficulty` |
  | `joined` | only the value `1` | `Invalid joined filter` |
  A parameter given more than once (Express makes it an array) or as a nested object → 400 `Invalid filter`. An empty string counts as not given. Unknown parameters are ignored.
  → 200 `{ challenges: [{ id, name, quote, difficulty, tags, gameNames, creatorName, isOwner, itemCount, unlockedCount, participantCount, joined, completedAt, updatedAt }] }`, newest `updated_at` first (then id descending), at most 100.
  - Without `joined`: public challenges that have at least one item.
  - With `joined=1`: the challenges the viewer has joined (public or not, empty or not). The other filters still apply.
- Produces `GET /api/challenges/filters` (registered before `/challenges/:id`) → 200 `{ tags: [{ tag, count }], games: [{ appId, name, count }] }` describing public, non-empty challenges: `tags` ordered by count descending then tag, at most 50; `games` are the Steam games (those with a `steam_appid`) whose achievements appear in them, ordered by name; `count` = number of challenges.

The browse statement (one fixed string; keep the comments):
```sql
SELECT c.id, c.name, c.quote, c.difficulty, c.updated_at,
       u.display_name AS creator_name,
       (c.creator_id = $1) AS is_owner,
       -- correlated subqueries: each count is computed on its own, so they cannot multiply each other
       (SELECT count(*)::int FROM challenge_items ci WHERE ci.challenge_id = c.id) AS item_count,
       (SELECT count(*)::int
          FROM challenge_items ci
          JOIN user_achievements ua ON ua.achievement_id = ci.achievement_id AND ua.user_id = $1
         WHERE ci.challenge_id = c.id) AS unlocked_count,
       (SELECT count(*)::int FROM challenge_participants p WHERE p.challenge_id = c.id) AS participant_count,
       ARRAY(SELECT t.tag FROM challenge_tags t WHERE t.challenge_id = c.id ORDER BY t.tag) AS tags,
       ARRAY(SELECT DISTINCT g.name
               FROM challenge_items ci
               JOIN achievements a ON a.id = ci.achievement_id
               JOIN games g ON g.id = a.game_id
              WHERE ci.challenge_id = c.id
              ORDER BY g.name) AS game_names,
       (cp.user_id IS NOT NULL) AS joined, cp.completed_at
  FROM challenges c
  JOIN users u ON u.id = c.creator_id
  LEFT JOIN challenge_participants cp ON cp.challenge_id = c.id AND cp.user_id = $1
 WHERE CASE WHEN $5::bool
            THEN cp.user_id IS NOT NULL
            -- browse: public, and never an empty challenge
            ELSE c.is_public AND EXISTS (SELECT 1 FROM challenge_items ci WHERE ci.challenge_id = c.id)
       END
   -- each filter is skipped when its parameter is NULL
   AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM challenge_tags t WHERE t.challenge_id = c.id AND t.tag = $2))
   AND ($3::int IS NULL OR EXISTS (
         SELECT 1
           FROM challenge_items ci
           JOIN achievements a ON a.id = ci.achievement_id
           JOIN games g ON g.id = a.game_id
          WHERE ci.challenge_id = c.id AND g.steam_appid = $3))
   AND ($4::int IS NULL OR c.difficulty = $4)
 ORDER BY c.updated_at DESC, c.id DESC
 LIMIT 100
```
The two filter-list statements are the implementer's to write, as fixed strings with `count(DISTINCT c.id)` and comments.

- [ ] **Step 1: Write failing tests** in `challengeBrowse.test.js`:
  - `signed out → 401` (both routes)
  - `lists public challenges with items, newest update first` (whole-object assertion on one entry)
  - `a private challenge and an empty public challenge are not listed`
  - `filter by tag`, `filter by game`, `filter by difficulty`, `filters combine`
  - `an unknown tag or a game nobody used gives an empty list`
  - `tag is matched case-insensitively` (`?tag=SoulsLike`)
  - `bad filters are 400` (`tag=a b`, `appId=abc`, `difficulty=9`, `difficulty=1.5`, `joined=yes`, `tag=a&tag=b`)
  - `an empty filter value is ignored` (`?tag=&difficulty=`)
  - `counts are not multiplied` (3 tags, 4 items across 2 games, 2 participants → itemCount 4, participantCount 2, gameNames has 2 names)
  - `unlockedCount, joined and completedAt are mine, not another user's`
  - `joined=1 lists what I joined, including a challenge made private afterwards, and nothing else`
  - `at most 100 are returned` (insert 101)
  - `filters lists tags and games of public non-empty challenges with counts` (a tag used only by a private challenge is absent; a game used twice in one challenge counts once)
  - `the browse route is not swallowed by /:id` (`GET /api/challenges` is 200, `GET /api/challenges/filters` is 200)
- [ ] **Step 2: Run, confirm they fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the full suite**: all pass, output pristine.
- [ ] **Step 5: README**: API table rows and a short "Browsing challenges" paragraph (the filters, what is listed, the 100 limit).
- [ ] **Step 6: Commit** `feat: browse public challenges by tag, game and difficulty`

---

### Task 3: Challenge Browse view

**Files:**
- Create: `client/src/lib/useApiLoad.js`, `client/src/components/ChallengeCard.jsx`, `client/src/pages/ChallengeBrowse.jsx`, `client/src/lib/browseQuery.js`, `client/test/browseQuery.test.js`
- Modify: `client/src/App.jsx` (route `/challenges` inside `RequireAuth`), `client/src/components/Layout.jsx` (nav link "Challenges" before "My challenges"), `client/src/styles.css`, `README.md`

**Interfaces:**
- Consumes: Task 2's two endpoints; `api()` / `ApiError`; `useAuth().refresh`; `ProgressBar`; `completionPercent`.
- Produces `useApiLoad(path) → { data, error, status, reload }`: loads `api(path)` on mount and whenever `path` changes or `reload()` is called; `data` is `null` while loading (and is reset to `null` when `path` changes); on failure `error` is the message and `status` the HTTP status; a 401 also calls `refresh()`; a response that arrives after the path changed or the component unmounted is ignored. Existing pages are NOT converted to it in this step.
- Produces `browseQuery.js`: `browsePath({ tag, appId, difficulty }) → string`: `/challenges` plus a query string holding only the non-empty filters, values URL-encoded (use `URLSearchParams`), keys in the order tag, appId, difficulty. Pure; tested in `client/test/browseQuery.test.js` (no filters; one; all three; a value needing encoding).
- Produces `ChallengeCard`: props `{ challenge, to }`: one `<li>` with the name as a `<Link to={to}>`, quote, "by <creatorName>" when `creatorName` is present, "Difficulty 3 / 5 · 5 achievements · 12 joined" (each part only when its field is present; "1 achievement"; "1 joined"), game names joined with ", " when present, tags as badges, a `ProgressBar` with "2 / 5 (40%)" when the challenge has `joined` true, and a "Completed" badge when `completedAt` is set. It must also render the `/challenges/mine` shape (no `creatorName`, `gameNames`, `participantCount`, `unlockedCount`).

Behavior of `ChallengeBrowse` (`/challenges`):
- The three filters live in the URL's search params (`useSearchParams`), so a filtered view can be linked and survives reload: `?tag=…&appId=…&difficulty=…`. Changing a filter updates the search params (dropping the key when cleared).
- Loads `GET /api/challenges/filters` once for the options and `browsePath(filters)` for the list (both through `useApiLoad`).
- Controls: "Tag" `<select>` ("Any tag", then `soulslike (4)`), "Game" `<select>` ("Any game", then `Portal 2 (3)`), "Difficulty" `<select>` ("Any difficulty", then the five labels used by the editor: export them from one place rather than copying), and a "Clear filters" button shown when any filter is set. If the URL names a tag or game that is not in the options, still show it as the selected option (label = the raw value).
- States: "Loading challenges…"; error with `role="alert"` and "Try again" (the server's message for a 400 such as `Invalid tag`, with "Clear filters"); empty with filters: "No challenges match these filters."; empty without: "No public challenges yet. Make one from My challenges." (link).
- "Showing 12 challenges" ("1 challenge"); when exactly 100 came back add "Showing the 100 most recently updated."
- Each card links to `/challenges/:id`.

- [ ] **Step 1: Write the failing `browseQuery` test, then implement** the files above.
- [ ] **Step 2: Verify.** `npm test` and `npm run build` succeed with no warnings. Hand-trace and list in the report: `useApiLoad` when the path changes mid-request; reload; a 401; the URL round trip for each filter. Mark visual checks "needs browser check".
- [ ] **Step 3: README**: describe the Browse view in the features section.
- [ ] **Step 4: Commit** `feat: add Challenge Browse view with filters`

---

### Task 4: Challenge Detail / Progress view, and joined challenges

**Files:**
- Create: `client/src/pages/ChallengeDetail.jsx`, `client/src/components/ChallengeItemRow.jsx`
- Modify: `client/src/App.jsx` (route `/challenges/:id` inside `RequireAuth`), `client/src/pages/MyChallenges.jsx`, `client/src/pages/ChallengeEditor.jsx` (a "View challenge" link to `/challenges/:id` in edit mode), `client/src/styles.css`, `README.md`

**Interfaces:**
- Consumes: `GET /api/challenges/:id` → `{ challenge: { id, name, quote, difficulty, isPublic, tags, creatorName, isOwner, createdAt, updatedAt, joined, joinedAt, completedAt, participantCount, itemCount, unlockedCount, items: [{ achievementId, position, note, name, description, iconUrl, hidden, globalPct, unlocked, inLibrary, gameName, gameAppId, gameIconUrl }] } }`; `POST /api/challenges/:id/join` → `{ challenge }`; `DELETE /api/challenges/:id/join` → `{ ok: true }`; `GET /api/challenges?joined=1`; `useApiLoad`, `ChallengeCard`, `ProgressBar`, `completionPercent`, `formatRarity`, `formatDate`.

Behavior of `ChallengeDetail` (`/challenges/:id`, wrapped in a component keyed by the id):
- Loads the challenge with `useApiLoad`. "Loading challenge…". 404 or 400 → the server's message and one link "← Challenges". Other errors → `role="alert"` with "Try again".
- Header: back link "← Challenges" (to `/challenges`), name (`<h1>`), quote, "by <creatorName> · Difficulty 3 / 5 · 12 joined" ("1 joined"), tags as badges, a "Private" badge when not public, and an "Edit" link to `/challenges/:id/edit` when `isOwner`.
- Progress: when the challenge has items, a `ProgressBar` and "3 / 7 achievements (42%)" (the viewer's own, shown whether or not they joined). When `completedAt` is set: "Completed on <date>". When it has no items: "This challenge has no achievements yet."
- Join / leave: not joined → a "Join challenge" button; joined → "You joined on <date>" and a "Leave challenge" button. While the request runs the button is disabled and reads "Joining…" / "Leaving…"; an error shows inline with `role="alert"`; a 401 calls `refresh()`. Join replaces the page's challenge with the response; leave reloads it (if the reload answers 404 because the challenge is private, the not-found view appears, which is correct).
- Under the progress, one line of help: "Progress updates when you sync a game on the Library or game page."
- Items: an `<ol>` of `ChallengeItemRow`, in order. Each row: 48px icon (greyed when not unlocked; placeholder box when null), achievement name, description (hidden with an empty description: "Hidden achievement: the description is secret."), the creator's note when not empty (styled as a quote), `formatRarity`, the game name (a `<Link to={`/games/${gameAppId}`}>` when `inLibrary` and `gameAppId` is not null, plain text otherwise), and a status: "Unlocked", "Locked", or "Not in your library" (when not unlocked and not `inLibrary`).
- `MyChallenges`: keep today's list (now rendered with `ChallengeCard`, `to` = the edit page, plus a small "View" link to `/challenges/:id` per entry), and add a second section `<h2>Challenges I joined</h2>` loading `GET /api/challenges?joined=1` through `useApiLoad`, rendered with `ChallengeCard` (`to` = `/challenges/:id`). Empty: "You have not joined any challenges yet. Browse challenges to find one." (link to `/challenges`). Each section has its own loading and error state.

- [ ] **Step 1: Implement** the files above.
- [ ] **Step 2: Verify.** `npm test` and `npm run build` succeed with no warnings. Hand-trace and list in the report: join then leave; leave on a challenge that has become private; an owner viewing their own private challenge; a viewer with none of the games; zero items; a completed challenge. With both dev servers and curl through the Vite proxy as the demo user: create a challenge, make it public, join, get (joined true), browse (it is absent because it is empty), `?joined=1` (present), leave, delete; paste the status codes. Stop only the servers you started. Mark visual checks "needs browser check".
- [ ] **Step 3: README**: describe the Challenge Detail view, joining, and the joined list in the features section.
- [ ] **Step 4: Commit** `feat: add Challenge Detail view with progress and joining`

---

### Task 5: Deploy and verify (controller)

- [ ] `npm test` and `npm run build` at HEAD.
- [ ] Deploy (`npx --yes vercel@latest deploy --prod --yes`); no migration needed.
- [ ] On the live site with curl as the demo user: create, publish, join, detail, `?joined=1`, browse with each filter (200) and a bad filter (400), filters endpoint, leave, delete; signed out → 401.
- [ ] Push `main`.
