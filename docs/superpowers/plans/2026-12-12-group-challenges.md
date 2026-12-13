# Group Challenges Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A creator can make a challenge a group challenge, invite friends with a link, and members see each other's progress in a Members tab; the owner can sign in as several sample players to test it.

**Architecture:** One migration adds `challenges.is_group` and a `challenge_invites` table (hash-only tokens). Membership stays in `challenge_participants`. New JSON routes for invite links, invite preview/accept and the member list; the client adds tabs on Challenge Detail, an `/invite` page and a sample-player sign-in on the landing page.

**Tech Stack:** Express + raw SQL through `pg`, React + React Router, plain CSS (Harbor classes), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-12-group-challenges-design.md` — read it; it is the authority.

## Global Constraints

- Never edit `PROPOSAL.md` or migrations `001`–`003`. The schema change is exactly migration `004_group_challenges.sql` as written in the spec.
- No new dependency. No ORM: raw parameterized SQL, with a short comment on any non-obvious statement (the SQL is graded).
- Every route that changes a challenge or its invite checks that the signed-in user is the creator, and repeats `creator_id` in the write's `WHERE` where the existing code does.
- Invite tokens: `newSecret('inv')` from `server/src/secrets.js`; store only `hashSecret(token)`; the plaintext is returned once, by `POST /api/challenges/:id/invite`; never log it; never put it in a request path or query string.
- The invite link format is `${APP_URL}/invite#<token>`.
- An unknown, malformed or revoked token, or one whose challenge is not a group, answers **404** `{ "error": "This invite link is no longer valid" }` — the same for all cases.
- A non-group challenge behaves exactly as before; all existing tests keep passing unchanged except where a response gains `isGroup`.
- Members are visible only to the creator and current members.
- Client: plain CSS in `client/src/styles.css` using the existing tokens and classes (`.card`, `.card-grid`, `.pill`, `.pill-accent`, `.avatar`, `.progress`, `.button-row`, `.muted`, `.error`, `.notice`); no new colours outside the `:root` tokens. Save files as UTF-8 with the Edit/Write tools only.
- Fixed copy: checkbox label `Group challenge: invite friends with a link`; help line `Members can see each other's progress.`; consent line `Members can see your name and progress.`; tab labels `Achievements` and `Members (N)`; pills `Group`, `Creator`, `You`.
- Verify with `npm test` (server needs the local Postgres on port 5433) and `npm run build`.

## Review Focus

1. A private group challenge: a signed-in stranger without the link gets 404 on the challenge, on its members and on its invite routes — and joins fine with the link.
2. A revoked link, a replaced link, and a link for a challenge whose group was turned off all answer the same 404 on preview and accept.
3. A member who leaves disappears from the member list and loses access to it; a non-member of a public group gets 403 on members, not the list.
4. Two "create link" requests at once leave exactly one active link (no 500 from the unique index).
5. A visitor who opens the invite link signed out and signs in with Steam lands back on the invite, once; a later normal sign-in is not redirected.

---

### Task 1: Migration and the `isGroup` flag

**Files:**
- Create: `server/migrations/004_group_challenges.sql`, `server/test/groupChallenges.test.js`
- Modify: `server/src/challengeInput.js`, `server/src/challengeQueries.js`, `server/src/routes/challenges.js`, `server/src/routes/browse.js`, `server/test/schema.test.js`, `server/test/challengeInput.test.js`

**Interfaces:**
- Produces: column `challenges.is_group`; table `challenge_invites` (spec SQL, verbatim); `isGroup` (boolean) accepted by `POST /api/challenges` (default `false`) and `PATCH /api/challenges/:id`, and present in the detail, `mine` and browse/joined responses; `CHALLENGE_SQL` rows carry `is_group`.

