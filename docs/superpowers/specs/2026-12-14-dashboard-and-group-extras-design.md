# Dashboard and group extras: design

Date: 2026-12-14. The owner asked for "all of them that you can" from the remaining-work list and opted out of
further questions (four days to the deadline), so every choice below is the builder-in-chief's call, listed at
the end for the owner to check.

## Intent

Signing in should land on a page about *you and your groups*, not on the game library. Groups should also show
who is ahead and what happened recently, and a creator should be able to remove a member. Four small polish
items from the last review are fixed at the same time.

## Goals

1. A signed-in **Home** page (`/home`): your groups with your standing, recent unlocks in your groups, your other
   challenges in progress, and shortcuts.
2. A creator can **remove a member** from a group challenge.
3. The Members tab shows **rank numbers** and a **Recent unlocks** list.
4. Polish: visible input borders, arrow keys on the challenge tabs, no stale "Link created on" row after revoke,
   the editor only sends the public/group flags it changed.

## Non-goals

No schema change (no migration). No new dependency. No notifications, comments, ratings, AI suggestions, global
leaderboard across challenges, or banning (a removed member can come back through the link or a public Join).

## Anti-goals

- Activity and standings must never be shown to someone who is neither the creator nor a member of that group.
- The dashboard must never reveal a private challenge the viewer could not otherwise open.
- Nothing here may change how non-group challenges behave.

## Approaches

- **Dashboard data:** one `GET /api/dashboard` that returns everything the page needs (picked: one request, one
  loading state, SQL the owner can read in one place) versus the page calling three existing list routes and
  computing standings in the browser (rejected: members' counts are not in those routes).
- **Activity:** read it from `user_achievements.unlocked_at` for achievements that are items of the challenge and
  users that are members (picked: no new table) versus an activity log table (rejected: schema change, and the
  data already exists).

## Design

### Server

All routes require sign-in. "Member" means a row in `challenge_participants`.

| Route | Who | Answer |
|---|---|---|
| `GET /api/dashboard` | signed in | `{ groups, activity, inProgress, stats }` (below) |
| `GET /api/challenges/:id/activity` | creator or member, group only | `{ activity: [{ userId, displayName, avatarUrl, achievementName, gameName, unlockedAt }] }`, newest first, limit 20. Same 400/404/403 rules and messages as the members route. |
| `DELETE /api/challenges/:id/members/:userId` | creator, group only | `{ ok: true }`, also when that user is not a member. Removing yourself is 400 `Use Leave challenge to remove yourself`. Non-creator who can see the challenge: 403 `You can only change your own challenges`. Invisible challenge: 404. Non-group: 404 `Challenge not found`. Invalid ids: 400. |

`GET /api/dashboard`:

- `groups`: every group challenge the viewer is a member of, newest joined first, limit 50. Each:
  `{ id, name, isOwner, itemCount, unlockedCount, memberCount, rank, leaderName, leaderUnlockedCount, completedAt }`.
  `rank` is 1 + the number of members with strictly more unlocked items than the viewer (ties share a rank).
  The leader is the member with the most unlocked items (ties: earliest joined).
- `activity`: the 15 newest unlocks, by any member (the viewer included), of achievements that are items of a
  group challenge the viewer is a member of: `{ challengeId, challengeName, userId, displayName, avatarUrl,
  isYou, achievementName, unlockedAt }`. An unlock that counts for two of the viewer's groups appears once per
  group.
- `inProgress`: non-group challenges the viewer joined and has not completed, most recently joined first,
  limit 6: `{ id, name, itemCount, unlockedCount }`.
- `stats`: `{ groupCount, joinedCount, completedCount }` (joined and completed count all challenges).

Unlocks with an unknown time (the schema allows it only if `unlocked_at` is nullable; if it is `NOT NULL`, ignore
this) are left out of activity lists.

The Steam sign-in return and nothing else on the server changes its redirect from `/library` to `/home`.

### Client

- **Home page `/home`** inside `RequireAuth`, first tab in the header (`Home`). The landing page's redirect for a
  signed-in visitor and the demo/sample sign-in buttons go to `/home`. The brand link goes to `/home` when signed
  in.
  - Heading `Welcome back, <display name>` and three stat pills (`N groups`, `N joined`, `N completed`).
  - **Your groups:** a card grid. Each card links to the challenge's Members tab and shows the name, an `Owner`
    pill when it is yours, `x of y unlocked` with a progress bar, `Rank r of m`, and `Leader: <name> (n)` (or
    `You are in the lead` when rank is 1). Completed groups show the `Completed on …` accent pill.
    Empty state: `You are not in any groups yet.` with buttons `Create a challenge` (→ `/challenges/new`) and
    `Browse challenges`.
  - **Recent activity:** a list: avatar, `<name> unlocked <achievement>` (name is `You` for the viewer), the
    challenge name as a link, and the date. Empty: `No unlocks in your groups yet.`
  - **In progress:** small cards with a progress bar linking to the challenge; the section is omitted when empty.
  - Loading, error with `Try again`, and 401 → `refresh()`, as on other pages.
- **Members tab:** each card gets its position (`1`, `2`, …, ties share the number, same rule as `rank`). For the
  creator, every other member's card has a `Remove` button (`danger compact`); pressing it swaps it for
  `Confirm remove` and `Cancel` (no browser dialogs). After removal the list and the challenge reload. Under the
  member grid, a note for the creator: `Removed members can rejoin with the invite link. Create a new link to
  stop that.` Below it, a **Recent unlocks** section from the activity route, same row style as the dashboard;
  empty: `No unlocks yet.`
- **Polish:**
  - Input borders: a new token `--field-border` with at least 3:1 contrast against `--surface` and `--raised`,
    used for text inputs, textareas and selects (the progress track keeps `--track`).
  - Tabs: Left/Right arrow keys move between the two tabs and select them; the selected tab has `tabIndex 0`, the
    other `-1` (roving tabindex); Home/End not required.
  - Invite panel: after a successful revoke the panel shows the "no link" state at once and keeps it until the
    challenge data changes.
  - Editor: when saving an existing challenge, `isPublic` and `isGroup` are sent only if they differ from the
    values the editor loaded; creating still sends both.

### README

Home page, the three routes, member removal and its limit (no ban), ranking rule, the activity query, and the
four polish items in a line each.

## Calls made for the owner

1. The dashboard lives at `/home` and becomes the page after sign-in; the Library stays one tab away.
2. Rank counts only unlocked items of that challenge; ties share a rank.
3. Removal is not a ban.
4. Activity shows the viewer's own unlocks too, labelled `You`.
5. No schema change: activity is derived from existing unlock times.
6. Ratings, comments and AI suggestions are not built.
