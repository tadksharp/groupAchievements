# Step 5: Mod Dashboard, API Keys, Link Tokens Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in user can register a mod for a game they own, define its custom achievements, create and revoke API keys for it, and any signed-in player can generate a link token for a mod; mod achievements can be added to challenges.

**Architecture:** A mod is a row in `mods` plus its own row in `games` (`kind = 'mod'`, `parent_game_id` = the Steam game); its achievements are ordinary `achievements` rows with `source = 'mod'`, so challenges, progress and completion already work for them. Keys and link tokens are random strings shown once; only their SHA-256 hash is stored, and revoking sets `revoked_at`. This step only manages these records: the public API that consumes a key and a token (`/api/v1/unlock`, `/api/v1/status`) is build step 6.

**Tech Stack:** as Steps 1-4 (Node 26 ESM, Express 5, `pg`, React 19, React Router 7, Vite, `node:test`, `node:crypto`). No new dependencies.

**Spec:** `PROPOSAL.md` (approved, never edit) and `CLAUDE.md`. Schema: `server/migrations/001_initial_schema.sql` (tables `games`, `mods`, `api_keys`, `link_tokens`, `achievements`, `challenge_items`) and `002_source_integrity_and_sync_columns.sql`.

## Global Constraints

- Stack is fixed. Allowed dependencies: server `express`, `pg`; client `react`, `react-dom`, `react-router-dom`, dev `vite`, `@vitejs/plugin-react`. Anything else: stop and report NEEDS_CONTEXT.
- ESM everywhere, plain `.js` on the server, `.jsx` on the client, no TypeScript. One global stylesheet (`client/src/styles.css`, existing CSS custom properties; new classes go at the end and every class used in JSX must exist), no UI framework. SPA only: navigation uses React Router, never a full-page reload.
- Every SQL statement uses `$1`-style parameters and is a fixed string: never build SQL by concatenating request data or by assembling clauses at run time. No ORM.
- Never edit `PROPOSAL.md`, `CLAUDE.md`, or an existing migration file. This step needs no schema change; if you think it does, stop and report NEEDS_CONTEXT.
- Every route requires a signed-in user (`requireUser`) and uses only `req.user.id` as the user. Every route that edits a mod, its achievements or its keys checks that the signed-in user is the mod's author. Link token routes act only on the signed-in user's own tokens.
- Mod API keys and player link tokens: generated with `crypto.randomBytes`, only a SHA-256 hash is stored, the plaintext is returned exactly once (by the POST that creates it) and never logged. No response ever contains a hash. Keys and tokens are revoked by setting `revoked_at`, never deleted.
- API errors are `{ "error": "<human readable message>" }` with the right status; never an HTML page, never a raw database message.
- Text input rules (same as challenges): a value must be a string without a NUL character (write it as the escape `'\0'` in source, never a raw byte); lengths are counted in code points; names are trimmed.
- The author must explain every line: short, obvious code; a 1-3 line header comment per file; comment the why of anything non-obvious (especially in SQL).
- Server tests use `node:test` + `node:assert/strict` against the real local Postgres through `startTestServer(app)`; client logic tests are plain `node:test` files in `client/test/`. `npm test` at the repo root runs both. Test output must be pristine.
- `README.md` is the living doc: update the API table and feature notes in the task that changes them.
- Commit after each task with a conventional message, directly on `main`, ending with the two attribution lines given in the dispatch. Do not push.

## Decisions this plan makes

- **A mod belongs to a Steam game in its author's library** (`parentAppId`), fixed at creation. The mod's name lives in `games.name`.
- **Every signed-in user can read every mod** (name, description, author, achievements): players need that to link a mod. Only the author sees keys.
- **An achievement's `apiName` cannot change** after creation (shipped mods refer to it). Mod achievements have no icon and no rarity.
- **A hidden mod achievement keeps its description secret**: wherever a mod achievement is returned to someone who is not the mod's author and has not unlocked it, `description` is `''` (existing pages then show "Hidden achievement: the description is secret.").
- **Deleting is refused while a challenge uses it.** `challenge_items.achievement_id` is `ON DELETE RESTRICT` on purpose; deleting a mod achievement (or a mod) that any challenge uses answers 409 with the count.
- **One active link token per player and mod.** Generating a new one revokes the previous one in the same transaction.
- **Limits:** 10 mods per author, 100 achievements per mod, 5 active keys per mod.
- **The demo user may do all of this** (shared account, like challenges).

