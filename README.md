# Achievement Challenge Platform

A web app where players sync their Steam achievements and build shareable challenges that can span multiple games. Mod authors can also define custom achievements through a public API and reward players for finishing their content.

## Prerequisites

- Node 22.12 or newer (developed on Node 26)
- PostgreSQL

## Setup

1. `npm install`
2. Copy `.env.example` to `.env` and fill in the values.
3. Create two databases: `groupachievements` (dev) and `groupachievements_test` (tests), for example `createdb groupachievements` and `createdb groupachievements_test` (or `CREATE DATABASE ...` in `psql`). `.env.example` assumes the user `postgres` on port 5432 with no password: edit `DATABASE_URL` and `TEST_DATABASE_URL` in `.env` if your local Postgres uses another user, password or port.
4. `npm run migrate`
5. `npm run seed` (optional, loads the sample data for the demo account; see Sample data). Until you run it the demo account's Library is empty and says the sample data has not been loaded yet.
6. In two terminals, run `npm run server-dev` and `npm run client-dev`.
7. Open http://localhost:5173

## Scripts

| Script | What it does |
| --- | --- |
| `npm run client-dev` | Vite dev server for the React app (port 5173, proxies `/api` to the server) |
| `npm run server-dev` | Express API with auto-restart (port 3000) |
| `npm run migrate` | Applies new SQL files from `server/migrations/` |
| `npm run seed` | Resets and refills the demo account's sample data (safe to run again); prints its target database and refuses a remote one unless `SEED_ALLOW_REMOTE=1` |
| `npm test` | Runs the server tests against the test database, then the client logic tests (sorting, filtering and formatting; no database needed) |
| `npm run build` | Builds the client into `client/dist/` |

## Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string (Neon pooled URL in production) |
| `TEST_DATABASE_URL` | Local/test only: test database; its name must end in `_test` |
| `STEAM_API_KEY` | Steam Web API key (server-side only), required for Steam sync. Get one at https://steamcommunity.com/dev/apikey. Without it the sync routes answer 503 "Steam sync is not set up on this server yet" |
| `SESSION_SECRET` | Long random string for session security |
| `APP_URL` | Public URL of the site, e.g. `http://localhost:5173` |
| `SEED_ALLOW_REMOTE` | Only for `npm run seed`: set to `1` to let it seed a database that is not on this machine (see Seeding production) |

## Sample data

`npm run seed` fills the demo account with a fictional sample world so every feature can be tried without a Steam library. Everything is made up: four games ("Emberfall", "Tidewrack Station", "Lanternwood", "Cinder Circuit", Steam app ids 2000000001 to 2000000004), three sample users with SteamIDs starting with zeros (Sample Author, Sample Player, Sample Rival), two mods (Deep Embers, owned by the demo user, with an active and a revoked API key; and Night Shift, owned by Sample Author; no link tokens, so nothing secret is seeded) and seven challenges. The data also covers some edge cases on purpose: hidden achievements (a Steam one with no description, a mod one whose description the demo user cannot read until unlocking it) and an achievement rarer than 0.1%. The demo user has finished Emberfall, is half way through Tidewrack Station and has not started Lanternwood. The challenge "Deep Embers Run" is one unlock away from done: unlock the demo mod's `lava_walker` achievement through `POST /api/v1/unlock` and it completes.

The seed is re-runnable and resets the demo account: it deletes the challenges and mods created by the demo and sample users, the sample games and the three sample users, and the demo user's library, unlocks, joins and link tokens, then recreates them. Real users keep their accounts, games and own challenges, but a re-seed removes some of their data: their joins and completions in sample or demo-made challenges (those challenges are deleted), their link tokens for the sample mods and their unlocks of those mods' achievements (the mods are deleted), and any of their own challenge items that point at a sample achievement (a challenge left with no items is no longer complete for anyone). Dates are computed from the current time, so the data always looks recent. Run it only against a database you mean to fill.

The seed is one transaction: if it fails, nothing changes and you can run it again. It does not lock the other tables, so it can lose a race with live traffic (for example a player joining a sample challenge at that moment); the next run fixes that. Two seeds cannot interleave: the second waits for the first (a Postgres advisory lock released at commit or rollback).

The command prints which database it is about to change (`Seeding database "name" on host...`, never the user or password) and, if the host is not `localhost`, `127.0.0.1` or `::1`, refuses with exit code 1 unless the environment variable `SEED_ALLOW_REMOTE=1` is set. The check lives in `server/src/seedTarget.js`.

## Signing in

