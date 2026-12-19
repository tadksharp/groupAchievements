# Achievement Challenge Platform

A web app where players sync their Steam achievements and build shareable challenges (named, ordered sets of achievements that can span several games). Mod authors can also define custom achievements and reward players for finishing their content through a small public API.

Live site: https://group-achievements.vercel.app (click "Try the demo account"; no Steam account needed).

The stack is a React single-page app (`client/`, Vite and React Router), an Express JSON API (`server/`) and PostgreSQL through the `pg` library with hand-written, parameterized SQL (no ORM). It is hosted on Vercel with Neon Postgres.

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
11. [JSON API reference](#json-api-reference)
12. [Mod Achievement API (for mod authors)](#mod-achievement-api-for-mod-authors)
13. [Sample data and the seed](#sample-data-and-the-seed)
14. [Testing](#testing)
15. [Deployment](#deployment)
16. [Design decisions and known limitations](#design-decisions-and-known-limitations)

## Feature tour

The pages, in the order you would click through them. Every page except the landing page needs a signed-in user; everything runs inside one React app with client-side routing (no full-page reloads, except the round trip to Steam when signing in).

**Landing and sign-in** (`/`). The page has a hero with a headline, the two sign-in buttons "Sign in with Steam" and "Try the demo account", and an example challenge card (made-up content, described as one image to screen readers). Below it come three feature cards, a "How it works" list of three steps, a section for mod authors with a sample `curl` call to the unlock endpoint, and a footer. The demo account is a shared, pre-filled user that needs no Steam account. A small row under it, "Or sign in as a sample player", signs in as Sample Author, Sample Player or Sample Rival instead, so one person can test with several accounts (see [Group challenges](#group-challenges)). A failed Steam login returns here with an error message. If the server cannot be reached the page says so and offers "Try again". A signed-out visitor sees a "Sign in with Steam" link in the header too. After sign-in (Steam, demo or sample player) you land on Home. The header shows the brand and, on the right, a round avatar with the user's initials, the display name, a "Demo" pill for the demo account and the sample players, and **Sign out**; the tabs Home, Library, Challenges, My challenges, Leaderboards, Mods and Test console sit in their own row below them at every width. The brand name links to Home when you are signed in and to the landing page when you are not.

**Home** (`/home`). The page you land on after signing in: "Welcome back, <name>" and three pills (`N groups`, which reads `1 group` when there is one, then `N joined` and `N completed`; the last two count all your challenges). **Your groups** shows a card for every group challenge you are in (newest joined first, up to 50). Each card links to that challenge's Members tab and shows the name, an "Owner" pill when it is yours, "x of y unlocked" with a progress bar, "Rank r of m" and either "Leader: <name> (n)" or "You are in the lead"; a finished group also gets a "Completed on <date>" pill. With no groups the page says "You are not in any groups yet." and offers **Create a challenge** and **Browse challenges**. **Recent activity** lists the 15 newest unlocks by anyone in your groups (your own show as "You"), each with the challenge name as a link and the date; if there are none it says "No unlocks in your groups yet." **In progress** shows up to 6 challenges that are not groups, that you joined and have not finished; the section is left out when there are none. The page loads all of this from one request, `GET /api/dashboard` (see [Home dashboard](#home-dashboard-and-ranking)).

**Library** (`/library`). Every game you own as a card: icon (the first letter of the name when the game has no icon), playtime and an achievement progress bar such as `12 / 51 (23%)` (percentages round down), or "Not synced yet" / "No achievements". A filter box searches by name; a menu sorts by name, most played, or highest or lowest completion. Steam users get **Sync library** (fetches the owned-games list), **Sync achievements** (syncs the played games one request at a time, with "Syncing 3 of 41: Portal 2" and a **Stop** button) and a per-card **Sync** button. If Steam hides the data because the profile is private, the page says to set Game details to Public in Steam's privacy settings. The demo account has no sync buttons (it has no SteamID); it sees the sample library and a **Reset sample data** button (see [Sample data](#sample-data-and-the-seed)).

**Game Detail** (`/games/:appId`). One game: icon, playtime, completion bar, then every achievement with its icon (greyed when locked; an achievement with no icon shows a check tile when unlocked and a padlock tile when locked), description, a "Hidden" pill, rarity ("4.3% of players", "Under 0.1% of players" or "Rarity unknown") and status ("Unlocked 3/14/2025", "Unlocked", "Locked", or "Not synced" if you have not synced that game). Secret achievements without a description say so. A **Show** menu (All, Locked, Unlocked, Hidden), a **Sort** menu (Steam order, rarest, most common, name, recently unlocked) and a name search narrow the list in the browser. **Sync this game** (Steam users) syncs just that game. Achievements added by mods of this game appear in a "Mod achievements" section grouped by mod. A game that is not in your library shows the server's message and a link back.

**Browsing challenges** (`/challenges`). Public challenges that contain at least one achievement, newest update first (up to 100). Each card shows the name, creator and quote, then pills for difficulty, achievement count and joined count (plus Public or Private on My challenges), then the game names, then the tags as pills (a challenge with at least one rating also shows a pill such as `★ 4.3 (12)` after the joined count, and a group challenge gets a "Group" pill after the other fact pills), and for challenges you joined a progress bar and a "Completed" pill. Three dropdowns filter by tag, game and difficulty, with **Clear filters**. The filters live in the URL (`?tag=...&appId=...&difficulty=...`) so a filtered view can be linked and survives a reload. The game filter also finds challenges built from that game's mod achievements.

**Challenge Detail and joining** (`/challenges/:id`). Name, quote, and pills for creator, difficulty, joined count, tags and (when it applies) "Private"; for the creator there is also an **Edit** link. The pills also include the rating, `★ 4.3 (12 ratings)` or `No ratings yet`. A "Your progress" panel shows "3 of 7 unlocked", the percentage (42%) and a progress bar, plus a "Completed on <date>" pill once finished; it is shown whether or not you joined. **Join challenge** adds you; **Leave challenge** removes you. Below is the ordered achievement list: icon (greyed until unlocked), description, the creator's note, rarity, game (a link when you own it) and a status of Unlocked, Locked or Not in your library. Progress updates when you sync a game or a mod reports an unlock. A private challenge that is not yours and that you did not join answers "Challenge not found". A group challenge also shows a "Group" pill and, for its creator and members, the tabs **Achievements** and **Members (N)** (see [Group challenges](#group-challenges)). The two tabs work with the Left and Right arrow keys: the arrow selects the other tab and moves focus to it. Everyone except the creator also gets a "Your rating" row of five star buttons and, once you have rated, **Clear rating**. At the end of the Achievements panel (so inside that tab on a group challenge) sits a **Comments** section with a form and the newest comments first. Both are described in [Ratings, comments and leaderboards](#ratings-comments-and-leaderboards).

**My challenges and the editor** (`/challenges/mine`, `/challenges/new`, `/challenges/:id/edit`). My challenges lists your own challenges (with **New challenge** and a **View** link each) and a "Challenges I joined" section. The editor has a details form (name, quote, difficulty, tags, public, and the checkbox "Group challenge: invite friends with a link") and, once saved, an ordered achievement list (a note per item, Move up, Move down, Remove) plus a picker: choose a game from your library, search its achievements and press Add (up to 100 items). **Save changes** sends the details and then the whole list. When saving an existing challenge, the details request includes `isPublic` and `isGroup` only if you changed them in this editor session (creating always sends both): otherwise a stale editor tab would send its old values back and could turn group off, which revokes the invite link; "Unsaved changes" shows until a save succeeds, and the browser asks before a reload or tab close while changes are unsaved. **Delete challenge** asks for confirmation. The picker lists only games with synced achievements, and mod achievements appear after the Steam ones with a "Mod: name" pill, so one challenge can mix Steam and mod achievements.

**Leaderboards** (`/leaderboards`). Two cards from one request. **Rarest collections** ranks players by a rarity score (each unlocked achievement is worth 100 minus the percent of players who have it, so rare ones count most), with a rank badge, name, points and achievement count; your own row is marked "You", and if you are outside the top 25 a last row shows "Your rank: #r". **Fastest completions** lists the shortest times from joining a public challenge to finishing it, each with a link to the challenge. See [Ratings, comments and leaderboards](#ratings-comments-and-leaderboards).

**Mods and the mod dashboard** (`/mods`, `/mods/new`, `/mods/:id`). "My mods" and "All mods" (the second section lists other people's mods only) with name, parent game, author, achievement count and a "Linked" pill when you have an active link token. **Register a mod** takes a name, a description and a game from your library. On any mod's page a player can **Generate link token** (shown once; **Generate a new one** replaces it, **Revoke** disables it). On your own mod's page an extra **Mod dashboard** appears: **Save details**, **Delete mod**, **Add achievement** (API name, name, description, Hidden), Edit and Delete per achievement, and **Create key** / **Revoke** for API keys (the key is shown once). Nobody else sees the dashboard.

**Test console** (`/console`). Plays the part of a game mod so the mod features can be graded without installing a game. It calls the public API (`/api/v1/unlock` and `/api/v1/status`) from the browser with only the two headers and no session cookie, and logs each call as a `curl` command with placeholders in place of the secrets. Steps: choose a mod, create a key, generate a link token, pick an achievement and press **Send unlock** (or **Get status**). `/console?mod=<id>` preselects a mod; the mod page links to it. Keys and tokens exist only in the page's memory (never the URL, local storage or the log). The console only creates keys for mods you own.

### Design

The client uses a dark look called Harbor. All colours are CSS variables in the `:root` block at the top of `client/src/styles.css`, the app's one stylesheet, so changing the theme means editing that block. Text inputs, text areas and menus use their own border colour, `--field-border`, so their edges are visible: it measures 3.84:1 against the card colour `--surface` and 3.14:1 against `--raised`. The 3:1 figure is the minimum contrast WCAG (the web accessibility guidelines) sets for the edges of interface components; the progress bar track keeps its own `--track` colour. Small labels such as "Hidden", "Private" and "Demo" are "pills" (the CSS class is `pill`). The Manrope font is loaded from Google Fonts by the `<link>` tags in `client/index.html`. The design mockups for the landing page and the Challenge Detail page are in `docs/superpowers/specs/mockups/`.

## Quick start

From a fresh clone. You need **Node 22.12 or newer** (the project was developed on Node 26) and a local **PostgreSQL**. Commands are the same in bash and PowerShell unless marked.

1. Install the dependencies (one install covers both `client/` and `server/`, which are npm workspaces):
   ```
   npm install
   ```
2. Create two empty databases, one for development and one for the tests:
   ```
   createdb -U postgres groupachievements
   createdb -U postgres groupachievements_test
   ```
   (`createdb` ships with PostgreSQL; or run `CREATE DATABASE groupachievements;` in `psql`.) Use the same user you put in `DATABASE_URL` in step 3; `postgres` is what `.env.example` assumes.
   - **Windows:** the PostgreSQL tools live in `C:\Program Files\PostgreSQL\<version>\bin`. Add that folder to your PATH, or run `psql -U postgres -c "CREATE DATABASE groupachievements;"` from it (and again for `groupachievements_test`). The installer makes you choose a password for `postgres`: put it in both URLs, for example `postgres://postgres:PASSWORD@localhost:5432/groupachievements`.
   - **Linux:** run it as the `postgres` system user: `sudo -u postgres createdb groupachievements` (and again for `groupachievements_test`). Set a password for `postgres` so logins over TCP work (`sudo -u postgres psql -c "ALTER USER postgres PASSWORD 'choose-one'"`), and put it in both URLs.
   - **macOS (Homebrew):** leave out `-U postgres`. The database superuser is your macOS user name, so use that name in both URLs (`postgres://YOUR_MAC_USER@localhost:5432/groupachievements`, no password).
3. Create your `.env` from the template. Bash: `cp .env.example .env`. PowerShell: `Copy-Item .env.example .env`. Then edit it:
   - `.env.example` assumes the user `postgres` on port 5432 with no password. If your local Postgres uses another user, password or port, change `DATABASE_URL` and `TEST_DATABASE_URL`.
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
   The API listens on http://localhost:3000. The web app runs on http://localhost:5173 and forwards `/api` requests to the API, so the browser sees one origin and the session cookie just works.
7. Open http://localhost:5173 and click **Try the demo account**.
8. Optional, real Steam: get a Steam Web API key at https://steamcommunity.com/dev/apikey, put it in `STEAM_API_KEY` in `.env`, restart `npm run server-dev`, and sign in with Steam. "Sign in with Steam" itself needs no key (OpenID does not use one); the key is needed for the sync buttons, which answer 503 "Steam sync is not set up on this server yet" without it. Steam only shows a profile's games and achievements if that profile's Game details are public. A new Steam user's Library is empty until you press **Sync library**.

`npm test` needs the `groupachievements_test` database from step 2 (see [Testing](#testing)).

## Scripts

All run from the repository root.

| Script | What it does |
| --- | --- |
| `npm install` | Installs dependencies for the root, `client/` and `server/` |
| `npm run migrate` | Applies new SQL files from `server/migrations/` to `DATABASE_URL` and records them in `schema_migrations` |
| `npm run seed` | Resets and refills the sample data in `DATABASE_URL` (safe to run again). Prints the database it will change and refuses a remote one unless `SEED_ALLOW_REMOTE=1` |
| `npm run server-dev` | Express API on port 3000 (or `PORT`), restarting when a file changes (`node --watch`) |
| `npm run client-dev` | Vite dev server for the React app on port 5173, proxying `/api` to port 3000 |
| `npm test` | Server tests against the test database, then the client logic tests |
| `npm run build` | Builds the client into `client/dist/` |

## Environment variables

Read from the real environment, or from a `.env` file in the repository root when one exists (the real environment wins). `.env` is git-ignored; `.env.example` is the template.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. In production this is Neon's **pooled** URL (a pooled connection goes through Neon's connection pooler, which lets many short-lived serverless instances share a few real database connections) |
| `TEST_DATABASE_URL` | Local only: the database `npm test` uses. Its name must end in `_test`; the tests refuse to run otherwise, because they wipe it |
| `STEAM_API_KEY` | Steam Web API key, read only on the server and never sent to the browser. Needed for sync only; without it the sync routes answer 503 |
| `SESSION_SECRET` | Long random string; keys the hash of the session cookie value (see [Sessions](#sessions-and-steam-sign-in)). Changing it signs everyone out |
| `APP_URL` | The public URL of the site, for example `http://localhost:5173`. Used for Steam's return address and the redirect after sign-in; if it starts with `https://` cookies are marked `Secure`. On Vercel the server refuses to start without it |
| `SEED_ALLOW_REMOTE` | Only for `npm run seed`: set to exactly `1` to let it change a database that is not on this machine |
| `PORT` | Optional: port for `npm run server-dev` (default 3000). If you change it, also change the proxy target in `client/vite.config.js` (`http://localhost:3000`), or the web app will not find the API |
| `DATABASE_URL_UNPOOLED` | Production only: Neon's direct (non-pooled) URL, used from your machine for migrations and seeding (see [Deployment](#deployment)). The app itself never reads it |

## Try it in five minutes

On the demo account after `npm run seed` (or on the live site): (For a longer script that shows every feature with the demo and sample accounts, see [docs/DEMO.md](docs/DEMO.md).)

1. **Home, then Library.** Click "Try the demo account". You land on Home (groups, recent activity; see [Group challenges](#group-challenges) for what it shows). Open **Library** in the header: Emberfall is complete, Tidewrack Station is part way, Lanternwood has not been started. Change the sort to "Lowest completion".
2. **Game Detail.** Open Emberfall. Try the Show and Sort menus. "Phoenix Rising" is hidden and rare; Lanternwood has an achievement under 0.1%.
3. **Browse challenges.** Open **Challenges**. Filter by a tag and a difficulty, then reload the page: the filter is still there because it is in the address. Open "Tide Tamer" and see your partial progress.
4. **Rate and comment.** On "Tide Tamer" (created by Sample Author, so you may rate it) the rating pill reads `★ 4.0 (3 ratings)` right after a fresh seed and "Your rating" shows 3 stars pressed (Demo Player's seeded rating). Press the 5th star: the pill updates at once without a reload, to `★ 4.7 (3 ratings)` if the three seeded ratings are still there. Press **Clear rating** to remove yours. Under the achievements, type a comment, press **Post comment**, then press **Delete** and **Confirm delete** on it. Open one of your own challenges: it has no rating buttons, because a creator cannot rate their own challenge.
5. **Build a challenge.** Open **My challenges**, press **New challenge**, fill in the details, create it, then add a few achievements from the picker (include one of the Deep Embers mod achievements), reorder them and press **Save changes**. Mark it public and it shows up in Challenges.
6. **Unlock a mod achievement.** Open **Mods**, then "Deep Embers" (your mod). Click **Open the test console for this mod** (a link), press **Create a key for me**, then **Generate a link token for me**, choose `lava_walker` and press **Send unlock**. The log shows a `curl` command, `200 OK` and `newlyUnlocked: true`. Send again: still 200, now `newlyUnlocked: false`. Open the challenge "Deep Embers Run": it is now complete, because that unlock was the last one it needed.
7. **Leaderboards.** Open **Leaderboards** in the header. **Rarest collections** shows at least three players after a seed, each with a score in points; **Fastest completions** shows at least two finished runs, each linking to its challenge.
8. **Reset.** The demo account is shared, so the sample data may have been changed by someone else. Press **Reset sample data** (on the Library or the Test console page), confirm, and the sample world is put back. It can be pressed at most once every two minutes. The same button also loads the sample data into a database that was migrated but not seeded, once you have signed in with the demo account.

The completing unlock works once per reset: after `lava_walker` is unlocked, the console answers `newlyUnlocked: false`. To try a fresh unlock without resetting, add a new achievement to the mod, put it in a challenge you can edit, join that challenge, then unlock it from the console.

## Group challenges

Group challenges go beyond `PROPOSAL.md`, which leaves most social features out (ratings and comments are a stretch feature there; see [Ratings, comments and leaderboards](#ratings-comments-and-leaderboards)). They were added by the project owner's decision; `PROPOSAL.md` itself is unchanged and this README records the feature and its schema change (migration 004). The design is in `docs/superpowers/specs/2026-12-12-group-challenges-design.md`.

**What it is.** A creator can switch **Group challenge** on for any challenge they own (a checkbox in the editor, with the help line "Members can see each other's progress."). They can then create an invite link and send it to friends by any means. A friend opens the link, signs in, sees what they would be joining and presses **Join challenge**. A group challenge has a **Members** tab showing every member with a progress bar.

**Group and public are separate switches.** A private group challenge is invite-only: nobody finds it in Browse and it answers "Challenge not found" to anyone who has not joined, until they join with the link. A public group challenge can be joined with the normal **Join challenge** button (which shows "Members can see your name and progress.") or with the link. A challenge that is not a group cannot have invite links and behaves exactly as before.

**Turning group on and off.**
- Turning it on (when creating, or on an existing challenge) also joins the creator, so a group always starts with its creator in it. The creator can leave later like anyone else; turning group off and on again joins them again.
- Turning it off revokes the active invite link in the same transaction. Members stay joined; the Members tab disappears.

**The invite link.**
- The link looks like `APP_URL/invite#inv_...`. The creator makes it with **Create invite link** at the top of the Members tab. The page shows the link once, in the same copy box used for mod keys. Afterwards it shows only "Link created on <date>", **Create a new link** (replaces the old one) and **Revoke link**. After a successful revoke the panel switches to **Create invite link** at once, without waiting for the page to reload. A lost link cannot be shown again; create a new one.
- A challenge has at most one working link. Creating a new one revokes the old one.
- Opening the link never joins anyone: the invite page shows the challenge's name, creator, quote and counts, and the friend has to press the button. Someone who is already a member sees a link to the challenge instead.
- A link that is unknown, revoked, malformed, or belongs to a challenge that is no longer a group answers the same way every time: 404 "This invite link is no longer valid". The server does not say which of these it was, so the answer reveals nothing about which tokens exist.

**Who can see members.** Only the creator and current members. Someone who can see a public group challenge but has not joined gets 403 "Join this challenge to see its members" from the members route, and the page shows no Members tab. For a private challenge they cannot see at all, every route answers "Challenge not found". The members route lists the creator and members, most unlocked first, then earliest joined (at most 100). Each member shows a rank badge (`#1`, `#2`, ...), a name, "Creator" and "You" pills, "x of y unlocked", a progress bar and "Completed on <date>". The unlocked count is computed on read from the challenge's current items and that member's unlocks, like every other progress figure. The Members tab is kept in the address (`?tab=members`), so it can be linked and survives a reload. Under the member cards, a **Recent unlocks** list in a card shows the 20 newest unlocks by current members ("<name> unlocked <achievement>" and the date, and your own rows read "You unlocked <achievement>"; "No unlocks yet." when empty). It comes from `GET /api/challenges/:id/activity`, which follows the same access rule as the members list.

**Removing a member.** The creator sees a **Remove** button on every other member's card. Pressing it swaps the button for **Confirm remove** and **Cancel** (no browser pop-up), and confirming calls `DELETE /api/challenges/:id/members/:userId` and the tab announces "Removed <name>." above the cards. The creator cannot remove themselves (400 `Use Leave challenge to remove yourself`). Removal is a plain delete of that person's `challenge_participants` row, and it is not a ban: nothing records that they were removed, so they can join again with the invite link or, in a public group, the Join button. To stop a private group's old link from working, the creator creates a new link (which revokes the old one); the Members tab says this under the cards. Their unlocks are untouched (they belong to the player, not to the challenge); the removed person simply drops out of the member list and the activity lists, because both are built from the current `challenge_participants` rows.

**Sample players (for testing with several accounts).** The landing page has "Or sign in as a sample player" with Sample Author, Sample Player and Sample Rival. It calls `POST /api/auth/demo` with a body `{ "persona": "author" | "player" | "rival" }`, which looks up that seeded user by its fixed fake SteamID (it never creates one). It is available in production, like the demo account. Sample players cannot sync with Steam (their SteamIDs are fake), and the header shows the "Demo" pill for them too.

**Concepts worth knowing.**
- **Only a hash of the invite token is stored.** The token is made with `crypto.randomBytes` (`newSecret('inv')`) and the database holds only its SHA-256 hash in `challenge_invites.token_hash`, exactly like mod API keys. Someone who could read the table still could not rebuild a working link. The price is that the link is shown once.
- **The token sits after the `#`.** In `/invite#inv_...` the part after `#` is the URL fragment. Browsers never send the fragment to a server, so the token stays out of server and CDN request logs and out of the `Referer` header. The page reads it from `location.hash` and sends it to the API in a POST body.
- **Preview is a POST although it changes nothing.** The two invite routes take the token in the request body, never in a path or query string (which would be logged). A GET has no body, so the preview uses POST for that reason only. It still changes no data; the Join button calls the separate accept route.
- **One active link per challenge is enforced by Postgres.** `challenge_invites_one_active` is a partial unique index: `UNIQUE (challenge_id) WHERE revoked_at IS NULL`. Only rows that are not revoked are in the index, so a challenge can have many revoked links but only one live one, and a second live insert fails. The create route also locks the challenge row first so two simultaneous requests run one after the other.
- **Why `sessionStorage` is used.** Joining by link needs a signed-in user. Steam sign-in sends the whole browser to Steam and back to `/home`, which loses the fragment. So before leaving for Steam, the invite page saves the token in `sessionStorage` (it belongs to that browser tab and is gone when the tab closes). `Layout` runs on every page: once a user is known it takes the stored token (which also removes it, so it is used once) and navigates to `/invite#<token>`. The demo sign-in does not leave the page, so the invite page clears the stored token itself. A stale token only leads to the "no longer valid" message. The OpenID code is unchanged.
- **`isDemo` and `isSample` differ.** `isDemo` is true only for the single shared Demo Player row (`users.is_demo`), and it alone controls the **Reset sample data** button and route. `isSample` is true for the three sample players, found by comparing the SteamID with the list `SAMPLE_STEAM_IDS` in `server/src/seedData.js`. Both are sent in the session user. The client treats either as "uses sample data" (the Demo pill, no Steam sync, sample wording), and the sync routes refuse both.
- **Roving tabindex.** The two challenge tabs follow the standard "tabs" keyboard pattern: only the selected tab is in the Tab order (`tabIndex` 0; the other has -1), and the arrow keys move between them. That way one press of Tab moves past the whole tab row, instead of stopping on every tab. The code is `onTabKeyDown` in `client/src/pages/ChallengeDetail.jsx`.

**Known limits.**
- The invite link is shown once; a lost link must be replaced (**Create a new link**).
- Links do not expire and have no use limit. They work until revoked or until group is turned off.
- Removing a member is not a ban. A removed member can rejoin with the invite link (or the Join button of a public group) unless the creator makes a new link. A member can also leave; in a private group they then need the link again.
- Resetting the sample data deletes and recreates the sample players, so anyone signed in as one is signed out, and joins they made outside the seed are gone. Demo Player stays signed in, and the seed puts its seeded joins back.
- Sample-player sign-in is available in production, so any visitor can sign in as a sample player and edit that player's seeded challenges and mod. The reset button (Demo Player only) restores them.
- The sample accounts are shared and are members of the seeded public group "Tide Tamer", so anyone who joins it shows their name and progress to anyone using the sample or demo sign-in.

### Home dashboard and ranking

The Home page and the group extras (rank, recent unlocks, removing a member) added no migration and no table: everything is computed from tables that already existed (`challenge_participants`, `challenge_items`, `user_achievements`, `users`). The route code is in `server/src/routes/dashboard.js` and `server/src/routes/members.js`; the SQL is in `server/src/dashboardQueries.js` and, for one challenge, `server/src/challengeQueries.js`.

- **One route, four statements.** `GET /api/dashboard` answers `{ groups, activity, inProgress, stats }`. Each part is its own SQL statement (`GROUPS_SQL`, `ACTIVITY_SQL`, `IN_PROGRESS_SQL`, `STATS_SQL`). They do not depend on each other, so the route starts all four together with `Promise.all` and waits once. The page needs one request and one loading state instead of four. Because the four statements run together, one request uses four of the pool's five connections for its length.
- **Only your own challenges.** Every dashboard statement is restricted to the viewer's own `challenge_participants` rows (`WHERE user_id = $1`; in `GROUPS_SQL`, through the join named `me`). A challenge you have not joined has no such row, so it cannot appear, public or private; the dashboard needs no separate visibility check.
- **Rank rule.** A member's rank is 1 plus the number of members with strictly more unlocked items than they have, so ties share a rank and the next rank is skipped (counts 5, 5, 2 give ranks 1, 1, 3). "Unlocked" counts only that challenge's current items the member has unlocked. The dashboard computes it in SQL (`1 + (SELECT count(*) ... WHERE unlocked_count > mine.unlocked_count)`). The Members tab already receives its members sorted most-unlocked first, so the client function `ranksFor` in `client/src/lib/rank.js` applies the same rule: a member with the same count as the one before takes the same rank, otherwise their position.
- **Leader and tie-break.** The leader is the member with the most unlocked items; if members tie, the one who joined earliest wins (then the lower user id, only to keep the answer stable). When your rank is 1 the card says "You are in the lead" instead of naming the leader, so a tie for first place also reads that way. The SQL finds the leader once, in a `LEFT JOIN LATERAL` (a subquery in `FROM` that may refer to the row beside it, here the challenge), which gives both the name and the count.
- **Activity needs no new table.** An unlock already has a time, `user_achievements.unlocked_at`. The activity SQL joins the challenge's items to the unlocks of the challenge's current members and sorts by that time, newest first. Unlocks whose `unlocked_at` is NULL (the player has it but Steam gave no time) are left out, because they cannot be placed in a "newest first" list. An unlock that is an item of two of your groups appears once per group on Home. Because it reads `challenge_participants`, someone who leaves or is removed drops out of the list at once.
- **Member removal is a plain delete.** `DELETE FROM challenge_participants WHERE challenge_id = $1 AND user_id = $2`, after the same checks the other creator routes use (see [Group challenges](#group-challenges)). There is no "banned" state to store, which is why it is not a ban.

### Verify it locally

You need the app running locally with seeded data (see the quick start: `npm run migrate`, `npm run seed`, then `npm run server-dev` and `npm run client-dev`) and two browser sessions that do not share cookies, such as a normal window and a private window.

1. **Window 1.** Open http://localhost:5173 and click **Try the demo account** (Demo Player). Open **My challenges**, press **New challenge**, give it a name, leave **Public** unchecked, tick **Group challenge: invite friends with a link**, and create it. Add an achievement or two and press **Save changes**.
2. Open the challenge (**View**). Tabs **Achievements** and **Members (1)** appear (the creator was joined automatically). Open **Members**: you are listed with "Creator" and "You" pills. Press **Create invite link** and copy the link shown (it will not be shown again).
3. **Window 2** (private window). Open http://localhost:5173, click **Sample Player**, then paste the invite link into the address bar. The page shows the challenge's name, creator and counts and "Members can see your name and progress." (Opening the link did not join anyone: the challenge still has one member.) Press **Join challenge**. You land on the challenge's Members tab with two cards.
4. **Window 1.** Switch to the Members tab again or reload: **Members (2)** lists both players, most unlocked first.
5. **Revoke.** In window 1 press **Revoke link**. In window 2 reload the invite page: it says "This invite link is no longer valid".
6. **Privacy check.** In window 2, sign out and sign in as **Sample Rival**. Open `/challenges/<id>` for the private challenge: "Challenge not found", because Sample Rival is neither the creator nor a member.
7. **Seeded group.** Open "Tide Tamer" (public, created by Sample Author, group). As Demo Player the Members tab already shows four members: Sample Player (4 of 5) first, then Demo Player (2 of 5), then Sample Author (1 of 5), then Sample Rival with none. The cards carry rank badges `#1` to `#4`, and a **Recent unlocks** list sits under them. Demo Player is not the creator, so no **Remove** buttons show.
8. **Home.** Open **Home** (or click the brand). "Tide Tamer" is in **Your groups** with "Rank 2 of 4" and "Leader: Sample Player (4)", and **Recent activity** lists the latest unlocks of its members. A user in no groups sees "You are not in any groups yet."
9. **Remove a member.** Sign out and sign in as **Sample Author** (the creator of Tide Tamer), open it, and on the Members tab press **Remove** on Sample Rival's card, then **Confirm remove** (or **Cancel** to back out). The card disappears and the tab reads "Members (3)". Sign in as Sample Rival: opening the challenge no longer shows the Members tab until Rival joins again with **Join challenge** (removal is not a ban). **Reset sample data** (as Demo Player) puts the seeded members back.
10. **Arrow keys.** On a group challenge, click the **Achievements** tab and press the Right arrow: **Members** is selected and takes focus; Left goes back. Press Tab once: focus leaves the tab row instead of stopping on the other tab (the selected tab is the only one in the Tab order).

The same checks from a terminal (bash; `-c` and `-b` save and send the session cookie, and each persona gets its own cookie file). The API listens on port 3000:

```
# Sign in as Sample Player (no Steam needed) and keep the session cookie
curl -c player.txt -X POST http://localhost:3000/api/auth/demo \
  -H "Content-Type: application/json" -d '{"persona":"player"}'

# A made-up token answers 404 "This invite link is no longer valid"
curl -b player.txt -X POST http://localhost:3000/api/invites/preview \
  -H "Content-Type: application/json" -d '{"token":"inv_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}'

# Members of a group challenge (replace 2 with the id of Tide Tamer or your own challenge)
curl -b player.txt http://localhost:3000/api/challenges/2/members

# Recent unlocks in that group, and the Home page's data (groups with rank and leader, activity, stats)
curl -b player.txt http://localhost:3000/api/challenges/2/activity
curl -b player.txt http://localhost:3000/api/dashboard
```

Removing a member needs the creator's session, so sign in as Sample Author in a second cookie file (`curl -c author.txt -X POST http://localhost:3000/api/auth/demo -H "Content-Type: application/json" -d '{"persona":"author"}'`), then `curl -b author.txt -X DELETE http://localhost:3000/api/challenges/2/members/<userId>` answers `{"ok":true}`. The same call with `player.txt` answers 403 `You can only change your own challenges`. Member `userId`s are in the members response.

In PowerShell use `curl.exe`, put each command on one line and escape the quotes in `-d` as described under the [Mod Achievement API](#mod-achievement-api-for-mod-authors). Challenge ids differ between databases; find Tide Tamer's from the address bar when you open it. `npm test` covers the same rules (see [Testing](#testing)).

## Ratings, comments and leaderboards

These are stretch features 1 and 2 from `PROPOSAL.md` (ratings and comments, and leaderboards), built after the core app was working. `PROPOSAL.md` itself is unchanged. They add one migration (`005_ratings_and_comments.sql`, two tables, so they do change the schema) and routes in `server/src/routes/ratings.js`, `comments.js` and `leaderboards.js`. Their SQL is in `server/src/feedbackQueries.js` and `server/src/leaderboardQueries.js`, and the input checks are in `server/src/feedbackInput.js`. The design is in `docs/superpowers/specs/2026-12-18-stretch-ratings-comments-leaderboards-design.md`. The third stretch feature, AI suggestions, was not built.

**Ratings.** Anyone who can see a challenge can give it 1 to 5 stars, except its creator (403 `You cannot rate your own challenge`). You do not have to have joined it. One rating per user and challenge: rating again replaces the old one, and **Clear rating** removes it. The Challenge Detail page shows a pill such as `★ 4.3 (12 ratings)` (the average always has one decimal; `★ 5.0 (1 rating)` for a single rating; `No ratings yet` when there are none) and, for everyone except the creator, a "Your rating" group of five buttons named `1 star` to `5 stars`. Every star up to your rating is shown as pressed (`aria-pressed`). While a request runs the buttons stay focusable but are marked `aria-disabled` and ignore presses (a truly disabled button would drop keyboard focus), and after Clear rating focus moves to the 1 star button. The pill and buttons update from the server's answer without reloading the page. An error shows in a red message under the buttons. Browse cards and the "Challenges I joined" list show `★ 4.3 (12)` when a challenge has at least one rating. The cards under "My challenges" (your own) come from a different route and show no rating.

**Comments.** Anyone who can see a challenge can read and post plain-text comments, the creator included. A comment is trimmed, then must be 1 to 1000 characters (counted in characters, as Postgres counts them) and contain no NUL character; the form's text area has `maxLength` 1000. Comments are listed newest first, at most 100, and a list of exactly 100 adds the note "Showing the 100 newest comments." The author and the creator of the challenge (who moderates their own challenge) see a **Delete** button, which turns into **Confirm delete** and **Cancel** (no browser pop-up, the same pattern as removing a group member). Comments are shown as text, never as HTML, and line breaks are kept. The comments load with their own request, so if that request fails the section shows the error and **Try again** while the rest of the page keeps working. The page also keeps what you just posted or deleted on screen even if the reload that follows fails.

**Leaderboards** (`/leaderboards`, `GET /api/leaderboards`). There is no leaderboard table: both boards are computed from existing tables on every request.
- **Rarest collections.** A player's score is the sum of `100 - global_pct` over every achievement they unlocked whose rarity (`global_pct`, the percent of all players who have it) is known, rounded to a whole number. An achievement 3% of players have is worth 97 points; one 80% have is worth 20. Achievements with unknown rarity (all mod achievements, and Steam ones for which Steam gave no figure) add nothing, and a player with no scoring unlock is not ranked. Ranks follow the project's tie rule (ties share a rank and the next rank is skipped: 1, 1, 3). The top 25 are listed, and `you` is your own row even when it is below the top 25.
- **Fastest completions.** One row per player and challenge, for public challenges with at least one item that the player has completed, ordered by the time from joining to completing (`completed_at - joined_at`), shortest first, then earliest finish, at most 25. Runs of under 60 seconds are left out: joining a challenge you have already finished stamps it complete in the same request, which is not a fast run and would fill the board. Private challenges are left out so their names do not leak. The page shows each time with `formatDuration` (`45 s`, `12 min`, `3 h 5 min`, `2 d 4 h`: the two largest units, rounded down).

**Concepts worth knowing.**
- **Computed on read, like progress.** The rating average and count are never stored. `RATING_SUMMARY_SQL` works them out from `challenge_ratings` every time a challenge is read, so they cannot drift from the data. The same is true of both leaderboards.
- **A rating is an upsert.** `INSERT ... ON CONFLICT (challenge_id, user_id) DO UPDATE` inserts the first rating and replaces a later one in a single statement, so the primary key (one rating per user and challenge) is also what makes "rate again" safe (see [Notable SQL](#notable-sql)).
- **Numbers from Postgres need a cast.** `avg()` returns `NUMERIC`, and `count(*)` and `sum()` return `bigint` or `NUMERIC`; the `pg` library hands those to JavaScript as strings, which would reach the browser as `"4.3"` instead of `4.3`. The SQL casts them (`::float8`, `::int`) so the JSON holds real numbers.
- **Delete rules are checked twice.** The comment DELETE route checks the author or creator rule in JavaScript for a friendly 403, and the SQL (`DELETE ... USING challenges ... AND (cm.user_id = $3 OR c.creator_id = $3)`) repeats it, as the other write routes do. The comment must also belong to the challenge in the URL, so a comment id cannot be used to reach another challenge's comment.
- **Visible means the usual rule.** Ratings and comments use the same visibility check as every challenge route: one you cannot see answers 404 `Challenge not found`, and a bad id answers 400.
- **Deleting cascades.** The foreign keys are `ON DELETE CASCADE`, so deleting a challenge or a user also deletes their ratings and comments.
- **The page keeps the latest rating it was told about.** The rating pill shows the summary from the page load, replaced by the answer to your own last rate or clear. Another person's new rating appears the next time the page loads, not while it is open.

### Verify ratings, comments and leaderboards locally

You need the app running with seeded data (`npm run migrate`, `npm run seed`, `npm run server-dev` and `npm run client-dev`).

1. Sign in as the demo account and open "Tide Tamer" (it has three seeded ratings and a comment). Rate it, clear the rating, post and delete a comment, as in step 4 of [Try it in five minutes](#try-it-in-five-minutes).
2. Open **Leaderboards**. Both cards have rows after a seed.
3. Sign in as **Sample Author**, open "Tide Tamer" (Author's own challenge): no rating buttons. Open "Lantern Walk" (created by Demo Player): rating buttons are there, and Author already has a seeded rating on it.
4. In `psql`: `SELECT challenge_id, user_id, rating FROM challenge_ratings ORDER BY 1, 2;` and `SELECT id, challenge_id, user_id, left(body, 30) FROM challenge_comments ORDER BY created_at DESC;`

The same from a terminal (bash; `player.txt` and `author.txt` are cookie files made as in [Verify it locally](#verify-it-locally); replace 2 with the id of Tide Tamer):

```
# Rate (5 stars), answer: {"rating":{"average":...,"count":...,"mine":5}}
curl -b player.txt -X PUT http://localhost:3000/api/challenges/2/rating \
  -H "Content-Type: application/json" -d '{"rating":5}'

# The creator cannot rate their own challenge: 403 "You cannot rate your own challenge"
curl -b author.txt -X PUT http://localhost:3000/api/challenges/2/rating \
  -H "Content-Type: application/json" -d '{"rating":5}'

# A string is refused: 400 "Rating must be a whole number from 1 to 5"
curl -b player.txt -X PUT http://localhost:3000/api/challenges/2/rating \
  -H "Content-Type: application/json" -d '{"rating":"5"}'

# Post and list comments
curl -b player.txt -X POST http://localhost:3000/api/challenges/2/comments \
  -H "Content-Type: application/json" -d '{"body":"Nice list"}'
curl -b player.txt http://localhost:3000/api/challenges/2/comments

# Both leaderboards
curl -b player.txt http://localhost:3000/api/leaderboards
```

In PowerShell use `curl.exe` and the quoting notes in [Verify it locally](#verify-it-locally). `npm test` covers these rules (see [Testing](#testing)).

## Database schema

Postgres enforces the rules wherever it can: foreign keys, `NOT NULL`, `UNIQUE` and `CHECK` constraints. The schema is in `server/migrations/`: `001_initial_schema.sql` (the 12 proposal tables and `sessions`), `002_source_integrity_and_sync_columns.sql` (a composite foreign key and sync columns), `003_api_rate_limits.sql`, `004_group_challenges.sql` (the `is_group` column and the `challenge_invites` table, for [group challenges](#group-challenges), which go beyond the proposal) and `005_ratings_and_comments.sql` (the `challenge_ratings` and `challenge_comments` tables, for [ratings, comments and leaderboards](#ratings-comments-and-leaderboards)). There are 18 tables: the 12 from the project proposal plus `sessions`, `api_rate_limits`, `challenge_invites`, `challenge_ratings`, `challenge_comments` and the migration bookkeeping table `schema_migrations`. Every table uses an `INTEGER GENERATED ALWAYS AS IDENTITY` primary key unless noted.

| Table | Purpose and keys | Constraints that enforce rules |
| --- | --- | --- |
| `users` | Steam accounts and the one demo account. `steam_id` (64-bit SteamID kept as text; it does not fit a JavaScript number), `display_name`, `avatar_url`, `is_demo`, `created_at`, `library_synced_at` (when the owned-games list was last fetched; NULL means never; also the clock behind the library sync cooldown, and for the demo user the time of the last reset) | `steam_id` UNIQUE and must be exactly 17 digits; `CHECK (is_demo OR steam_id IS NOT NULL)` so only the demo user lacks a SteamID; a partial unique index `users_single_demo` allows at most one `is_demo` row; `display_name` 1 to 64 characters |
| `sessions` | Server-side login sessions. Primary key `id_hash` (a keyed hash of the cookie value, not the cookie itself), `user_id`, `created_at`, `expires_at` | `user_id` references `users` with `ON DELETE CASCADE`; index on `user_id` |
| `games` | Steam games and mod games in one table. `kind` (`steam` or `mod`), `steam_appid`, `parent_game_id` (a mod's game points at the Steam game it modifies), `name`, `icon_url`, `created_at` | `kind IN ('steam','mod')`; `name` 1 to 200 characters; a `CHECK` says a steam game has an app id and no parent, a mod game has a parent and no app id; `steam_appid` UNIQUE; `parent_game_id` references `games` with cascade; `UNIQUE (id, kind)` (migration 002) so other tables can reference the pair |
| `mods` | A mod and its author. `author_id`, `game_id` (the mod's own `games` row, where its name lives), `description`, `created_at` | `author_id` references `users` (cascade); `game_id` UNIQUE and references `games` (cascade), so a mod is one-to-one with its game row |
| `api_keys` | Mod API keys. `mod_id`, `key_hash`, `key_prefix` (first characters, so an owner can tell keys apart), `label`, `created_at`, `last_used_at`, `revoked_at` | `key_hash` UNIQUE and holds a SHA-256 hash, never the key; `mod_id` references `mods` (cascade); a non-NULL `revoked_at` revokes the key |
| `link_tokens` | A player's token for a mod. `user_id`, `mod_id`, `token_hash`, `created_at`, `revoked_at` | `token_hash` UNIQUE (SHA-256 hash); both foreign keys cascade; index on (`user_id`, `mod_id`) |
| `api_rate_limits` | The request counter for the public mod API: one row per API key. Primary key `key_id`, `window_start`, `request_count` | `key_id` references `api_keys` (cascade); `CHECK (request_count >= 1)` |
| `achievements` | Steam and mod achievements together. `game_id`, `source`, `api_name`, `name`, `description` (`NOT NULL DEFAULT ''`), `icon_url`, `hidden`, `global_pct` (percent of all players who have it; NULL when unknown; `NUMERIC(6,3)` so the rarest ones do not all round to 0) | `source IN ('steam','mod')`; `UNIQUE (game_id, api_name)`; the composite foreign key `(game_id, source)` to `games (id, kind)` means a mod achievement cannot be attached to a Steam game or the reverse; `global_pct` between 0 and 100; length limits on `api_name` (1 to 128) and `name` (1 to 200) |
| `user_games` | Games a user owns. Primary key (`user_id`, `game_id`), `playtime_minutes`, `last_synced_at` (when that game's achievements were last read; also the clock behind the per-game sync cooldown) | `playtime_minutes >= 0`; both foreign keys cascade |
| `user_achievements` | Unlocks. Primary key (`user_id`, `achievement_id`), `unlocked_at` | The primary key makes a repeat unlock a no-op (`ON CONFLICT DO NOTHING`); `unlocked_at` may be NULL, meaning "unlocked, time unknown" (Steam reports time 0 for some old unlocks); both foreign keys cascade |
| `challenges` | A user's challenge. `creator_id`, `name`, `quote`, `difficulty`, `is_public`, `is_group` (migration 004; `NOT NULL DEFAULT false`; true turns on members and invite links), `created_at`, `updated_at` | `name` 1 to 100 characters; `quote` at most 280; `difficulty` between 1 and 5; `creator_id` references `users` (cascade) |
| `challenge_items` | The achievements in a challenge, in order. `challenge_id`, `achievement_id`, `position`, `note` | `UNIQUE (challenge_id, achievement_id)` (no repeats); `UNIQUE (challenge_id, position)` declared `DEFERRABLE INITIALLY DEFERRED` (checked at commit, so a reorder can swap positions inside one transaction); `position >= 0`; `note` at most 500 characters; `challenge_id` cascades, but `achievement_id` is `ON DELETE RESTRICT`, so an achievement used by a challenge cannot be deleted |
| `challenge_tags` | Tags of a challenge. Primary key (`challenge_id`, `tag`) | `tag = lower(tag)` and 1 to 30 characters; `tag` is plain text, not a foreign key to a tag table; `challenge_id` cascades with the challenge |
| `challenge_invites` | Invite links of group challenges (migration 004). `challenge_id`, `token_hash`, `created_at`, `revoked_at` | `token_hash` UNIQUE and holds a SHA-256 hash, never the token; `challenge_id` references `challenges` (cascade); the partial unique index `challenge_invites_one_active` on (`challenge_id`) `WHERE revoked_at IS NULL` allows one working link per challenge and any number of revoked ones |
| `challenge_ratings` | One star rating per user and challenge (migration 005). Primary key (`challenge_id`, `user_id`), `rating`, `created_at`, `updated_at` (set to `now()` when a rating is replaced; `created_at` keeps its first value) | `rating` is a `SMALLINT` with `CHECK (rating BETWEEN 1 AND 5)`; the primary key allows one rating per user and challenge; both foreign keys cascade; index `challenge_ratings_user_id` on `user_id` |
| `challenge_comments` | Comments on a challenge (migration 005). `challenge_id`, `user_id`, `body`, `created_at` | `CHECK (char_length(body) BETWEEN 1 AND 1000)`; both foreign keys cascade; index `challenge_comments_challenge_created` on (`challenge_id`, `created_at DESC`) for the newest-first list, and `challenge_comments_user_id` |
| `challenge_participants` | Who joined a challenge. Primary key (`challenge_id`, `user_id`), `joined_at`, `completed_at` (set once, when the user has every item unlocked) | Both foreign keys cascade; index on `user_id` |
| `schema_migrations` | Created by the migration runner, not by a migration file. Primary key `name` (the file name), `applied_at` | Records which migration files have run |

Besides the indexes that primary keys and `UNIQUE` constraints create, `001_initial_schema.sql` adds: `users_single_demo` (partial unique, above), `sessions_user_id`, `games_parent_game_id`, `mods_author_id`, `api_keys_mod_id`, `link_tokens_user_mod`, `user_games_game_id`, `user_achievements_achievement_id`, `challenges_creator_id`, `challenge_items_achievement_id`, `challenge_tags_tag` and `challenge_participants_user_id`. They support the foreign-key lookups and joins below. Migration 005 adds `challenge_ratings_user_id`, `challenge_comments_challenge_created` and `challenge_comments_user_id`.

### Migrations

Migrations are numbered plain `.sql` files in `server/migrations/`. The runner (`server/src/migrate.js`) applies each file that is not yet in `schema_migrations`, in name order, each inside its own transaction together with the row that records it, so a failed file leaves nothing half-applied. Never edit a migration that has run; add a new numbered file instead. The Home page and group extras (rank, recent unlocks, member removal) added no migration, and neither do the leaderboards. Production has migrations 001 to 004 applied; run `005_ratings_and_comments.sql` there (see [Running migrations against production](#running-migrations-against-production)) before deploying the ratings and comments code, or the challenge routes fail because the `challenge_ratings` table does not exist (every challenge response now reads it).

### Notable SQL

**Unlocks never duplicate.** The mod API and the Steam sync both insert with `ON CONFLICT DO NOTHING`. An *upsert* is an insert that does something else when the row already exists; here the "something else" is nothing, so an unlock never changes once written:

```sql
INSERT INTO user_achievements (user_id, achievement_id) VALUES ($1, $2)
ON CONFLICT DO NOTHING RETURNING unlocked_at;
```

If a row came back, the unlock is new; if not, the unlock existed already.

**Syncs are upserts.** The library sync inserts every owned game with `INSERT ... SELECT ... FROM unnest($1::int[], $2::text[], ...) ON CONFLICT (steam_appid) DO UPDATE SET name = ..., icon_url = ...`. `unnest` turns parallel arrays into rows, so a library of thousands of games is one round trip, and a game another user already added is updated instead of duplicated. The achievement sync uses the same idea with `ON CONFLICT (game_id, api_name) DO UPDATE`, which keeps an achievement's id stable so challenges that point at it keep working, and `COALESCE(EXCLUDED.global_pct, achievements.global_pct)` so a missing rarity does not erase a stored one.

**Progress is computed, completion is stored.** A challenge's progress is never stored; it is counted on every read by joining the challenge's items with the viewer's unlocks. Only the moment of completion is stored, in `challenge_participants.completed_at`, by one statement in `server/src/completions.js`:

```sql
UPDATE challenge_participants cp SET completed_at = now()
 WHERE cp.completed_at IS NULL
   AND EXISTS (SELECT 1 FROM challenge_items ci WHERE ci.challenge_id = cp.challenge_id)   -- an empty challenge is never complete
   AND NOT EXISTS (                                                                          -- no item is missing
         SELECT 1 FROM challenge_items ci
           LEFT JOIN user_achievements ua ON ua.achievement_id = ci.achievement_id AND ua.user_id = cp.user_id
          WHERE ci.challenge_id = cp.challenge_id AND ua.user_id IS NULL);
```

(The real statement also narrows by user and challenge.) "Complete" means "there is no item this participant has not unlocked". It is run in four places: after a game sync, after joining, after the creator saves a new item list, and after a mod unlock. A second statement, `clearStaleCompletions`, runs when the item list changes and clears `completed_at` only for participants who are no longer complete; those who still have everything keep their original time, so a note-only save changes nothing.

**Rate limit in one statement.** The mod API counts requests per key with a single upsert on `api_rate_limits` (`server/src/rateLimit.js`): insert a row with count 1, and on conflict either start a new window (if the stored window is more than 60 seconds old) or add 1. The upsert locks that key's row, so simultaneous requests are counted one after another and exactly 60 get through per window.

**Replacing a challenge's items.** In one transaction: lock the challenge row (`SELECT ... FOR UPDATE`, so two saves of the same challenge run one after the other), check that every requested achievement belongs to a game in the user's library (a mod's achievements count when the user owns its parent game), delete the old items, insert the new ones with `WITH ORDINALITY` supplying `position`, and update completions. Any failure rolls everything back.

**Rating a challenge is an upsert.** The same idea as the unlock statement above: insert the viewer's rating, and if that user already rated this challenge (the primary key (`challenge_id`, `user_id`) would be repeated), replace it instead. `EXCLUDED` is the row that was refused, so `EXCLUDED.rating` is the new rating. `created_at` is not mentioned, so it keeps its first value, and `updated_at` moves to `now()`:

```sql
INSERT INTO challenge_ratings (challenge_id, user_id, rating)
VALUES ($1, $2, $3)
ON CONFLICT (challenge_id, user_id) DO UPDATE SET rating = EXCLUDED.rating, updated_at = now()
```

**The rating summary is one aggregate query.** An *aggregate* function (`avg`, `count`, `max`) collapses many rows into one. Because this query has no `GROUP BY`, it always returns exactly one row, even for a challenge nobody has rated:

```sql
SELECT round(avg(rating), 1)::float8 AS average,
       count(*)::int AS count,
       max(rating) FILTER (WHERE user_id = $2) AS mine
  FROM challenge_ratings
 WHERE challenge_id = $1
```

`avg` of no rows is NULL, so an unrated challenge has `average: null`. `FILTER (WHERE ...)` limits one aggregate to some rows: `max(rating)` sees only the viewer's own row (there is at most one), so `mine` is their rating, or NULL when they have not rated. The browse list computes the average and count with two subqueries in `BROWSE_SQL` instead (`rating_average` and `rating_count`), so a browse row needs no extra request.

**Rarest collections: a CTE and a window function.** A *CTE* (common table expression, the `WITH name AS (...)` part) is a named subquery that the statement after it can read like a table. A *window function* computes a value for each row from a set of related rows without collapsing them into one row (a `GROUP BY` would collapse them). In `server/src/leaderboardQueries.js` the ranking is built once as a CTE, and two statements reuse it (`RARITY_TOP_SQL` for the first 25 rows, `RARITY_YOU_SQL` for the viewer's own row, wherever it is):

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

`scored` has one row per user: it adds up `100 - global_pct` over that user's unlocks. `WHERE a.global_pct IS NOT NULL` drops unlocks with unknown rarity, so they add nothing and a user with only those has no row. `ranked` adds the rank with `RANK() OVER (ORDER BY score DESC)`: `OVER (...)` is what makes it a window function, and it numbers the rows from the highest score, giving ties the same number and skipping the numbers after them (scores 300, 300, 120 get ranks 1, 1, 3), which is the project's tie rule. The score is rounded once, after summing, so rounding does not pile up. The final `ORDER BY rank, display_name, user_id` makes the order of tied rows stable.

**Fastest completions.** One statement over `challenge_participants` (`FASTEST_SQL`):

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

Subtracting two timestamps gives an *interval*; `extract(epoch FROM ...)` turns it into seconds and `floor` and `::int` into a whole number. `completed_at` is the value the completion statement stamps (see above), so this board reads a stored fact and needs no joins to `user_achievements`. The `>= interval '60 seconds'` line is the 60-second floor described under [Ratings, comments and leaderboards](#ratings-comments-and-leaderboards).

## Sessions and Steam sign-in

**Sessions.** Serverless functions cannot keep sessions in memory (each request may run in a different instance), so sessions live in the `sessions` table. The browser holds one cookie, `sid`, containing a random 256-bit value; it is httpOnly (page JavaScript cannot read it), SameSite=Lax (the browser does not send it on cross-site POSTs) and Secure when `APP_URL` is https. The table stores only an HMAC (a hash keyed with `SESSION_SECRET`) of that value, so a leaked table cannot be replayed and cannot be forged without the secret. Sessions last 7 days. The client calls `GET /api/me` on page load to learn who is signed in; `POST /api/auth/logout` deletes the session row. A new sign-in also deletes the session the browser already had (so an old cookie cannot stay valid), and every sign-in deletes the expired sessions of that same user (cheap housekeeping, since serverless has no background jobs); other users' expired rows stay until they sign in again, and an expired session never authenticates anyone because every lookup checks `expires_at`.

**Steam sign-in (OpenID 2.0, written by hand; no passport-steam).** OpenID is a protocol where a site sends you to another site (Steam) to prove who you are and Steam sends you back with a signed answer.

1. The "Sign in with Steam" link goes to `GET /api/auth/steam`. The server makes a random `state` value, stores it in a short-lived (10 minute) `steam_state` cookie, and redirects the browser to Steam with a `return_to` address that contains the state.
2. Steam redirects the browser to `GET /api/auth/steam/return` with its answer in the query string.
3. The server checks, in `server/src/steamOpenId.js`, in this order and stopping at the first failure: the state cookie is present; no `openid.*` parameter is repeated (a repeated query key is refused); mode is `id_res` (a cancelled login is not); the answer came from Steam's endpoint (`op_endpoint`); `return_to` is exactly our address with this browser's state; `claimed_id` matches `^https://steamcommunity.com/openid/id/(\d{17})$` and `identity` equals it; Steam's signature covers `claimed_id`, `identity`, `return_to`, `response_nonce` and `op_endpoint`. Only then does the server POST the returned `openid.*` parameters (and nothing else) back to Steam with `openid.mode=check_authentication`, waiting at most 5 seconds. Both an HTTP 200 and a reply line `is_valid:true` are required. The SteamID comes from `claimed_id`; a SteamID sent by the client is never trusted.
4. On success the user row is created if needed (`INSERT ... ON CONFLICT (steam_id) DO UPDATE`), a session is created, and the browser is redirected to `/home`. On any failure it is redirected to `/?error=steam_login_failed`. The state cookie is single use: it is cleared whatever the outcome.

**Demo login.** `POST /api/auth/demo` signs in as the one demo user (created on first use by an upsert against the `users_single_demo` index). It has no SteamID, so it can never sync.

## Steam sync

Steam data is copied into your own Postgres tables, then joined with challenges. All Steam calls are server-side (`server/src/steamApi.js`), using the key in `STEAM_API_KEY`.

- `POST /api/sync` calls `GetPlayerSummaries` (name and avatar) and `GetOwnedGames` (with `include_appinfo`) and writes `users`, `games` and `user_games`.
- `POST /api/sync/:appId` calls `GetSchemaForGame`, `GetGlobalAchievementPercentagesForApp` and `GetPlayerAchievements` for one owned game and writes `achievements` and `user_achievements`, then stamps completions. Rarity is optional: if that call fails, the sync still succeeds and stored percentages are kept.
- **One game per request** because a serverless function has a time limit; the Library's "Sync achievements" loops over games from the browser.
- **Private profiles do not crash anything.** If Steam hides the games list, the library sync answers 200 with `isPrivate: true`, deletes nothing, and the page explains how to make the profile public. If a game's progress is hidden, the game sync answers 200 with `isPrivate: true`. The game's achievement list (and rarity) is still stored; only the unlocks, the completion check and `last_synced_at` are skipped, so stored unlocks stay and the Library still shows "Not synced yet" instead of a false 0%.
- **Odd Steam answers.** A list that is present but not an array is treated as a Steam error (502); null entries and entries missing their app id or API name are skipped; duplicate app ids or API names in one answer are de-duplicated; games are written in app-id order so two simultaneous syncs lock rows in the same order and cannot deadlock. Steam failures map to fixed messages: no key 503, rate limited 503, rejected key 502, no or odd answer 502.
- **Cooldowns.** A library sync is allowed once per 60 seconds per user, a game sync once per 30 seconds per user and game (different games are never blocked by each other, so the Library's loop is unaffected; if it does meet a game refused by the cooldown, the game was synced seconds ago, so it counts that game as synced). Inside the cooldown the server answers 429 `Synced a moment ago. Try again in N seconds.` (`1 second` when N is 1) with a `Retry-After: N` header, before any Steam call. The library cooldown is measured from `users.library_synced_at` and the game cooldown from `user_games.last_synced_at`, using the database's clock. A library sync that finds a private profile still stamps `library_synced_at`, so it starts the 60-second cooldown too. A game sync that finds hidden progress does not stamp the game, so it is not on cooldown. A sync that fails with a Steam error writes nothing, so it can be retried at once. These cooldowns are a courtesy limit checked before the request, not a lock: two simultaneous requests can both pass the check.

## JSON API reference

All requests and responses are JSON. Errors look like `{ "error": "message" }`. "Signed in" means a valid `sid` session cookie; without one the answer is 401 `Sign in required`. The only non-JSON responses are the two Steam redirects. App-wide behaviour:

- The routes that read a JSON body to create or edit a challenge, mod or achievement answer 400 `Request body must be a JSON object` when the body is missing or is not an object, for example when it is sent without `Content-Type: application/json` (the server then ignores it). Key creation is the exception: a missing body is treated as an empty object, so the key is created with no label, and only a JSON body that is not an object gets this 400.
- A body that is not valid JSON answers 400 `Request body is not valid JSON`. Other client mistakes Express detects (a body over 1 MB, a malformed URL escape) answer their 4xx status with `Bad request`. An unknown path under `/api` answers 404 `Not found`. An unexpected server error answers 500 `Something went wrong` (details are logged on the server only).
- A non-numeric or out-of-range id in a path answers 400 (`Invalid challenge id`, `Invalid mod id`, `Invalid app id`, and so on).
- "Author only" and "creator only" routes check ownership on the server twice. The route looks the mod or challenge up first (that is where the 403 comes from). Then the SQL repeats the owner: `creator_id = $n` or `author_id = $n` in the write's `WHERE` clause, or, where a transaction starts with a `SELECT ... FOR UPDATE` row lock (saving a challenge's item list, creating a key or an achievement, deleting a mod), in that lock statement. Revoking a key checks the mod's author in its `WHERE` clause too. Answers: 403 for someone else's mod or challenge you can see (`You can only change your own mods` / `You can only change your own challenges`), 404 when it does not exist.
- Field-level 400 messages name the field and its limit, for example `Name must be 1 to 100 characters`. The limits are listed under each group.

### Auth and session

| Route | Who | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `GET /api/health` | anyone | none | 200 `{ ok: true }` | none |
| `GET /api/auth/steam` | anyone | none | 302 redirect to Steam; sets the `steam_state` cookie | none |
| `GET /api/auth/steam/return` | anyone (Steam sends the browser here) | Steam's query parameters | 302 to `APP_URL/home` and a new session | a failed verification is a 302 to `APP_URL/?error=steam_login_failed`, not an error status |
| `POST /api/auth/demo` | anyone | none (Demo Player), or `{ persona: "author" \| "player" \| "rival" }` for a sample player | 200 `{ user }` and a new session | 400 `Unknown sample player`; 404 `Sample players are not set up. Run the seed first.` |
| `POST /api/auth/logout` | anyone | none | 200 `{ ok: true }`; clears the cookie and deletes the session if there was one | none |
| `GET /api/me` | anyone | none | 200 `{ user }`, or `{ user: null }` when signed out (never 401) | none |
| `POST /api/demo/reset` | signed in as the demo user | none | 200 `{ ok: true }`; restores the sample data | 401; 403 `Only the demo account can reset the sample data`; 429 `The sample data was reset less than two minutes ago. Try again shortly.` with `Retry-After` (1 to 120; 120 when another reset is running at that moment) |

`user` is `{ id, steamId, displayName, avatarUrl, isDemo, isSample }` (`steamId` is null for the demo user; `isSample` is true for the three sample players, whose SteamIDs are fake; only `isDemo` allows the reset). The reset runs the same code as `npm run seed` in one transaction under the seed's lock; see [Sample data](#sample-data-and-the-seed).

### Steam sync and library

| Route | Who | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `POST /api/sync` | signed in, not demo or sample player | none | 200 `{ isPrivate, gameCount }` | 400 `The demo account uses sample data and cannot sync with Steam`; 429 cooldown (60 s); 503 `Steam sync is not set up on this server yet`; 502 `Steam rejected this server's API key`; 503 `Steam is rate limiting requests. Wait a minute and try again.`; 502 `Steam did not respond. Try again in a moment.` |
| `POST /api/sync/:appId` | signed in, not demo or sample player | none | 200 `{ isPrivate, achievementCount, unlockedCount }` | the same as above (cooldown 30 s per game); 400 `Invalid app id`; 404 `That game is not in your library. Sync your library first.` |
| `GET /api/games` | signed in | none | 200 `{ librarySyncedAt, games }`; each game has `appId, name, iconUrl, playtimeMinutes, lastSyncedAt, achievementCount, unlockedCount` (Steam games only; mods are not listed) | 401 |
| `GET /api/games/:appId` | signed in | none | 200 `{ game, achievements, modAchievements }`; achievements carry `id, apiName, name, description, iconUrl, hidden, globalPct (null if unknown), unlocked, unlockedAt`; `modAchievements` adds `modId` and `modName` and covers every mod of this game; `game.achievementCount` and `unlockedCount` count Steam achievements only | 400 `Invalid app id`; 404 `That game is not in your library. Sync your library first.` |

### Challenges

Visibility rule, the same for every route with a challenge id: a challenge is visible when it is public, or yours, or you joined it. One that does not exist, or is private and neither yours nor joined by you, answers 404 `Challenge not found` (a private challenge looks like it does not exist). A participant of someone else's private challenge can read it but gets 403 for changes. A public challenge shows the names of hidden achievements (as Steam's own global stats pages do).

Input limits (checked in `server/src/challengeInput.js` for friendly messages; the database enforces the same lengths and ranges as a second line of defence): name 1 to 100 characters; quote up to 280 (default empty); `difficulty` a whole number 1 to 5 (default 3); `isPublic` true or false (default false); `isGroup` true or false (default false; 400 `isGroup must be true or false` otherwise); up to 10 tags of 1 to 30 letters, numbers or hyphens starting with a letter or number, stored lowercase without duplicates; at most 100 items, each note up to 500 characters; text containing a NUL character is refused. Which characters a tag may use, the 10-tag limit and the 100-item limit are checked only by the server code; the other limits are also database constraints.

| Route | Who | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `POST /api/challenges` | signed in | `{ name, quote?, difficulty?, isPublic?, isGroup?, tags? }` | 201 `{ challenge }`; with `isGroup: true` the creator is joined too | 400 field messages |
| `GET /api/challenges` | signed in | query `tag`, `appId`, `difficulty` (1 to 5), `joined=1` (all optional) | 200 `{ challenges }`: public challenges with at least one item, or with `joined=1` the challenges you joined (even private or empty). Each has `id, name, quote, difficulty, isPublic, isGroup, tags, gameNames, creatorName, isOwner, itemCount, unlockedCount, participantCount, ratingAverage, ratingCount, joined, completedAt, updatedAt`; `ratingAverage` is the mean rounded to one decimal as a number, or `null` when `ratingCount` is 0; newest update first, at most 100 | 400 `Invalid filter` (a repeated parameter), `Invalid tag`, `Invalid app id`, `Invalid difficulty`, `Invalid joined filter`. An empty value means no filter; unknown parameters are ignored |
| `GET /api/challenges/filters` | signed in | none | 200 `{ tags: [{ tag, count }], games: [{ appId, name, count }] }` from public non-empty challenges (up to 50 tags, most used first; Steam games by name; a mod's achievements count toward its parent game) | none |
| `GET /api/challenges/mine` | signed in | none | 200 `{ challenges }` (`id, name, quote, difficulty, isPublic, isGroup, tags, itemCount, updatedAt`), most recently updated first | none |
| `GET /api/challenges/:id` | signed in, if visible | none | 200 `{ challenge }`: the fields above plus `creatorName, isOwner, createdAt, joined, joinedAt, completedAt, unlockedCount, itemCount, participantCount` and ordered `items` (`achievementId, position, note, name, description, iconUrl, hidden, globalPct, unlocked, gameName, gameAppId, gameIconUrl, inLibrary`). `unlockedCount`, `joined` and `completedAt` are always your own. Every challenge object has `isGroup` and `rating` (`{ average, count, mine }`: the mean to one decimal or `null`, how many ratings, and your own rating 1 to 5 or `null`; the create, edit and join routes return it too, because they return the same object); for the creator of a group challenge it also has `invite: { createdAt }` or `null` (never the token) | 400 `Invalid challenge id`; 404 `Challenge not found` |
| `PATCH /api/challenges/:id` | creator | any of `name, quote, difficulty, isPublic, isGroup, tags` (sending `tags` replaces the whole list; changing `isGroup` from false to true joins the creator, and from true to false revokes the invite link) | 200 `{ challenge }` | 400 `Nothing to update` or field messages; 403; 404 |
| `PUT /api/challenges/:id/items` | creator | `{ items: [{ achievementId, note? }] }`: replaces the whole ordered list (array order is the order; `[]` clears it) | 200 `{ challenge }` | 400 `items must be a list`, `A challenge can have at most 100 achievements`, `Each item needs a valid achievementId`, `Notes must be 500 characters or fewer`, `An achievement can only appear once in a challenge`, `Every achievement must come from a game in your library`; 403; 404 |
| `POST /api/challenges/:id/join` | signed in, if visible | none | 200 `{ challenge }` with `joined: true`; joining twice changes nothing | 400; 404 |
| `DELETE /api/challenges/:id/join` | signed in | none | 200 `{ ok: true }`; removes only your own participation, also fine if you never joined | 400 |
| `DELETE /api/challenges/:id` | creator | none | 200 `{ ok: true }`; items, tags and participants go with it | 400; 403; 404 |

### Group challenges: invites and members

Concepts and the reasons behind these routes are in [Group challenges](#group-challenges). The two invite routes take the token in the JSON body, never in the path or query string. The create, preview and accept routes answer with `Cache-Control: no-store`.

| Route | Who | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `POST /api/challenges/:id/invite` | creator, group challenges only | none | 201 `{ url, createdAt }` with `Cache-Control: no-store`; `url` is `APP_URL/invite#inv_...`, the only time the token is returned; any earlier active link is revoked | 400 `Invalid challenge id`; 400 `Turn on Group challenge to create an invite link`; 403 `You can only change your own challenges`; 404 `Challenge not found` |
| `DELETE /api/challenges/:id/invite` | creator | none | 200 `{ ok: true }`; revokes the active link, also fine when there is none (or the challenge is not a group) | 400; 403; 404 |
| `GET /api/challenges/:id/members` | creator or member, group challenges only | none | 200 `{ itemCount, members: [{ userId, displayName, avatarUrl, isCreator, isYou, joinedAt, completedAt, unlockedCount }] }`, most unlocked first, then earliest joined, at most 100 | 400; 403 `Join this challenge to see its members` (a public group you have not joined); 404 `Challenge not found` (not visible to you, or not a group) |
| `GET /api/challenges/:id/activity` | creator or member, group challenges only | none | 200 `{ activity: [{ userId, displayName, avatarUrl, achievementName, gameName, unlockedAt }] }`: the 20 newest unlocks by current members of achievements that are items of this challenge, newest first; unlocks with no known time are left out | the same as the members route: 400 `Invalid challenge id`; 403 `Join this challenge to see its members`; 404 `Challenge not found` |
| `DELETE /api/challenges/:id/members/:userId` | creator, group challenges only | none | 200 `{ ok: true }`; deletes that user's participation (not a ban: they can join again). Also `{ ok: true }` when that user is not a member | 400 `Invalid challenge id` / `Invalid user id`; 400 `Use Leave challenge to remove yourself`; 403 `You can only change your own challenges`; 404 `Challenge not found` (not visible to you, or not a group) |
| `GET /api/dashboard` | signed in | none | 200 `{ groups, activity, inProgress, stats }` (below the table) | 401 |
| `POST /api/invites/preview` | signed in | `{ token }` | 200 `{ challenge: { id, name, quote, creatorName, itemCount, participantCount }, alreadyJoined }`; changes nothing | 401; 404 `This invite link is no longer valid` (unknown, malformed, revoked, or no longer a group: all the same) |
| `POST /api/invites/accept` | signed in | `{ token }` | 200 `{ challengeId }`; joins with the same insert and completion stamping as the Join route, works for private and empty challenges; a member who is already in changes nothing | 401; 404 `This invite link is no longer valid` |

`GET /api/dashboard` returns only challenges the signed-in user is a member of. Its parts (see [Home dashboard and ranking](#home-dashboard-and-ranking) for the rules):

- `groups`: group challenges you are in, newest joined first, at most 50: `{ id, name, isOwner, itemCount, unlockedCount, memberCount, rank, leaderName, leaderUnlockedCount, completedAt }`.
- `activity`: the 15 newest unlocks by any member of those groups, you included: `{ challengeId, challengeName, userId, displayName, avatarUrl, isYou, achievementName, unlockedAt }`.
- `inProgress`: non-group challenges you joined and have not completed, most recently joined first, at most 6: `{ id, name, itemCount, unlockedCount }`.
- `stats`: `{ groupCount, joinedCount, completedCount }`; joined and completed count all your challenges, not only groups.

### Ratings, comments and leaderboards

Concepts and the reasons behind these routes are in [Ratings, comments and leaderboards](#ratings-comments-and-leaderboards). All need a signed-in user and use the visibility rule from [Challenges](#challenges): a bad id answers 400 `Invalid challenge id`, and a challenge you cannot see answers 404 `Challenge not found`. A rating summary is `{ average, count, mine }`.

| Route | Who | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `PUT /api/challenges/:id/rating` | signed in, if visible, not the creator | `{ rating }`: a JSON number that is a whole number from 1 to 5 (the string `"4"` is refused) | 200 `{ rating: summary }`; inserts your rating or replaces it with one upsert | 400 `Invalid challenge id`; 404; 403 `You cannot rate your own challenge`; 400 `Request body must be a JSON object`; 400 `Rating must be a whole number from 1 to 5` (the checks run in this order) |
| `DELETE /api/challenges/:id/rating` | signed in, if visible | none | 200 `{ rating: summary }`; removes only your own rating, also fine when you have none | 400; 404 |
| `GET /api/challenges/:id/comments` | signed in, if visible | none | 200 `{ comments: [{ id, userId, displayName, avatarUrl, body, createdAt, isYou, canDelete }] }`, newest first, at most 100; `canDelete` is true for the comment's author and for the challenge's creator | 400; 404 |
| `POST /api/challenges/:id/comments` | signed in, if visible (the creator too) | `{ body }`: a string, trimmed, then 1 to 1000 characters, no NUL | 201 `{ comment }` (same shape as above, with `isYou` and `canDelete` true) | 400 `Invalid challenge id`; 404; 400 `Request body must be a JSON object`; 400 `Comment must be 1 to 1000 characters` |
| `DELETE /api/challenges/:id/comments/:commentId` | the comment's author or the challenge's creator | none | 200 `{ ok: true }` | 400 `Invalid challenge id` / `Invalid comment id`; 404 `Challenge not found`; 404 `Comment not found` (no such comment on that challenge); 403 `You can only delete your own comments` |
| `GET /api/leaderboards` | signed in | none | 200 `{ rarity, fastest }` (below the table) | 401 |

`GET /api/leaderboards` returns (see [Ratings, comments and leaderboards](#ratings-comments-and-leaderboards) for the rules):

- `rarity.top`: at most 25 rows `{ rank, userId, displayName, avatarUrl, isYou, score, unlockedCount }`, ordered by rank, then display name, then user id. `score` is a whole number and `unlockedCount` is the number of unlocks that counted.
- `rarity.you`: `{ rank, score, unlockedCount }` for the viewer, even when they are not in the top 25, or `null` when the viewer has no unlock with a known rarity.
- `fastest`: at most 25 rows `{ userId, displayName, avatarUrl, isYou, challengeId, challengeName, seconds, completedAt }`, fewest `seconds` first, then earliest `completedAt`.

### Mods, keys and link tokens

A mod is a row in `mods` plus its own row in `games` (`kind = 'mod'`, `parent_game_id` = the Steam game it modifies); its name lives in `games.name`. Its achievements are ordinary `achievements` rows with `source = 'mod'` on that games row, so challenges and progress treat them like Steam ones. A mod belongs to a Steam game in its author's library, chosen at creation and never changed. Every signed-in user can read every mod (players need that to link one); only the author can change it.

Limits: 10 mods per author; 100 achievements per mod; 5 active keys per mod. Text limits (values are trimmed, except an achievement's `apiName`, which is never trimmed: a name with spaces is refused): mod name 1 to 100 characters, mod description up to 1000, achievement `apiName` 1 to 64 letters, numbers, `_`, `.` or `-` (unique within its mod, case matters, cannot change), achievement name 1 to 100, achievement description up to 500, key label up to 50. A hidden achievement's description is shown only to the author and to players who unlocked it; everyone else gets an empty string.

| Route | Who | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `POST /api/mods` | signed in | `{ name, parentAppId, description? }` | 201 `{ mod }` | 400 field messages, 400 `Pick a game from your library` (the game must be a Steam game in your library); 409 `You can have at most 10 mods` |
| `GET /api/mods` | signed in | none | 200 `{ mods }` (`id, name, description, authorName, isOwner, linked, parentGame, achievementCount, createdAt`), yours first, then by name, at most 100 | none |
| `GET /api/mods/:id` | signed in | none | 200 `{ mod }` with `parentGame`, `parentInLibrary`, `achievements` (with your own `unlocked` and `unlockedAt`), your active `linkToken` (`{ id, createdAt }` or null) and, for the author only, `keys` | 400 `Invalid mod id`; 404 `Mod not found` |
| `PATCH /api/mods/:id` | author | `name` and/or `description` | 200 `{ mod }` | 400 `A mod's game cannot be changed` if `parentAppId` is sent, or field messages; 403; 404 |
| `DELETE /api/mods/:id` | author | none | 200 `{ ok: true }`; achievements, keys, tokens and unlocks go with it | 403; 404; 409 while any challenge (possibly another player's) uses one of its achievements: `This mod's achievements are used in N challenge(s), which may belong to other players, so it cannot be deleted. Revoke its keys to retire it.` |
| `POST /api/mods/:id/achievements` | author | `{ apiName, name, description?, hidden? }` | 201 `{ achievement }` | 400 field messages; 403; 404; 409 `A mod can have at most 100 achievements` or `This mod already has an achievement with that API name` |
| `PATCH /api/mods/:id/achievements/:achievementId` | author | `name`, `description`, `hidden` | 200 `{ achievement }` | 400 `An achievement's API name cannot be changed` if `apiName` is sent, or field messages; 403; 404 `Achievement not found` (including an achievement of a different mod) |
| `DELETE /api/mods/:id/achievements/:achievementId` | author | none | 200 `{ ok: true }`; its unlocks go with it | 403; 404; 409 `This achievement is used in N challenge(s), which may belong to other players, so it cannot be deleted.` |
| `POST /api/mods/:id/keys` | author | `{ label? }` | 201 `{ key, plaintext }` with `Cache-Control: no-store`; the plaintext is shown only now. `key` is `{ id, prefix, label, createdAt, lastUsedAt, revokedAt }` | 400 `Label must be 50 characters or fewer`; 403; 404; 409 `A mod can have at most 5 active keys. Revoke one first.` |
| `DELETE /api/mods/:id/keys/:keyId` | author | none | 200 `{ key }` with `revokedAt` set (a second call keeps the first time) | 400 `Invalid key id`; 403; 404 `Key not found` |
| `POST /api/link-tokens` | signed in | `{ modId }` | 201 `{ linkToken, plaintext }` with `no-store`; works for any mod and revokes your previous token for that mod | 400 `Invalid mod id`; 404 `Mod not found` |
| `GET /api/link-tokens` | signed in | none | 200 `{ linkTokens }` (`id, modId, modName, createdAt`), your active tokens, newest first | none |
| `DELETE /api/link-tokens/:id` | signed in | none | 200 `{ ok: true }` (also when already revoked); only your own tokens match | 400 `Invalid link token id`; 404 `Link token not found` |

### Public mod API

These two routes use no session; they are described in full in the next section.

| Route | Who | Success | Errors |
| --- | --- | --- | --- |
| `POST /api/v1/unlock` | a mod (key + link token headers) | 200 `{ achievement: { apiName, name }, newlyUnlocked, unlockedAt }` | 400 `Send { "achievement": "<API name>" }`; 401 `Missing or invalid API key` / `Missing or invalid link token`; 404 `This mod has no achievement with that API name`; 405 `Method not allowed` (with `Allow: POST`) for other methods; 429 |
| `GET /api/v1/status` | a mod (key + link token headers) | 200 `{ mod: { id, name }, player: { displayName }, achievements: [{ apiName, name, unlocked, unlockedAt }] }` | 401; 405 (with `Allow: GET`) for other methods; 429 |

## Mod Achievement API (for mod authors)

Two endpoints let a mod report unlocks for a player. They do not use the website session. Each request carries two secrets in headers:

- `Authorization: Bearer modkey_...`: an API key created on the Mod dashboard. It says *which mod* is calling.
- `X-Link-Token: link_...`: a token the *player* generates on the mod's page and pastes into the mod's settings. It says *which player*. A token issued for a different mod is refused.

Both secrets are `modkey_` or `link_` followed by 32 random URL-safe characters (24 bytes from `crypto.randomBytes`, 192 bits). The server stores only the SHA-256 hash (plus a short prefix for keys so an author can tell them apart). A fast hash is enough here because the secrets are long and random, so there is nothing to guess; slow hashes exist for human-chosen passwords. The plaintext is returned once, by the request that creates it, and never again; no response contains a hash. Revoking sets `revoked_at` and the row stays. A player has one active link token per mod: creating a new one revokes the old one in the same transaction.

```
curl -X POST https://group-achievements.vercel.app/api/v1/unlock \
  -H "Authorization: Bearer modkey_YOUR_KEY" \
  -H "X-Link-Token: link_YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"achievement":"FIRST_JUMP"}'

curl https://group-achievements.vercel.app/api/v1/status \
  -H "Authorization: Bearer modkey_YOUR_KEY" \
  -H "X-Link-Token: link_YOUR_TOKEN"
```

These use bash syntax with `\` line continuations. In PowerShell write each command on one line and call `curl.exe` (in Windows PowerShell 5.1 plain `curl` is an alias for another command). The quotes inside the body differ by version: in PowerShell 7.3 and newer write `-d '{"achievement":"FIRST_JUMP"}'`; in Windows PowerShell 5.1 escape them, `-d '{\"achievement\":\"FIRST_JUMP\"}'`. Or use Git Bash.

- **Content type.** The body must be sent with `Content-Type: application/json`. Without it the server ignores the body and the answer is 400 `Send { "achievement": "<API name>" }`.
- **Achievement format.** `achievement` must be a string of 1 to 64 letters, numbers, `_`, `.` or `-` (the same rule as when an author creates the API name; case matters). Anything else is 400, because such a name can never exist. A body that is not valid JSON at all, including a bare `null`, gets the app-wide 400 `Request body is not valid JSON`.
- **Keys and tokens.** A missing, malformed, unknown or revoked key is one 401 (`Missing or invalid API key`); a missing, malformed, unknown, revoked or other-mod token is another (`Missing or invalid link token`). A key can only unlock achievements of its own mod: a Steam achievement's name or another mod's name answers 404. Descriptions are never returned.
- **Order of checks.** Key, then rate limit, then token, so guessing tokens is rate limited too.
- **Rate limit.** 60 requests per minute per API key (a fixed window; the minute starts at the first request). Every request that presents a valid, unrevoked key counts, even if it then fails on a bad token or body. Over the limit the answer is 429 `Too many requests. Try again in N seconds.` with a `Retry-After: N` header. The count is kept in `api_rate_limits`, so it holds across serverless instances. A key's `last_used_at` is set as soon as a valid key arrives, so it means "last presented".
- **Idempotent.** Unlocking again changes nothing: the answer is 200 with `newlyUnlocked: false` and the original `unlockedAt`. Two simultaneous unlocks leave one row. A new unlock also completes any challenge the player has now finished. The player does not need to own the parent game. Unlocks for one player run one at a time (the transaction first locks that player's `users` row), so two simultaneous unlocks cannot both miss a completion.
- **Method and caching.** Other methods on the two paths answer 405 `Method not allowed` with an `Allow` header. Every response under `/api/v1`, errors included, carries `Cache-Control: no-store`. These routes are mounted before the session loader, so a mod request never does a session lookup.
- **No CORS.** The API sends no CORS headers, so a web page on another origin cannot call it from a browser (CORS is the browser rule that blocks such calls unless the server opts in). Native mods and the same-origin Test Console are unaffected.

## Sample data and the seed

`npm run seed` fills the demo account with a fictional sample world so every feature can be tried without a Steam library. Everything is made up:

- four games ("Emberfall", "Tidewrack Station", "Lanternwood", "Cinder Circuit"; Steam app ids 2000000001 to 2000000004, far above any real app id);
- three sample users with SteamIDs made of zeros and a final digit (Sample Author, Sample Player, Sample Rival);
- two mods: Deep Embers (owned by the demo user, with an active and a revoked API key) and Night Shift (owned by Sample Author). No link tokens are seeded and the key plaintexts are thrown away, so nothing secret exists; the Test console makes fresh ones;
- seven challenges (six public, one private), with joins by the demo user and the sample users. "Tide Tamer" (by Sample Author) is a group challenge: its creator, Demo Player, Sample Player and Sample Rival are its four members; Sample Player has 4 of its 5 achievements, Demo Player has 2, Sample Author has 1, and Sample Rival has none. No invite link is seeded; create one from its Members tab;
- 14 ratings on the six public challenges (never by a challenge's own creator; "Ember Ascent" has three different values, 5, 4 and 3, so its average is not a round number) and six short made-up comments on four of them, each with its own time, so the newest-first order is always the same. Demo Player has rated and commented on some, so the Rating and Comments sections can be tried straight away. The leaderboards need no seed rows: they are computed from the unlocks and joins above.

It also covers edge cases on purpose: hidden achievements (a Steam one with no description, a mod one whose description the demo user cannot read until unlocking it) and an achievement rarer than 0.1%. The demo user has finished Emberfall, is half way through Tidewrack Station and has not started Lanternwood. "Deep Embers Run" is one unlock away from done: unlock the demo mod's `lava_walker` through `POST /api/v1/unlock` and it completes. Dates are computed from the current time, so the data always looks recent. The data itself is in `server/src/seedData.js`; the SQL that loads it is in `server/src/seed.js`. Completion times are never written by hand: the seed runs the same completion statement the app uses.

**What a seed or reset removes.** It deletes the challenges and mods created by the demo and sample users, the sample games and the three sample users, and the demo user's library, unlocks, joins, link tokens, ratings and comments, then recreates them (Demo Player is kept, so its ratings and comments are deleted explicitly, including ones on real users' challenges; the sample users' and sample challenges' ratings and comments go with them through the foreign keys' cascade). Real users keep their accounts, games and own challenges, but a re-seed removes some of their data: their joins and completions in the sample challenges (those challenges are deleted), their link tokens for the sample mods and their unlocks of those mods' achievements (the mods are deleted), and any of their own challenge items that point at a sample achievement (a challenge left with no items is no longer complete for anyone). Real users' own ratings and comments on real challenges stay.

**One transaction.** The seed is one transaction: if it fails, nothing changes and it can be run again. A Postgres advisory lock (an application-chosen number, here 2610, that a transaction can take so others asking for it wait) is held until commit or rollback, so two seeds or resets cannot interleave (`npm run seed` waits for the lock; the website's reset does not wait, see below). It does not lock the other tables, so it can lose a race with live traffic (for example a player joining a sample challenge at that moment); running it again fixes that.

**Target check.** `npm run seed` prints which database it is about to change (`Seeding database "name" on host...`; never the user or password). If the host is not `localhost`, `127.0.0.1` or `::1`, it refuses with exit code 1 unless `SEED_ALLOW_REMOTE=1` is set. It also refuses a URL with a `host` or `hostaddr` query parameter, because `pg` lets those override the host the check looked at. The check is in `server/src/seedTarget.js`.

**The reset button.** `POST /api/demo/reset` runs the same seed from the website, for the signed-in demo user only (403 for anyone else). Because the demo account is shared, any visitor signed in to it can trigger a reset, at most once every two minutes. The cooldown is measured from the demo user's `library_synced_at`, which the seed sets to the current time; the check and the seed run in one transaction under the seed's advisory lock. A reset takes the lock with the "try" form, so one that arrives while another is running is answered 429 at once (`Retry-After: 120`) instead of waiting and holding a database connection: two people pressing the button together give one reset and one 429, never two resets. After a successful reset the button area shows "Sample data reset.", and a Test console left open on a sample mod shows "This mod no longer exists." with a button to choose another the next time it creates a key or link token or the mod is picked again (Send unlock and Get status just log a 401, because the old key is gone). A reset removes exactly what a re-seed removes (see above), including real users' joins and completions in sample challenges and their link tokens for and unlocks of the sample mods. It signs out anyone signed in as a sample player (the three sample users are deleted and recreated, so their sessions go with them), and drops any joins those players made outside the seed; Demo Player and real users stay signed in. A reset running at the same moment as a demo-account unlock (for example from the Test console) can make one of the two fail with a server error; retrying works.

## Testing

```
npm test
```

runs the server tests, then the client tests (so the client tests do not run when a server test fails). It needs the `groupachievements_test` database from the quick start and `TEST_DATABASE_URL` in `.env`.

- **Server** (`server/test/`, Node's built-in test runner, one file at a time): each route test file that uses the database wipes the test database (`DROP SCHEMA public CASCADE`), rebuilds it by running the real migrations and calls the real Express app over HTTP. That is why `TEST_DATABASE_URL` must end in `_test`: the runner refuses anything else. Unit test files (input checks, cookies, secrets, the Steam API and OpenID helpers) call functions directly and do not touch the database. "Fake Steam" is a fake `fetch` function (`server/test/steamFixtures.js`) that the tests install with `app.set('steamFetch', ...)`; it is not a server, and no test calls the real Steam. Covered: sign-in and sessions (including the OpenID checks and sample-player sign-in), group challenges, invite links, the members list, member removal and group activity, the Home dashboard, ratings, comments and the leaderboards, the demo reset, sync and its cooldowns, games, challenges (create, edit, items, browse filters, join, completion), mods, keys and link tokens, the public mod API (including the rate limit and 405s), the seed and its target check, the migration runner, and the schema constraints.
- **Client** (`client/test/`, the same runner): only the pure logic, such as sorting, filtering, formatting, query-string building, grouping, the rank rule, the rating and duration text, the challenge request body, the page load-state rules and the pending-invite storage helper. No database is needed.
- **Not covered:** there are no browser, component or end-to-end tests. The UI's behaviour was checked by reading the code and by calling the API, not by automated tests.
- **Steam sync against real Steam** is tested only against the fake `fetch`. The `STEAM_API_KEY` was added to the live site on 2026-12-11, so sync is configured there, but no automated test calls real Steam.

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

- `client` is the Vite build of the React app. `server` is the Express app; `server/index.js` default-exports it and Vercel runs it as a serverless function. Locally, `server/dev.js` imports the same app and calls `listen`.
- `/api/*` goes to `server`; everything else goes to `client`. The Express app receives the original path (`/api/health`, not `/health`), which is why its routes are mounted under `/api`.
- The `client` service rewrites every path to `/index.html`. Without that, opening a deep link such as `/library` would 404 because no such file exists; with it the app loads and React Router takes over.
- The server keeps one `pg` connection pool at module level (a small `max` of 5 per instance), so a warm serverless instance reuses connections.

### Database

Postgres on Neon, created through the Vercel Marketplace Neon integration and connected to the project. The integration sets `DATABASE_URL` (the **pooled** string, host contains `-pooler`) and `DATABASE_URL_UNPOOLED` (the direct connection). The app uses the pooled one, because many short-lived serverless instances would otherwise exhaust Postgres's connection limit. The direct one is used only from your machine for migrations and seeding.

### Production environment variables

| Name | Comes from | Used for |
| --- | --- | --- |
| `DATABASE_URL` | Neon integration (pooled) | The app's database connection |
| `DATABASE_URL_UNPOOLED` | Neon integration (direct) | Running migrations and the seed from your machine |
| `SESSION_SECRET` | Set by hand (random 32 bytes, hex) | Session security |
| `APP_URL` | Set by hand (the live URL) | Steam `return_to`, the post-login redirect, the `Secure` cookie flag |
| `STEAM_API_KEY` | Set by hand (https://steamcommunity.com/dev/apikey) | Steam sync. Added to production on 2026-12-11 (before that, sync there answered 503) |

### Running migrations against production

Migrations do not run on deploy; run them from your machine against the direct connection. Production has migrations 001 to 004 applied and was seeded with the sample data when this was last checked. Migration 005 (ratings and comments) must be applied the same way before the code that uses it is deployed, and the seed or **Reset sample data** afterwards loads the seeded ratings and comments. PowerShell:

```powershell
vercel env pull .vercel/.env.production.local --environment=production
# Copy the value of DATABASE_URL_UNPOOLED from that file (do not paste it anywhere else), then set it for this one command only:
$env:DATABASE_URL = "<value of DATABASE_URL_UNPOOLED>"; npm run migrate; Remove-Item Env:DATABASE_URL
```

In bash: `DATABASE_URL="<value of DATABASE_URL_UNPOOLED>" npm run migrate`. Do not leave `DATABASE_URL` set in your shell, or later local runs would hit production. `.vercel/` is git-ignored.

### Seeding production

To load or restore the sample data on the live site from your machine, use the direct connection, set for this one command only, plus the flag that confirms a remote target. The order is: migrate, deploy, seed (the seed needs the current schema, and the app code that reads the sample data should be live). PowerShell:

```powershell
$env:DATABASE_URL = "<value of DATABASE_URL_UNPOOLED>"; $env:SEED_ALLOW_REMOTE = "1"; npm run seed; Remove-Item Env:DATABASE_URL; Remove-Item Env:SEED_ALLOW_REMOTE
```

Bash: `DATABASE_URL="<...>" SEED_ALLOW_REMOTE=1 npm run seed`. The command prints the database name and host before it changes anything; check them. See [Sample data](#sample-data-and-the-seed) for what a seed removes from real users' data. (The **Reset sample data** button on the live site does the same work without any command.)

### Deploying

From the repository root, run `vercel deploy --prod` (a recent Vercel CLI is needed for Services; with no global install use `npx vercel@latest deploy --prod`). Deploys are started by hand: pushing to GitHub does not deploy unless the repository is connected to the Vercel project.

### Caveats

- Steam sign-in works only on the production URL: `APP_URL` points there, so a preview deployment would redirect to production.
- `server/src/env.js` throws `APP_URL is not set` when `VERCEL` is set and `APP_URL` is missing. `vercel dev` and files written by `vercel env pull` set `VERCEL=1`, so local runs that load such a file need `APP_URL` too. Normal local development with the root `.env` is unaffected.

## Design decisions and known limitations

**Design decisions**

- **Raw SQL, constraints in the database.** No ORM; every statement is a fixed parameterized string, so values are never pasted into SQL. The rules that matter (one unlock per user and achievement, a mod achievement cannot sit on a Steam game, no repeated challenge items) are constraints Postgres enforces, with server checks in front for friendly messages.
- **One `achievements` table** for Steam and mod achievements, so one challenge can mix them and one completion query serves both.
- **Sessions and secrets in Postgres.** Serverless instances share nothing in memory, so sessions and the rate-limit counter live in tables. Secrets (session ids, API keys, link tokens) are random, only hashed forms are stored, and plaintext is shown once.
- **Steam OpenID by hand**, verified with `check_authentication`, a strict `claimed_id` pattern, and a per-login `state` cookie. The SteamID is never taken from the client.
- **Progress computed, completion stored.** Counting on read can never drift from the data; only the completion moment is stored, because "when" cannot be recomputed.
- **One game per sync request,** because of serverless time limits; the browser drives the loop.
- **Demo account and seed** so the whole app can be graded without Steam or a public profile.
- **Group challenges by invite link** (beyond the proposal, added by the owner's decision): membership reuses `challenge_participants`, the link token is stored only as a hash and travels in the URL fragment and a POST body, and Postgres enforces one active link per challenge (see [Group challenges](#group-challenges)). Standing and activity inside a group are derived from existing tables, with no new table (see [Home dashboard and ranking](#home-dashboard-and-ranking)).
- **Ratings, comments and leaderboards** (stretch features, built after the core): ratings use one upsert on a primary key that allows one rating per user and challenge; the average and count are computed on read, not stored; the leaderboards have no table: a CTE with `RANK() OVER` shared by two statements, plus one statement over `challenge_participants`, with the 60-second floor and the public-only rule on the fastest board explained under [Ratings, comments and leaderboards](#ratings-comments-and-leaderboards). Delete rules for comments are checked in the route and again in SQL.

**Known limitations** (all deliberate or accepted, and true of the current code)

- **Mod unlocks are trust-based.** A key shipped inside a mod can be extracted by players, so a determined player could unlock a mod's achievements without playing. Per-mod keys, per-player tokens, the rate limit and revocable keys reduce abuse but cannot prevent it.
- **The rate limit is shared.** The 60 per minute budget is per key, and a key ships inside the mod, so all of a mod's players share it and anyone who extracts the key can use it up. Requests with an unknown or revoked key are not rate limited (each costs one hash and one indexed lookup).
- **The demo account is shared.** Every visitor signed in as the demo user acts on the same data: any of them can change it, replace a key or link token, or reset the whole sample world (at most once every two minutes). A Test console someone else had open stops working after a reset: its calls log 401, and creating a key or token shows "This mod no longer exists." Earlier visitors may already have unlocked the sample achievements.
- **Completion follows the challenge's current item list.** Changing the list can make someone's completed challenge incomplete again (and finishes it for others); a participant who still has every item keeps the original time.
- **Deleting is refused while in use.** A mod, or a mod achievement, that any challenge uses (possibly another player's) cannot be deleted (409); an author retires a mod by revoking its keys.
- **A completion can be stamped late.** Completion is stamped by four callers (a game sync, joining, saving an item list, a mod unlock) that run in separate transactions under Postgres's default READ COMMITTED isolation (each statement sees only data already committed). If a Steam sync and a mod unlock for the same player overlap within a few milliseconds, neither may see the other's new unlock, so a challenge that needed both is stamped later, at the player's next sync, unlock or join.
- **A completion can be kept wrongly.** If the creator saves a new item list at the same moment a participant's sync or join completes the old list, that participant can be left marked complete for a list they have not finished (it is corrected the next time the list is saved).
- **The sync cooldowns are a courtesy,** checked before the request, not a lock: two simultaneous requests can both pass.
- **A reset and an unlock can collide.** A reset running at the same moment as a demo-account unlock can make one of them fail with a server error; retrying works. The seed also does not lock the other tables, so it can lose a race with other live traffic.
- **The 10-mods-per-author limit has no lock,** so simultaneous requests can exceed it. The 5-key and 100-achievement limits are exact (the mod row is locked first).
- **No pagination.** Lists are capped instead: browse and "challenges I joined" at 100 (the page says so when full), the mod list at 100, comments at the 100 newest, each leaderboard at 25, tag filter choices at 50. Your library, your own challenges and your link tokens are not capped.
- **Expired sessions** are removed only when that same user next signs in (they stop working at once; the rows just stay until then).
- **A game that has only mod achievements** does not appear in the challenge editor's game picker, which lists games with synced Steam achievements.
- **Steam sync is tested only against a fake.** The sync code has only run against the fake `fetch` in the tests. The `STEAM_API_KEY` was added to the live site on 2026-12-11 and real Steam sign-in was confirmed to work there on 2026-12-14, but this README does not claim an end-to-end sync check on the live site.
- **No browser tests;** the UI has automated tests for its pure logic only.
- **AI suggestions were not built.** Of the proposal's stretch features, ratings, comments and leaderboards are built (see [Ratings, comments and leaderboards](#ratings-comments-and-leaderboards)); AI suggestions are not part of this project. Group challenges were also added beyond the proposal.
- **Only other people can rate a challenge.** The creator cannot rate their own (403); everyone else who can see it can, joined or not.
- **Comments are minimal.** They cannot be edited, there is no posting cooldown and no report button. The creator can delete any comment on their challenge, and only the 100 newest are shown (older ones stay in the database).
- **The demo account's rating and comments are shared.** Every visitor signed in as Demo Player rates and comments as the same person, and a reset deletes Demo Player's ratings and comments, including ones on real users' challenges.
- **Leaderboards show names to every signed-in user.** Every ranked player's display name appears to anyone signed in, including the public demo and sample accounts. Only public challenges appear on the fastest board.
- **Mod achievements do not count toward the rarity score.** They have no global rate, and neither do Steam achievements Steam gave no figure for. Scores also move when a sync refreshes a game's rarity percentages.
- **The fastest board measures from joining,** not from starting to play, and ignores completions within 60 seconds of joining (a challenge joined when already finished is stamped complete at once). One player can fill several of the 25 rows with different challenges.
- **Ratings and comments update on reload.** The rating pill shows the summary from the page load, replaced by the answer to your own rate or clear, so a rating by someone else shows up only after a reload. The same goes for comments by others, which appear when the list reloads (after you post or delete, or when you reload the page).
- **The leaderboards are computed on every request** over all unlocks, with no caching. That is fine at this size; a much larger database would need a stored or cached ranking.
- **Invite links are shown once.** Only a hash is stored, so a lost link cannot be shown again; the creator makes a new one, which revokes the old one.
- **Invite links never expire** and have no use limit; they work until revoked or until group is turned off.
- **Removing a member is not a ban.** The creator can remove a member, but nothing records it, so that person can rejoin with the invite link or a public group's Join button. The creator stops a private group's rejoining by creating a new link.
- **The Home dashboard is limited by design.** It lists at most 50 groups, 15 activity rows and 6 in-progress challenges, and it never shows a challenge you have not joined. An unlock with an unknown time is not in any activity list.
- **A reset signs out sample players.** It deletes and recreates the three sample users, so anyone signed in as one is signed out, and joins they made outside the seed are dropped. Demo Player stays signed in.
- **Sample-player sign-in is public.** It is available in production like the demo account, so any visitor can edit a sample player's seeded challenges and mod until the sample data is reset.
- **The challenge editor does not guard in-app navigation.** The browser asks before a reload or tab close with unsaved changes, but leaving through a link inside the app discards them without asking.
- **A library sync never removes games** the user no longer owns; they stay in the Library.
- **A new Steam user is named "Steam user NNNN"** (the last four digits of the SteamID) until the first **Sync library** fetches the real name.
- **The challenge filter's game list is not capped** (the tag list is limited to 50).
- **The Test console's "Create a key for me" revokes earlier keys labelled "Test console"** on that mod. On the shared demo account that can cut off another visitor's key.
- **Steam's own limit** is 100,000 Web API calls a day per key, which is why sync is one game per request and has cooldowns.
