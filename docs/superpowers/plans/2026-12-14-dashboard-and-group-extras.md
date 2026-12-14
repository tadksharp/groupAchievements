# Dashboard and Group Extras Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in Home page about the user's groups, member removal, rank and recent unlocks on the Members tab, and four polish fixes.

**Architecture:** Three new JSON routes built on existing tables (no migration); a new `/home` page that becomes the post-sign-in page; additions to the Members tab; small client fixes.

**Tech Stack:** Express + raw SQL through `pg`, React + React Router, plain CSS (Harbor classes), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-14-dashboard-and-group-extras-design.md` — read it; it is the authority (routes, shapes, messages and copy are fixed there).

## Global Constraints

- No migration, no schema change, no new dependency. Never edit `PROPOSAL.md` or any file in `server/migrations/`.
- Raw parameterized SQL, with a short comment on every non-obvious statement (the SQL is graded). Keep each statement readable by a student: prefer one clear statement with commented subqueries over clever tricks.
- Access rule for activity and member removal: reuse `findChallengeFor` first, then the group check, then the creator/member check, exactly as `server/src/routes/members.js` does.
- The dashboard returns only challenges the viewer is a member of.
- All copy, route paths, response field names, status codes and error messages come verbatim from the spec.
- Client: plain CSS in `client/src/styles.css` with existing tokens and classes; the only new colour is the `--field-border` token defined on `:root`. No browser dialogs (`confirm`, `alert`). Real elements (`<button>`, `<a>`), `role="status"` for loading, `role="alert"` for errors.
- Save files as UTF-8 with the Edit/Write tools only.
- Verify with `npm test` (server tests need local Postgres on port 5433) and `npm run build`.

## Review Focus

1. A non-member of a public group, and a stranger to a private group, get 403/404 on activity and can never remove a member; a member (not creator) cannot remove anyone.
2. The dashboard never lists or mentions a challenge the viewer is not a member of, including in `activity`.
3. Rank with ties (two members equal on unlocked count share the rank; the next is rank 3) is the same on the dashboard and the Members tab.
4. Removing a member who has completed the challenge, then that member rejoining, leaves consistent `completed_at`.
5. A user with no groups, no joins and no unlocks gets a valid, empty dashboard (no nulls where arrays are expected, no division by zero).

---

### Task 1: Activity route and member removal (server)

**Files:**
- Modify: `server/src/routes/members.js`, `server/src/challengeQueries.js`
- Create: `server/test/groupActivity.test.js`; extend `server/test/members.test.js` for removal

**Interfaces:**
- Produces: `GET /api/challenges/:id/activity` and `DELETE /api/challenges/:id/members/:userId` exactly as in the spec's Server table; `ACTIVITY_SQL` exported from `challengeQueries.js`.

- [ ] **Step 1: Write failing tests.** Activity: only unlocks by current members of achievements that are items of this challenge appear; newest first; limit 20; fields exactly as the spec; a non-item unlock and a non-member's unlock are absent; non-member of a public group → 403 `Join this challenge to see its members`; stranger to a private group → 404; non-group → 404; signed out → 401; invalid id → 400. Removal: creator removes a member → `{ ok: true }` and the row is gone; removing a non-member → `{ ok: true }`; creator removing themselves → 400 with the spec's message; a member (not creator) → 403; stranger to a private group → 404; non-group → 404; invalid `userId` → 400 `Invalid user id`; a removed member of a private group then gets 404 on the challenge; removed-then-rejoined member who has every item has `completed_at` set again.
- [ ] **Step 2: Run** `npm test -w server` — new tests fail.
- [ ] **Step 3: Implement** both routes in `members.js`; the delete is one statement scoped by `challenge_id` and `user_id`.
- [ ] **Step 4: Run** — all pass.
- [ ] **Step 5: Commit** `feat: group activity and member removal`.

### Task 2: Dashboard route and post-sign-in redirect (server)

**Files:**
- Create: `server/src/routes/dashboard.js`, `server/src/dashboardQueries.js`, `server/test/dashboard.test.js`
- Modify: `server/src/app.js` (mount), `server/src/routes/auth.js` (Steam return redirects to `/home`), the existing Steam auth test that pins `/library`

**Interfaces:**
- Produces: `GET /api/dashboard` → `{ groups, activity, inProgress, stats }` with the exact fields in the spec.

- [ ] **Step 1: Write failing tests:** a user with nothing → `{ groups: [], activity: [], inProgress: [], stats: { groupCount: 0, joinedCount: 0, completedCount: 0 } }`; a three-member group with unlocked counts 2, 2, 0 → the two leaders have `rank: 1`, the third `rank: 3`; `leaderName` is the earliest-joined of the tied leaders; `memberCount`, `itemCount`, `unlockedCount`, `isOwner`, `completedAt` correct; a group the viewer is not in never appears in `groups` or `activity`, even when public; `activity` holds only member unlocks of that group's items, newest first, max 15, `isYou` correct, and an unlock that counts for two of the viewer's groups appears twice; `inProgress` lists only non-group, joined, not-completed challenges, max 6; `stats` counts; signed out → 401. Update the Steam return test to expect `/home`.
- [ ] **Step 2: Run** — fail.
- [ ] **Step 3: Implement.** Four statements (groups, activity, in progress, stats) in `dashboardQueries.js`, run with `Promise.all`; rank and leader computed in SQL with commented subqueries.
- [ ] **Step 4: Run** `npm test -w server` — pass.
- [ ] **Step 5: Commit** `feat: dashboard route; sign-in lands on /home`.

### Task 3: Home page (client)

**Files:**
- Create: `client/src/pages/Home.jsx`, `client/src/components/ActivityList.jsx`, `client/src/lib/rank.js`, `client/test/rank.test.js`
- Modify: `client/src/App.jsx`, `client/src/components/Layout.jsx`, `client/src/pages/Landing.jsx`, `client/src/styles.css`

**Interfaces:**
- Produces: `ActivityList({ items, showChallenge, emptyText })` where each item is `{ userId, displayName, avatarUrl, isYou?, achievementName, unlockedAt, challengeId?, challengeName? }`; `rankLabel(rank, memberCount)` → `` `Rank ${rank} of ${memberCount}` ``; `ranksFor(members)` → an array of ranks for members already sorted by `unlockedCount` descending (ties share a rank: `[5,5,2]` → `[1,1,3]`).

- [ ] **Step 1: Write failing tests** for `rankLabel` and `ranksFor` (empty list, all tied, no ties, `[5,5,2]`).
- [ ] **Step 2: Implement** `rank.js`; run `npm test -w client`.
- [ ] **Step 3: Build the page** per the spec's Client section (heading, stat pills, Your groups, Recent activity, In progress, empty states, loading/error/401). Group cards link to `/challenges/<id>?tab=members`.
- [ ] **Step 4: Routing.** Route `/home` inside `RequireAuth`; `Home` is the first header tab; the brand link goes to `/home` when signed in and `/` otherwise; Landing's signed-in redirect and its demo/sample buttons go to `/home`.
- [ ] **Step 5: Run** `npm test -w client` and `npm run build`.
- [ ] **Step 6: Commit** `feat: Home page`.

### Task 4: Members tab — rank, remove, recent unlocks (client)

**Files:**
- Modify: `client/src/components/MembersTab.jsx`, `client/src/components/MemberCard.jsx`, `client/src/pages/ChallengeDetail.jsx` (only what the new props need), `client/src/styles.css`

**Interfaces:**
- Consumes: `ranksFor`, `ActivityList` from Task 3; the two routes from Task 1.

- [ ] **Step 1: Rank.** Each `MemberCard` shows its rank number from `ranksFor(members)`.
- [ ] **Step 2: Remove.** For the creator, on every card but their own: `Remove` → `Confirm remove` / `Cancel`; on success reload the member list and the challenge (so `Members (N)` updates); errors shown with `.error`; 401 → `refresh()`. The creator's note from the spec sits under the grid.
- [ ] **Step 3: Recent unlocks.** A section under the grid using `ActivityList` with `showChallenge={false}` and the spec's empty text; it reloads when the member list reloads.
- [ ] **Step 4: Run** `npm test -w client` and `npm run build`.
- [ ] **Step 5: Commit** `feat: rank, member removal and recent unlocks on the Members tab`.

### Task 5: Polish (client)

**Files:**
- Modify: `client/src/styles.css`, `client/src/pages/ChallengeDetail.jsx`, `client/src/components/InvitePanel.jsx`, `client/src/lib/useChallengeEditor.js`
- Create: `client/test/challengeBody.test.js` (if `detailsToBody` needs moving to be testable, move it to `client/src/lib/challengeBody.js`)

- [ ] **Step 1: Test first:** `detailsToBody(details, loaded)` — with `loaded` undefined (create) both flags are present; with `loaded` given, `isPublic` / `isGroup` are present only when different from `loaded`; other fields always present.
- [ ] **Step 2: Implement** that, and pass the loaded details from the editor hook when saving an existing challenge.
- [ ] **Step 3: `--field-border`** token on `:root`, used by text inputs, textareas and selects; state the computed contrast ratios against `--surface` and `--raised` (both must be ≥ 3:1) in a comment and in the report.
- [ ] **Step 4: Tabs.** Left/Right arrows move focus to and select the other tab; roving `tabIndex`.
- [ ] **Step 5: Invite panel.** After a successful revoke show the no-link state immediately; clear that local flag when the `invite` prop changes.
- [ ] **Step 6: Run** `npm test -w client` and `npm run build`.
- [ ] **Step 7: Commit** `fix: input borders, tab arrow keys, revoke state, editor flags`.

### Task 6: README and final checks

**Files:**
- Modify: `README.md`

- [ ] **Step 1:** Document the Home page, the three routes (in the API tables), member removal and that it is not a ban, the rank rule, how activity is derived from `user_achievements` with no new table, the post-sign-in redirect, and the four polish items; update the views list/count and any sentence that says sign-in lands on the Library; add verification steps.
- [ ] **Step 2: Run** `npm test` and `npm run build`; confirm `git diff --stat main -- PROPOSAL.md server/migrations` is empty.
- [ ] **Step 3: Commit** `docs: Home page and group extras in the README`.