- **Steam**: the "Sign in with Steam" link goes to `/api/auth/steam`, which sends the browser to Steam's OpenID 2.0 page. Steam sends it back to `/api/auth/steam/return`; the server checks the response with Steam (`check_authentication`), creates a session, and redirects to `/library`. On failure you land on `/?error=steam_login_failed`.
- **Demo**: "Try the demo account" calls `POST /api/auth/demo` and signs in as "Demo Player" without Steam. That user is created on the first demo login, and `npm run seed` fills it with sample data (see Sample data).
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
| `POST /api/sync` | Signed in, Steam users only: copies the profile, owned games and playtime from Steam into Postgres |
| `POST /api/sync/:appId` | Signed in, Steam users only: copies one owned game's achievements and your unlocks |
| `GET /api/games` | Signed in: your library as `{ librarySyncedAt, games }`, each game with playtime, achievement total and your unlocked count |
| `GET /api/games/:appId` | Signed in: one owned game as `{ game, achievements, modAchievements }`, each achievement with rarity (`globalPct`, null if unknown) and whether you unlocked it; `modAchievements` lists the achievements of every mod of this game (same fields plus `modId` and `modName`, ordered by mod name then id; `game.achievementCount` and `unlockedCount` stay Steam-only); 404 if the game is not in your library |
| `POST /api/challenges` | Signed in: creates a challenge (`name` required; `quote`, `difficulty`, `isPublic`, `tags` optional); answers 201 `{ challenge }` |
| `GET /api/challenges` | Signed in: browse public challenges that have at least one item, as `{ challenges }` (id, name, quote, difficulty, isPublic, tags, gameNames, creatorName, isOwner, itemCount, unlockedCount, participantCount, joined, completedAt, updatedAt), newest update first, at most 100. Optional filters: `tag`, `appId` (Steam app id), `difficulty` (1-5), `joined=1` (only challenges you joined, even if private or empty). A bad value or a repeated parameter answers 400 |
| `GET /api/challenges/filters` | Signed in: the choices for the filters, `{ tags: [{ tag, count }], games: [{ appId, name, count }] }`, from public non-empty challenges (up to 50 tags, most used first; Steam games by name) |
| `GET /api/challenges/mine` | Signed in: your challenges as `{ challenges }` (id, name, quote, difficulty, isPublic, tags, itemCount, updatedAt), most recently updated first |
| `GET /api/challenges/:id` | Signed in: one challenge as `{ challenge }` with its tags, creator name, `isOwner`, your own `joined`, `joinedAt`, `completedAt`, `unlockedCount`, `itemCount`, `participantCount` and ordered `items` (achievement, game, rarity, whether you unlocked it, and `inLibrary`: whether you own its game) |
| `PATCH /api/challenges/:id` | Signed in, creator only: changes only the fields sent (sending `tags` replaces the whole tag list); answers `{ challenge }` |
| `PUT /api/challenges/:id/items` | Signed in, creator only: body `{ items: [{ achievementId, note }] }` replaces the whole ordered list (array order is the order; `[]` clears it); at most 100 items, notes up to 500 characters, no repeats; every achievement must come from a game in your library; answers `{ challenge }` |
| `POST /api/challenges/:id/join` | Signed in: joins a challenge you can see (public, yours, or already joined); joining twice changes nothing; answers `{ challenge }` with `joined: true` |
| `DELETE /api/challenges/:id/join` | Signed in: leaves a challenge (removes only your own participation, also fine if you never joined); answers `{ ok: true }` |
| `DELETE /api/challenges/:id` | Signed in, creator only: deletes the challenge with its items, tags and participants; answers `{ ok: true }` |
| `POST /api/mods` | Signed in: creates a mod (`name`, `parentAppId` required, `description` optional); `parentAppId` must be a Steam game in your library; at most 10 mods per author; answers 201 `{ mod }` |
| `GET /api/mods` | Signed in: every mod as `{ mods }` (id, name, description, authorName, isOwner, linked, parentGame, achievementCount, createdAt), yours first, then by name, at most 100 |
| `GET /api/mods/:id` | Signed in: one mod as `{ mod }` with its parent game, `parentInLibrary` and its `achievements` (with your own `unlocked` and `unlockedAt`), your active `linkToken` (or `null`) and, for the author only, its `keys` |
| `PATCH /api/mods/:id` | Signed in, author only: changes `name` and/or `description`; `parentAppId` cannot change; answers `{ mod }` |
| `DELETE /api/mods/:id` | Signed in, author only: deletes the mod with its achievements, keys, tokens and unlocks; answers `{ ok: true }`, or 409 while any challenge (possibly another player's) uses one of its achievements |
| `POST /api/mods/:id/achievements` | Signed in, author only: adds an achievement (`apiName` and `name` required, `description`, `hidden` optional); at most 100 per mod; answers 201 `{ achievement }`, 409 for a repeated `apiName` |
| `PATCH /api/mods/:id/achievements/:achievementId` | Signed in, author only: changes `name`, `description`, `hidden` (not `apiName`); answers `{ achievement }`; 404 if the achievement is not this mod's |
| `DELETE /api/mods/:id/achievements/:achievementId` | Signed in, author only: deletes the achievement and its unlocks; 409 while any challenge (possibly another player's) uses it; answers `{ ok: true }` |
| `POST /api/mods/:id/keys` | Signed in, author only: creates an API key (`label` optional, up to 50 characters); at most 5 active keys per mod (409); answers 201 `{ key, plaintext }`, the only time the plaintext is shown |
| `DELETE /api/mods/:id/keys/:keyId` | Signed in, author only: revokes a key (a second call keeps the first `revokedAt`); answers `{ key }`; 404 if the key is not this mod's |
| `POST /api/link-tokens` | Signed in: body `{ modId }`; creates a link token for any mod and revokes your previous one for that mod; answers 201 `{ linkToken, plaintext }`; 400 for a bad `modId`, 404 for an unknown mod |
| `GET /api/link-tokens` | Signed in: your active link tokens as `{ linkTokens }` (id, modId, modName, createdAt), newest first |
| `DELETE /api/link-tokens/:id` | Signed in: revokes one of your own tokens; answers `{ ok: true }` (also when already revoked); 404 if it is not yours |
| `POST /api/v1/unlock` | Mod API (no session): headers `Authorization: Bearer <key>` and `X-Link-Token`; body `{ "achievement": "<apiName>" }`; unlocks one of the mod's achievements for the linked player; answers 200 `{ achievement, newlyUnlocked, unlockedAt }`; 400, 401, 404, 429 (see "Mod Achievement API") |
| `GET /api/v1/status` | Mod API (no session): same headers; answers 200 `{ mod, player, achievements }` with the player's unlocked state for every achievement of the mod; 401, 429 |

### Steam sync

`POST /api/sync` calls `GetPlayerSummaries` (display name and avatar) and `GetOwnedGames` (games, icons, playtime) and stores them in `users`, `games` and `user_games`. `POST /api/sync/:appId` then calls `GetSchemaForGame`, `GetGlobalAchievementPercentagesForApp` and `GetPlayerAchievements` for that one game and stores `achievements` and `user_achievements`. Rarity is optional: if that call fails, the sync still succeeds and any stored percentages are kept.
Each game is its own request because a serverless function has a time limit, and syncing a whole library in one call could exceed it. The Library page calls it once per game.
A private profile does not crash anything: the sync answers 200 with `isPrivate: true`, deletes nothing, and the page explains how to make the profile public. A game whose achievement progress is hidden is not marked as synced, so the Library keeps showing it as "Not synced yet" instead of 0%. Syncing twice never duplicates rows.
`STEAM_API_KEY` is required and is read only on the server; it is never sent to the browser. Without it, sync answers 503. The demo account cannot sync (it has no SteamID).

### Library view

The Library page (`/library`) lists every owned game as a card: icon, playtime, and an achievement progress bar (`12 / 51 (24%)`), or "Not synced yet" / "No achievements". A filter box searches by name and a menu sorts by name, most played, or highest/lowest completion.

Steam users get two buttons. **Sync library** fetches the owned-games list. **Sync achievements** syncs every played game one request at a time (never-synced games first), shows "Syncing 3 of 41: Portal 2", and has a **Stop** button; each card also has its own **Sync** button. If Steam hides the games list or achievements because the profile is private, the page says to set Game details to Public in Steam privacy settings. The demo account never sees the sync buttons; with the sample data loaded it sees the normal Library, and without it a note that the sample data has not been loaded yet.

### Game Detail view

Each game name in the Library links to `/games/:appId`. The page shows the game's icon, playtime and completion bar, then every achievement with its icon (greyed when locked), description, a "Hidden" badge, rarity ("4.3% of players", "Under 0.1% of players" or "Rarity unknown") and status ("Unlocked 3/14/2025", "Unlocked", "Locked", or "Not synced" when you have not synced that game yet, because your progress is then unknown). Secret achievements with no description show "Hidden achievement: the description is secret." A **Show** menu (All, Locked, Unlocked, Hidden), a **Sort** menu (Steam order, rarest, most common, name, recently unlocked) and a name search narrow the list; they are applied in the browser while rendering. **Sync this game** (Steam users only) syncs that one game and reloads the page. A never-synced game says so, and a game with no achievements says that. A game that is not in your library shows the server's message with a link back to the Library.

### Browsing challenges

**Challenges** (`/challenges`, the second link in the header nav, after Library) lists public challenges, newest update first (up to 100). Each card shows the name (linking to `/challenges/:id`), quote, creator, difficulty, achievement and joined counts, games, tags, and, for challenges you joined, a progress bar and a "Completed" badge. Three dropdowns filter by tag, game and difficulty, with a **Clear filters** button. The filters live in the URL (`?tag=...&appId=...&difficulty=...`), so a filtered view can be linked and survives a reload. The game filter also matches challenges built from that game's mod achievements. If the filter options cannot be loaded the list still shows. The page loads through the shared `useApiLoad` hook (`client/src/lib/useApiLoad.js`).

### Challenge Detail and joining

**Challenge Detail** (`/challenges/:id`) shows one challenge: name, quote, creator, difficulty, joined count, tags, a Private badge, and an **Edit** link for the creator. Your own progress (a bar and "3 / 7 achievements (42%)", plus "Completed on <date>" once finished) is shown whether or not you joined. **Join challenge** adds you; **Leave challenge** removes you. Below is the ordered list of achievements, each with its icon (greyed until unlocked), description, the creator's note, rarity, game (a link to the game page when you own it) and a status: Unlocked, Locked, or Not in your library. Progress updates when you sync a game. A private challenge that is not yours and that you did not join answers "Challenge not found". **My challenges** also has a **Challenges I joined** section (cards with progress, linking to the detail page); each of your own challenges has a **View** link next to its editor link.

### My Challenges and the Challenge Editor

**My challenges** (`/challenges/mine`, also in the header nav) lists your challenges with quote, difficulty, achievement count, tags and Public/Private, and has a **New challenge** button. `/challenges/new` is the details form (name, quote, difficulty, tags, public); **Create challenge** saves it and opens the editor. `/challenges/:id/edit` adds the ordered achievement list (note per item, Move up, Move down, Remove) and a picker: choose a game from your library, search its achievements and press Add (up to 100). **Save changes** sends the details (PATCH) and then the whole list (PUT); "Unsaved changes" shows until a save succeeds. **Delete challenge** asks for confirmation inline. The picker lists only games with synced achievements; a game you have not synced yourself shows its achievements as "Not synced". While a save or delete runs the whole form is disabled, and the browser asks before a reload or tab close while changes are unsaved (links inside the app are not blocked). Opening someone else's challenge here says you can only edit your own.

### Challenges

A challenge is a named, ordered list of achievements (from any game) with a quote, a difficulty and tags, made by one user. It is private until the creator sets `isPublic`.

Saving a challenge's items replaces the whole list in one database transaction: the challenge row is locked (`SELECT ... FOR UPDATE`), the requested achievements are checked against your library (a mod's achievements count when you own its parent game), the old rows are deleted and the new ones inserted with `position` = index. The row lock makes two saves of the same challenge run one after the other, so they cannot collide on the unique constraints; if any check fails nothing changes.

**Browsing challenges.** `GET /api/challenges` lists public challenges that contain at least one achievement, newest update first, up to 100. Filter by `tag` (case-insensitive), `appId`, `difficulty` or any combination; an empty value means no filter, unknown parameters are ignored. `joined=1` instead lists the challenges you joined (a challenge made private afterwards stays in your list; `isPublic` tells them apart). A bracket parameter such as `tag[x]=a` is treated as an unknown parameter and ignored. `unlockedCount`, `joined` and `completedAt` are always your own.

Visibility rule, the same for every route with a challenge id: a challenge is visible when it is public, or yours, or you joined it. One that does not exist, or is private and neither yours nor joined by you, answers 404 "Challenge not found" (it looks like it does not exist). A participant of someone else's private challenge can read it (200) but gets 403 for changes. Any challenge of someone else that you can see can be read, but changing or deleting it answers 403 "You can only change your own challenges". The demo user can create and edit challenges like anyone else, but the demo account is shared by everyone who uses it. A public challenge shows the names of hidden achievements (as Steam's own global stats pages do).