## Review Focus

1. Someone else's mod: PATCH, DELETE, achievement create/edit/delete, key create/revoke all answer 403 and change nothing; an achievement id or key id that belongs to a different mod, addressed under my mod's URL, answers 404 and changes nothing. → Tasks 1, 2.
2. Secrets: the plaintext appears only in the creating response; the database holds only the hash; no GET returns a hash or plaintext; revoking twice keeps the first `revoked_at`; revoking my token never touches another user's. → Task 2.
3. Deleting a mod or achievement that a challenge uses: 409 with a clear message, nothing deleted, never a 500. → Task 1.
4. Odd input: duplicate `apiName`, NUL characters, over-long text, a non-object body, `parentAppId` of a game not in my library or of a mod's game row, ids larger than a Postgres integer: a 4xx with a clear message, never a 500. → Tasks 1, 2.
5. A hidden mod achievement's description is not sent to a non-author who has not unlocked it, in the mod detail, the game detail and a challenge's items. → Tasks 1, 3.

---

## File Structure

```
server/src/modInput.js            pure body checks for mods, mod achievements, key labels
server/src/modQueries.js          SQL for mods and their achievements; toMod()
server/src/routes/mods.js         /api/mods CRUD + /api/mods/:id/achievements
server/src/secrets.js             newSecret(kind), hashSecret(plaintext)
server/src/routes/modKeys.js      /api/mods/:id/keys
server/src/routes/linkTokens.js   /api/link-tokens
server/test/modInput.test.js  mods.test.js  modAchievements.test.js  secrets.test.js  modKeys.test.js  linkTokens.test.js
client/src/pages/Mods.jsx  NewMod.jsx  ModDetail.jsx
client/src/components/LinkTokenPanel.jsx  SecretBox.jsx  ModDetailsForm.jsx  ModAchievementsEditor.jsx  ModKeys.jsx
```

---

### Task 1: Mods and mod achievements API

**Files:**
- Create: `server/src/modInput.js`, `server/src/modQueries.js`, `server/src/routes/mods.js`, `server/test/modInput.test.js`, `server/test/mods.test.js`, `server/test/modAchievements.test.js`
- Modify: `server/src/app.js` (mount the router), `README.md`

**Interfaces:**
- Consumes: `requireUser` (`middleware/auth.js`), `query`, `inTransaction` (`db.js`), `parseId` (`ids.js`); the patterns in `routes/challenges.js` (`findChallengeFor`, `SaveRefused`, re-read after write) and `challengeInput.js` (`isText`, code-point `length`).
- Produces `modInput.js` (pure, each returns `{ fields }` or `{ error }`):
  - `parseModFields(body, { partial }) → { fields: { name, description, parentAppId } }`. Create: `name` required, `description` default `''`, `parentAppId` required. Partial: only sent keys; a `parentAppId` key → `{ error: "A mod's game cannot be changed" }`.
  - `parseAchievementFields(body, { partial }) → { fields: { apiName, name, description, hidden } }`. Create: `apiName` and `name` required, `description` default `''`, `hidden` default `false`. Partial: an `apiName` key → `{ error: "An achievement's API name cannot be changed" }`.
  - Messages: `Request body must be a JSON object`; `Name must be 1 to 100 characters`; `Description must be 1000 characters or fewer`; `Pick a game from your library` (`parentAppId` not an integer in 1..2147483647); `API name must be 1 to 64 characters: letters, numbers, underscores, dots and hyphens` (pattern `/^[A-Za-z0-9_.-]{1,64}$/`, not trimmed); `Achievement name must be 1 to 100 characters`; `Achievement description must be 500 characters or fewer`; `hidden must be true or false`.
- Produces `routes/mods.js`:
  - `export async function findModFor(id, userId, { forWrite }) → { row } | { status, error }`: no such mod → `404 Mod not found`; `forWrite` and not the author → `403 You can only change your own mods`. `row` has at least `id`, `game_id`, `author_id`.
  - Routes and exact responses below. Later tasks add keys to the same mod detail shape through `toMod`.