- [ ] **Step 1: Write failing tests.** `schema.test.js`: `is_group` defaults to false; a second un-revoked `challenge_invites` row for one challenge violates `challenge_invites_one_active`; deleting the challenge deletes its invites. `challengeInput.test.js`: `isGroup` must be a boolean (`'isGroup must be true or false'`), defaults to `false` on create. `groupChallenges.test.js` (model on `challenges.test.js`):
  - create with `isGroup: true` → 201, `isGroup: true`, `joined: true`, `participantCount: 1`
  - create without it → `isGroup: false`, `joined: false`
  - PATCH `isGroup: true` on a non-group → creator joined; if every item is already unlocked by the creator, `completedAt` is set
  - PATCH `isGroup: true` when already a group and the creator has left → creator stays out (no off-to-on change)
  - PATCH `isGroup: false` → members remain, an active `challenge_invites` row (inserted directly) gets `revoked_at`
  - a non-creator PATCH `isGroup` on a public challenge → 403
  - `GET /api/challenges`, `?joined=1` and `/mine` include `isGroup`
- [ ] **Step 2: Run** `npm test -w server` — the new tests fail.
- [ ] **Step 3: Write migration 004** exactly as in the spec.
- [ ] **Step 4: Implement.** Add `isGroup: [checkIsGroup, false]` to `FIELDS`. Add `is_group` to `MINE_SQL`, `CHALLENGE_SQL`, `BROWSE_SQL`, `INSERT_SQL` (`$6`) and `UPDATE_SQL` (`is_group = COALESCE($7, is_group)`); `toChallenge` and the two list mappers return `isGroup`. In POST: when `isGroup`, insert the creator into `challenge_participants` and call `stampCompletions(client, { userId, challengeId })` in the same transaction. In PATCH: inside the transaction read the current `is_group` with `SELECT is_group FROM challenges WHERE id = $1 AND creator_id = $2 FOR UPDATE` before the update; on false→true join the creator and stamp; on true→false run `UPDATE challenge_invites SET revoked_at = now() WHERE challenge_id = $1 AND revoked_at IS NULL`.
- [ ] **Step 5: Run** `npm test -w server` — all pass.
- [ ] **Step 6: Commit** `feat: group flag on challenges and the invites table`.

### Task 2: Invite links

**Files:**
- Create: `server/src/routes/invites.js`, `server/src/inviteQueries.js`, `server/test/invites.test.js`
- Modify: `server/src/app.js` (mount the router under `/api`), `server/src/challengeQueries.js` (`toChallenge` adds `invite`)

**Interfaces:**
- Consumes: `findChallengeFor(id, viewerId, { forWrite })` from `routes/challenges.js`; `newSecret`, `hashSecret`; `stampCompletions`; `config.appUrl` from `env.js`.
- Produces:
  - `POST /api/challenges/:id/invite` → 201 `{ url, createdAt }`, `url = ${appUrl}/invite#${token}`
  - `DELETE /api/challenges/:id/invite` → `{ ok: true }`
  - `POST /api/invites/preview` body `{ token }` → `{ challenge: { id, name, quote, creatorName, itemCount, participantCount }, alreadyJoined }`
  - `POST /api/invites/accept` body `{ token }` → `{ challengeId }`
  - challenge detail JSON: `invite: { createdAt } | null` when the viewer is the creator and `isGroup`; the key is absent otherwise.

