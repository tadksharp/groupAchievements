# API reference

This is the full route reference for the project described in the [README](../README.md).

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

`user` is `{ id, steamId, displayName, avatarUrl, isDemo, isSample }` (`steamId` is null for the demo user; `isSample` is true for the three sample players, whose SteamIDs are fake; only `isDemo` allows the reset). The reset runs the same code as `npm run seed` in one transaction under the seed's lock; see [Sample data](../README.md#sample-data-and-the-seed).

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

Concepts and the reasons behind these routes are in [Group challenges](../README.md#group-challenges). The two invite routes take the token in the JSON body, never in the path or query string. The create, preview and accept routes answer with `Cache-Control: no-store`.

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

`GET /api/dashboard` returns only challenges the signed-in user is a member of. Its parts (see [Home dashboard and ranking](../README.md#home-dashboard-and-ranking) for the rules):

- `groups`: group challenges you are in, newest joined first, at most 50: `{ id, name, isOwner, itemCount, unlockedCount, memberCount, rank, leaderName, leaderUnlockedCount, completedAt }`.
- `activity`: the 15 newest unlocks by any member of those groups, you included: `{ challengeId, challengeName, userId, displayName, avatarUrl, isYou, achievementName, unlockedAt }`.
- `inProgress`: non-group challenges you joined and have not completed, most recently joined first, at most 6: `{ id, name, itemCount, unlockedCount }`.
- `stats`: `{ groupCount, joinedCount, completedCount }`; joined and completed count all your challenges, not only groups.

### Ratings, comments and leaderboards

Concepts and the reasons behind these routes are in [Ratings, comments and leaderboards](../README.md#ratings-comments-and-leaderboards). All need a signed-in user and use the visibility rule from [Challenges](#challenges): a bad id answers 400 `Invalid challenge id`, and a challenge you cannot see answers 404 `Challenge not found`. A rating summary is `{ average, count, mine }`.

| Route | Who | Body | Success | Errors |
| --- | --- | --- | --- | --- |
| `PUT /api/challenges/:id/rating` | signed in, if visible, not the creator | `{ rating }`: a JSON number that is a whole number from 1 to 5 (the string `"4"` is refused) | 200 `{ rating: summary }`; inserts your rating or replaces it with one upsert | 400 `Invalid challenge id`; 404; 403 `You cannot rate your own challenge`; 400 `Request body must be a JSON object`; 400 `Rating must be a whole number from 1 to 5` (the checks run in this order) |
| `DELETE /api/challenges/:id/rating` | signed in, if visible | none | 200 `{ rating: summary }`; removes only your own rating, also fine when you have none | 400; 404 |
| `GET /api/challenges/:id/comments` | signed in, if visible | none | 200 `{ comments: [{ id, userId, displayName, avatarUrl, body, createdAt, isYou, canDelete }] }`, newest first, at most 100; `canDelete` is true for the comment's author and for the challenge's creator | 400; 404 |
| `POST /api/challenges/:id/comments` | signed in, if visible (the creator too) | `{ body }`: a string, trimmed, then 1 to 1000 characters, no NUL | 201 `{ comment }` (same shape as above, with `isYou` and `canDelete` true) | 400 `Invalid challenge id`; 404; 400 `Request body must be a JSON object`; 400 `Comment must be 1 to 1000 characters` |
| `DELETE /api/challenges/:id/comments/:commentId` | the comment's author or the challenge's creator | none | 200 `{ ok: true }` | 400 `Invalid challenge id` / `Invalid comment id`; 404 `Challenge not found`; 404 `Comment not found` (no such comment on that challenge); 403 `You can only delete your own comments` |
| `GET /api/leaderboards` | signed in | none | 200 `{ rarity, fastest }` (below the table) | 401 |

`GET /api/leaderboards` returns (see [Ratings, comments and leaderboards](../README.md#ratings-comments-and-leaderboards) for the rules):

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

## Checking the API from a terminal

These need the app running locally with seeded data (see the [quick start](../README.md#quick-start)). Bash syntax; `-c` and `-b` save and send the session cookie, and each persona gets its own cookie file. The API listens on port 3000.

Group challenges and the Home page:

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

Ratings, comments and leaderboards (`player.txt` and `author.txt` are cookie files made as above; replace 2 with the id of Tide Tamer):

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

In PowerShell use `curl.exe`, put each command on one line and escape the quotes in `-d` as described under the [Mod Achievement API](#mod-achievement-api-for-mod-authors). Challenge ids differ between databases; find Tide Tamer's from the address bar when you open it. `npm test` covers the same rules (see [Testing](../README.md#testing)).