Input limits (checked first in `server/src/challengeInput.js` for friendly messages): name 1 to 100 characters; quote up to 280 (default empty); difficulty a whole number 1 to 5 (default 3); `isPublic` true or false (default false); up to 10 tags, each 1 to 30 characters of letters, numbers and hyphens starting with a letter or number, stored lowercase without duplicates; at most 100 items, each with a note of up to 500 characters. Text containing a NUL character is rejected. A request body can be up to 1 MB.

Which rules the database also enforces and which only the server code checks:
- Database constraints too: name, quote and note lengths, the difficulty range (1 to 5), tag length (1 to 30) and lowercase, and one row per achievement per challenge.
- Server code only: which characters a tag may contain, the 10-tag limit and the 100-item limit.

### Mods

A mod is a row in `mods` plus its own row in `games` (`kind = 'mod'`, `parent_game_id` = the Steam game it modifies); the mod's name lives in `games.name`. Its custom achievements are ordinary `achievements` rows with `source = 'mod'` on that games row, so challenges and progress work for them like for Steam ones. A mod belongs to a Steam game in its author's library, chosen at creation and never changed.

Every signed-in user can read every mod (players need that to link one); only the author can change or delete it (403 otherwise, and an achievement id of a different mod answers 404). Limits: 10 mods per author, 100 achievements per mod, and an achievement's `apiName` (letters, numbers, `_`, `.`, `-`, up to 64) is unique within its mod and cannot change. Text limits (names and descriptions are trimmed): mod name 1 to 100 characters, mod description up to 1000, API name up to 64 (pattern above), achievement name 1 to 100, achievement description up to 500. A mod or achievement that any challenge uses cannot be deleted: the API answers 409 with the number of challenges ("...used in N challenge(s), which may belong to other players, so it cannot be deleted"). Another player's challenge can therefore block a delete, and the author retires a mod by revoking its keys instead. A hidden achievement's description is shown only to the author and to players who unlocked it; everyone else gets an empty string. The Game Detail page lists a game's mod achievements in a "Mod achievements" section grouped by mod, and the challenge editor's picker shows them after the Steam ones with a "Mod: name" badge, so a challenge can mix Steam and mod achievements. Browsing challenges by game also finds challenges that use that game's mod achievements, and the game filter counts them. Known limit: a game whose only achievements are mod achievements does not appear in the picker's game list (it lists games with synced Steam achievements).