- [ ] **Step 1: Write failing tests** in `invites.test.js`:
  - creator of a group creates a link → 201; `url` matches `/\/invite#inv_[A-Za-z0-9_-]{32}$/`; the table holds the SHA-256 hash, not the token; `GET /api/challenges/:id` then has `invite.createdAt`
  - creating again → the first token now previews 404, the second works; exactly one row with `revoked_at IS NULL`
  - two create requests sent with `Promise.all` → both 201 (or one 201 and one clean 409), never 500; one active row
  - create on a non-group → 400 `Turn on Group challenge to create an invite link`; by a non-creator on a public group → 403; on a private challenge the caller cannot see → 404; signed out → 401
  - DELETE revokes (preview then 404); DELETE with no link, or on a non-group → `{ ok: true }`; non-creator → 403
  - preview: valid token → the shape above and nothing more; `alreadyJoined` true for a member; it works for a **private** group for a stranger; it never changes `challenge_participants`
  - accept: stranger joins a private group → `{ challengeId }`, then `GET /api/challenges/:id` is 200 with `joined: true`; accepting twice keeps the first `joined_at`; a user who already has every item gets `completed_at`
  - the 404 message for: unknown token, malformed token (`'x'`, `123`, missing), revoked token, group turned off after creation
  - preview and accept signed out → 401
  - the non-creator's detail JSON has no `invite` key
- [ ] **Step 2: Run** — fail.
- [ ] **Step 3: Implement.** Token check before any query: a string matching `/^inv_[A-Za-z0-9_-]{32}$/`, else the 404. Create runs in one transaction: lock the challenge row (`LOCK_SQL`), revoke the active row, insert the new hash. Preview and accept look the invite up by `token_hash` joined to `challenges` with `revoked_at IS NULL AND c.is_group`. Accept uses the same participant insert (`ON CONFLICT DO NOTHING`) and `stampCompletions` as the Join route, in a transaction. `toChallenge` runs one extra query for `invite` only when `row.creator_id === viewerId && row.is_group`.
- [ ] **Step 4: Run** `npm test -w server` — all pass.
- [ ] **Step 5: Commit** `feat: invite links for group challenges`.

### Task 3: Member list

