# Step 3: Game Detail + Challenge Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in user can open one game and see every achievement with rarity and their own unlock state, and can create, edit, reorder, and delete challenges made of achievements from any of their games.

**Architecture:** `GET /api/games/:appId` joins a game's achievements with the user's unlocks. A new `challenges` router does create/read/update/delete plus `PUT /api/challenges/:id/items`, which replaces the whole ordered item list in one transaction. Request bodies are checked by pure functions in `challengeInput.js`; Postgres constraints are the second line of defence. Three React pages: Game Detail, My Challenges, Challenge Editor.

**Tech Stack:** as Steps 1-2 (Node 26 ESM, Express 5, `pg`, React 19, React Router 7, Vite, `node:test`). No new dependencies.

**Spec:** `PROPOSAL.md` (approved, never edit) and `CLAUDE.md`. Schema: `server/migrations/001_initial_schema.sql` and `002_source_integrity_and_sync_columns.sql`.

## Global Constraints

- Stack is fixed. Allowed dependencies: server `express`, `pg`; client `react`, `react-dom`, `react-router-dom`, dev `vite`, `@vitejs/plugin-react`. Anything else: stop and report NEEDS_CONTEXT.
- ESM everywhere, plain `.js` on the server, `.jsx` on the client, no TypeScript. One global stylesheet (`client/src/styles.css`, existing CSS custom properties), no UI framework. SPA only: navigation uses React Router (`<Link>`, `useNavigate`), never a full-page reload.
- Every SQL statement uses `$1`-style parameters. Never build SQL by concatenating request data. No ORM.
- Never edit `PROPOSAL.md`, `CLAUDE.md`, or an existing migration file. This step needs no schema change; if you think it does, stop and report NEEDS_CONTEXT.
- Every route requires a signed-in user (`requireUser`) and uses only `req.user.id` as the user. Every route that edits a challenge checks that the signed-in user is its creator.
- API errors are `{ "error": "<human readable message>" }` with the right status; never an HTML page, never a raw database message.
- The author must explain every line: short, obvious code; a 1-3 line header comment per file; comment the why of anything non-obvious (especially in SQL).
- Tests use `node:test` + `node:assert/strict` against the real local Postgres, HTTP tests through `startTestServer(app)`, sessions from `createSteamUserSession(steamId)` in `server/test/helpers.js`. Test output must be pristine. There is no client test framework: client tasks are verified by `npm run build` and by reading the code back.
- `README.md` is the living doc: update the API table and feature notes in the task that changes them.
- Commit after each task with a conventional message, directly on `main`, ending with the two attribution lines given in the dispatch. Do not push.

## Review Focus

1. Someone else's challenge: a private one answers 404 to every route (as if it did not exist); a public one can be read (200) but every write answers 403; nothing is changed. → Tasks 2, 3.
2. An item list containing an achievement from a game the user does not own, an id that does not exist, or the same id twice: 400 with a clear message and the stored list is unchanged. → Task 3.
3. Two saves of the same challenge's items at the same moment: both answer 200 (never a 500 from a unique violation) and the stored list equals one of the two, complete and in order. → Task 3.
4. A challenge with several tags AND several items: `itemCount` and `tags` are not multiplied by each other. → Task 2.
5. A game that was never synced, has zero achievements, has hidden achievements with empty descriptions, or has achievements with unknown rarity (`global_pct` NULL): the endpoint answers 200 with sensible values and the page shows a clear state for each. → Tasks 1, 4.

---

## File Structure

```
server/src/ids.js                  parseId(text): strict positive 32-bit integer from a URL segment
server/src/db.js                   (modify) export inTransaction (moved from sync.js)
server/src/routes/games.js         (modify) add GET /api/games/:appId
server/src/challengeInput.js       parseChallengeFields, parseItems: pure body validation
server/src/routes/challenges.js    challenge create/read/update/delete + PUT items
server/test/gameDetail.test.js     server/test/challengeInput.test.js
server/test/challenges.test.js     server/test/challengeItems.test.js
client/src/pages/GameDetail.jsx    client/src/components/AchievementRow.jsx
client/src/lib/sortAchievements.js
client/src/pages/MyChallenges.jsx  client/src/pages/ChallengeEditor.jsx
client/src/components/ChallengeDetailsForm.jsx
client/src/components/ChallengeItemList.jsx
client/src/components/AchievementPicker.jsx
```

