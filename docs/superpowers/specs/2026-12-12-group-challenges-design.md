# Group challenges: design

Date: 2026-12-12. Status: waiting for the owner's approval.

## Intent

The point of the project is doing achievement challenges with friends. Today a challenge only shows a count of
people who joined. This adds groups: a creator can turn a challenge into a group challenge, invite friends with a
link, and everyone in the group sees the other members and how far along each one is.

This goes past PROPOSAL.md, which leaves social features out. The owner has decided to add it. PROPOSAL.md is not
edited; README.md records the feature and the schema change.

## Goals

1. A creator can switch "Group challenge" on or off for any challenge they own.
2. A creator can create an invite link for a group challenge and revoke it.
3. A friend who opens the link must sign in, then can join the challenge, including a private one.
4. A group challenge has a Members tab listing every member with a progress bar.
5. The owner can sign in as several different accounts without Steam, to test all of this.

## Non-goals

- No friends list, no invite by name, no Steam friends lookup, no invite inbox, no notifications or email.
- No removing a member by the creator, no roles, no chat or comments, no leaderboard across challenges.
- No change to how progress is computed, to Steam sync or to the mod API.
- No new dependency.

## Anti-goals

- A private challenge must never become visible or joinable without a valid invite link.
- A member's progress must never be shown to someone who is neither a member nor the creator.
- A non-group challenge must behave exactly as it does today.
- An invite token must never be stored in plain text, sent in a URL the server sees, or written to a log.

## Constraints

Stack and rules from CLAUDE.md: Express JSON routes, raw parameterized SQL, a new numbered migration (never edit
001-003), constraints enforced by Postgres, ownership checked on every route that changes a challenge, secrets
made with `crypto.randomBytes` and stored only as a SHA-256 hash, plain CSS using the existing Harbor classes.

## Approaches

How an invite reaches a friend. The owner picked the first.

1. **Invite link (picked).** The creator creates a link and sends it any way they like. Works for friends who
   have never used the site, reuses the mod-key pattern, and can be tested with demo accounts.
2. Invite by name inside the app. Needs user search and an invites inbox, and only reaches existing users.
3. Steam friends list. Fails when a friends list is private and cannot be tested without real Steam accounts.

## Design

### Schema: migration `004_group_challenges.sql`

```sql
ALTER TABLE challenges ADD COLUMN is_group BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE challenge_invites (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at   TIMESTAMPTZ
);
-- At most one working link per challenge.
CREATE UNIQUE INDEX challenge_invites_one_active ON challenge_invites (challenge_id) WHERE revoked_at IS NULL;
```

Membership keeps using `challenge_participants`; no change there. The table count goes from 12 to 13.

### Rules

- **Group and public are independent.** Private + group is invite-only. Public + group can be joined with the
  normal Join button or the link. Non-group challenges cannot have invite links.
- **Turning group on** also joins the creator (`ON CONFLICT DO NOTHING`, then the usual completion stamping), so
  a group always starts with its creator in it. This applies to creating a challenge with group on, and to every
  off-to-on change (a creator who left is joined again). The creator can leave like anyone else. *(my call)*
- **Turning group off** revokes the active invite link in the same transaction. Members stay joined; the Members
  tab disappears. *(my call)*
