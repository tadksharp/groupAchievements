# Stretch features: ratings, comments and leaderboards (design)

Date: 2026-12-18. Status: decided by the controller; the owner asked for everything left to be finished and could not be asked. These are stretch features 1 and 2 of `PROPOSAL.md`. Stretch 3 (AI suggestions) is not part of this design.

Every route below needs a signed-in user (401 `Sign in required` otherwise). Field names, status codes, messages and copy in this document are fixed: use them verbatim.

## 1. Schema: migration `005_ratings_and_comments.sql`

```sql
-- One rating per user and challenge; rating again replaces it.
CREATE TABLE challenge_ratings (
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating       SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (challenge_id, user_id)
);
CREATE INDEX challenge_ratings_user_id ON challenge_ratings (user_id);

CREATE TABLE challenge_comments (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body         TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- The comment list of one challenge, newest first.
CREATE INDEX challenge_comments_challenge_created ON challenge_comments (challenge_id, created_at DESC);
CREATE INDEX challenge_comments_user_id ON challenge_comments (user_id);
```

No other schema change. Leaderboards need no table.

## 2. Ratings

Visibility is the existing rule (`findChallengeFor(id, viewerId, { forWrite: false })`): a challenge the viewer cannot see answers 404 `Challenge not found`. A bad id answers 400 `Invalid challenge id`.

**Rating summary** (used in several responses): `{ average, count, mine }`. `average` is the mean rounded to one decimal as a JSON number (for example `4.3`), or `null` when `count` is 0. `mine` is the viewer's own rating (1 to 5) or `null`.

| Route | Body | Success | Errors |
| --- | --- | --- | --- |
| `PUT /api/challenges/:id/rating` | `{ rating }` | 200 `{ rating: summary }`; inserts or replaces the viewer's rating with one upsert (`ON CONFLICT (challenge_id, user_id) DO UPDATE`, which also sets `updated_at = now()`) | 400 `Request body must be a JSON object`; 400 `Rating must be a whole number from 1 to 5`; 403 `You cannot rate your own challenge` (the creator); 404 |
| `DELETE /api/challenges/:id/rating` | none | 200 `{ rating: summary }`; removes the viewer's rating, also fine when there is none | 400; 404 |

`rating` must be a JSON number that is an integer from 1 to 5 (a string such as `"4"` is refused).

**Existing responses gain rating fields:**
- `GET /api/challenges/:id` (and every other response that returns the full challenge object, since they share `toChallenge`): `challenge.rating` = the summary.
- `GET /api/challenges` (browse, both modes): each row gains `ratingAverage` (number or null) and `ratingCount`.
- `GET /api/challenges/mine` is unchanged.

## 3. Comments

Same visibility rule and id errors as ratings. Anyone who can see a challenge can read and post comments, the creator included.

| Route | Body | Success | Errors |
| --- | --- | --- | --- |
| `GET /api/challenges/:id/comments` | none | 200 `{ comments: [comment] }`, newest first, at most 100 | 400; 404 |
| `POST /api/challenges/:id/comments` | `{ body }` | 201 `{ comment }` | 400 `Request body must be a JSON object`; 400 `Comment must be 1 to 1000 characters`; 404 |
| `DELETE /api/challenges/:id/comments/:commentId` | none | 200 `{ ok: true }` | 400 `Invalid challenge id` / `Invalid comment id`; 403 `You can only delete your own comments`; 404 `Challenge not found`; 404 `Comment not found` (no such comment on that challenge) |

`comment` is `{ id, userId, displayName, avatarUrl, body, createdAt, isYou, canDelete }`. `canDelete` is true for the comment's author and for the challenge's creator (who moderates their own challenge); the DELETE route enforces the same rule, in SQL as well as in the route.

`body` must be a string. It is trimmed, then must be 1 to 1000 characters (counted with the `length` helper in `server/src/challengeInput.js`, which counts code points like Postgres `char_length`) and contain no NUL character (`isText`). Anything else is the 400 above. Comments are plain text: the client renders them as text, never as HTML.

There is no edit route and no posting cooldown (recorded as a known limitation).

## 4. Leaderboards

`GET /api/leaderboards` answers:

```
{
  rarity: {
    top: [{ rank, userId, displayName, avatarUrl, isYou, score, unlockedCount }],   // at most 25
    you: { rank, score, unlockedCount } | null
  },
  fastest: [{ userId, displayName, avatarUrl, isYou, challengeId, challengeName, seconds, completedAt }]   // at most 25
}
```

**Rarity score.** For one user: the sum of `100 - global_pct` over every achievement they have unlocked whose `global_pct` is known, rounded to a whole number. An achievement 3% of players have is worth 97 points; one 80% have is worth 20. Achievements with unknown rarity (all mod achievements, and Steam ones Steam gave no figure for) add nothing. `unlockedCount` is the number of unlocks that counted. Users with no counted unlock are not ranked. `rank` uses the project's existing tie rule (ties share a rank, the next rank is skipped), which is SQL `RANK() OVER (ORDER BY score DESC)`. `top` is ordered by rank, then display name, then user id. `you` is the viewer's own row even when it is outside the top 25, or `null` when the viewer has no counted unlock.