---

### Task 1: `GET /api/games/:appId` (game detail)

**Files:**
- Create: `server/src/ids.js`, `server/test/gameDetail.test.js`
- Modify: `server/src/routes/games.js`, `server/src/routes/sync.js` (use `parseId`), `README.md`

**Interfaces:**
- Produces `ids.js`: `parseId(text) → number | null`: the integer when `text` matches `/^[1-9]\d{0,9}$/` and is ≤ 2147483647 (Postgres INTEGER max), otherwise `null`. `routes/sync.js` currently does this inline for `:appId`; replace that with `parseId` (same behavior, same 400 message).
- Produces `GET /api/games/:appId` (signed in):
  - 400 `{ error: 'Invalid app id' }` for a bad id; 404 `{ error: 'That game is not in your library. Sync your library first.' }` when the user has no `user_games` row for that Steam game.
  - 200 `{ game: { appId, name, iconUrl, playtimeMinutes, lastSyncedAt, achievementCount, unlockedCount }, achievements: [{ id, apiName, name, description, iconUrl, hidden, globalPct, unlocked, unlockedAt }] }`
  - `globalPct` is a JavaScript number or `null` (`pg` returns NUMERIC as a string: convert with `Number`). `unlocked` is a boolean; `unlockedAt` is an ISO string or `null` (an unlocked achievement can have a `null` time). `achievementCount`/`unlockedCount` are computed from the achievements array in JavaScript.

SQL (two queries; comment them):
```sql
SELECT g.id, g.steam_appid, g.name, g.icon_url, ug.playtime_minutes, ug.last_synced_at
  FROM user_games ug JOIN games g ON g.id = ug.game_id
 WHERE ug.user_id = $1 AND g.steam_appid = $2;

SELECT a.id, a.api_name, a.name, a.description, a.icon_url, a.hidden, a.global_pct,
       (ua.user_id IS NOT NULL) AS unlocked, ua.unlocked_at
  FROM achievements a
  -- the user id is in the ON clause so locked achievements keep their row
  LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = $1
 WHERE a.game_id = $2
 ORDER BY a.id;
```

- [ ] **Step 1: Write failing tests** in `gameDetail.test.js` (follow the setup and insert helpers in `server/test/games.test.js`):
  - `signed out → 401`
  - `a non-numeric or oversized app id → 400 Invalid app id` (`abc`, `0`, `99999999999`)
  - `a game I do not own → 404` (the game exists and another user owns it)
  - `returns the game and its achievements in id order` (whole-object assertion on one achievement)
  - `unlocked is true only for my unlocks` (another user has unlocked a different achievement of the same game)
  - `an unlock with no time is unlocked with unlockedAt null`
  - `globalPct is a number, and null when unknown` (`4.250` stored → `4.25`, `typeof` number)
  - `a never-synced game answers 200 with lastSyncedAt null and no achievements`
  - `parseId` unit cases: `'1'`→1, `'2147483647'`→2147483647, `'2147483648'`, `'01'`, `'1.5'`, `'-1'`, `''`, `'1e3'` → null