- **One active link per challenge.** Creating a new link revokes the old one. The plain link is shown once, at
  creation, exactly like a mod API key; afterwards the creator sees only when it was created. *(my call: keeps
  the project's "hash only, show once" rule; the cost is that a lost link must be replaced)*
- **A link has no expiry and no use limit.** It works until revoked or until group is turned off. *(my call)*
- **Opening a link does not join.** The friend sees what they are joining and presses a button. A GET never
  changes data. *(my call)*
- **Who sees members:** the creator and current members only. Everyone else gets the same answer as for a
  challenge without groups.
- **Leaving** works as today. A member who leaves a private group challenge needs the link again to return.

### Server

`is_group` is added to the challenge create/update input (`isGroup`, boolean, default false) and to every
challenge response (`isGroup`). For the creator of a group challenge the detail response also has
`invite: { createdAt } | null`.

| Route | Who | Does |
|---|---|---|
| `POST /api/challenges/:id/invite` | creator, group only | Revokes any active link, creates a new one, returns `{ url, createdAt }`. The only time the token is returned. |
| `DELETE /api/challenges/:id/invite` | creator | Revokes the active link. `{ ok: true }` even when there was none. |
| `GET /api/challenges/:id/members` | creator or member, group only | `{ itemCount, members: [{ userId, displayName, avatarUrl, isCreator, isYou, joinedAt, completedAt, unlockedCount }] }`, most unlocked first, then earliest joined, limit 100. |
| `POST /api/invites/preview` body `{ token }` | signed in | Changes nothing. `{ challenge: { id, name, quote, creatorName, itemCount, participantCount }, alreadyJoined }` and nothing else about the challenge. |
| `POST /api/invites/accept` body `{ token }` | signed in | Joins (same insert and completion stamping as the Join route), returns `{ challengeId }`. Already a member: changes nothing, same answer. Works for an empty or private challenge. |

- The token is `newSecret('inv')` from `server/src/secrets.js`; only `hashSecret(token)` is stored. The link is
  `${APP_URL}/invite#<token>`. The token sits after the `#`, which browsers never send to a server, and the two
  invite routes take it in the POST body, so it appears in no request path, server log or Referer header.
  *(my call; preview is a POST for this reason only)*
- An unknown or revoked token, or one whose challenge is no longer a group, answers 404 with
  "This invite link is no longer valid". All three cases look the same.
- The existing routes that use `findChallengeFor` keep their rules. For the three new `/challenges/:id/...`
  routes: a challenge the viewer may not see is 404; a creator-only route called by someone else who can see it
  is 403; members asked by a non-member of a public group is 403 "Join this challenge to see its members";
  members on a non-group challenge is 404; creating a link on a non-group challenge is 400; revoking on a
  non-group challenge is `{ ok: true }`.
- `isGroup` is also in the Browse, joined and "mine" list responses. `invite` is added by `toChallenge` only when
  the viewer is the creator and the challenge is a group (one small extra query in that case only).
- `unlockedCount` per member is counted in SQL from the challenge's current `challenge_items` joined to
  `user_achievements`. `completedAt` is the member's `challenge_participants.completed_at`, unchanged.

### Client

- **Editor:** a "Group challenge" checkbox under "Public", with one line of help: "Invite friends with a link.
  Members can see each other's progress."
- **Challenge cards** (Browse, My challenges) show a "Group" pill.
- **Challenge Detail:** a "Group" pill in the hero. When the challenge is a group and the viewer is the creator
  or a member, two tabs appear under the hero: "Achievements" and "Members (N)". The tab is kept in the URL
  (`?tab=members`) so it can be linked and survives a refresh. Without tabs the page is as it is now.
- **Members tab:** one card per member: avatar (initials when there is no picture), name, "Creator" and "You"
  pills, "x of y unlocked", a progress bar, and a "Completed on …" pill. Uses the existing `.card-grid`, `.card`,
  `.avatar`, `.pill`, `.progress` classes.
- **Invite panel (creator only, top of the Members tab):** "Create invite link" when there is none. After
  creating: the link in the existing `SecretBox` with a copy button and a note that it is shown once. When a link
  exists: "Link created on …", "Create a new link" (replaces the old one) and "Revoke link".
- **Invite page `/invite`** (outside `RequireAuth`; reads the token from `location.hash`):
  - Signed out: "You have been invited to a challenge. Sign in to join." with the Steam sign-in link and the demo
    button. Before leaving for Steam the page stores the token in `sessionStorage`. `Layout` (which renders on
    every route) checks once a user is known: if a stored token exists, it removes it and navigates (replace) to
    `/invite#<token>`. This runs after Steam lands on `/library`. The demo button signs in without leaving the
    page, so the page clears the stored token and shows its signed-in state. A stale stored token just leads to
    the "no longer valid" message. No change to the OpenID code. *(my call)*
  - Signed in: challenge name, creator, counts, the line "Members can see your name and progress.", and a
    "Join challenge" button that goes to the challenge's Members tab. Already a member: a link to the challenge.
  - Invalid link: the server's message and a link to Challenges.
- **Join on a public group challenge** shows the same "Members can see your name and progress." line.

### Test accounts

No schema change. `POST /api/auth/demo` accepts an optional body `{ persona }` with one of the three seeded
sample users (`author`, `player`, `rival`) and signs in as that user, found by its fixed sample SteamID. Without
a body it signs in as Demo Player, as now. An unknown persona is 400; a sample user that is not seeded is 404.

- The landing page gets a small row under the demo button: "Or sign in as a sample player" with the three names.
- The session user gains `isSample` (true when its SteamID is one of `SAMPLE_STEAM_IDS`). `isDemo` keeps its
  meaning (the one `is_demo` row), so the reset route and button stay Demo Player only. The Steam sync block, the
  Demo pill and the demo wording apply when `isDemo || isSample`.
- This sign-in is available in production, like the demo account. A visitor can therefore edit the sample
  users' seeded challenges and mod; the sample-data reset restores them. *(my call)*
- Known limit: resetting the sample data deletes and recreates the sample users, so anyone signed in as one is
  signed out, and joins they made outside the seed are gone. Demo Player stays signed in, and the seed puts its
  seeded joins back.

### Seed

One public challenge created by Sample Author that Demo Player has already joined becomes a group challenge
(`isGroup: true` in `seedData.js`). The seed joins its creator and makes sure at least three sample users plus
Demo Player are members with different unlock counts, so the demo shows a real Members tab. No invite link is
seeded; a tester creates one from the Members tab.

### README

New section on group challenges, the invite link flow, the sample-player sign-in, and the schema additions.

## Left to the builder

Exact SQL for the members query, file and component names, tab markup (it must be keyboard reachable and expose
the selected tab to screen readers), CSS details within the Harbor tokens, and test layout following the
existing server and client tests.
