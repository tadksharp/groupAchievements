# Stretch Features (Ratings, Comments, Leaderboards) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build stretch features 1 and 2 of `PROPOSAL.md`: ratings and comments on challenges, and a leaderboards page.

**Architecture:** One migration (two tables), two new routers plus rating fields on existing challenge responses, one read-only leaderboards route, seed additions, a rating control and comments section on Challenge Detail, and a new Leaderboards page.

**Tech Stack:** Express + raw SQL through `pg`, React + React Router, plain CSS (Harbor classes), `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-18-stretch-ratings-comments-leaderboards-design.md` — read it; it is the authority (schema, routes, shapes, messages and copy are fixed there).

## Global Constraints

- The only schema change is the new file `server/migrations/005_ratings_and_comments.sql`, with exactly the SQL in spec section 1. Never edit `PROPOSAL.md` or migrations 001 to 004. No new dependency.
- Raw parameterized SQL, with a short comment on every non-obvious statement (the SQL is graded). Keep each statement readable by a student: one clear statement with commented subqueries over clever tricks.
- Every route uses `requireUser`, `parseId` and the visibility rule `findChallengeFor` exactly as `server/src/routes/members.js` does. Ownership rules are enforced in the route and repeated in the SQL `WHERE` clause.
- All copy, route paths, response field names, status codes and error messages come verbatim from the spec.
- Follow the existing file layout: SQL strings in a `*Queries.js` module, input checks beside `challengeInput.js`, one router per file mounted in `server/src/app.js` with a one-line comment.
- Tests: `node:test`, the patterns of `server/test/members.test.js` (real app over HTTP, `resetDatabase`, `createSteamUserSession`). Existing tests that assert exact response shapes are updated, not deleted.
- Client: plain CSS in `client/src/styles.css` with existing tokens and classes; no new colours. No browser dialogs (`confirm`, `alert`). Real elements (`<button>`, `<a>`), `role="status"` for loading, `role="alert"` for errors. Every file starts with a one-line comment saying what it is, like the existing files.
- The owner must be able to explain every line: short comments on why, no clever abstractions, no dead code.
- Save files as UTF-8 with the Edit/Write tools only.
- Verify with `npm test` (server tests need local Postgres on port 5433, already running) and `npm run build`. Do not start dev servers, deploy, push, or touch any database other than the local test and dev ones.

## Review Focus

- Access: a private challenge the viewer cannot see must answer 404 on every new route; comment deletion must be limited to the author and the challenge creator, in SQL too.
- SQL correctness of the rating average, `RANK()`, the rarity sum and the 60-second floor.
- No response shape drift from the spec; no change to existing behaviour beyond the added rating fields.

### Task 1: Ratings and comments (server)

**Files:** create `server/migrations/005_ratings_and_comments.sql`, `server/src/routes/ratings.js`, `server/src/routes/comments.js`, `server/src/feedbackQueries.js` (the SQL for both), `server/test/ratings.test.js`, `server/test/comments.test.js`; modify `server/src/app.js`, `server/src/challengeQueries.js` (rating fields), `server/src/challengeInput.js` or a new `server/src/feedbackInput.js` (input checks, unit-tested), and existing tests whose exact shapes change (including the table count in `server/test/schema.test.js` or `migrate.test.js` if they assert one).

- [ ] Write the migration exactly as spec section 1.
- [ ] Write failing route tests first, then implement spec sections 2 and 3.
- [ ] Rating tests must cover: 401; 400 bad id; 400 for a missing body, a string rating, 0, 6 and 2.5; 403 for the creator; 404 for an unseen private challenge; first rating; replacing a rating (still one row, `updated_at` moves); average of several users rounded to one decimal; `mine`; DELETE with and without a rating; `challenge.rating` on `GET /api/challenges/:id`; `ratingAverage` / `ratingCount` on the browse list (null and 0 when unrated).
- [ ] Comment tests must cover: 401; 400 ids; 400 for a missing body, a non-string, whitespace only, 1001 characters, a NUL; 1000 characters accepted; trimming; newest first; the 100 cap; `isYou` and `canDelete` for author, creator and a third user; delete by author, by creator, refused for a third user (403), wrong challenge id for the comment (404 `Comment not found`); 404 on a private challenge for a stranger on GET, POST and DELETE; deleting a challenge removes its comments and ratings (cascade); a schema test that the database refuses rating 6 and an empty comment body.
- [ ] `npm test` passes in full. Commit.

### Task 2: Leaderboards route and seed data (server)