- [ ] **Step 2: Run them, confirm they fail** (`node --test server/test/gameDetail.test.js` from the repo root, or the project's `npm test`).
- [ ] **Step 3: Implement** `ids.js`, the route (below the existing `GET /games`), and the `sync.js` route change.
- [ ] **Step 4: Run the full suite** (`npm test`): all pass, output pristine.
- [ ] **Step 5: README**: add the route to the API table.
- [ ] **Step 6: Commit** `feat: add game detail endpoint`

---

### Task 2: Challenge create / read / update / delete

**Files:**
- Create: `server/src/challengeInput.js`, `server/src/routes/challenges.js`, `server/test/challengeInput.test.js`, `server/test/challenges.test.js`
- Modify: `server/src/db.js` and `server/src/sync.js` (move `inTransaction` to `db.js` as a named export; `sync.js` imports it; no behavior change), `server/src/app.js` (mount the router), `README.md`

**Interfaces:**
- Consumes: `parseId` from Task 1; `requireUser`; `query`, `pool` from `db.js`.
- Produces `db.js`: `inTransaction(fn) → Promise<result>` where `fn(client)` runs between BEGIN and COMMIT (ROLLBACK on throw), exactly as it works in `sync.js` today.
- Produces `challengeInput.js`:
  - `parseChallengeFields(body, { partial }) → { fields } | { error }`. `fields` holds only the keys present in `body`, cleaned; with `partial: false` missing keys get defaults and `name` is required.
    | key | rule | default | error message |
    | --- | --- | --- | --- |
    | (body) | must be a plain object | | `Request body must be a JSON object` |
    | `name` | string, trimmed, 1-100 characters | required | `Name must be 1 to 100 characters` |
    | `quote` | string, trimmed, 0-280 characters | `''` | `Quote must be 280 characters or fewer` |
    | `difficulty` | integer 1-5 | `3` | `Difficulty must be a whole number from 1 to 5` |
    | `isPublic` | boolean | `false` | `isPublic must be true or false` |
    | `tags` | array of strings; each trimmed and lowercased, must match `/^[a-z0-9][a-z0-9-]{0,29}$/`; duplicates dropped; at most 10 | `[]` | `Tags are 1 to 30 characters: letters, numbers and hyphens` / `Use at most 10 tags` |
    Count characters with `[...text].length` (code points, the way Postgres `length()` counts). With `partial: true` and none of the five keys present: `{ error: 'Nothing to update' }`.
  - `parseItems(body) → { items: [{ achievementId, note }] } | { error }` (used by Task 3; write and test it here): `body.items` must be an array (`items must be a list`), at most 100 entries (`A challenge can have at most 100 achievements`); each `achievementId` an integer from 1 to 2147483647 (`Each item needs a valid achievementId`); `note` optional string, trimmed, at most 500 characters, default `''` (`Notes must be 500 characters or fewer`); no repeated `achievementId` (`An achievement can only appear once in a challenge`).
- Produces routes (all `requireUser`; a bad `:id` → 400 `Invalid challenge id`):
  - `POST /api/challenges` → 201 `{ challenge }` (the same shape as GET by id). Inserts the row and its tags in one transaction.
  - `GET /api/challenges/mine` → 200 `{ challenges: [{ id, name, quote, difficulty, isPublic, tags, itemCount, updatedAt }] }`, newest `updated_at` first (then id descending). Register it before `/:id`.
  - `GET /api/challenges/:id` → 200 `{ challenge: { id, name, quote, difficulty, isPublic, tags, creatorName, isOwner, createdAt, updatedAt, items: [{ achievementId, position, note, name, description, iconUrl, hidden, globalPct, unlocked, gameName, gameAppId, gameIconUrl }] } }`. `tags` sorted alphabetically; `items` ordered by `position`; `unlocked` is the VIEWER's state; `gameAppId` is `steam_appid` (null for a mod game); `globalPct` a number or null.
  - `PATCH /api/challenges/:id` → 200 `{ challenge }`. Updates only the fields sent; when `tags` is sent, replaces the tag rows; always sets `updated_at = now()`; all in one transaction.
  - `DELETE /api/challenges/:id` → 200 `{ ok: true }` (items, tags and participants go with it through `ON DELETE CASCADE`).
- **Visibility rule**, one helper used by every `:id` route: the challenge row is missing, or it is private and `creator_id` is not the viewer → 404 `{ error: 'Challenge not found' }`. For the three writing routes (PATCH, DELETE, and Task 3's PUT), a public challenge that is not the viewer's → 403 `{ error: 'You can only change your own challenges' }`. Export the helper so Task 3 uses the same one.
- The demo user may create and edit challenges like anyone else.

SQL the implementer must use for the list (correlated subqueries, so tags and items cannot multiply each other; keep the comment):
```sql
SELECT c.id, c.name, c.quote, c.difficulty, c.is_public, c.updated_at,
       -- subqueries instead of two JOINs: joining tags AND items would repeat every item once per tag
       (SELECT count(*)::int FROM challenge_items ci WHERE ci.challenge_id = c.id) AS item_count,
       ARRAY(SELECT t.tag FROM challenge_tags t WHERE t.challenge_id = c.id ORDER BY t.tag) AS tags
  FROM challenges c
 WHERE c.creator_id = $1
 ORDER BY c.updated_at DESC, c.id DESC;
```
Items for one challenge:
```sql
SELECT ci.achievement_id, ci.position, ci.note,
       a.name, a.description, a.icon_url, a.hidden, a.global_pct,
       (ua.user_id IS NOT NULL) AS unlocked,
       g.name AS game_name, g.steam_appid AS game_appid, g.icon_url AS game_icon_url
  FROM challenge_items ci
  JOIN achievements a ON a.id = ci.achievement_id
  JOIN games g ON g.id = a.game_id
  LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = $2
 WHERE ci.challenge_id = $1
 ORDER BY ci.position;
```
Tags insert: `INSERT INTO challenge_tags (challenge_id, tag) SELECT $1, unnest($2::text[])`. A partial UPDATE may use `COALESCE($n, column)` per field (a field not sent is passed as `null`); comment why.

- [ ] **Step 1: Write failing unit tests** in `challengeInput.test.js`: one test per row of the table above (valid, each invalid form, trimming, defaults, tag lowercasing and de-duplication, 11 tags, a 100-character name of emoji passes and 101 fails), `partial` behavior (`{}` → `Nothing to update`; only sent keys returned), and every `parseItems` rule (non-array, 101 items, bad ids `0`, `1.5`, `'3'`, a 501-character note, a repeated id, missing note → `''`).
- [ ] **Step 2: Write failing route tests** in `challenges.test.js`. Insert test games/achievements/items with SQL helpers as `games.test.js` does. Cases:
  - `signed out → 401` on every route
  - `create with only a name uses the defaults` (201; whole-object assertion: quote `''`, difficulty 3, isPublic false, tags `[]`, items `[]`, isOwner true, creatorName)
  - `create stores tags lowercased, de-duplicated and sorted`
  - `create rejects bad input with 400 and stores nothing` (row count stays 0)
  - `mine lists only my challenges, newest update first`
  - `itemCount and tags are not multiplied` (3 tags, 4 items → itemCount 4, 3 tags)
  - `get returns items in position order with the game and my unlock state` (insert items out of order; another user's unlock must not count)
  - `a private challenge of someone else is 404 for get, patch and delete`
  - `a public challenge of someone else can be read (isOwner false) but patch and delete are 403 and change nothing`
  - `patch changes only the fields sent and bumps updatedAt`
  - `patch with tags replaces the tag list; patch without tags leaves it alone`
  - `patch with an empty body is 400 Nothing to update`
  - `delete removes the challenge with its items and tags` (row counts)
  - `a bad id is 400` (`abc`, `0`)
  - `a body that is not an object is 400` (`[]`, `"x"`)
- [ ] **Step 3: Run, confirm they fail.**
- [ ] **Step 4: Implement** `inTransaction` move, `challengeInput.js`, `routes/challenges.js`, mount in `app.js`.
- [ ] **Step 5: Run the full suite**: all pass, output pristine.
- [ ] **Step 6: README**: API table rows, and a short "Challenges" section (what a challenge is, the visibility rule, the input limits).
- [ ] **Step 7: Commit** `feat: add challenge create, read, update and delete`

---

### Task 3: `PUT /api/challenges/:id/items` (replace the ordered item list)

**Files:**
- Create: `server/test/challengeItems.test.js`
- Modify: `server/src/routes/challenges.js`, `README.md`

**Interfaces:**
- Consumes: `parseItems`, the visibility helper, `inTransaction`, the item query from Task 2.
- Produces `PUT /api/challenges/:id/items` with body `{ items: [{ achievementId, note }] }` → 200 `{ challenge }` (same shape as GET by id). The array order IS the order: position = index. An empty array removes every item. Owner only (404 / 403 by the visibility rule).
- Every achievement must come from one of the user's games: the achievement's game is in the user's `user_games`, or (for a mod's achievement) the mod game's parent is. Otherwise 400 `{ error: 'Every achievement must come from a game in your library' }`; nothing is changed.

Inside ONE transaction (keep the comments):
```sql
-- 1. Lock the challenge row so two saves of the same challenge run one after the other.
--    Without this, both could delete the old list and then both insert, and the second would hit the unique constraint.
SELECT id FROM challenges WHERE id = $1 FOR UPDATE;

-- 2. Which of the requested achievements is the user allowed to use?
SELECT a.id
  FROM achievements a
  JOIN games g ON g.id = a.game_id
  -- a mod's achievements belong to the mod's own game row; the player owns its parent Steam game
  JOIN user_games ug ON ug.user_id = $1 AND ug.game_id = COALESCE(g.parent_game_id, g.id)
 WHERE a.id = ANY($2::int[]);
-- fewer rows than requested → 400

-- 3. Replace the list. WITH ORDINALITY numbers the array elements 1, 2, 3… in order.
DELETE FROM challenge_items WHERE challenge_id = $1;
INSERT INTO challenge_items (challenge_id, achievement_id, position, note)
SELECT $1, t.achievement_id, t.ord - 1, t.note
  FROM unnest($2::int[], $3::text[]) WITH ORDINALITY AS t(achievement_id, note, ord);
UPDATE challenges SET updated_at = now() WHERE id = $1;
```
To answer 400 from inside the transaction, throw a small error the route recognizes (so the transaction rolls back) rather than sending the response inside `fn`.

- [ ] **Step 1: Write failing tests** in `challengeItems.test.js`:
  - `signed out → 401`; `bad id → 400`
  - `saves the items in the order sent, with notes` (positions 0..n-1 in the database)
  - `saving again replaces the list: reorder, remove and add in one call`
  - `an empty list removes every item`
  - `an achievement from a game I do not own is 400 and the list is unchanged`
  - `an achievement id that does not exist is 400 and the list is unchanged`
  - `a mod achievement is allowed when I own the parent game` (insert a `kind='mod'` game with `parent_game_id` and a `source='mod'` achievement by SQL)
  - `a repeated achievement, 101 items, or a 501-character note is 400` (from `parseItems`)
  - `someone else's private challenge is 404; their public one is 403; neither changes`
  - `two saves at the same moment both succeed` (`Promise.all` of two PUTs with different orders of the same 5 items, repeated 5 times: both 200, and the stored list has 5 rows with positions 0-4 matching one of the two orders)
  - `saving items bumps updatedAt`
  - `the response is the full challenge with the new items`
- [ ] **Step 2: Run, confirm they fail.** For the concurrency test, also confirm in the report that it fails (a 500) when the `FOR UPDATE` line is removed, then restore the line.
- [ ] **Step 3: Implement** the route.
- [ ] **Step 4: Run the full suite**: all pass, output pristine.
- [ ] **Step 5: README**: API table row and one paragraph on how the item list is saved (whole list replaced in one transaction; the row lock).
- [ ] **Step 6: Commit** `feat: save a challenge's ordered achievement list`

---

### Task 4: Game Detail view

**Files:**
- Create: `client/src/pages/GameDetail.jsx`, `client/src/components/AchievementRow.jsx`, `client/src/lib/sortAchievements.js`
- Modify: `client/src/App.jsx` (route `/games/:appId` inside `RequireAuth`), `client/src/components/GameCard.jsx` (the game name becomes a `<Link to={`/games/${game.appId}`}>`), `client/src/lib/format.js`, `client/src/styles.css`, `README.md`

**Interfaces:**
- Consumes: `GET /api/games/:appId` (Task 1), `POST /api/sync/:appId` → `{ isPrivate, achievementCount, unlockedCount }`, `api()` / `ApiError`, `useAuth()` (`user.isDemo`, `refresh()`), `ProgressBar`, `completionPercent`, `formatPlaytime`.
- Produces `format.js`: `formatRarity(globalPct) → string`: `null` → `'Rarity unknown'`; below 0.1 → `'Under 0.1% of players'`; otherwise one decimal, `'4.3% of players'`. `formatDate(iso) → string`: the local date, e.g. via `new Date(iso).toLocaleDateString()`.
- Produces `sortAchievements.js`: `FILTERS` (`all` "All", `locked` "Locked", `unlocked` "Unlocked", `hidden` "Hidden"), `SORTS` (`default` "Steam order", `rarest` "Rarest first", `common` "Most common first", `name` "Name", `recent` "Recently unlocked"), and `filterAndSort(achievements, filter, sort, search) → array` (pure; copies before sorting). Unknown rarity sorts last in both rarity sorts; in `recent`, unlocked achievements with a date come first (newest first), then unlocked without a date, then locked.
- Produces `AchievementRow`: props `{ achievement, action }` where `action` is an optional React node rendered at the right (Task 5's picker passes an "Add" button; this page passes nothing).

Behavior:
- On mount and when `appId` changes, `GET /api/games/:appId`. Loading text "Loading game…". 401 → `refresh()` and set the error. 404 → show the server's message with a `<Link to="/library">Back to your library</Link>`. Other errors → `role="alert"` with "Try again".
- Header: back link "← Library", icon, game name (`<h1>`), playtime, `ProgressBar` with "12 / 51 (24%)", and a "Sync this game" button (hidden for the demo user) that POSTs the sync then reloads the page data; while it runs the button reads "Syncing…" and is disabled; its error shows inline with `role="alert"`; when the answer has `isPrivate` show "Steam did not share your achievement progress. Set Game details to Public in your Steam privacy settings."
- States: never synced (`lastSyncedAt` null) → "This game has not been synced yet." (plus the button); synced with zero achievements → "This game has no achievements."
- Controls: a "Show" `<select>` (the four filters), a "Sort" `<select>` (the five sorts), a search box on achievement name. "Showing 12 of 51 achievements". When the filter leaves nothing: "No achievements match."
- `AchievementRow`: 48px icon (`alt=""`, `loading="lazy"`, greyed with a CSS `filter: grayscale(1)` and lower opacity when locked; a placeholder box when `iconUrl` is null), name, description (when it is empty and the achievement is hidden: "Hidden achievement: the description is secret."), a "Hidden" badge when `hidden`, `formatRarity`, and the status: "Unlocked 3/14/2025", "Unlocked" (no date), or "Locked". Rows are `<li>` in a `<ul>` with `key={achievement.id}`.
- Filter and sort are derived during render, never stored in state.

- [ ] **Step 1: Implement** the files above.
- [ ] **Step 2: Verify.** `npm run build` succeeds with no warnings. Read `filterAndSort` back against each rule above and list the hand-checked cases in the report. If a browser tool is available, load `/games/<appId>` with a few rows inserted into the DEV database (delete them afterwards); otherwise mark "needs browser check".
- [ ] **Step 3: README**: describe the Game Detail view in the features section.
- [ ] **Step 4: Commit** `feat: add Game Detail view with rarity, filters and sorts`

---

### Task 5: My Challenges + Challenge Editor views

**Files:**
- Create: `client/src/pages/MyChallenges.jsx`, `client/src/pages/ChallengeEditor.jsx`, `client/src/components/ChallengeDetailsForm.jsx`, `client/src/components/ChallengeItemList.jsx`, `client/src/components/AchievementPicker.jsx`
- Modify: `client/src/App.jsx` (routes `/challenges/mine`, `/challenges/new`, `/challenges/:id/edit`, all inside `RequireAuth`), `client/src/components/Layout.jsx` (nav link "My challenges"), `client/src/styles.css`, `README.md`

**Interfaces:**
- Consumes: the Task 2 and 3 routes and shapes; `GET /api/games` → `{ games: [{ appId, name, achievementCount, … }] }`; `GET /api/games/:appId` → `{ achievements: [{ id, name, description, iconUrl, hidden, globalPct, unlocked }] }`; `AchievementRow` (`{ achievement, action }`); `api()` / `ApiError`; `useAuth().refresh`.

Behavior:
- **MyChallenges** (`/challenges/mine`): `GET /api/challenges/mine`. A "New challenge" link to `/challenges/new`. Each entry: name (link to `/challenges/:id/edit`), quote, "Difficulty 3 / 5", "5 achievements" ("1 achievement"), tags as badges, and "Public" or "Private". Empty: "You have not made any challenges yet." Loading and error states as on the other pages.
- **ChallengeEditor**, two modes from the route:
  - New (`/challenges/new`): only the details form and a "Create challenge" button → `POST /api/challenges`, then `navigate(`/challenges/${id}/edit`, { replace: true })`.
  - Edit (`/challenges/:id/edit`): `GET /api/challenges/:id`. 404 → the message plus a link to My challenges. When `isOwner` is false → "You can only edit your own challenges." and no form. Otherwise the details form, the item list, the picker, one "Save changes" button, and a delete control.
- **ChallengeDetailsForm** (controlled; props `{ value, onChange }` where `value` is `{ name, quote, difficulty, isPublic, tagsText }`): labelled inputs. Name (`maxLength` 100, required), quote (`<textarea>`, `maxLength` 280, with a "12 / 280" counter), difficulty (`<select>` 1-5: "1 - Relaxed", "2 - Easy", "3 - Moderate", "4 - Hard", "5 - Brutal"), tags (one text input, comma separated, hint "Up to 10, letters, numbers and hyphens, e.g. soulslike, no-hit"), and a "Public: anyone can find and join this challenge" checkbox. The editor turns `tagsText` into the array (split on commas, trim, drop empties) when saving and lets the server validate.
- **ChallengeItemList** (props `{ items, onChange }`): an `<ol>`; each item shows the icon, achievement name, game name, a note input (`maxLength` 500, `aria-label` "Note for <name>"), and three buttons: "Move up" (disabled on the first), "Move down" (disabled on the last), "Remove", each with an `aria-label` naming the achievement. Every change calls `onChange` with a NEW array (never mutate). Empty: "No achievements yet. Add some below."
- **AchievementPicker** (props `{ selectedIds, onAdd }`): loads `GET /api/games` once; a "Game" `<select>` of games with `achievementCount > 0` (first option "Choose a game…"); choosing one loads `GET /api/games/:appId` and lists its achievements with `AchievementRow`, each with an "Add" button as `action`, replaced by a disabled "Added" when its id is in `selectedIds`; a search box on achievement name. `onAdd` receives what the item list needs: `{ achievementId, note: '', name, iconUrl, gameName }`. Empty library: "Your library has no games with achievements yet. Sync your games on the Library page first." (with a link). At 100 items the Add buttons are disabled and a note says "A challenge can have at most 100 achievements."
- **Saving** ("Save changes"): `PATCH /api/challenges/:id` with the details, then `PUT /api/challenges/:id/items` with `items.map(({ achievementId, note }) => ({ achievementId, note }))`; replace the editor state from the PUT's response. While saving the button reads "Saving…" and is disabled. Success: "Saved." in a `role="status"` line. Failure: the server's message in a `role="alert"` (if the PATCH succeeded and the PUT failed, say "Details saved, but the achievement list was not: <message>"). 401 → `refresh()`.
- **Unsaved changes:** track a `dirty` flag (set by any edit, cleared by load and by a successful save) and show "Unsaved changes" next to the Save button.
- **Delete:** a "Delete challenge" button reveals an inline confirmation "Delete this challenge for good?" with "Yes, delete" and "Cancel" (no `window.confirm`). "Yes, delete" → `DELETE`, then `navigate('/challenges/mine')`.
- State lives in `ChallengeEditor.jsx`; the three components are presentational. Keep each file under about 150 lines; if `ChallengeEditor.jsx` grows past that, move loading and saving into `client/src/lib/useChallengeEditor.js` and say so in the report.
- Accessible: every input labelled, buttons disabled while their request runs, visible focus styles, status and alert roles as above.

- [ ] **Step 1: Implement** the files above.
- [ ] **Step 2: Verify.** `npm run build` succeeds with no warnings. Hand-trace and list in the report: create → redirect; add three achievements, move the last one up twice, remove the middle one, save (the exact PUT body); a failed PUT after a successful PATCH; delete with cancel and with confirm; a non-owner opening the edit URL. With both dev servers and curl through the Vite proxy, run the same sequence against the API as the demo user (create, patch, get, delete) and paste the status codes. Stop both servers and confirm ports 3000 and 5173 are free. If a browser tool is available, click through; otherwise mark "needs browser check".
- [ ] **Step 3: README**: describe My Challenges and the Challenge Editor in the features section.
- [ ] **Step 4: Commit** `feat: add My Challenges and the Challenge Editor`

---

### Task 6: Deploy and verify (controller)

- [ ] `npm test` and `npm run build` at HEAD.
- [ ] Deploy (`npx --yes vercel@latest deploy --prod --yes`); no migration needed.
- [ ] On the live site with curl as the demo user: create a challenge, PATCH it, GET it, PUT an empty item list, list mine, DELETE it; `GET /api/games/620` → 404; signed out → 401.
- [ ] Push `main`.