**Fastest completions.** One row per (user, challenge) where `challenge_participants.completed_at` is set, the challenge is public and has at least one item, and `completed_at - joined_at` is at least 60 seconds. `seconds` is that difference as a whole number. Ordered by `seconds` ascending, then `completed_at` ascending, at most 25. The 60-second floor exists because joining a challenge you have already finished stamps it complete in the same request; those are not "fast runs" and would fill the board. Private challenges are left out so their names do not leak.

The route runs its statements together with `Promise.all`, like the dashboard route. SQL lives in a new `server/src/leaderboardQueries.js`, the route in `server/src/routes/leaderboards.js`.

## 5. Seed

- Ratings: the sample users and Demo Player rate several of the seeded public challenges (never their own), so at least three challenges show an average and at least one has ratings from three users with different values.
- Comments: five or six short, friendly, made-up comments across at least two seeded public challenges, at least one by Demo Player, with times computed from now like the other seed dates (different times, so the order is stable).
- Reset: sample challenges are deleted (their ratings and comments cascade) and sample users are deleted (theirs cascade). Demo Player is kept, so the reset must also delete Demo Player's ratings and comments explicitly, including ones on real users' challenges.
- After a seed, `GET /api/leaderboards` as Demo Player must show at least three users in `rarity.top` and at least two rows in `fastest`. If the existing seed data does not produce two fastest rows, adjust seeded join times only (completion times are still stamped by the app's own statement, never written by hand). "Deep Embers Run" must stay exactly one unlock (`lava_walker`) from complete for Demo Player, and the documented Tide Tamer member counts (4, 2, 1, 0 of 5) must not change.

## 6. Client

**Challenge Detail (`/challenges/:id`).**
- Hero pills gain a rating pill after the "joined" pill: `★ 4.3 (12 ratings)`, `★ 5.0 (1 rating)`, or `No ratings yet`. The average always shows one decimal.
- Under the hero's button row, for everyone except the creator: a group labelled "Your rating" with five buttons, `1 star` to `5 stars` as accessible names (visible text `★`), `aria-pressed` true on the buttons up to the viewer's rating, and a **Clear rating** button when the viewer has one. Pressing a star sends `PUT`; Clear sends `DELETE`; the pill and the buttons update from the response without reloading the page. Buttons are disabled while a request runs. An error shows in a `role="alert"` paragraph. 401 calls the auth `refresh`, like the join button.
- A **Comments** section at the end of the Achievements panel (so it is inside that tab on group challenges): heading `Comments (N)`, a form with a labelled textarea ("Add a comment", `maxLength` 1000) and a **Post comment** button (disabled while empty or posting), then the list. Each comment is a card row: avatar initial or image like other lists, name ("You" for your own), date (`formatDate`), body as plain text with line breaks kept (`white-space: pre-wrap`), and for `canDelete` a **Delete** button that swaps to **Confirm delete** / **Cancel** (the MemberCard pattern, no browser dialog). Empty state: `No comments yet.` Loading: `Loading comments…` with `role="status"`. A list of exactly 100 adds the note `Showing the 100 newest comments.`
- Comments load from their own request (`useApiLoad`), so a failure there shows an error with **Try again** inside the section and never breaks the page.

**Challenge cards (Browse and "Challenges I joined").** A pill `★ 4.3 (12)` after the joined-count pill when `ratingCount > 0`; nothing otherwise.

**Leaderboards page (`/leaderboards`, inside `RequireAuth`).** A nav link **Leaderboards** after "My challenges". Page title "Leaderboards", then two cards:
- **Rarest collections**: intro "Each unlocked achievement is worth 100 minus the percent of players who have it, so rare ones count most." An ordered table or list: rank badge (`#1`), name ("You" pill on your row), score with "points", and "N achievements". If `you` is set and not in `top`, a final separated row "Your rank: #r" with the same figures. If `you` is null: "Unlock an achievement with a known rarity to get on the board." Empty `top`: "No scores yet."
- **Fastest completions**: intro "Time from joining a public challenge to finishing it. Challenges that were already finished when joined are left out." Rows: position number, name, the challenge name as a link to `/challenges/:id`, and the duration. Empty: "No completions yet."
- One request, one loading state (`Loading leaderboards…`), error with **Try again**.

**Pure logic (tested with `node:test` in `client/test/`).**
- `formatRating(average, count)` → `'No ratings yet'` when count is 0; otherwise `'★ 4.3 (12 ratings)'` with singular `rating` for 1. `formatRatingShort(average, count)` → `'★ 4.3 (12)'`.
- `formatDuration(seconds)` → the two largest units: `'45 s'` under a minute; `'12 min'`; `'3 h 5 min'` (minutes omitted when 0: `'3 h'`); `'2 d 4 h'` (hours omitted when 0: `'2 d'`).

Styling: existing Harbor tokens and classes in `client/src/styles.css`; no new colours. The header's tab row must not overflow at 360px wide with the seventh link (it may wrap or scroll as it does today).

## 7. Known limitations to record in the README

- A challenge's creator cannot rate it; everyone else who can see it can, joined or not.
- Comments cannot be edited, there is no posting cooldown and no report button; the creator can delete any comment on their challenge. Only the 100 newest are shown.
- The demo account is shared, so its rating and comments are shared too; a reset removes them.
- Leaderboards show every ranked user's display name to every signed-in user (including the public demo account).
- Mod achievements do not count toward the rarity score (they have no global rate).
- The fastest board measures from joining, not from starting to play, and ignores completions within 60 seconds of joining.