**Files:** create `server/src/leaderboardQueries.js`, `server/src/routes/leaderboards.js`, `server/test/leaderboards.test.js`; modify `server/src/app.js`, `server/src/seedData.js`, `server/src/seed.js`, `server/test/seed.test.js`.

- [ ] Write failing tests first, then implement spec section 4. Tests must cover: 401; the score arithmetic with known percentages (including rounding and an unknown-rarity unlock that adds nothing); ties sharing a rank and the next rank skipped; order within a tie; the 25 cap with `you` outside the top; `you: null`; `isYou`; fastest: private challenge excluded, empty challenge excluded, under-60-seconds excluded, exactly 60 included, ordering, the 25 cap.
- [ ] Implement spec section 5 (seed ratings and comments, reset cleanup of Demo Player's ratings and comments). Extend `seed.test.js`: seeded ratings and comments exist; running the seed twice leaves the same counts; a rating and a comment by the demo user on a real user's challenge are gone after a re-seed while that real user's own rating and comment on their own or another real user's challenge stay; the leaderboard requirements of section 5 hold after a seed; Deep Embers Run and Tide Tamer facts unchanged (existing tests must still pass unmodified where they assert these).
- [ ] `npm test` passes in full. Run `npm run seed` against the local dev database (the root `.env` points at it) and confirm it succeeds. Commit.

### Task 3: Rating control and comments on Challenge Detail (client)

**Files:** create `client/src/components/RatingControl.jsx`, `client/src/components/CommentsSection.jsx`, `client/src/components/CommentRow.jsx`, `client/src/lib/rating.js`, `client/test/rating.test.js`; modify `client/src/pages/ChallengeDetail.jsx`, `client/src/components/ChallengeCard.jsx`, `client/src/styles.css`.

- [ ] Write `formatRating` and `formatRatingShort` (spec section 6, "Pure logic") test-first in `client/src/lib/rating.js`.
- [ ] Implement the Challenge Detail and challenge card parts of spec section 6. `ChallengeDetail.jsx` already keeps an `override` of the challenge after a join; the rating summary needs its own small state so that a rating response updates the pill without a reload and is not lost when the challenge reloads quietly (decide the simplest correct way and comment it). Read `MemberCard.jsx` for the confirm pattern and its focus handling, and `MembersTab.jsx` / `ActivityList.jsx` for list styling.
- [ ] `npm test` and `npm run build` pass. Commit.

### Task 4: Leaderboards page (client)

**Files:** create `client/src/pages/Leaderboards.jsx`, `client/src/lib/duration.js`, `client/test/duration.test.js`; modify `client/src/App.jsx`, `client/src/components/Layout.jsx`, `client/src/styles.css`.

- [ ] Write `formatDuration` (spec section 6, "Pure logic") test-first, including 0, 59, 60, 3599, 3600, 3660, 86399, 86400, 90000 and a multi-day value.
- [ ] Implement the Leaderboards page, route and nav link of spec section 6. Reuse the rank badge and "You" pill styling of `MemberCard.jsx` and the page structure of `Home.jsx`.
- [ ] `npm test` and `npm run build` pass. Commit.

### Task 5: README

**Files:** modify `README.md` only.

- [ ] Add the features to the Feature tour (Challenge Detail, cards, a new Leaderboards entry and the nav list in the Landing paragraph), the Contents list, "Try it in five minutes" (a step that rates and comments, and one that opens Leaderboards), the Database schema (two table rows, the table count sentence, migration 005 in the list and in the Migrations paragraph), Notable SQL (the rating upsert, the rarity `RANK()` statement and the fastest-completions statement, each quoted from the real code and explained for a student, including what a window function is), the JSON API reference (new tables for ratings, comments and leaderboards; the added fields on the challenge routes), Sample data, Testing, Design decisions and Known limitations (spec section 7). Replace the limitation "Stretch features were not built" with what is true now: ratings, comments and leaderboards are built; AI suggestions are not.
- [ ] Fix statements that are stale: every claim that `STEAM_API_KEY` is not configured in production or that sync was never verified against real Steam (the owner added the key on 2026-12-11 and confirmed on 2026-12-14 that real Steam sign-in works on production; say that sync is configured on the live site, without claiming more than that), and the "Production had migrations 001, 002 and 003" sentences (production has 001 to 004; 005 must be applied before this code is deployed, using the existing instructions).
- [ ] Every statement must be checked against the code on this branch; quote routes, messages and SQL from the source files, not from the spec. Plain language, terms defined at first use, no em dashes. Commit.