**Files:**
- Create: `server/test/members.test.js`
- Modify: `server/src/routes/invites.js` or a new `server/src/routes/members.js` (builder's choice; mount in `app.js`), `server/src/inviteQueries.js` or `challengeQueries.js` for the SQL

**Interfaces:**
- Produces: `GET /api/challenges/:id/members` → `{ itemCount, members: [{ userId, displayName, avatarUrl, isCreator, isYou, joinedAt, completedAt, unlockedCount }] }`, ordered by `unlockedCount` DESC, then `joinedAt` ASC, then `userId`; `LIMIT 100`.

- [ ] **Step 1: Write failing tests:** three members with 0, 1 and 2 of 2 items unlocked come back in order 2, 1, 0 with correct counts, `isCreator`, `isYou`, `completedAt` only on the finished one; unlocks of achievements not in the challenge are not counted; creator who left can still read it and is not in the list; member of a private group can read it; non-member of a public group → 403 `Join this challenge to see its members`; stranger on a private group → 404; non-group challenge → 404 `Challenge not found`; a member who leaves → 403 (public) / 404 (private) and is gone from the list; signed out → 401; invalid id → 400 `Invalid challenge id`.
- [ ] **Step 2: Run** — fail.
- [ ] **Step 3: Implement** with `findChallengeFor` first, then the group and membership checks, then one SQL statement (participants joined to users, `unlockedCount` from a correlated count over `challenge_items` ⨝ `user_achievements`).
- [ ] **Step 4: Run** `npm test -w server` — pass.
- [ ] **Step 5: Commit** `feat: member list for group challenges`.

### Task 4: Sample-player sign-in and seed

**Files:**
- Modify: `server/src/routes/auth.js`, `server/src/sessions.js`, `server/src/routes/sync.js`, `server/src/seedData.js`, `server/src/seed.js`, `server/test/auth.test.js`, `server/test/sync.test.js`, `server/test/seed.test.js`, `server/test/demoReset.test.js`

**Interfaces:**
- Produces: `POST /api/auth/demo` with optional body `{ persona: 'author' | 'player' | 'rival' }`; session user JSON gains `isSample` (boolean: `steamId` is in `SAMPLE_STEAM_IDS`); `isDemo` unchanged. Seed: challenge `B` ("Tide Tamer") has `isGroup: true` and joins `author` (30 days ago), `demo`, `player`, `rival` (5 days ago).

- [ ] **Step 1: Write failing tests.** auth: no body → Demo Player as before, `isSample: false`; each persona after a seed → that user's `displayName`, `isDemo: false`, `isSample: true`, and `/api/me` agrees; unknown persona or non-string → 400 `Unknown sample player`; persona when not seeded → 404 `Sample players are not set up. Run the seed first.`; a real Steam user has `isSample: false`. sync: a sample user gets the same 400 as the demo account on `POST /api/sync` and `/api/sync/:appId`. demoReset: a sample user gets 403. seed: challenge B is a group with exactly those four participants and no `challenge_invites` row; seeding twice gives the same result.
- [ ] **Step 2: Run** — fail.
- [ ] **Step 3: Implement.** `toUser` adds `isSample`. The persona branch maps the key through `users` in `seedData.js` to its SteamID and selects the row; it never creates a user. `rejectDemo` rejects `isDemo || isSample`. The seed's challenge insert writes `is_group` (`c.isGroup ?? false`).
- [ ] **Step 4: Run** `npm test -w server` — pass.
- [ ] **Step 5: Commit** `feat: sign in as a sample player; seed a group challenge`.

### Task 5: Client — group toggle, pills, tabs, Members tab, invite panel

**Files:**
- Create: `client/src/components/MembersTab.jsx`, `client/src/components/MemberCard.jsx`, `client/src/components/InvitePanel.jsx`, `client/src/lib/user.js`, `client/test/user.test.js`
- Modify: `client/src/components/ChallengeDetailsForm.jsx`, `client/src/lib/useChallengeEditor.js`, `client/src/components/ChallengeCard.jsx`, `client/src/pages/ChallengeDetail.jsx`, `client/src/styles.css`, and every file that reads `user.isDemo` except `ResetSampleData.jsx`

**Interfaces:**
- Consumes: Task 1–4 API shapes; `initials(displayName)` and `completionPercent`, `formatDate` from `lib/format.js`; `ProgressBar`, `SecretBox`.
- Produces: `usesSampleData(user)` in `lib/user.js` → `Boolean(user && (user.isDemo || user.isSample))`.

- [ ] **Step 1: Test first:** `user.test.js` covers `usesSampleData` for demo, sample, real and `null`.
- [ ] **Step 2: Editor.** `EMPTY_DETAILS`, `detailsToBody` and `toDetails` carry `isGroup`; the form gets the checkbox (fixed label) under Public with the help line as `.muted`.
- [ ] **Step 3: Pills.** `ChallengeCard` adds `Group` to its facts when `c.isGroup`; Challenge Detail's hero shows a `Group` pill. When a non-member views a public group, the consent line appears next to Join.
- [ ] **Step 4: Tabs.** In `ChallengeDetail.jsx`, when `c.isGroup && (c.isOwner || c.joined)`, render a tab list under the hero: `role="tablist"`, two `<button role="tab" aria-selected>` in a `.nav-tabs`-style pill track, panels with `role="tabpanel"`. The selected tab comes from `useSearchParams` (`tab=members`; anything else is Achievements) and changing it uses `setSearchParams(..., { replace: true })`. Otherwise the page renders as today.
- [ ] **Step 5: MembersTab** loads `/challenges/:id/members` with `useApiLoad`, shows loading, error with Try again, then `InvitePanel` (creator only) and a `.card-grid` of `MemberCard`. `MemberCard`: avatar image or initials, name, `Creator`/`You` pills, `x of y unlocked`, `ProgressBar` (label `<name> progress`), `Completed on …` accent pill. After a leave or join the list is reloaded.
- [ ] **Step 6: InvitePanel** props `{ challengeId, invite, onChanged }`: no link → `Create invite link`; just created → `SecretBox` with label `Invite link` and the url; existing → `Link created on <date>`, `Create a new link` (secondary) and `Revoke link` (danger); errors shown with `.error`; 401 calls `refresh()`.
- [ ] **Step 7: Replace** `user.isDemo` with `usesSampleData(user)` everywhere except `ResetSampleData.jsx`.
- [ ] **Step 8: Run** `npm test -w client` and `npm run build` — pass.
- [ ] **Step 9: Commit** `feat: group toggle, Members tab and invite panel`.

### Task 6: Client — invite page, return after sign-in, sample players on the landing page

**Files:**
- Create: `client/src/pages/Invite.jsx`, `client/src/lib/pendingInvite.js`, `client/test/pendingInvite.test.js`
- Modify: `client/src/App.jsx` (route `/invite`, inside `Layout`, outside `RequireAuth`), `client/src/components/Layout.jsx`, `client/src/auth/AuthContext.jsx`, `client/src/pages/Landing.jsx`, `client/src/styles.css`

**Interfaces:**
- Produces, in `pendingInvite.js` (each takes the storage object as its last argument, default `window.sessionStorage`, so tests pass a fake):
  - `isInviteToken(text)` → `/^inv_[A-Za-z0-9_-]{32}$/.test(text)`
  - `savePendingInvite(token, storage)` — stores under key `pendingInvite` only when `isInviteToken`
  - `takePendingInvite(storage)` → the token or `null`, removing the key; `null` for anything that is not a valid token; never throws when storage is unavailable
- `loginDemo(persona)` in `AuthContext` sends `{ persona }` only when given.

- [ ] **Step 1: Write failing tests** for the three functions (valid, invalid, missing, throwing storage, take removes).
- [ ] **Step 2: Implement** `pendingInvite.js`; run `npm test -w client`.
- [ ] **Step 3: Invite page.** Reads the token from `useLocation().hash.slice(1)`. States: auth loading; invalid token shape → the "no longer valid" message with a link to `/challenges` (or `/` when signed out); signed out → title `You have been invited to a challenge`, text `Sign in to join.`, `<a className="button" href="/api/auth/steam">` whose `onClick` calls `savePendingInvite(token)`, and a secondary `Try the demo account` button that calls `loginDemo()` and stays on the page; signed in → `POST /invites/preview`, then a card with the challenge name, `by <creator>`, `<n> achievements`, `<n> joined`, the consent line and `Join challenge` (→ `POST /invites/accept`, then `navigate('/challenges/<id>?tab=members')`); `alreadyJoined` → `You are already a member.` and a link to the same place; 404 → the server's message.
- [ ] **Step 4: Layout.** An effect that runs when `user` becomes non-null: `const token = takePendingInvite(); if (token) navigate('/invite#' + token, { replace: true })`.
- [ ] **Step 5: Landing.** Under the demo note: `Or sign in as a sample player:` followed by three small secondary buttons `Sample Author`, `Sample Player`, `Sample Rival` calling `loginDemo('author' | 'player' | 'rival')` then `navigate('/library')`, sharing the existing busy and error state.
- [ ] **Step 6: Run** `npm test -w client` and `npm run build` — pass.
- [ ] **Step 7: Commit** `feat: invite page and sample-player sign-in`.

### Task 7: README and final checks

**Files:**
- Modify: `README.md`, `.env.example` only if something new is needed (nothing is expected)

- [ ] **Step 1: README.** Add a "Group challenges" section (toggle, invite link shown once, `/invite#token` and why the token is after `#`, joining, Members tab, who can see members), the sample-player sign-in and its reset caveat, the two schema additions (table count 13), the five new routes in the API list, and a verification walk-through using two sample players.
- [ ] **Step 2: Run** `npm test` and `npm run build`; confirm `git diff --stat main -- PROPOSAL.md server/migrations/001_initial_schema.sql server/migrations/002_source_integrity_and_sync_columns.sql server/migrations/003_api_rate_limits.sql` is empty.
- [ ] **Step 3: Commit** `docs: group challenges in the README`.
