# Achievement Challenge Platform

A web app where players sync their Steam achievements and build shareable challenges (named, ordered sets of achievements that can span several games). Mod authors can also define custom achievements and reward players for finishing their content through a small public API.

**Live site:** https://group-achievements.vercel.app (click "Try the demo account"; no Steam account needed)

## Quick rundown (start here)

My personal notes, before the in-depth tutorial I hand curated and put together (with an assist from Claude). This first section is my own quick rundown; everything below it is extremely technical and in depth. I didn't know how much to include, but this top section should be enough.

1. **Sign in.** Use the demo account on the home page or, if you're feeling fun, sign in with your Steam account.
2. **Explore the pages and the library.** The demo accounts come with demo games. If you sign in with your real Steam account, it syncs all of your games and achievements.
3. **Create a challenge.**
   1. Click **My challenges**.
   2. Click **New challenge**.
   3. Give it a name, a quote and a difficulty, then create it.
   4. Pick a game and add the achievements you'd like to use.

For a script that walks through every feature with the demo accounts, see [docs/DEMO.md](docs/DEMO.md).

---

**Stack:** a React single-page app (`client/`, Vite and React Router), an Express JSON API (`server/`) and PostgreSQL through the `pg` library with hand-written, parameterized SQL (no ORM). Hosted on Vercel with Neon Postgres.

## Contents