- Produces `modQueries.js`: the SQL constants and `toMod(row, viewerId) → Promise<mod>` (loads the achievements; Task 2 extends it).

**Mod (detail) shape:**
```
{ id, name, description, authorName, isOwner, createdAt,
  parentGame: { appId, name, iconUrl }, parentInLibrary,
  achievements: [{ id, apiName, name, description, hidden, unlocked, unlockedAt }] }   // ordered by id
```
`unlocked`/`unlockedAt` are the viewer's. `description` is `''` when `hidden` and the viewer is not the author and has not unlocked it (a `CASE` in the SQL). `parentInLibrary`: the viewer owns the parent Steam game.

**Routes:**
| Route | Success | Errors |
|---|---|---|
| `POST /api/mods` | 201 `{ mod }` | 400 body messages; 400 `Pick a game from your library` when no **Steam** game with that app id is in the caller's `user_games`; 409 `You can have at most 10 mods` |
| `GET /api/mods` | `{ mods: [{ id, name, description, authorName, isOwner, parentGame: { appId, name }, achievementCount, createdAt }] }`, the caller's own first, then by `lower(name), id`, `LIMIT 100` | |
| `GET /api/mods/:id` | `{ mod }` | 400 `Invalid mod id`; 404 |
| `PATCH /api/mods/:id` | 200 `{ mod }` (name → `games.name`, description → `mods.description`, one transaction) | 400; 403; 404 |
| `DELETE /api/mods/:id` | 200 `{ ok: true }`: deletes the mod's `games` row; the cascade removes the mod, its achievements, keys, tokens and unlocks | 409 `This mod's achievements are used in N challenge(s). Remove them from those challenges first.` (N = distinct challenges); 403; 404 |
| `POST /api/mods/:id/achievements` | 201 `{ achievement }` (the detail's achievement shape) | 400; 403; 404; 409 `This mod already has an achievement with that API name` (catch Postgres `23505`); 409 `A mod can have at most 100 achievements` |
| `PATCH /api/mods/:id/achievements/:achievementId` | 200 `{ achievement }` | 400 `Invalid achievement id`; 403; 404 `Achievement not found` when it is not this mod's |
| `DELETE /api/mods/:id/achievements/:achievementId` | 200 `{ ok: true }` | 409 `This achievement is used in N challenge(s) and cannot be deleted.`; 403; 404 |

Rules: ownership is checked before the body (as in challenges). Every write statement repeats the ownership or membership condition in its own `WHERE` (`author_id = $n`, `game_id = $n`) and the route answers 404 when no row was affected. Creating a mod inserts the `games` row and the `mods` row in one transaction. A delete that races with a new challenge item raises `23503`: catch it and answer the same 409 without a number (`…are used in a challenge…`). Counting limits may race by one; that is acceptable (comment it).

- [ ] **Step 1: `modInput.test.js`** — one test per message above (create and partial), plus: defaults filled on create; partial returns only sent keys; name trimmed; a 100-code-point emoji name passes and 101 fails; NUL (written `'\0'`) rejected in every text field; `apiName` with a space, empty, 65 chars → error; arrays and `null` bodies → body error. Run: fails (module missing).
- [ ] **Step 2: implement `modInput.js`**; tests pass.
- [ ] **Step 3: `mods.test.js`** (helpers: `createSteamUserSession`; insert a Steam game and `user_games` row directly). Tests: create returns the full shape with `isOwner: true`, `parentInLibrary: true`, `achievements: []`, and the database has a `games` row of kind `mod` pointing at the parent; create with an app id not in my library → 400 and no rows; with an app id that only another user owns → 400; `parentAppId: 2147483648`, `"570"`, missing → 400; the 11th mod → 409; list puts mine first and reports `achievementCount`; another user reads my mod (200, `isOwner: false`, `parentInLibrary: false`); PATCH renames (the `games` row changes) and edits description; PATCH with `parentAppId` → 400; PATCH/DELETE by another user → 403 and nothing changed; DELETE removes the `games`, `mods`, `achievements` rows; DELETE while a challenge item uses one of its achievements → 409 with `1 challenge(s)` and nothing deleted; signed out → 401 on every route; `/api/mods/abc` and `/api/mods/99999999999` → 400; unknown id → 404.
- [ ] **Step 4: `modAchievements.test.js`**: create returns the shape, stores `source = 'mod'`; duplicate `apiName` in the same mod → 409, the same `apiName` in another mod → 201; the 101st → 409; PATCH name/description/hidden; PATCH with `apiName` → 400; an achievement id of another mod (mine too) under this mod's URL → 404 for PATCH and DELETE and nothing changed; a Steam achievement id → 404; another user → 403 on all three; DELETE removes it and any `user_achievements` rows; DELETE while used by a challenge → 409 and still there; hidden: the author sees the description, another user sees `''`, that user sees it after a `user_achievements` row exists; `unlocked`/`unlockedAt` are the viewer's own.
- [ ] **Step 5: implement `modQueries.js` and `routes/mods.js`**, mount in `app.js` (`app.use('/api', modsRouter)`); all tests pass; `npm test` passes.
- [ ] **Step 6: README** — API table rows for the eight routes; a "Mods" feature section (what a mod is in the schema, who can read and change it, the limits, the delete rule, hidden descriptions).
- [ ] **Step 7: Commit** `feat: add mods and mod achievements API`.

---

### Task 2: API keys and link tokens

**Files:**
- Create: `server/src/secrets.js`, `server/src/routes/modKeys.js`, `server/src/routes/linkTokens.js`, `server/test/secrets.test.js`, `server/test/modKeys.test.js`, `server/test/linkTokens.test.js`
- Modify: `server/src/modInput.js` (+ test), `server/src/modQueries.js`, `server/src/routes/mods.js` (detail and list gain fields), `server/src/app.js`, `README.md`

**Interfaces:**
- Consumes: `findModFor`, `toMod` (Task 1).
- Produces `secrets.js` (build step 6 uses `hashSecret` to look up a presented key or token):
  - `newSecret(kind) → { plaintext, hash, prefix }`, `kind` is `'modkey'` or `'link'`. `plaintext = kind + '_' + crypto.randomBytes(24).toString('base64url')` (192 random bits). `prefix = plaintext.slice(0, kind.length + 7)` (the kind, the underscore and 6 characters). `hash = hashSecret(plaintext)`.
  - `hashSecret(plaintext) → string`: SHA-256, hex. Header comment: a fast hash is right here because the secret is long and random (nothing to guess), unlike a password.
- Produces `modInput.js`: `parseKeyLabel(body) → { label } | { error }`: `label` optional, default `''`, trimmed, at most 50 code points → `Label must be 50 characters or fewer`.
- Mod detail gains `linkToken: { id, createdAt } | null` (the viewer's active token for this mod) and, **only when `isOwner`**, `keys: [{ id, prefix, label, createdAt, lastUsedAt, revokedAt }]` newest first (revoked included). For a non-owner the `keys` key is absent. Mod list items gain `linked: boolean`.

**Routes:**
| Route | Success | Errors |
|---|---|---|
| `POST /api/mods/:id/keys` | 201 `{ key: { id, prefix, label, createdAt, lastUsedAt, revokedAt }, plaintext }` | 400; 403; 404; 409 `A mod can have at most 5 active keys. Revoke one first.` |
| `DELETE /api/mods/:id/keys/:keyId` | 200 `{ key }` with `revokedAt` set (`revoked_at = COALESCE(revoked_at, now())`, so a second call keeps the first time) | 400 `Invalid key id`; 403; 404 `Key not found` when it is not this mod's |
| `POST /api/link-tokens` body `{ modId }` | 201 `{ linkToken: { id, modId, modName, createdAt }, plaintext }`; in one transaction, first revokes the caller's active tokens for that mod | 400 `Invalid mod id` (not an integer in range); 404 `Mod not found` |
| `GET /api/link-tokens` | `{ linkTokens: [{ id, modId, modName, createdAt }] }`: the caller's active tokens, newest first | |
| `DELETE /api/link-tokens/:id` | 200 `{ ok: true }` (also when already revoked) | 400 `Invalid link token id`; 404 `Link token not found` when it is not the caller's |

Both creating responses set `Cache-Control: no-store`. Nothing logs a plaintext.

- [ ] **Step 1: `secrets.test.js`**: format `/^modkey_[A-Za-z0-9_-]{32}$/` and `/^link_[A-Za-z0-9_-]{32}$/`; `prefix` is the first `kind.length + 7` characters; `hash` is 64 hex characters and equals `hashSecret(plaintext)`; two calls differ; `hashSecret` is stable. Fails, then implement.
- [ ] **Step 2: `modKeys.test.js`**: create returns the plaintext and the row; the database row's `key_hash` equals `hashSecret(plaintext)` and no column holds the plaintext; the response and the mod detail never contain `hash` (assert on the JSON text); the owner's detail lists keys newest first, another user's detail has no `keys` key; label over 50 → 400; the 6th active key → 409, and after revoking one a new key → 201; revoke sets `revokedAt`, a second revoke returns the same time; a key id of another mod under my mod's URL → 404 and not revoked; another user → 403 for create and revoke; `Cache-Control: no-store` on create; 401 signed out.
- [ ] **Step 3: `linkTokens.test.js`**: create for any existing mod (not mine) → 201 with `modName`; stored hash matches; creating again revokes the first (one active row in the database, two rows total) and never touches another user's token for the same mod; `GET` lists only my active tokens; mod detail `linkToken` and list `linked` reflect it per viewer; revoke → 200, then 200 again, `GET` no longer lists it; another user's token id → 404 and it stays active; `modId` missing, `"1"`, `0`, 2147483648 → 400; unknown mod → 404; deleting the mod removes its tokens (cascade); 401 signed out.
- [ ] **Step 4: implement**, mount both routers in `app.js`; `npm test` passes.
- [ ] **Step 5: README** — API rows; a "Keys and link tokens" section: what each is for, the format, hashing and why SHA-256 is enough here, shown once, revocation, one active token per player and mod, that the unlock API arrives in the next step.
- [ ] **Step 6: Commit** `feat: add mod API keys and player link tokens`.

---

### Task 3: Mod achievements in Game Detail and the challenge picker

**Files:**
- Modify: `server/src/routes/games.js`, `server/src/challengeQueries.js` (`ITEMS_SQL` description masking), `server/test/gameDetail.test.js`, `server/test/challengeItems.test.js` (or `challengeJoin.test.js`), `client/src/pages/GameDetail.jsx`, `client/src/components/AchievementPicker.jsx`, `README.md`

**Interfaces:**
- `GET /api/games/:appId` gains `modAchievements: [{ id, apiName, name, description, iconUrl, hidden, globalPct, unlocked, unlockedAt, modId, modName }]`: every achievement of every mod whose parent is this game, ordered by `lower(mod name), achievement id`. `description` is `''` when hidden, the viewer is not the mod's author and has not unlocked it. `game.achievementCount` / `unlockedCount` stay Steam-only.
- `ITEMS_SQL` (challenge detail): for an item with `a.source = 'mod'`, `description` is `''` when `a.hidden` and the viewer has not unlocked it and is not the mod's author.

- [ ] **Step 1: tests first.** `gameDetail.test.js`: `modAchievements` is `[]` with no mods; with two mods on the game it lists both mods' achievements in order with `modName`, the viewer's `unlocked`, and a mod of a different game is absent; the hidden rule (author sees, stranger does not, stranger sees after unlocking); the Steam counts are unchanged by mod achievements. Challenge items: a challenge containing a hidden mod achievement returns `''` for a non-author who has not unlocked it and the text for the author. Run: fail.
- [ ] **Step 2: implement the SQL**; tests pass.
- [ ] **Step 3: Game Detail page**: when `modAchievements` is not empty, a second section under the Steam list: `<h2>Mod achievements</h2>`, grouped by mod (`<h3>` = a link to `/mods/:modId` with the mod's name), rows through the existing `AchievementRow` with `synced` always true (a mod unlock does not depend on a Steam sync). The existing filter/sort controls keep applying to the Steam list only.
- [ ] **Step 4: Picker**: after a game is chosen, its mod achievements appear in the same result list after the Steam ones, matched by the same search box, each with a `<span className="badge">Mod: {modName}</span>` inside the row's action area next to the Add button, `synced` always true, and `gameName` in the added item set to the mod's name (that is what the server returns for the item afterwards).
- [ ] **Step 5: README** — the response field; "a challenge can mix Steam and mod achievements"; known limit: a game whose only achievements are mod achievements does not appear in the picker's game list.
- [ ] **Step 6:** `npm test`, `npm run build`; **Commit** `feat: show mod achievements in Game Detail and the challenge picker`.

---

### Task 4: Mods page, New mod page, Mod page for players

**Files:**
- Create: `client/src/pages/Mods.jsx`, `client/src/pages/NewMod.jsx`, `client/src/pages/ModDetail.jsx`, `client/src/components/LinkTokenPanel.jsx`, `client/src/components/SecretBox.jsx`
- Modify: `client/src/lib/useApiLoad.js`, `client/src/lib/loadState.js` (+ test if logic is added), `client/src/App.jsx`, `client/src/components/Layout.jsx`, `client/src/styles.css`, `README.md`

**Interfaces:**
- Consumes: the Task 1-2 API; `useApiLoad`, `isChallengeId` (rename-free reuse: it is a positive-integer check), `api`, `useAuth`, `AchievementRow`, `DEMO_LIBRARY_MESSAGE`, `formatDate`.
- Produces `useApiLoad`: a fourth function `reloadQuietly()`: fetches the same path again and replaces `data` when the answer arrives, **without** showing the loading state in between (the key does not change; a second counter is an extra effect dependency). On failure the hook shows the error as usual. Header comment explains when to use which.
- Produces `SecretBox({ label, value, onDismiss })`: shows a secret once: the label, the value in a read-only `<input>` (so it can be selected), a "Copy" button (`navigator.clipboard.writeText`, text changes to "Copied" on success and is silently ignored on failure), the sentence "Copy it now. It will not be shown again.", and a "Done" button calling `onDismiss`.
- Produces `LinkTokenPanel({ mod, onChanged })` (Task 5 does not touch it).
- Routes: `/mods` → `Mods`, `/mods/new` → `NewMod`, `/mods/:id` → `ModDetail` (static routes before `:id`; a non-numeric id renders `NotFound` through a keyed wrapper, as `ChallengeDetail` does). Nav link "Mods" after "My challenges".

**Behavior:**
- `Mods`: `<h1>Mods</h1>`, a "Register a mod" link-button to `/mods/new`, then `<h2>My mods</h2>` (the list items with `isOwner`; empty: "You have not registered any mods yet.") and `<h2>All mods</h2>` (the others; empty: "No other mods yet."). Each entry: the name as a link to `/mods/:id`, "for {parentGame.name} · by {authorName} · N achievement(s)", the description if not empty, and a `Linked` badge when `linked`. Loading / error with Try again as on other pages.
- `NewMod`: loads `/games`. No games: the demo message for the demo user, otherwise "A mod belongs to a game in your library. Sync your library first." with a link to `/library`. Otherwise a form: Name (required, max 100), Description (textarea, max 1000), Game (select of library games by name, first option "Choose a game…"), "Register mod" (disabled while saving or until a name and a game are set). On 201 navigate to `/mods/:id`. Server errors inline with `role="alert"`; 401 → `refresh()`.
- `ModDetail` (this task: the view every signed-in user gets; Task 5 adds the owner's tools to it):
  - Header: `<h1>` name; "for {parentGame.name} · by {authorName}"; the description; when `!parentInLibrary`: a muted line "You do not own {parentGame.name}, so these achievements show as 'Not in your library' in challenges."
  - `<h2>Achievements</h2>`: `AchievementRow` per achievement (`synced` true; pass `iconUrl: null`, `globalPct: null`); empty: "This mod has no achievements yet."
  - `<h2>Link this mod to your account</h2>` → `LinkTokenPanel`: one explanatory sentence ("A link token lets this mod unlock its achievements for you. Paste it into the mod's settings."); when `mod.linkToken` is null a "Generate link token" button; otherwise "You generated a link token on {date}." with "Generate a new one" (text beside it: "The old token stops working.") and "Revoke". Generating shows the plaintext in a `SecretBox`; both actions then call `onChanged` (the page's `reloadQuietly`). Busy state disables the buttons; errors inline with `role="alert"`; 401 → `refresh()`.
  - 404/400 from the API: the not-found view with one link back to `/mods`; other errors: Try again.

- [ ] **Step 1:** `reloadQuietly` in `useApiLoad` (trace by hand and note in the report: quiet reload success; quiet reload failure; quiet reload then path change; `visibleLoad` unchanged).
- [ ] **Step 2:** `SecretBox`, `LinkTokenPanel`, the three pages, routes, nav, CSS.
- [ ] **Step 3:** README (the three pages; how a player links a mod).
- [ ] **Step 4:** `npm test`, `npm run build` clean; curl the flow against the running API on port 3000 as the demo user where the data allows (list mods 200, link-token for an unknown mod 404) and record it. **Commit** `feat: add Mods pages and player link tokens`.

---

### Task 5: Mod Dashboard (the author's tools on the mod page)

**Files:**
- Create: `client/src/components/ModDetailsForm.jsx`, `client/src/components/ModAchievementsEditor.jsx`, `client/src/components/ModKeys.jsx`
- Modify: `client/src/pages/ModDetail.jsx`, `client/src/styles.css`, `README.md`

**Interfaces:**
- Consumes: `mod` (detail shape incl. `keys`), `reloadQuietly`, `SecretBox`, `api`, `useAuth`.
- Each component takes `{ mod, onChanged }`, performs its own API calls, keeps its own busy/error state, and calls `onChanged()` after a successful change.

**Behavior** (rendered only when `mod.isOwner`, under an `<h2>Mod dashboard</h2>` placed after the header and before the Achievements list; the read-only Achievements list from Task 4 is replaced by the editor for the owner):
- `ModDetailsForm`: Name and Description inputs seeded from `mod`, "Save details" (disabled while saving or unchanged), server errors inline. "Delete mod" with the same two-step confirm as the challenge editor ("Delete this mod for good? Its achievements, keys and players' unlocks go with it."); on success navigate to `/mods`; a 409 shows the server's message.
- `ModAchievementsEditor`: `<h3>Achievements (N of 100)</h3>`; each row shows the name, a `Hidden` badge, the `apiName` in `<code>`, the description, and "Edit" / "Delete". Edit turns the row into a small form (name, description, hidden checkbox; the API name shown but not editable) with Save / Cancel; only one row is in edit mode at a time. Delete uses a two-step confirm in the row; a 409 shows the server's message in the row. Below the list an "Add achievement" form: API name (hint: "The id your mod sends, for example boss_rush_complete. It cannot be changed later."), Name, Description, Hidden checkbox, "Add achievement"; the form clears on success and keeps its values on error.
- `ModKeys`: `<h3>API keys</h3>`; one sentence ("A key lets your mod call the unlock API. Anyone holding it can unlock this mod's achievements, so revoke a key that leaks."); a table or list of keys: prefix followed by "…", label, created date, last used ("Never" when null), status (`Active` or "Revoked on {date}"), and a "Revoke" button with a two-step confirm for active keys. A create form: Label (optional, max 50) and "Create key"; the plaintext appears in a `SecretBox`. The form is disabled with the note "5 active keys is the limit. Revoke one first." when five are active.
- Every request: buttons disabled while it runs; 401 → `refresh()`; errors with `role="alert"`.

- [ ] **Step 1:** the three components and the page wiring; CSS.
- [ ] **Step 2:** hand-trace and record in the report: edit one row then start editing another; delete the row being edited; add with a duplicate API name (409 shown, form keeps values); create a sixth key; revoke then the list updates; delete a mod used by a challenge; a non-owner never renders the dashboard or sends its requests.
- [ ] **Step 3:** README ("Mod Dashboard" walkthrough: register, add achievements, create a key, what the Test Console will do next step).
- [ ] **Step 4:** `npm test`, `npm run build` clean. **Commit** `feat: add Mod Dashboard for achievements and API keys`.

---

### Task 6 (controller): verify, deploy, push

- [ ] `npm test`, `npm run build`; deploy; on the live site as the demo user: list mods 200; create a mod → 400 `Pick a game from your library` (the demo library is empty until the seed); link token for an unknown mod 404; signed out 401. Push `main`.