### Mod pages

**Mods** (`/mods`, in the header nav) lists the mods you registered under "My mods" and everyone else's under "All mods": name (a link), parent game, author, achievement count, description and a "Linked" badge when you have an active link token. **Register a mod** (`/mods/new`) takes a name, a description and a game from your library (sync your library first; the demo account uses the sample games from `npm run seed`). The **mod page** (`/mods/:id`) shows the description, a note when you do not own the parent game, the mod's achievements (hidden ones keep their description secret), and the link token panel.

To link a mod as a player: open the mod page, press **Generate link token**, press **Copy** and paste the token into the mod's settings. The token is shown once, until you press **Done**; **Generate a new one** replaces it (the old one stops working) and **Revoke** disables it. After a change the page refreshes quietly in the background, so the token you are looking at stays on screen; if that background refresh fails, what is on screen is kept.

### Mod Dashboard

On your own mod's page (`/mods/:id`) an extra **Mod dashboard** appears; other players never see it and it sends no requests for them.

1. Register a mod (`/mods/new`), then open it from "My mods".
2. **Save details** changes the name and description (disabled until something changed). **Delete mod** asks first; it answers with the server's message if a challenge still uses one of its achievements.
3. Under **Achievements (N of 100)** use **Add achievement**: an API name (the id your mod sends; it cannot be changed later), a name, a description and a Hidden checkbox. **Edit** changes everything except the API name (one row at a time); **Delete** asks first and is refused while a challenge uses the achievement.
4. Under **API keys** press **Create key**, copy the key and press **Done** (it is shown once). A mod can have 5 active keys; **Revoke** (with a confirm) frees a slot. Revoked keys stay in the list.