1. [Feature tour](#feature-tour)
2. [Quick start](#quick-start)
3. [Scripts](#scripts)
4. [Environment variables](#environment-variables)
5. [Try it in five minutes](#try-it-in-five-minutes)
6. [Group challenges](#group-challenges)
7. [Ratings, comments and leaderboards](#ratings-comments-and-leaderboards)
8. [Database schema](#database-schema)
9. [Sessions and Steam sign-in](#sessions-and-steam-sign-in)
10. [Steam sync](#steam-sync)
11. [API](#api)
12. [Sample data and the seed](#sample-data-and-the-seed)
13. [Testing](#testing)
14. [Deployment](#deployment)
15. [Design decisions and known limitations](#design-decisions-and-known-limitations)

## Feature tour

The pages, in click-through order. Every page except the landing page needs a signed-in user. Everything runs in one React app with client-side routing (no full-page reloads, except the round trip to Steam when signing in).

- **Landing** (`/`): "Sign in with Steam", "Try the demo account" (a shared, pre-filled user that needs no Steam account) and "Or sign in as a sample player" (Sample Author, Sample Player or Sample Rival). A failed Steam login returns here with an error message.
- **Home** (`/home`): **Your groups** (a card per group challenge you are in, with progress, "Rank r of m" and "Leader: <name> (n)" or "You are in the lead"), **Recent activity** (the 15 newest unlocks in your groups) and **In progress** (up to 6 unfinished non-group challenges). See [Home dashboard and ranking](#home-dashboard-and-ranking).
- **Library** (`/library`): every game you own with playtime and a progress bar such as `12 / 51 (23%)` (percentages round down), or "Not synced yet" / "No achievements"; filter and sort controls. Steam users get **Sync library**, **Sync achievements** (one game per request, with a **Stop** button) and a per-card **Sync**; a private profile gets a message to set Game details to Public. The demo account has **Reset sample data** instead (see [Sample data](#sample-data-and-the-seed)).
- **Game Detail** (`/games/:appId`): every achievement with icon (greyed when locked), description, a "Hidden" pill, rarity ("4.3% of players", "Under 0.1% of players" or "Rarity unknown") and status; Show, Sort and search controls; **Sync this game**; mod achievements for the game grouped by mod.
- **Browsing challenges** (`/challenges`): public challenges with at least one achievement, newest update first (up to 100), with creator, difficulty, counts, rating such as `★ 4.3 (12)`, a "Group" pill, games, tags and your progress. Tag, game and difficulty filters live in the URL (`?tag=...&appId=...&difficulty=...`), so a filtered view can be linked and survives a reload; the game filter also finds challenges built from that game's mod achievements.
- **Challenge Detail** (`/challenges/:id`): pills (creator, difficulty, joined count, tags, "Private", rating such as `★ 4.3 (12 ratings)` or `No ratings yet`), a "Your progress" panel ("3 of 7 unlocked"), **Join challenge** / **Leave challenge**, an **Edit** link for the creator, and the ordered achievement list. A private challenge that is not yours and that you did not join answers "Challenge not found". Group challenges add the tabs **Achievements** and **Members (N)**. Everyone except the creator gets five rating stars and **Clear rating**; **Comments** end the Achievements panel.
- **My challenges and the editor** (`/challenges/mine`, `/challenges/new`, `/challenges/:id/edit`): a details form (name, quote, difficulty, tags, public, and "Group challenge: invite friends with a link") and, once saved, an ordered achievement list (a note per item, Move up, Move down, Remove) with a picker for games with synced achievements (up to 100 items; mod achievements carry a "Mod: name" pill). **Save changes** sends the details and then the whole list. For an existing challenge `isPublic` and `isGroup` are sent only if changed in this session, so a stale tab cannot turn group off (which revokes the invite link). **Delete challenge** asks for confirmation.
- **Leaderboards** (`/leaderboards`): **Rarest collections** and **Fastest completions** (see [Ratings, comments and leaderboards](#ratings-comments-and-leaderboards)). Your row is marked "You", and outside the top 25 a last row shows "Your rank: #r".
- **Mods** (`/mods`, `/mods/new`, `/mods/:id`): "My mods" and "All mods"; **Register a mod** takes a name, description and a game from your library. On any mod's page a player can **Generate link token** (shown once; **Generate a new one** replaces it, **Revoke** disables it). The author also sees a **Mod dashboard**: edit or delete the mod, manage achievements, and **Create key** / **Revoke** (keys shown once).
- **Test console** (`/console`): plays the part of a game mod so the mod features can be graded without a game. It calls `/api/v1/unlock` and `/api/v1/status` from the browser with only the two headers (no session cookie) and logs each call as a `curl` command with placeholders for the secrets. Choose a mod, create a key, generate a link token, pick an achievement, press **Send unlock**. Keys and tokens live only in the page's memory.

### Design

The client uses a dark look called Harbor. All colours are CSS variables in the `:root` block at the top of `client/src/styles.css`, the app's one stylesheet. Form fields use their own border colour, `--field-border` (3.84:1 against `--surface`), because WCAG (the web accessibility guidelines) asks for at least 3:1 on the edges of interface components. Mockups are in `docs/superpowers/specs/mockups/`.

## Quick start

From a fresh clone. You need **Node 22.12 or newer** (developed on Node 26) and a local **PostgreSQL**. Commands are the same in bash and PowerShell unless marked.

1. Install the dependencies (one install covers both `client/` and `server/`, which are npm workspaces):
   ```
   npm install
   ```
2. Create two empty databases, one for development and one for the tests:
   ```
   createdb -U postgres groupachievements
   createdb -U postgres groupachievements_test
   ```
   (`createdb` ships with PostgreSQL; or run `CREATE DATABASE groupachievements;` in `psql`.) Use the same user as in `DATABASE_URL` (step 3); `.env.example` assumes `postgres`.
   - **Windows:** add `C:\Program Files\PostgreSQL\<version>\bin` to your PATH. The installer makes you choose a password for `postgres`: put it in both URLs, e.g. `postgres://postgres:PASSWORD@localhost:5432/groupachievements`.
   - **Linux:** `sudo -u postgres createdb groupachievements` (and `groupachievements_test`), and set a password (`sudo -u postgres psql -c "ALTER USER postgres PASSWORD 'choose-one'"`) so TCP logins work.
   - **macOS (Homebrew):** leave out `-U postgres`; the superuser is your macOS user name (`postgres://YOUR_MAC_USER@localhost:5432/groupachievements`, no password).
3. Create your `.env` (bash: `cp .env.example .env`; PowerShell: `Copy-Item .env.example .env`) and edit it:
   - `.env.example` assumes user `postgres`, port 5432, no password; change `DATABASE_URL` and `TEST_DATABASE_URL` if yours differ.
   - Set `SESSION_SECRET` to a long random string; sign-in fails without it. This prints one: `node -p "require('crypto').randomBytes(32).toString('hex')"`
   - `STEAM_API_KEY` can stay empty for now (see step 8).
4. Create the tables:
   ```
   npm run migrate
   ```
5. Load the sample data (the demo account's library, challenges and mods):
   ```
   npm run seed
   ```
6. Start the API and the web app, each in its own terminal:
   ```
   npm run server-dev
   npm run client-dev
   ```
   The API listens on http://localhost:3000. The web app runs on http://localhost:5173 and forwards `/api` to it, so the browser sees one origin and the session cookie just works.
7. Open http://localhost:5173 and click **Try the demo account**.
8. Optional, real Steam: get a Steam Web API key at https://steamcommunity.com/dev/apikey, put it in `STEAM_API_KEY` in `.env`, restart `npm run server-dev`, and sign in with Steam. "Sign in with Steam" itself needs no key (OpenID does not use one); the key is for the sync buttons, which answer 503 "Steam sync is not set up on this server yet" without it. Steam only shows games and achievements if the profile's Game details are public. A new Steam user's Library is empty until you press **Sync library**.

`npm test` needs the `groupachievements_test` database from step 2 (see [Testing](#testing)).

## Scripts

From the repository root:

| Script | What it does |
| --- | --- |
| `npm install` | Installs dependencies for the root, `client/` and `server/` |
| `npm run migrate` | Applies new SQL files from `server/migrations/` to `DATABASE_URL` and records them in `schema_migrations` |
| `npm run seed` | Resets and refills the sample data in `DATABASE_URL` (safe to run again); prints the database it will change and refuses a remote one unless `SEED_ALLOW_REMOTE=1` |
| `npm run server-dev` | Express API on port 3000 (or `PORT`), restarting on file changes (`node --watch`) |
| `npm run client-dev` | Vite dev server for the React app on port 5173, proxying `/api` to port 3000 |
| `npm test` | Server tests against the test database, then the client logic tests |
| `npm run build` | Builds the client into `client/dist/` |

## Environment variables

Read from the real environment, or from a git-ignored `.env` in the repository root (the real environment wins); `.env.example` is the template.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. In production Neon's **pooled** URL (a connection through Neon's pooler, which lets many short-lived serverless instances share a few real database connections) |
| `TEST_DATABASE_URL` | Local only: the database `npm test` uses. Its name must end in `_test`; the tests wipe it and refuse to run otherwise |
| `STEAM_API_KEY` | Steam Web API key, read only on the server, never sent to the browser. Needed for sync only (without it the sync routes answer 503) |
| `SESSION_SECRET` | Long random string that keys the hash of the session cookie value (see [Sessions](#sessions-and-steam-sign-in)). Changing it signs everyone out |
| `APP_URL` | The public URL, e.g. `http://localhost:5173`. Used for Steam's return address and the post-sign-in redirect; `https://` makes cookies `Secure`. On Vercel the server refuses to start without it |
| `SEED_ALLOW_REMOTE` | Only for `npm run seed`: exactly `1` lets it change a database that is not on this machine |
| `PORT` | Optional port for `npm run server-dev` (default 3000); if you change it, also change the proxy target in `client/vite.config.js` |
| `DATABASE_URL_UNPOOLED` | Production only: Neon's direct URL, used from your machine for migrations and seeding (see [Deployment](#deployment)). The app never reads it |

## Try it in five minutes

On the demo account after `npm run seed` (or on the live site). For a longer script that shows every feature with the demo and sample accounts, see [docs/DEMO.md](docs/DEMO.md).

1. **Library and Game Detail.** Click "Try the demo account", then open **Library**: Emberfall is complete, Tidewrack Station is part way, Lanternwood has not been started; try the "Lowest completion" sort. Open Emberfall and try the Show and Sort menus: "Phoenix Rising" is hidden and rare, and Lanternwood has an achievement under 0.1%.
2. **Browse challenges.** Open **Challenges**, filter by a tag and a difficulty, then reload: the filter stays because it is in the address. Open "Tide Tamer".
3. **Rate and comment.** On "Tide Tamer" the rating pill reads `★ 4.0 (3 ratings)` after a fresh seed and "Your rating" shows 3 stars (Demo Player's seeded rating). Press the 5th star: the pill updates at once, to `★ 4.7 (3 ratings)`. Press **Clear rating**, post a comment, then **Delete** and **Confirm delete** it. Your own challenges have no rating buttons.
4. **Build a challenge.** **My challenges**, **New challenge**, create it, add achievements (include a Deep Embers mod achievement), reorder and press **Save changes**. Mark it public and it shows in Challenges.
5. **Unlock a mod achievement.** Open **Mods**, then "Deep Embers". Click **Open the test console for this mod**, press **Create a key for me**, then **Generate a link token for me**, choose `lava_walker` and press **Send unlock**. The log shows a `curl` command, `200 OK` and `newlyUnlocked: true`; send again and it is still 200 with `newlyUnlocked: false`. The challenge "Deep Embers Run" is now complete. This works once per reset; for a fresh unlock, add a new achievement to the mod, put it in a challenge you can edit, join it, then unlock it from the console.
6. **Leaderboards.** Both boards have rows after a seed (at least three players on Rarest collections, two finished runs on Fastest completions).
7. **Reset.** The demo account is shared, so the sample data may have been changed. Press **Reset sample data** (Library or Test console page) and confirm; at most once every two minutes. It also loads the sample data into a migrated but unseeded database.

## Group challenges

Group challenges go beyond `PROPOSAL.md`, which leaves most social features out. They were added by the project owner's decision; `PROPOSAL.md` is unchanged and this README records the feature and its schema change (migration 004). Design: `docs/superpowers/specs/2026-12-12-group-challenges-design.md`.

**Rules.**
- A creator switches **Group challenge** on for a challenge they own, creates an invite link and sends it to friends. A friend opens it, signs in, sees what they would be joining and presses **Join challenge**. 
- Group and public are separate switches. A private group is invite-only: not in Browse, and "Challenge not found" to anyone who has not joined. A public group can also be joined with the normal button ("Members can see your name and progress."). A non-group challenge cannot have invite links.
- Turning group on also joins the creator (who can leave like anyone else). Turning it off revokes the active invite link in the same transaction; members stay joined and the Members tab disappears.
- **Invite link:** `APP_URL/invite#inv_...`, made with **Create invite link** on the Members tab and shown once. Afterwards the panel shows "Link created on <date>", **Create a new link** (replaces the old one; a challenge has at most one working link) and **Revoke link**. A link that is unknown, revoked, malformed, or belongs to a challenge that is no longer a group always answers 404 "This invite link is no longer valid", so the answer reveals nothing about which tokens exist.
- **Who sees members:** only the creator and members. A non-member of a public group gets 403 "Join this challenge to see its members" and no Members tab; for a private challenge they cannot see, every route answers "Challenge not found". The tab (`?tab=members`) lists up to 100 members, most unlocked first then earliest joined, with rank badges and progress. **Recent unlocks** shows the 20 newest unlocks by current members (`GET /api/challenges/:id/activity`, same access rule).
- **Removing a member:** the creator sees **Remove**, then **Confirm remove** and **Cancel**, on every other member's card (not themselves: 400 `Use Leave challenge to remove yourself`). It is a plain delete of that `challenge_participants` row and not a ban: the person can join again, and the creator stops a private group's rejoining by creating a new link. Their unlocks are untouched.
- **Sample players:** `POST /api/auth/demo` with `{ "persona": "author" | "player" | "rival" }` signs in as that seeded user, looked up by its fixed fake SteamID (never created). Available in production; they cannot sync with Steam.

**Concepts worth knowing.**
- **Only a hash of the invite token is stored** (SHA-256 in `challenge_invites.token_hash`, from `crypto.randomBytes`, like mod API keys), so someone who could read the table could not rebuild a link. The price is that the link is shown once.
- **The token sits after the `#`.** Browsers never send the URL fragment to a server, so the token stays out of server and CDN logs and the `Referer` header. The page reads `location.hash` and sends it in a POST body; both invite routes take the token in the body, never in a path or query string (which would be logged). That is why the preview, which changes nothing, is a POST.
- **One active link per challenge is enforced by Postgres:** `challenge_invites_one_active` is a partial unique index, `UNIQUE (challenge_id) WHERE revoked_at IS NULL`. The create route also locks the challenge row so simultaneous requests run one after the other.
- **Why `sessionStorage` is used.** Steam sign-in loses the URL fragment, so the invite page saves the token in `sessionStorage` (per browser tab) before leaving for Steam; `Layout` takes it once a user is known (removing it) and navigates to `/invite#<token>`.
- **`isDemo` and `isSample` differ.** `isDemo` is true only for the one shared Demo Player row (`users.is_demo`) and alone controls **Reset sample data**. `isSample` is true for the three sample players (`SAMPLE_STEAM_IDS` in `server/src/seedData.js`). The client treats either as "uses sample data"; the sync routes refuse both.
- **Roving tabindex.** Only the selected challenge tab is in the Tab order (`tabIndex` 0, the other -1); arrow keys move between them (`onTabKeyDown` in `client/src/pages/ChallengeDetail.jsx`).

### Home dashboard and ranking

The Home page and group extras added no migration or table: everything is computed from `challenge_participants`, `challenge_items`, `user_achievements` and `users` (SQL in `server/src/dashboardQueries.js` and `challengeQueries.js`).

- **One route, four statements.** `GET /api/dashboard` answers `{ groups, activity, inProgress, stats }`, each part its own statement (`GROUPS_SQL`, `ACTIVITY_SQL`, `IN_PROGRESS_SQL`, `STATS_SQL`) started together with `Promise.all`, so one request uses four of the pool's five connections while it runs.
- **Only your own challenges.** Every statement is restricted to the viewer's own `challenge_participants` rows (`WHERE user_id = $1`), so no separate visibility check is needed.
- **Rank rule.** Rank is 1 plus the number of members with strictly more unlocked items (of the challenge's current items), so ties share a rank and the next is skipped (5, 5, 2 give 1, 1, 3). The dashboard computes it in SQL; `ranksFor` in `client/src/lib/rank.js` applies the same rule to the Members tab.
- **Leader.** The member with the most unlocked items; ties go to whoever joined earliest (then the lower user id). At rank 1 the card says "You are in the lead". The SQL finds the leader in a `LEFT JOIN LATERAL` (a subquery in `FROM` that may refer to the row beside it, here the challenge).
- **Activity.** The challenge's items joined to its current members' unlocks, newest first by `unlocked_at`; NULL times are left out. An unlock that is an item of two of your groups appears once per group.

## Ratings, comments and leaderboards

These are stretch features 1 and 2 from `PROPOSAL.md`, built after the core app worked; `PROPOSAL.md` itself is unchanged. They add one migration (`005_ratings_and_comments.sql`, two tables) and routes in `server/src/routes/ratings.js`, `comments.js` and `leaderboards.js` (design in `docs/superpowers/specs/2026-12-18-stretch-ratings-comments-leaderboards-design.md`). The third stretch feature, AI suggestions, was not built.

**Ratings.** Anyone who can see a challenge can give it 1 to 5 stars, except its creator (403 `You cannot rate your own challenge`); you need not have joined. Rating again replaces the old rating; **Clear rating** removes it. The Challenge Detail page shows a pill such as `★ 4.3 (12 ratings)` (one decimal; `★ 5.0 (1 rating)`; `No ratings yet`) and five buttons named `1 star` to `5 stars` (`aria-pressed` up to your rating; `aria-disabled` rather than truly disabled while a request runs, which would drop keyboard focus). The pill updates without a reload. Browse cards show `★ 4.3 (12)`.

**Comments.** Anyone who can see a challenge can post plain-text comments, the creator included: trimmed, then 1 to 1000 characters (as Postgres counts them) with no NUL character. Newest first, at most 100 ("Showing the 100 newest comments." when exactly 100). The author and the challenge's creator see **Delete**, then **Confirm delete** and **Cancel**. Comments are shown as text, never HTML, and load with their own request, so a failure shows the error and **Try again** while the rest of the page keeps working.

**Leaderboards** (`/leaderboards`, `GET /api/leaderboards`). No leaderboard table: both boards are computed on every request.
- **Rarest collections.** A player's score is the sum of `100 - global_pct` over every unlocked achievement whose rarity (`global_pct`, the percent of all players who have it) is known, rounded: 3% of players is worth 97 points, 80% is worth 20. Unknown rarity (all mod achievements, Steam ones with no figure) adds nothing, and a player with no scoring unlock is not ranked. Ties share a rank and the next is skipped (1, 1, 3). The top 25 are listed, and `you` is your own row even below the top 25.
- **Fastest completions.** One row per player and public challenge (with at least one item) that the player completed, ordered by `completed_at - joined_at`, then earliest finish, at most 25. Runs under 60 seconds are left out, because joining a challenge you already finished stamps it complete in the same request. Private challenges are left out so their names do not leak. Times show with `formatDuration` (`45 s`, `12 min`, `3 h 5 min`, `2 d 4 h`).

**Concepts worth knowing.**
- **Computed on read, like progress.** `RATING_SUMMARY_SQL` works out the average and count on every read, so they cannot drift.
- **A rating is an upsert,** an insert that does something else when the row already exists (see [Notable SQL](#notable-sql)).
- **Numbers from Postgres need a cast.** `avg()`, `count(*)` and `sum()` return `NUMERIC` or `bigint`, which `pg` hands to JavaScript as strings (`"4.3"`); the SQL casts them (`::float8`, `::int`) so the JSON holds real numbers.
- **Delete rules are checked twice.** The comment DELETE route checks author-or-creator in JavaScript for a friendly 403, and the SQL (`DELETE ... USING challenges ... AND (cm.user_id = $3 OR c.creator_id = $3)`) repeats it; the comment must also belong to the challenge in the URL.
- **Visibility** is the usual challenge rule (404 `Challenge not found`, 400 for a bad id), and the foreign keys are `ON DELETE CASCADE`, so deleting a challenge or user deletes their ratings and comments.

## Database schema

Postgres enforces the rules wherever it can: foreign keys, `NOT NULL`, `UNIQUE` and `CHECK` constraints. Migrations in `server/migrations/`: `001_initial_schema.sql` (the 12 proposal tables and `sessions`), `002_source_integrity_and_sync_columns.sql` (a composite foreign key and sync columns), `003_api_rate_limits.sql`, `004_group_challenges.sql` (`is_group` and `challenge_invites`, see [group challenges](#group-challenges)) and `005_ratings_and_comments.sql` (`challenge_ratings` and `challenge_comments`, see [ratings, comments and leaderboards](#ratings-comments-and-leaderboards)). That makes 18 tables: the 12 from the proposal plus `sessions`, `api_rate_limits`, `challenge_invites`, `challenge_ratings`, `challenge_comments` and `schema_migrations` (the migration bookkeeping table). Every table uses an `INTEGER GENERATED ALWAYS AS IDENTITY` primary key unless noted.

| Table | Purpose and keys | Constraints that enforce rules |
| --- | --- | --- |
| `users` | Steam accounts and the one demo account. `steam_id` (64-bit SteamID kept as text; it does not fit a JavaScript number), `display_name`, `avatar_url`, `is_demo`, `created_at`, `library_synced_at` (last owned-games fetch; NULL means never; the library cooldown clock, and the last reset time for the demo user) | `steam_id` UNIQUE and exactly 17 digits; `CHECK (is_demo OR steam_id IS NOT NULL)`; partial unique index `users_single_demo` allows one `is_demo` row; `display_name` 1 to 64 characters |
| `sessions` | Primary key `id_hash` (a keyed hash of the cookie value), `user_id`, `created_at`, `expires_at` | `user_id` references `users` (cascade); index on `user_id` |
| `games` | Steam and mod games. `kind` (`steam` or `mod`), `steam_appid`, `parent_game_id` (the Steam game a mod modifies), `name`, `icon_url`, `created_at` | `kind IN ('steam','mod')`; `name` 1 to 200 characters; a `CHECK` says a steam game has an app id and no parent, a mod game the reverse; `steam_appid` UNIQUE; `parent_game_id` references `games` (cascade); `UNIQUE (id, kind)` (migration 002) so other tables can reference the pair |
| `mods` | `author_id`, `game_id` (the mod's own `games` row, where its name lives), `description`, `created_at` | `author_id` references `users` (cascade); `game_id` UNIQUE, references `games` (cascade), so a mod is one-to-one with its game row |
| `api_keys` | `mod_id`, `key_hash`, `key_prefix` (first characters, to tell keys apart), `label`, `created_at`, `last_used_at`, `revoked_at` | `key_hash` UNIQUE, a SHA-256 hash, never the key; `mod_id` references `mods` (cascade); non-NULL `revoked_at` revokes the key |
| `link_tokens` | A player's token for a mod. `user_id`, `mod_id`, `token_hash`, `created_at`, `revoked_at` | `token_hash` UNIQUE (SHA-256); both foreign keys cascade; index on (`user_id`, `mod_id`) |
| `api_rate_limits` | Request counter per key. Primary key `key_id`, `window_start`, `request_count` | `key_id` references `api_keys` (cascade); `CHECK (request_count >= 1)` |
| `achievements` | Steam and mod achievements together. `game_id`, `source`, `api_name`, `name`, `description` (`NOT NULL DEFAULT ''`), `icon_url`, `hidden`, `global_pct` (percent of players who have it; NULL when unknown; `NUMERIC(6,3)` so the rarest do not all round to 0) | `source IN ('steam','mod')`; `UNIQUE (game_id, api_name)`; composite foreign key `(game_id, source)` to `games (id, kind)` stops a mod achievement being attached to a Steam game or the reverse; `global_pct` 0 to 100; `api_name` 1 to 128 and `name` 1 to 200 characters |
| `user_games` | Primary key (`user_id`, `game_id`), `playtime_minutes`, `last_synced_at` (the per-game cooldown clock) | `playtime_minutes >= 0`; both foreign keys cascade |
| `user_achievements` | Unlocks. Primary key (`user_id`, `achievement_id`), `unlocked_at` | The primary key makes a repeat unlock a no-op (`ON CONFLICT DO NOTHING`); `unlocked_at` may be NULL, meaning "unlocked, time unknown" (Steam reports time 0 for some old unlocks); both foreign keys cascade |
| `challenges` | `creator_id`, `name`, `quote`, `difficulty`, `is_public`, `is_group` (migration 004; `NOT NULL DEFAULT false`; true turns on members and invite links), `created_at`, `updated_at` | `name` 1 to 100 characters; `quote` at most 280; `difficulty` 1 to 5; `creator_id` references `users` (cascade) |
| `challenge_items` | Achievements in a challenge, in order. `challenge_id`, `achievement_id`, `position`, `note` | `UNIQUE (challenge_id, achievement_id)`; `UNIQUE (challenge_id, position)` declared `DEFERRABLE INITIALLY DEFERRED` (checked at commit, so a reorder can swap positions in one transaction); `position >= 0`; `note` at most 500 characters; `challenge_id` cascades, `achievement_id` is `ON DELETE RESTRICT`, so an achievement used by a challenge cannot be deleted |
| `challenge_tags` | Primary key (`challenge_id`, `tag`) | `tag = lower(tag)`, 1 to 30 characters; plain text, not a foreign key; `challenge_id` cascades |
| `challenge_invites` | Invite links (migration 004). `challenge_id`, `token_hash`, `created_at`, `revoked_at` | `token_hash` UNIQUE, a SHA-256 hash, never the token; `challenge_id` cascades; partial unique index `challenge_invites_one_active` on (`challenge_id`) `WHERE revoked_at IS NULL` |
| `challenge_ratings` | Primary key (`challenge_id`, `user_id`), `rating`, `created_at`, `updated_at` (migration 005) | `rating` `SMALLINT` with `CHECK (rating BETWEEN 1 AND 5)`; both foreign keys cascade; index `challenge_ratings_user_id` |
| `challenge_comments` | `challenge_id`, `user_id`, `body`, `created_at` (migration 005) | `CHECK (char_length(body) BETWEEN 1 AND 1000)`; both foreign keys cascade; indexes `challenge_comments_challenge_created` on (`challenge_id`, `created_at DESC`) and `challenge_comments_user_id` |
| `challenge_participants` | Primary key (`challenge_id`, `user_id`), `joined_at`, `completed_at` (set once, when every item is unlocked) | Both foreign keys cascade; index on `user_id` |
| `schema_migrations` | Created by the runner, not a migration file. Primary key `name` (file name), `applied_at` | Records which files have run |

Besides primary-key and `UNIQUE` indexes, `001_initial_schema.sql` adds plain indexes on foreign-key columns (`sessions_user_id`, `games_parent_game_id`, `mods_author_id`, `api_keys_mod_id`, `link_tokens_user_mod`, `user_games_game_id`, `user_achievements_achievement_id`, `challenges_creator_id`, `challenge_items_achievement_id`, `challenge_tags_tag`, `challenge_participants_user_id`) and `users_single_demo`; migration 005 adds the three indexes named above.

### Migrations

Migrations are numbered plain `.sql` files in `server/migrations/`. The runner (`server/src/migrate.js`) applies each file not yet in `schema_migrations`, in name order, each in its own transaction together with the row that records it, so a failed file leaves nothing half-applied. Never edit a migration that has run; add a new one. Production has migrations 001 to 004 applied; run `005_ratings_and_comments.sql` there (see [Running migrations against production](#running-migrations-against-production)) before deploying the ratings and comments code, or challenge routes fail because `challenge_ratings` does not exist.

### Notable SQL

**Unlocks never duplicate.** The mod API and the Steam sync insert with `ON CONFLICT DO NOTHING`. An *upsert* is an insert that does something else when the row already exists; here, nothing:

```sql
INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)
ON CONFLICT DO NOTHING RETURNING unlocked_at;
```

If a row came back, the unlock is new; if not, it existed already.

**Syncs are upserts.** The library sync inserts every owned game with `INSERT ... SELECT ... FROM unnest($1::int[], $2::text[], ...) ON CONFLICT (steam_appid) DO UPDATE SET name = ..., icon_url = ...` (`unnest` turns parallel arrays into rows: one round trip for thousands of games). The achievement sync uses `ON CONFLICT (game_id, api_name) DO UPDATE` (ids stay stable) and `COALESCE(EXCLUDED.global_pct, achievements.global_pct)` so a missing rarity does not erase a stored one.

**Progress is computed, completion is stored.** Progress is counted on every read from the challenge's items and the viewer's unlocks. Only the completion moment is stored, in `challenge_participants.completed_at`, by one statement in `server/src/completions.js`:

```sql
UPDATE challenge_participants cp SET completed_at = now()
 WHERE cp.completed_at IS NULL
   AND EXISTS (SELECT 1 FROM challenge_items ci WHERE ci.challenge_id = cp.challenge_id)   -- an empty challenge is never complete
   AND NOT EXISTS (                                                                          -- no item is missing
         SELECT 1 FROM challenge_items ci
           LEFT JOIN user_achievements ua ON ua.achievement_id = ci.achievement_id AND ua.user_id = cp.user_id
          WHERE ci.challenge_id = cp.challenge_id AND ua.user_id IS NULL);
```

(The real statement also narrows by user and challenge.) It runs after a game sync, after joining, after the creator saves a new item list, and after a mod unlock. `clearStaleCompletions` runs when the item list changes and clears `completed_at` only for participants who are no longer complete.

**Rate limit in one statement.** One upsert on `api_rate_limits` (`server/src/rateLimit.js`): insert count 1, and on conflict start a new window (if the stored one is over 60 seconds old) or add 1. It locks that key's row, so exactly 60 requests get through per window.

**Replacing a challenge's items.** One transaction: lock the challenge row (`SELECT ... FOR UPDATE`), check every achievement belongs to a game in the user's library (a mod's count when the user owns its parent game), delete the old items, insert the new ones with `WITH ORDINALITY` supplying `position`, update completions. Any failure rolls everything back.

**Rating a challenge is an upsert.** `EXCLUDED` is the row that was refused, so `EXCLUDED.rating` is the new rating; `created_at` is not mentioned, so it keeps its first value:

```sql
INSERT INTO challenge_ratings (challenge_id, user_id, rating)
VALUES ($1, $2, $3)
ON CONFLICT (challenge_id, user_id) DO UPDATE SET rating = EXCLUDED.rating, updated_at = now()
```

**The rating summary is one aggregate query.** An *aggregate* function (`avg`, `count`, `max`) collapses many rows into one; with no `GROUP BY` this always returns exactly one row, even for an unrated challenge:

```sql
SELECT round(avg(rating), 1)::float8 AS average,
       count(*)::int AS count,
       max(rating) FILTER (WHERE user_id = $2) AS mine
  FROM challenge_ratings
 WHERE challenge_id = $1
```

`avg` of no rows is NULL, so `average` is null for an unrated challenge. `FILTER (WHERE ...)` limits one aggregate to some rows: `mine` is the viewer's own rating, or NULL. The browse list uses two subqueries in `BROWSE_SQL` instead.

**Rarest collections: a CTE and a window function.** A *CTE* (common table expression, `WITH name AS (...)`) is a named subquery the next statement can read like a table. A *window function* computes a value per row from related rows without collapsing them (a `GROUP BY` would). In `server/src/leaderboardQueries.js` the ranking is built once and reused by `RARITY_TOP_SQL` (first 25 rows) and `RARITY_YOU_SQL` (the viewer's own row):

```sql
WITH scored AS (
  SELECT u.id AS user_id, u.display_name, u.avatar_url,
         round(sum(100 - a.global_pct))::int AS score,
         count(*)::int AS unlocked_count
    FROM user_achievements ua
    JOIN achievements a ON a.id = ua.achievement_id
    JOIN users u ON u.id = ua.user_id
   WHERE a.global_pct IS NOT NULL
   GROUP BY u.id
), ranked AS (
  SELECT scored.*, RANK() OVER (ORDER BY score DESC)::int AS rank
    FROM scored
)
SELECT rank, user_id, display_name, avatar_url, (user_id = $1) AS is_you, score, unlocked_count
  FROM ranked
 ORDER BY rank, display_name, user_id
 LIMIT 25
```

`scored` has one row per user (unknown rarity dropped). `RANK() OVER (ORDER BY score DESC)` gives ties the same number and skips the next ones (300, 300, 120 get ranks 1, 1, 3), the project's tie rule. The score is rounded once, after summing.

**Fastest completions** (`FASTEST_SQL`):

```sql
SELECT u.id AS user_id, u.display_name, u.avatar_url, (u.id = $1) AS is_you,
       c.id AS challenge_id, c.name AS challenge_name,
       floor(extract(epoch FROM p.completed_at - p.joined_at))::int AS seconds,
       p.completed_at
  FROM challenge_participants p
  JOIN challenges c ON c.id = p.challenge_id
  JOIN users u ON u.id = p.user_id
 WHERE p.completed_at IS NOT NULL
   AND c.is_public
   AND EXISTS (SELECT 1 FROM challenge_items ci WHERE ci.challenge_id = c.id)
   AND p.completed_at - p.joined_at >= interval '60 seconds'
 ORDER BY p.completed_at - p.joined_at ASC, p.completed_at ASC, u.id ASC, c.id ASC
 LIMIT 25
```

Subtracting two timestamps gives an *interval*; `extract(epoch FROM ...)` turns it into seconds. `completed_at` is already stored, so no join to `user_achievements` is needed.

## Sessions and Steam sign-in

**Sessions.** Serverless functions cannot keep sessions in memory (each request may run in a different instance), so sessions live in the `sessions` table. The browser holds one cookie, `sid`, with a random 256-bit value; it is httpOnly (page JavaScript cannot read it), SameSite=Lax (not sent on cross-site POSTs) and Secure when `APP_URL` is https. The table stores only an HMAC (a hash keyed with `SESSION_SECRET`) of that value, so a leaked table cannot be replayed or forged without the secret. Sessions last 7 days. The client calls `GET /api/me` on page load; `POST /api/auth/logout` deletes the row. A new sign-in deletes the browser's old session and that user's expired ones; an expired session never authenticates anyone because every lookup checks `expires_at`.

**Steam sign-in (OpenID 2.0, written by hand; no passport-steam).** OpenID is a protocol where a site sends you to another site (Steam) to prove who you are and Steam sends you back with a signed answer.

1. "Sign in with Steam" goes to `GET /api/auth/steam`. The server makes a random `state`, stores it in a short-lived (10 minute) `steam_state` cookie, and redirects to Steam with a `return_to` address containing the state.
2. Steam redirects the browser to `GET /api/auth/steam/return` with its answer in the query string.
3. In `server/src/steamOpenId.js` the server checks, in order, stopping at the first failure: the state cookie is present; no `openid.*` parameter is repeated; mode is `id_res`; the answer came from Steam's endpoint (`op_endpoint`); `return_to` is exactly our address with this browser's state; `claimed_id` matches `^https://steamcommunity.com/openid/id/(\d{17})$` and `identity` equals it; Steam's signature covers `claimed_id`, `identity`, `return_to`, `response_nonce` and `op_endpoint`. Only then does it POST the returned `openid.*` parameters (and nothing else) back to Steam with `openid.mode=check_authentication` (5 second limit); both HTTP 200 and a reply line `is_valid:true` are required. The SteamID comes from `claimed_id`; one sent by the client is never trusted.
4. On success the user row is created if needed (`INSERT ... ON CONFLICT (steam_id) DO UPDATE`), a session is created, and the browser goes to `/home`. On any failure it goes to `/?error=steam_login_failed`. The state cookie is single use: it is cleared whatever the outcome.

**Demo login.** `POST /api/auth/demo` signs in as the one demo user (created on first use by an upsert against `users_single_demo`); with no SteamID it can never sync.

## Steam sync

Steam data is copied into your own Postgres tables, then joined with challenges. All Steam calls are server-side (`server/src/steamApi.js`) with the key in `STEAM_API_KEY`.

- `POST /api/sync` calls `GetPlayerSummaries` and `GetOwnedGames` (with `include_appinfo`) and writes `users`, `games` and `user_games`.
- `POST /api/sync/:appId` calls `GetSchemaForGame`, `GetGlobalAchievementPercentagesForApp` and `GetPlayerAchievements` for one owned game, writes `achievements` and `user_achievements`, then stamps completions. Rarity is optional: if that call fails, the sync still succeeds and stored percentages are kept.
- **One game per request** because a serverless function has a time limit; the Library's "Sync achievements" loops from the browser.
- **Private profiles do not crash anything.** If Steam hides the games list, the library sync answers 200 with `isPrivate: true` and deletes nothing. If a game's progress is hidden, the game sync answers 200 with `isPrivate: true`: achievements and rarity are stored, but unlocks, the completion check and `last_synced_at` are skipped, so the Library shows "Not synced yet" instead of a false 0%.
- **Odd Steam answers.** A list that is not an array is a Steam error (502); null or incomplete entries are skipped and duplicates removed; games are written in app-id order so simultaneous syncs cannot deadlock. Steam failures: no key 503, rate limited 503, rejected key 502, no or odd answer 502.
- **Cooldowns.** A library sync is allowed once per 60 seconds per user, a game sync once per 30 seconds per user and game. Inside the cooldown the server answers 429 `Synced a moment ago. Try again in N seconds.` with a `Retry-After: N` header, before any Steam call (measured from `users.library_synced_at` and `user_games.last_synced_at`, using the database's clock). A library sync that finds a private profile still stamps `library_synced_at`; a game sync that finds hidden progress does not stamp the game; a sync that fails with a Steam error writes nothing, so it can be retried at once.

## API

All requests and responses are JSON, and errors look like `{ "error": "message" }`. "Signed in" means a valid `sid` session cookie; without one the answer is 401 `Sign in required`. Bodies, responses, limits and every error message are in [docs/API.md](docs/API.md), with curl checks in [Checking the API from a terminal](docs/API.md#checking-the-api-from-a-terminal). Routes by group:

| Group | Routes |
| --- | --- |
| Auth and session | `GET /api/health`, `GET /api/auth/steam`, `GET /api/auth/steam/return`, `POST /api/auth/demo`, `POST /api/auth/logout`, `GET /api/me`, `POST /api/demo/reset` |
| Sync and library | `POST /api/sync`, `POST /api/sync/:appId`, `GET /api/games`, `GET /api/games/:appId` |
| Challenges | `POST /api/challenges`, `GET /api/challenges`, `GET /api/challenges/filters`, `GET /api/challenges/mine`, `GET /api/challenges/:id`, `PATCH /api/challenges/:id`, `PUT /api/challenges/:id/items`, `POST /api/challenges/:id/join`, `DELETE /api/challenges/:id/join`, `DELETE /api/challenges/:id` |
| Groups and invites | `POST /api/challenges/:id/invite`, `DELETE /api/challenges/:id/invite`, `GET /api/challenges/:id/members`, `GET /api/challenges/:id/activity`, `DELETE /api/challenges/:id/members/:userId`, `GET /api/dashboard`, `POST /api/invites/preview`, `POST /api/invites/accept` |
| Ratings and comments | `PUT /api/challenges/:id/rating`, `DELETE /api/challenges/:id/rating`, `GET /api/challenges/:id/comments`, `POST /api/challenges/:id/comments`, `DELETE /api/challenges/:id/comments/:commentId` |
| Leaderboards | `GET /api/leaderboards` |
| Mods, keys and link tokens | `POST /api/mods`, `GET /api/mods`, `GET /api/mods/:id`, `PATCH /api/mods/:id`, `DELETE /api/mods/:id`, `POST /api/mods/:id/achievements`, `PATCH /api/mods/:id/achievements/:achievementId`, `DELETE /api/mods/:id/achievements/:achievementId`, `POST /api/mods/:id/keys`, `DELETE /api/mods/:id/keys/:keyId`, `POST /api/link-tokens`, `GET /api/link-tokens`, `DELETE /api/link-tokens/:id` |
| Public mod API (no session) | `POST /api/v1/unlock`, `GET /api/v1/status` |

**Public mod API.** Two endpoints let a mod report unlocks for a player, with no website session. Each request carries two headers: `Authorization: Bearer modkey_...` (an API key from the Mod dashboard; says *which mod* is calling) and `X-Link-Token: link_...` (generated by the *player* on the mod's page; says *which player*; a token for a different mod is refused). Only SHA-256 hashes are stored and the plaintext is shown once. The limit is 60 requests per minute per key (429 with `Retry-After`); unlocking again is harmless (200 with `newlyUnlocked: false`).

```
curl -X POST https://group-achievements.vercel.app/api/v1/unlock \
  -H "Authorization: Bearer modkey_YOUR_KEY" \
  -H "X-Link-Token: link_YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"achievement":"FIRST_JUMP"}'
```

Ownership of mods and challenges is checked on the server twice: the route looks the row up (403 for someone else's), and the SQL repeats the owner in the write's `WHERE` clause or row lock.

## Sample data and the seed

`npm run seed` fills the demo account with a made-up sample world so every feature can be tried without a Steam library:

- four games ("Emberfall", "Tidewrack Station", "Lanternwood", "Cinder Circuit"; Steam app ids 2000000001 to 2000000004, far above any real app id) and three sample users with fake SteamIDs of zeros and a final digit (Sample Author, Sample Player, Sample Rival);
- two mods: Deep Embers (owned by the demo user, with an active and a revoked API key) and Night Shift (owned by Sample Author). No link tokens are seeded and key plaintexts are thrown away; the Test console makes fresh ones;
- seven challenges (six public, one private). "Tide Tamer" (by Sample Author) is a group challenge with four members: Sample Player has 4 of its 5 achievements, Demo Player 2, Sample Author 1, Sample Rival none. No invite link is seeded;
- 14 ratings on the six public challenges (never by a challenge's own creator) and six comments on four of them. The leaderboards need no seed rows.

It also covers edge cases on purpose: hidden achievements and one rarer than 0.1%. The demo user has finished Emberfall, is half way through Tidewrack Station and has not started Lanternwood. "Deep Embers Run" is one unlock from done: unlock `lava_walker` through `POST /api/v1/unlock` and it completes. Data is in `server/src/seedData.js`, loading SQL in `server/src/seed.js`; completion times come from the app's own completion statement.

**What a seed or reset removes.** The challenges and mods created by the demo and sample users, the sample games and users, and the demo user's library, unlocks, joins, link tokens, ratings and comments (including ones on real users' challenges); then it recreates them. Real users keep their accounts, games and own challenges, but lose their joins and completions in sample challenges, their link tokens for and unlocks of the sample mods, and own challenge items that point at a sample achievement.

**One transaction.** If the seed fails nothing changes. A Postgres advisory lock (an application-chosen number, here 2610, that a transaction can take so others asking for it wait) is held until commit or rollback, so two seeds or resets cannot interleave (`npm run seed` waits for it; the website's reset does not). Other tables are not locked, so a seed can lose a race with live traffic; running it again fixes that.

**Target check.** `npm run seed` prints which database it will change (`Seeding database "name" on host...`; never the user or password) and refuses with exit code 1 if the host is not `localhost`, `127.0.0.1` or `::1`, unless `SEED_ALLOW_REMOTE=1`. It also refuses a URL with a `host` or `hostaddr` query parameter, because `pg` lets those override the host the check saw (`server/src/seedTarget.js`).

**The reset button.** `POST /api/demo/reset` runs the same seed from the website for the signed-in demo user only (403 otherwise), at most once every two minutes (measured from `library_synced_at`). It takes the advisory lock with the "try" form, so a reset arriving during another gets 429 at once (`Retry-After: 120`). A Test console left open on a sample mod then shows "This mod no longer exists." Sample players are signed out and lose joins made outside the seed; Demo Player and real users stay signed in.

## Testing

```
npm test
```

runs the server tests, then the client tests (so the client tests do not run when a server test fails). It needs the `groupachievements_test` database from the quick start and `TEST_DATABASE_URL` in `.env`.

- **Server** (`server/test/`, Node's built-in test runner): each route test file that uses the database wipes it (`DROP SCHEMA public CASCADE`), rebuilds it with the real migrations and calls the real Express app over HTTP, which is why `TEST_DATABASE_URL` must end in `_test`. Unit test files (input checks, cookies, secrets, Steam and OpenID helpers) do not touch the database. "Fake Steam" is a fake `fetch` (`server/test/steamFixtures.js`) installed with `app.set('steamFetch', ...)`; no test calls the real Steam. Covered: sign-in and sessions, groups, the dashboard, ratings, comments, leaderboards, the demo reset, sync, challenges, mods, keys, link tokens, the public mod API (rate limit, 405s), the seed, the migration runner and schema constraints.
- **Client** (`client/test/`, the same runner): only pure logic (sorting, filtering, formatting, query strings, the rank rule, rating and duration text, load-state rules, the pending-invite helper). No database needed.
- **Not covered:** browser, component and end-to-end tests. The UI was checked by reading the code and calling the API. Sync is tested only against the fake `fetch`; the `STEAM_API_KEY` was added to the live site on 2026-12-11, but no automated test calls real Steam.

## Deployment

Live at https://group-achievements.vercel.app (one Vercel project, `group-achievements`).

### How it is laid out on Vercel

The project uses Vercel **Services** (a feature that deploys more than one app from one project). `vercel.json` declares two services plus routing rules:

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

- `client` is the Vite build of the React app. `server` is the Express app; `server/index.js` default-exports it and Vercel runs it as a serverless function (locally `server/dev.js` calls `listen`). `/api/*` goes to `server`, everything else to `client`; Express receives the original path (`/api/health`), so its routes are mounted under `/api`.
- The `client` service rewrites every path to `/index.html`, so a deep link such as `/library` loads the app instead of 404ing.
- The server keeps one `pg` connection pool at module level (`max` of 5 per instance), so a warm instance reuses connections.

### Database

Postgres on Neon, via the Vercel Marketplace integration, which sets `DATABASE_URL` (the **pooled** string, host contains `-pooler`) and `DATABASE_URL_UNPOOLED` (direct). The app uses the pooled one, because many short-lived serverless instances would otherwise exhaust Postgres's connection limit; the direct one is used only from your machine for migrations and seeding.

### Production environment variables

`DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct) come from the Neon integration. `SESSION_SECRET` (random 32 bytes, hex), `APP_URL` (the live URL) and `STEAM_API_KEY` (added to production on 2026-12-11; before that, sync there answered 503) are set by hand.

### Running migrations against production

Migrations do not run on deploy; run them from your machine against the direct connection. Production has migrations 001 to 004 applied and was seeded when last checked; apply 005 before deploying the code that uses it, then seed or **Reset sample data**. PowerShell:

```powershell
vercel env pull .vercel/.env.production.local --environment=production
# Copy the value of DATABASE_URL_UNPOOLED from that file (do not paste it anywhere else), then set it for this one command only:
$env:DATABASE_URL = "<value of DATABASE_URL_UNPOOLED>"; npm run migrate; Remove-Item Env:DATABASE_URL
```

In bash: `DATABASE_URL="<value of DATABASE_URL_UNPOOLED>" npm run migrate`. Do not leave `DATABASE_URL` set in your shell, or later local runs would hit production. `.vercel/` is git-ignored.

### Seeding production

Use the direct connection and the flag that confirms a remote target, for this one command only. Order: migrate, deploy, seed. PowerShell:

```powershell
$env:DATABASE_URL = "<value of DATABASE_URL_UNPOOLED>"; $env:SEED_ALLOW_REMOTE = "1"; npm run seed; Remove-Item Env:DATABASE_URL; Remove-Item Env:SEED_ALLOW_REMOTE
```

Bash: `DATABASE_URL="<...>" SEED_ALLOW_REMOTE=1 npm run seed`. The command prints the database name and host first; check them. The **Reset sample data** button does the same work without any command.

### Deploying

From the repository root run `vercel deploy --prod` (a recent Vercel CLI is needed for Services; otherwise `npx vercel@latest deploy --prod`). Deploys are manual: pushing to GitHub does not deploy unless the repository is connected to the Vercel project.

### Caveats

- Steam sign-in works only on the production URL: `APP_URL` points there, so a preview deployment would redirect to production.
- `server/src/env.js` throws `APP_URL is not set` when `VERCEL` is set and `APP_URL` is missing; `vercel dev` and `vercel env pull` files set `VERCEL=1`, so local runs that load such a file need `APP_URL` too.

## Design decisions and known limitations

**Design decisions**

- **Raw SQL, constraints in the database.** No ORM; every statement is a fixed parameterized string. One unlock per user and achievement, no mod achievement on a Steam game and no repeated challenge items are Postgres constraints, with server checks in front for friendly messages.
- **One `achievements` table** for Steam and mod achievements, so one challenge can mix them and one completion query serves both.
- **Sessions and secrets in Postgres.** Serverless instances share no memory, so sessions and the rate-limit counter live in tables; secrets are random, only hashed forms are stored, and plaintext is shown once.
- **Steam OpenID by hand**, verified with `check_authentication`, a strict `claimed_id` pattern and a `state` cookie; the SteamID is never taken from the client.
- **Progress computed, completion stored.** Counting on read never drifts; only the completion moment is stored, because "when" cannot be recomputed.
- **One game per sync request,** because of serverless time limits; the browser drives the loop.
- **Demo account and seed** so the whole app can be graded without Steam or a public profile.
- **Group challenges by invite link** (beyond the proposal): membership reuses `challenge_participants`, the token is stored only as a hash and travels in the URL fragment and a POST body, and Postgres enforces one active link per challenge.
- **Ratings, comments and leaderboards** (stretch): one upsert on a primary key; average and count computed on read; no leaderboard table.

**Known limitations** (all deliberate or accepted, and true of the current code)

- **Mod unlocks are trust-based.** A key shipped inside a mod can be extracted, so a determined player could unlock a mod's achievements without playing. Per-mod keys, per-player tokens, the rate limit and revocable keys reduce abuse but cannot prevent it.
- **The rate limit is shared.** The 60 per minute budget is per key and a key ships inside the mod, so all of a mod's players share it and anyone who extracts the key can use it up. Requests with an unknown or revoked key are not rate limited (each costs one hash and one indexed lookup).
- **The demo account and sample players are shared.** Every visitor signed in as the demo user acts on the same data: they can change it, replace a key or link token, rate and comment as the same person, or reset the whole sample world (a reset deletes Demo Player's ratings and comments, including ones on real users' challenges, and signs out sample players). A Test console someone else had open stops working after a reset. Sample-player sign-in is public, so any visitor can edit a sample player's seeded challenges and mod until a reset. The sample accounts are members of the public group "Tide Tamer", so anyone who joins it shows their name and progress to anyone using the sample or demo sign-in. The Test console's "Create a key for me" revokes earlier keys labelled "Test console" on that mod, which can cut off another visitor's key.
- **Invite links never expire,** have no use limit and are shown once (a lost one is replaced with **Create a new link**). They work until revoked or until group is turned off. **Removing a member is not a ban:** that person can rejoin with the link or a public group's Join button; a creator stops a private group's rejoining with a new link.
- **Leaderboards show display names** of every ranked player to every signed-in user, including the public demo and sample accounts. The fastest board covers only public challenges, measures from joining, ignores completions within 60 seconds of joining and lets one player fill several of the 25 rows. Mod achievements, and Steam ones with no figure, do not count toward the rarity score. Both boards are computed on every request with no caching.
- **Completion follows the challenge's current item list.** Changing the list can make a completed challenge incomplete again (and finish it for others); a participant who still has every item keeps the original time. Completion is stamped by four callers in separate transactions under READ COMMITTED isolation (each statement sees only committed data), so overlapping a sync and a mod unlock can stamp it later, and a creator saving a new list at the moment a sync or join completes the old one can leave a participant marked complete for a list they have not finished (corrected on the next save).
- **Deleting is refused while in use.** A mod, or mod achievement, that any challenge uses (possibly another player's) cannot be deleted (409); an author retires a mod by revoking its keys.
- **Limits that are not locks.** The sync cooldowns are checked before the request, so simultaneous requests can both pass. The 10-mods-per-author limit can be exceeded by simultaneous requests (the 5-key and 100-achievement limits are exact). A reset at the same moment as a demo-account unlock can make one fail with a server error (retrying works), and the seed can lose a race with live traffic.
- **No pagination.** Lists are capped: browse and "challenges I joined" at 100, the mod list at 100, comments at the 100 newest, each leaderboard at 25, tag filter choices at 50, the Home dashboard at 50 groups, 15 activity rows and 6 in-progress challenges. Library, own challenges, link tokens and the filter's game list are not capped. An unlock with an unknown time is not in any activity list.
- **Small behaviours.** Someone else's rating or comment shows up only after a reload; comments cannot be edited and have no cooldown or report button. Expired sessions are removed only when that user next signs in (they stop working at once). A game with only mod achievements is not in the editor's game picker. A library sync never removes games the user no longer owns. A new Steam user is named "Steam user NNNN" (last four digits of the SteamID) until the first **Sync library**. The editor warns before a reload or tab close with unsaved changes, but leaving through an in-app link discards them silently.
- **Steam sync is tested only against a fake.** The `STEAM_API_KEY` was added to the live site on 2026-12-11 and real Steam sign-in was confirmed there on 2026-12-14, but no end-to-end sync check on the live site is claimed. There are no browser tests. Steam's own limit is 100,000 Web API calls a day per key, hence one game per request and cooldowns.
- **AI suggestions were not built.** Of the proposal's stretch features, ratings, comments and leaderboards are built; group challenges were also added beyond the proposal.