The **Test console** (next section) lets you send an unlock with one of these keys and a link token and see the result, before wiring the key into your real mod.

### Mod Test Console

The page `/console` (nav link "Test console") plays the part of a game mod, so the mod features can be tried without installing one. It calls the public API (`/api/v1/unlock` and `/api/v1/status`) from the browser with only the two headers and no session cookie. `/console?mod=<id>` preselects a mod; the mod page links to it.

Walkthrough for graders:

1. Click "Try the demo account" (after `npm run seed`), then open **Mods** and the sample mod you own, "Deep Embers".
2. Press **Open the test console for this mod**. Step 1 shows the mod already chosen.
3. Step 2: press **Create a key for me** (it first revokes this mod's earlier keys labelled `Test console`, so repeated use never fills the 5-key limit). Step 3: press **Generate a link token for me**. Both fill password-type inputs; the secrets exist only in the page's memory (never the URL, local storage, the log or the curl text).
4. Step 4: choose the achievement `lava_walker` and press **Send unlock**. The log shows the call as a `curl` command (with `$MOD_KEY` and `$LINK_TOKEN` placeholders), `200 OK` and the JSON answer with `newlyUnlocked: true`.
5. Press **Send unlock** again: still 200, now `newlyUnlocked: false`. Type a made-up name under "Other API name" to see a 404, or **Get status** to list the mod's achievements.
6. Open **Challenges**, then "Deep Embers Run" (the demo user has joined it): it is now complete.

The completing unlock works once per seed on the shared demo account: after someone has unlocked `lava_walker`, the console answers `newlyUnlocked: false` and says "Already unlocked". To try a fresh unlock, add a new achievement to the mod on its page, put it in a challenge of your own (or any challenge you can edit), join that challenge, then unlock the new achievement from the console. Running `npm run seed` again also resets everything.

Changing the mod clears the key, the token and the log. The log keeps the newest 20 calls. The demo account is shared, so if a key or token stops working, someone else replaced it: create a new one. Earlier visitors may already have unlocked the sample achievements. Pasted keys and tokens are trimmed before they are sent. The console only creates keys for mods you own; to run the logged curl commands yourself, create a key on the mod page, where it can be copied. A mod can have 5 active keys; at the limit the console shows the server's message and a link to the mod page to revoke one.

### Keys and link tokens

A mod API key (`modkey_...`) lets the mod's own code prove which mod it is; a player link token (`link_...`) lets that mod's code name one player. The public API that uses them is described under "Mod Achievement API".

Both are `kind_` plus 32 random URL-safe characters (24 bytes from `crypto.randomBytes`, 192 bits). The server stores only the SHA-256 hash (`key_hash`, `token_hash`) and a short prefix for keys so the author can tell them apart. SHA-256 is enough because the secrets are long and random, so there is nothing to guess; a slow hash is for human-chosen passwords. The plaintext is returned once, by the request that creates it (with `Cache-Control: no-store`), and can never be shown again. No response contains a hash.

Revoking sets `revoked_at` (the row stays; a second revoke keeps the first time). A mod has at most 5 active keys, and only its author sees or manages them. A player has one active link token per mod: creating a new one revokes the old one in the same transaction. Creating a key, a link token or a mod achievement first takes a row lock on the mod (`SELECT ... FOR UPDATE`), so simultaneous requests run one after the other: there is exactly one active token per player and mod, and the 5-key and 100-achievement limits hold even for simultaneous requests. Revoked rows are kept. (The 10-mods-per-author limit has no lock: simultaneous requests can exceed it, which is harmless.)

### Mod Achievement API

For mod authors. Two endpoints let a mod report unlocks for a player. They do not use the website session; each request carries two secrets in headers: `Authorization: Bearer modkey_...` (an API key from the Mod Dashboard) and `X-Link-Token: link_...` (the player's link token for this mod). The key says which mod is calling, the token says which player. A token issued for another mod is refused.

| Call | Success | Errors |
|---|---|---|
| `POST /api/v1/unlock` with body `{ "achievement": "<apiName>" }` | 200 `{ "achievement": { "apiName", "name" }, "newlyUnlocked": true or false, "unlockedAt" }` | 400 `Send { "achievement": "<API name>" }` (the body is not an object, or `achievement` is not an API name: 1 to 64 letters, numbers, `_`, `.` or `-`; a body that is not valid JSON at all, including a bare `null`, gets the app-wide 400 `Request body is not valid JSON`); 401 `Missing or invalid API key`; 401 `Missing or invalid link token`; 404 `This mod has no achievement with that API name`; 429 |
| `GET /api/v1/status` | 200 `{ "mod": { "id", "name" }, "player": { "displayName" }, "achievements": [{ "apiName", "name", "unlocked", "unlockedAt" }] }` in creation order | 401 (both messages as above); 429 |

- **Achievement format.** `achievement` must be a string of 1 to 64 letters, numbers, `_`, `.` and `-` (the same rule as when an author creates the API name, and case matters). Anything else is 400, because such a name can never exist.
- **Keys and tokens.** A missing, malformed, unknown or revoked key is the same 401, and so is a missing, malformed, unknown, revoked or other-mod token. A key can only unlock achievements of its own mod: a Steam achievement's name or another mod's name answers 404. Descriptions are never returned.
- **Rate limit.** 60 requests per minute per API key (fixed window). Every request that presents a valid key counts, even if it then fails (a bad token, a bad body). The key's `last_used_at` means "last presented": it is set as soon as a valid key arrives, even when the request then fails. Over the limit the answer is 429 `Too many requests. Try again in N seconds.` with a `Retry-After: N` header. The count is kept in the `api_rate_limits` table, so it holds across serverless instances.
- **Idempotent.** Unlocking again changes nothing: the answer is 200 with `newlyUnlocked: false` and the original `unlockedAt`. Two simultaneous unlocks leave one row, and unlocks for one player are processed one at a time (see Progress and completion). A new unlock also completes any challenge the player has now finished. The player does not need to own the parent game.
- **Caching.** Every response, errors included, carries `Cache-Control: no-store`.
- **No CORS.** The API sends no CORS headers, so a web page on another origin cannot call it from a browser; native mods and the same-origin Test Console are unaffected.
- **Known limits.** The 60 per minute budget is per key, and a key ships inside the mod, so all of a mod's players share it and anyone who extracts the key can use it up. Requests with an unknown or revoked key are not rate limited (each costs one hash and one indexed lookup).

The curl examples use bash syntax (on Windows PowerShell, use Git Bash or adapt the quoting).

```
curl -X POST https://YOUR-APP.vercel.app/api/v1/unlock \
  -H "Authorization: Bearer modkey_YOUR_KEY" \
  -H "X-Link-Token: link_YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"achievement":"FIRST_JUMP"}'

curl https://YOUR-APP.vercel.app/api/v1/status \
  -H "Authorization: Bearer modkey_YOUR_KEY" \
  -H "X-Link-Token: link_YOUR_TOKEN"
```

### Progress and completion

Progress is never stored: it is computed on every read by joining a challenge's items with your own unlocks (`unlockedCount` of `itemCount`). Only the moment of completion is stored, in `challenge_participants.completed_at`. It is stamped by one SQL statement (`server/src/completions.js`) that runs after a game sync (once the unlocks are saved), after you join, and after the creator saves a new item list. A challenge is complete when it has at least one item and you have unlocked every item; an empty challenge is never complete, and an already stamped time is never overwritten. When the creator saves a new item list, `completed_at` is cleared only for participants who are no longer complete (`clearStaleCompletions`, in the same file) and stamped for those who now are; a participant who still has everything keeps their original completion time, so a note-only save changes nothing. Anyone can see and join a public challenge; a private one is visible to its creator and to people who joined it before it was made private. Joining does not require owning the games.

**Unlocks through the mod API.** Unlocks for one player are processed one at a time (each unlock first locks that player's `users` row), so two simultaneous unlocks cannot both miss a completion.

**Known limitation.** Completion is stamped by three callers (a game sync, joining, saving an item list) that run in separate transactions under READ COMMITTED. If a creator saves a new item list in the same few milliseconds that a participant's sync or join completes the old one, that participant can be left marked complete for a list they have not finished (it is corrected the next time the list is saved); the opposite overlap can delay a stamp until the participant's next sync. Taking a lock on the challenge row inside the stamp would close it; it was left out to keep the code simple.

## Schema

Defined in `server/migrations/001_initial_schema.sql`, amended by `002_source_integrity_and_sync_columns.sql`; `003_api_rate_limits.sql` adds the rate-limit table.

- `users`: Steam accounts and the one demo account. `steam_id` unique, 17 digits; only the demo user may lack one. `library_synced_at` is when the owned-games list was last fetched from Steam (NULL = never).
- `sessions`: server-side login sessions. Primary key is a hash of the cookie id; cascades with the user.
- `games`: Steam games and mod games (`kind`). A steam game needs `steam_appid`; a mod game needs `parent_game_id`.
- `mods`: a mod and its author; one-to-one with its `games` row (`game_id` unique).
- `api_keys`: mod API keys, stored as a unique SHA-256 hash; `revoked_at` revokes.
- `link_tokens`: tokens linking a player to a mod, hashed and revocable.
- `api_rate_limits`: one row per API key (`key_id`, cascades with the key): the start of the current one-minute window and the requests counted in it.
- `achievements`: Steam and mod achievements together. `source` is `steam` or `mod`; unique on (`game_id`, `api_name`). `source` must match the game's `kind`, enforced by a composite foreign key (`game_id`, `source`) to `games (id, kind)`. `global_pct` has three decimals.
- `user_games`: games a user owns, with playtime (>= 0). Primary key (`user_id`, `game_id`).
- `user_achievements`: unlocks. Primary key (`user_id`, `achievement_id`), so repeat unlocks are no-ops with `ON CONFLICT DO NOTHING`. `unlocked_at` NULL means unlocked, time unknown.
- `challenges`: a user's challenge. Difficulty 1-5, quote up to 280 characters.
- `challenge_items`: achievements in a challenge, ordered by `position`. Unique per achievement and per position (position check is deferred so reorders can swap).
- `challenge_tags`: lowercase tags, 1-30 characters.
- `challenge_participants`: who joined a challenge; `completed_at` set on completion.

### Migrations

Migrations are numbered `.sql` files in `server/migrations/`. `npm run migrate` applies each new one in a transaction and records it in `schema_migrations`. Never edit a migration after it has run; add a new numbered file instead. Applied so far: 001 (initial schema), 002 (source integrity and sync columns), 003 (API rate limits).

## Deployment

Live at https://group-achievements.vercel.app (one Vercel project, `group-achievements`).

### How it is laid out on Vercel

The project uses Vercel **Services** (a beta feature). `vercel.json` declares two services in one project, plus routing rules:

```json
"services": {
  "client": { "root": "client", "framework": "vite",
              "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] },
  "server": { "root": "server", "framework": "express", "entrypoint": "index.js" }
},
"rewrites": [
  { "source": "/api/(.*)", "destination": { "service": "server" } },
  { "source": "/(.*)",     "destination": { "service": "client" } }
]
```

- `client` is the Vite build of the React SPA. `server` is the Express app; `server/index.js` default-exports it and Vercel runs it as a serverless function.
- `/api/*` goes to `server`; everything else goes to `client`. The Express app receives the original path (`/api/health`, not `/health`), which is why its routes are mounted under `/api`.
- The `client` service rewrites every path to `/index.html`. Without that, opening a deep link like `/library` would 404, because no such file exists; with it the SPA loads and React Router takes over.

### Database

Postgres on Neon (`group-achievements-db`, free plan), created through the Vercel Marketplace Neon integration and connected to the project. The integration sets `DATABASE_URL` (the **pooled** string, host contains `-pooler`) and `DATABASE_URL_UNPOOLED` (the direct connection). The app uses the pooled one, because many short-lived serverless instances would otherwise exhaust Postgres connections. The direct one is used only for migrations.

### Production environment variables

| Name | Comes from | Used for |
| --- | --- | --- |
| `DATABASE_URL` | Neon integration (pooled) | The app's database connection |
| `DATABASE_URL_UNPOOLED` | Neon integration (direct) | Running migrations |
| `SESSION_SECRET` | Set by hand (random 32 bytes, hex) | Session security |
| `APP_URL` | Set by hand (the live URL) | Steam `return_to` and the post-login redirect |
| `STEAM_API_KEY` | Set by hand (https://steamcommunity.com/dev/apikey) | Steam sync; set it in `.env` locally and in the Vercel project for production |

### Running migrations against production

Migrations do not run on deploy. Run them from your machine against the direct connection. Migrations 001, 002 and 003 are applied in production, and production has been seeded with the sample data.

```powershell
vercel env pull .vercel/.env.production.local --environment=production
# Copy the value of DATABASE_URL_UNPOOLED from that file, then set it for this one command only:
$env:DATABASE_URL = "<value of DATABASE_URL_UNPOOLED>"; npm run migrate; Remove-Item Env:DATABASE_URL
```

Do not leave `DATABASE_URL` set in your shell, or later local runs would hit production. `.vercel/` is git-ignored.

### Seeding production

To load the sample data on the live site, use the same pattern: the direct (unpooled) connection, set for this one command only, plus the flag that confirms a remote target. The order is: migrate, deploy, seed (the seed needs the current schema, and the app code that reads the sample data should be live).

```powershell
$env:DATABASE_URL = "<value of DATABASE_URL_UNPOOLED>"; $env:SEED_ALLOW_REMOTE = "1"; npm run seed; Remove-Item Env:DATABASE_URL; Remove-Item Env:SEED_ALLOW_REMOTE
```

The command prints the database name and host before it changes anything; check them. It deletes and recreates the sample world and resets the demo account (see "Sample data" for what a re-seed removes from real users' data).

### Deploying

From the repo root run `vercel deploy --prod` (CLI v68 was used, via `npx vercel@latest`). The GitHub repository is not connected to the Vercel project, so pushing to GitHub does not deploy.

### Caveats

- Steam sign-in only works on the production URL: `APP_URL` points there, so a preview deployment would redirect to production.
- `server/src/env.js` throws `APP_URL is not set` when `VERCEL` is set and `APP_URL` is missing. `vercel dev` and files written by `vercel env pull` set `VERCEL=1`, so local runs that load such a file need `APP_URL` too. Normal local development with the root `.env` is unaffected.
- `pg` prints a warning that `sslmode=require` is treated as `verify-full` when connecting to Neon. It is informational.
