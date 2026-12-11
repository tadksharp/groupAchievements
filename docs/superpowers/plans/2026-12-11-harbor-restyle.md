# Harbor Restyle and Landing Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the whole React client in the approved "Harbor" look and rebuild `/` as a full public landing page.

**Architecture:** One global stylesheet (`client/src/styles.css`) rewritten around CSS variables and a small set of shared classes; JSX changes only for class names and arrangement. Task 1 builds the shared foundation and the header; tasks 2 to 5 each restyle one group of pages and append their own section to the stylesheet; task 6 updates the README and does the final checks. No server changes.

**Tech Stack:** React 19, React Router 7, Vite 7, plain CSS, `node --test` for the client's pure-logic tests.

**Spec:** `docs/superpowers/specs/2026-12-11-harbor-restyle-design.md`. Read it before any task. Mockup source, for exact sizes and colours: `docs/superpowers/specs/mockups/challenge-detail.mockup.html` and `docs/superpowers/specs/mockups/landing.mockup.html` (inline styles; ignore the `<x-dc>` wrapper, `{{accent}}` holes and the script block, they belong to the design tool).

## Global Constraints

- No new npm dependencies, no UI framework, no CSS modules, no preprocessors, no CSS nesting. One stylesheet: `client/src/styles.css`.
- No file under `server/` changes. No route, API or schema changes. `PROPOSAL.md` is never edited.
- Every colour comes from a CSS variable defined on `:root`; no hex values outside the `:root` block (the two landing-only exceptions are the hero headline size and the example card's `box-shadow`).
- The mockups set the look, not the copy. Existing strings and `formatDate` stay exactly as they are, except the two changes named in task 3.
- Every loading, empty, error, disabled and busy state that exists today must still render, with the same `role="status"` / `role="alert"` / `aria-*` attributes. Restyling must not remove a conditional branch.
- No progress ring anywhere. Progress is a number plus a horizontal bar.
- All text reaches 4.5:1 contrast on its background. Every interactive element shows a focus ring: `outline: 2px solid var(--accent-text); outline-offset: 2px` on `:focus-visible`.
- Real elements only: `<button>`, `<a>`, `<input>` with `<label>`. Decorative SVG gets `aria-hidden="true"`. Icons are inline stroke SVG; no emoji, no icon library.
- The owner must be able to explain every line: one short comment per stylesheet section and per non-obvious rule, simple class selectors, no `!important`.
- Layout works from 360px wide up: grids use `repeat(auto-fill, minmax(min(100%, Npx), 1fr))`, rows use `flex-wrap: wrap`, long names use `overflow-wrap: anywhere`.
- Each task ends with `npm test -w client` and `npm run build` passing, and one commit. Commit messages end with the line `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.

## Review Focus

1. **A very long challenge, game or achievement name with no spaces** must wrap inside its card, not widen the page. Pinned in tasks 3 and 4 (`overflow-wrap: anywhere` and `min-width: 0` on the text column).
2. **A display name that is empty, one word, or has extra spaces** must still give a sensible avatar. Pinned by the `initials` tests in task 1.
3. **Phone width (360px)**: header tabs wrap under the brand, no horizontal page scroll, the API keys table scrolls inside its own box. Pinned by the checks in tasks 1 and 5.
4. **An achievement or game with no icon URL** must show a tile of the same size, so rows stay aligned. Pinned in tasks 3 and 4.
5. **Signed-out and loading states of the header** (no user yet, `/api/me` failed) must render without the nav, avatar or sign-out button and without errors. Pinned in task 1.

---

### Task 1: Foundation, tokens, shared classes and header

**Files:**
- Modify: `client/index.html` (font links)
- Rewrite: `client/src/styles.css`
- Modify: `client/src/components/Layout.jsx`
- Modify: `client/src/lib/format.js` (add `initials`)
- Test: `client/test/format.test.js`

**Interfaces:**
- Produces: `initials(displayName: string): string` exported from `client/src/lib/format.js`.
- Produces the shared class contract below. Later tasks use these names and must not redefine them.

| Class | What it is |
|---|---|
| `.container` | centred column, `max-width: 1160px`, `padding: 0 24px` |
| `.card` | `background: var(--surface)`, `border-radius: 20px`, `padding: 20px` |
| `.card-hero` | a `.card` variant: `border-radius: 24px`, `padding: 36px` (24px under 600px wide) |
| `.card-inset` | panel inside a card: `background: var(--surface-2)`, `border-radius: 16px`, `padding: 20px` |
| `.card-grid` | `list-style: none`, grid `repeat(auto-fill, minmax(min(100%, 340px), 1fr))`, `gap: 14px` |
| `button`, `a.button` | primary: `background: var(--accent)`, `color: var(--bg)`, weight 700, `min-height: 44px`, `padding: 0 24px`, `border-radius: 999px`, inline-flex centred |
| `.secondary` | `background: var(--raised)`, `color: var(--text)`, weight 600; hover `var(--raised-2)` |
| `.danger` | `background: var(--danger-surface)`, light text |
| `.compact` | `min-height: 36px`, `padding: 0 16px`, `font-size: 14px` |
| `.button-row` | wrapping flex row of buttons, `gap: 12px` |
| `.pill` | 12px/600 text, `padding: 3px 10px`, `border-radius: 999px`, `background: var(--raised)`, `color: var(--pill-text)` |
| `.pill-accent` | with `.pill`: `background: var(--accent-surface)`, `color: var(--accent-text)` |
| `.pill-list` | wrapping flex row of pills, `gap: 8px`, no margin |
| `.progress`, `.progress-fill` | 10px tall, track `var(--track)`, fill `var(--accent)`, both `border-radius: 999px` |
| `.icon-tile` | 48px square, `border-radius: 12px`, `background: var(--raised)`, flex centred, `flex-shrink: 0`; an `<img>` inside fills it |
| `.icon-tile.unlocked` | `background: var(--accent-surface)` |
| `.page-title` | 36px/700, `letter-spacing: -0.02em`, `line-height: 1.15`, `margin: 0`, `overflow-wrap: anywhere` (28px under 600px) |
| `.section-title` | 20px/700, `margin: 36px 0 14px` |
| `.muted` | `color: var(--muted)` (keep the existing margin) |
| `.error` | `color: var(--danger)` |
| `.notice` | standalone message box: `.card-inset` look, `max-width: 640px` |
| `.form`, `.field`, `.check`, `.controls`, `.filter-bar`, `.plain-fieldset`, `.visually-hidden` | keep their current names and purpose, restyled |

Tokens: copy the table in the spec's "Tokens" section into `:root` with those exact names and values, plus `--pill-text: #c9d6e2` and `--accent-hover: #c2f3e1`. For the two the spec leaves open use `--danger: #ff8f8f` and `--danger-surface: #5a2328` (danger button text is `var(--text)`).

- [ ] **Step 1: Write the failing tests** in `client/test/format.test.js`, following the file's existing style:

```js
test('initials takes the first letter of the first two words, upper case', () => {
  assert.equal(initials('Demo Player'), 'DP');
  assert.equal(initials('ada lovelace king'), 'AL');
});
test('initials handles one word, extra spaces and empty names', () => {
  assert.equal(initials('gustave'), 'G');
  assert.equal(initials('  Demo   Player  '), 'DP');
  assert.equal(initials(''), '?');
  assert.equal(initials('   '), '?');
});
```

- [ ] **Step 2: Run** `npm test -w client`. Expected: FAIL, `initials` is not exported.
- [ ] **Step 3: Implement** `initials(displayName)` in `client/src/lib/format.js` with a one-line comment. Run the tests again. Expected: PASS.
- [ ] **Step 4: Fonts.** In `client/index.html` `<head>` add `preconnect` links for `https://fonts.googleapis.com` and `https://fonts.gstatic.com` (the second with `crossorigin`) and the stylesheet `https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&display=swap`.
- [ ] **Step 5: Rewrite `client/src/styles.css`.** Sections in this order, each with a comment header: tokens; base (`box-sizing`, `body` with `font-family: Manrope, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`, 15px, line-height 1.5, `background: var(--bg)`; links `var(--accent-text)`, no underline, hover `var(--accent-hover)`; headings); layout; header; buttons; pills; cards; progress; forms (inputs, selects and textareas: `background: var(--surface)`, `border: 1px solid var(--track)`, `border-radius: 12px`, `min-height: 44px`, `padding: 0 14px`, 15px text; textarea gets vertical padding; `.form` in a `.card` with `max-width: 640px`); messages; utilities. Then a clearly marked `/* ---- Legacy page styles: replaced task by task ---- */` block that keeps every existing page-specific rule from the old file that tasks 2 to 5 have not yet replaced (game grid, achievement rows, item rows, challenge cards, secret box, key table, console), with their hex colours swapped for tokens, so every page stays usable between tasks. Keep `.badge` and `.badge-done` and `.tag-list` in the legacy block as aliases of the pill styles until later tasks rename them.
- [ ] **Step 6: Header in `Layout.jsx`.** Keep all logic. Markup: brand as a `<Link to="/">` (class `brand`) containing the brand mark SVG (26px mint circle with a dark check, copied from the mockup with `fill="var(--accent)"` and `stroke="var(--bg)"`, `aria-hidden="true"`) and the name. When `user`: `<nav className="nav-tabs">` with the five existing `NavLink`s (pill tabs: `padding: 10px 16px`, `border-radius: 999px`, colour `var(--muted)`; `.active` gets `background: var(--raised-2)`, `color: var(--text)`; the track is `var(--surface)` with `padding: 4px`, `border-radius: 999px`), then `.header-user` with `<span className="avatar" aria-hidden="true">{initials(user.displayName)}</span>` (36px circle, `var(--raised-2)`, 14px/700), the name, `<span className="pill">Demo</span>` when `user.isDemo`, and Sign out as `className="secondary compact"`. When there is no user and `loading` is false: a single `<a className="button secondary compact" href="/api/auth/steam">Sign in with Steam</a>` on the right. While `loading`: brand only. The header row wraps (`flex-wrap: wrap`, `gap: 12px 24px`); the header has no border and sits on `var(--bg)`. `<main>` keeps `className="container"` and gains bottom padding of 56px. The server-unreachable branch becomes a `.notice` with its heading, alert text and button unchanged.
- [ ] **Step 7: Verify.** `npm test -w client` passes; `npm run build` succeeds. `grep -nE "#[0-9a-fA-F]{3,6}" client/src/styles.css` prints only lines inside the `:root` block. Start `npm run client-dev` and `npm run server-dev`, open `/` signed out and `/library` with the demo account, at 1280px and 360px wide: the header shows the brand, tabs wrap under the brand at 360px, the page has no horizontal scrollbar, Tab moves a visible mint ring through every header control. If no browser is available, say so in the report instead of claiming this check.
- [ ] **Step 8: Commit** `feat: add the Harbor design tokens, shared styles and header`.

### Task 2: Public landing page

**Files:**
- Rewrite the returned markup of: `client/src/pages/Landing.jsx`
- Modify: `client/src/styles.css` (append a `/* Landing page */` section)

**Interfaces:**
- Consumes: `.container`, `.card`, `.pill`, `.progress`, `.progress-fill`, `.button`, `.secondary`, `.error`, `.muted` from task 1.
- Produces: landing-only classes, all prefixed `landing-`.

- [ ] **Step 1: Keep the logic.** Everything above the `return` in `Landing.jsx` stays as it is: the loading state, the `<Navigate to="/library" replace />`, `steamFailed`, `handleDemo`, `busy`, `error`.
- [ ] **Step 2: Build the page** in the order the spec's "Landing page" section lists, taking structure, copy and sizes from `docs/superpowers/specs/mockups/landing.mockup.html`:
  1. Hero (`<section className="landing-hero">`, wrapping flex, `gap: 48px`, vertical padding 56px top and 72px bottom): `<h1>` "Turn your achievements into challenges." at 54px/700, `letter-spacing: -0.03em`, `line-height: 1.08` (36px under 600px wide); the supporting sentence at 19px in `var(--text-2)`; the `steamFailed` alert, unchanged text, directly above the buttons; `<a className="button" href="/api/auth/steam">Sign in with Steam</a>` (keep the existing code comment about the full-page navigation) and `<button type="button" className="secondary" onClick={handleDemo} disabled={busy}>Try the demo account</button>`; the demo `error` alert under the buttons; then the muted line "The demo account comes with sample games and challenges. No Steam account needed."
  2. Example card beside the hero text: a `.card` with `box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35)`, wrapped in `<div role="img" aria-label="Example of a challenge: The Long Weekend, 3 of 5 achievements unlocked">` so screen readers get one description instead of fake content. Hard-coded sample text exactly as in the mockup. Its bar is a plain `<div className="progress">`, not the `ProgressBar` component (no second progressbar role inside an image).
  3. Three feature cards in a grid `repeat(auto-fit, minmax(min(100%, 280px), 1fr))`, `gap: 16px`: titles and paragraphs exactly as in the mockup, each title an `<h2>`, each icon the mockup's inline SVG inside a 44px `var(--accent-surface)` tile with `stroke="var(--accent)"`.
  4. "How it works": `<h2>` plus an `<ol>` of three steps with numbered circles (36px, `var(--raised)`, `var(--accent-text)`), text exactly as in the mockup.
  5. "For mod authors": a `.card-hero` with the pill, `<h2>`, paragraph and a `<pre className="console-pre">`-style block on `var(--bg)` holding the README's unlock example, host included:
     ```
     curl -X POST https://group-achievements.vercel.app/api/v1/unlock \
       -H "Authorization: Bearer modkey_YOUR_KEY" \
       -H "X-Link-Token: link_YOUR_TOKEN" \
       -H "Content-Type: application/json" \
       -d '{"achievement":"FIRST_JUMP"}'
     ```
     The block wraps long lines (`white-space: pre-wrap; overflow-wrap: anywhere`).
  6. Footer (`<footer className="landing-footer">`, top border `var(--raised)`): "Achievement Challenges · a CS 2610 project" and "Not affiliated with Valve or Steam."
  Sections are separated by 72px. The page has exactly one `<h1>`.
- [ ] **Step 3: Verify.** `npm test -w client` and `npm run build` pass. In the browser, signed out: `/` shows all six parts; `/?error=steam_login_failed` shows the alert; "Try the demo account" signs in and lands on `/library`; signing out returns to `/`; at 360px the hero stacks and nothing scrolls sideways. If no browser is available, say so in the report.
- [ ] **Step 4: Commit** `feat: rebuild the landing page in the Harbor design`.

### Task 3: Challenge pages

**Files:**
- Modify: `client/src/pages/ChallengeDetail.jsx`, `client/src/pages/ChallengeBrowse.jsx`, `client/src/pages/MyChallenges.jsx`
- Modify: `client/src/components/ChallengeItemRow.jsx`, `client/src/components/ChallengeCard.jsx`, `client/src/components/RefreshFailedNotice.jsx`
- Modify: `client/src/styles.css` (append `/* Challenge pages */`; delete the legacy rules it replaces: `.challenge-card`, `.challenge-list`, `.challenge-name`, `.item-note`)

**Interfaces:**
- Consumes: task 1's class contract.
- Produces: `.achievement-card` (a `.card` laid out as icon tile plus text column, `gap: 14px`, text column `flex: 1; min-width: 0`), `.achievement-name` (16px/600, `overflow-wrap: anywhere`), `.item-note` (`background: var(--surface-2)`, `border-radius: 12px`, `padding: 10px 12px`, 14px, no italic, no left border), and the two inline SVG icons below. Task 4 reuses all of these.
- Produces: `client/src/components/StatusIcon.jsx` exporting `default function StatusIcon({ unlocked })`: the mockup's check SVG (`stroke="var(--accent)"`, width 2.6) when `unlocked`, otherwise the lock SVG (`stroke="var(--muted)"`, width 2); 22px, `aria-hidden="true"`. Create it in this task.

- [ ] **Step 1: `ChallengeItemRow.jsx`.** Root becomes `<li className="card achievement-card">`. The icon area is always `<span className={unlocked ? 'icon-tile unlocked' : 'icon-tile'}>`: with `iconUrl` it holds the existing `<img>` (keep `locked` greyscale behaviour when not unlocked); without it, `<StatusIcon unlocked={unlocked} />`. Heading text, description, note, rarity and game link are unchanged; the three-state `status` text moves out of the dotted line into its own `<span className={unlocked ? 'pill pill-accent' : 'pill'}>`; "Hidden" becomes a `.pill`.
- [ ] **Step 2: `ChallengeDetail.jsx`.** Keep every branch and string. Arrangement, following `docs/superpowers/specs/mockups/challenge-detail.mockup.html`: a `.card-hero` that wraps (`display: flex; flex-wrap: wrap; gap: 32px; align-items: center`) with, on the left, the back link, `<h1 className="page-title">`, the quote, a `.pill-list` holding three pills (`by {c.creatorName}`, `Difficulty {c.difficulty} / 5`, `{c.participantCount} joined`) followed by the tag pills and the "Private" pill, then the `.button-row` (Edit link as `button`, join/leave buttons, the joined-on text, the private-leave warning, the action error); on the right, a `.card-inset` progress panel with the label "Your progress", the text `{c.unlockedCount} of {c.itemCount} unlocked`, the percentage at 34px/700, the existing `<ProgressBar>`, and the "Completed on" pill as `pill pill-accent`. The no-achievements message replaces the panel's contents when `c.itemCount === 0`. The sync/demo explanation paragraph sits under the hero. `<h2 className="section-title">Achievements</h2>` then `<ol className="card-grid">`. These are the only two copy changes allowed in the whole plan: the facts become pills, and "x of y unlocked" plus a separate percentage replaces "x / y achievements (p%)".
- [ ] **Step 3: `ChallengeCard.jsx`, `ChallengeBrowse.jsx`, `MyChallenges.jsx`.** `ChallengeCard` root is `<li className="card">`; name as a 18px/700 link with `overflow-wrap: anywhere`; the facts array renders as a `.pill-list` instead of a dotted string; tags as pills; "Completed" as `pill pill-accent`; progress bar and count unchanged. Lists use `.card-grid`. Page headings get `page-title`. The browse filters sit in a `.card` using the existing `.filter-bar`. `RefreshFailedNotice` becomes a `.notice`.
- [ ] **Step 4: Verify.** `npm test -w client` and `npm run build` pass. `grep -rn "badge\|tag-list" client/src/pages/Challenge*.jsx client/src/pages/MyChallenges.jsx client/src/components/Challenge*.jsx` prints nothing. In the browser with the demo account: `/challenges`, `/challenges/mine` and one challenge match the mockup; join and leave still work; a challenge with an unlocked, a locked and a not-in-library item shows three distinct tiles and pills; temporarily edit a challenge name in the DOM inspector to a 60-character word and confirm it wraps inside its card. If no browser is available, say so in the report.
- [ ] **Step 5: Commit** `feat: restyle the challenge pages`.

### Task 4: Library and Game Detail

**Files:**
- Modify: `client/src/pages/Library.jsx`, `client/src/pages/GameDetail.jsx`
- Modify: `client/src/components/GameCard.jsx`, `client/src/components/AchievementRow.jsx`, `client/src/components/ResetSampleData.jsx`
- Modify: `client/src/styles.css` (append `/* Library and game pages */`; delete the legacy rules it replaces: `.game-card*`, `.game-header`, `.game-name`, `.game-icon*`, `.achievement-row`, `.achievement-icon*`, `.achievement-body`, `.panel`, `.toolbar`)

**Interfaces:**
- Consumes: task 1's contract; `.achievement-card`, `.achievement-name`, `StatusIcon` from task 3.

- [ ] **Step 1: `GameCard.jsx`.** Root `<li className="card game-card">` (column flex, `gap: 12px`). Head row: `.icon-tile` at 40px holding the icon `<img>` or nothing; name link 16px/600 with `overflow-wrap: anywhere` in a `min-width: 0` column; playtime muted. Progress states unchanged; when a bar shows, put the existing summary text on a row above it. Sync button `secondary compact`. Grid: `.game-grid` = `repeat(auto-fill, minmax(min(100%, 260px), 1fr))`, `gap: 14px`.
- [ ] **Step 2: `Library.jsx`.** `page-title` on the heading; the sync panel becomes a `.card` (its heading 18px/700); `.sync-status` keeps its fixed min-height; controls in one wrapping `.controls` row. All states and strings unchanged. `ResetSampleData` keeps its behaviour; its button is `secondary compact`.
- [ ] **Step 3: `GameDetail.jsx` and `AchievementRow.jsx`.** Game header becomes a `.card-hero`: 64px `.icon-tile`, `page-title` name, the completion summary and `<ProgressBar>`, the sync button and its messages. `AchievementRow` uses the same `card achievement-card` + `.icon-tile` + `StatusIcon` recipe as `ChallengeItemRow`; its text is unchanged; lists use `.card-grid`. Mod achievement groups keep their headings as `section-title`.
- [ ] **Step 4: Verify.** `npm test -w client` and `npm run build` pass. In the browser with the demo account: `/library` and one game page; filter and sort still work; a game with no icon keeps its row aligned; 360px wide shows one column with no sideways scroll. If no browser is available, say so in the report.
- [ ] **Step 5: Commit** `feat: restyle the Library and Game Detail`.

### Task 5: Editor, mods, console and remaining pages

**Files:**
- Modify: `client/src/pages/ChallengeEditor.jsx`, `Mods.jsx`, `NewMod.jsx`, `ModDetail.jsx`, `TestConsole.jsx`, `NotFound.jsx` (all in `client/src/pages/`)
- Modify: `client/src/components/ChallengeDetailsForm.jsx`, `ChallengeItemList.jsx`, `AchievementPicker.jsx`, `ModDetailsForm.jsx`, `ModAchievementsEditor.jsx`, `ModAchievementRow.jsx`, `ModKeys.jsx`, `LinkTokenPanel.jsx`, `SecretBox.jsx`, `ConsoleSession.jsx`, `ConsoleLog.jsx`
- Modify: `client/src/styles.css` (append `/* Editor, mods and console */`; delete the whole legacy block, which must be empty of needed rules after this task, including the `.badge`, `.badge-done` and `.tag-list` aliases)

**Interfaces:**
- Consumes: task 1's contract; `.achievement-card`, `StatusIcon` from task 3.

- [ ] **Step 1: Forms.** Each form sits in a `.card` at `max-width: 640px`; labels 14px/600 in `var(--text-2)` above their inputs; `page-title` on page headings and `section-title` on sub-headings. Buttons inside list rows and tables are `compact`; destructive ones keep `danger`.
- [ ] **Step 2: Lists.** `.item-row` and mod achievement rows become `.card` rows (wrapping flex, `gap: 14px`, text column `min-width: 0`); `.picker-results` keeps its `max-height: 28rem` scroll and gets `border-radius: 16px`. Mods list uses `.card-grid`.
- [ ] **Step 3: Secrets, keys and console.** `.secret-box`: a `.card` with `border: 1px solid var(--accent)`, `max-width: 640px`, monospace input. `.key-table` sits inside `<div className="card table-scroll">` where `.table-scroll` is `overflow-x: auto`; header cells 13px/600 `var(--muted)`; row dividers `1px solid var(--raised)`. `.console-entry` is a `.card`; `.console-pre` is `background: var(--bg)`, `border-radius: 12px`, `padding: 14px`, 13px, `color: var(--pill-text)`, wrapping as today. Password inputs share the text input style.
- [ ] **Step 4: Not Found.** A `.notice` centred with `margin: 72px auto`, same heading, sentence and link.
- [ ] **Step 5: Sweep.** Replace every remaining `className="badge"` with `pill`, `badge badge-done` with `pill pill-accent`, `tag-list` with `pill-list`. Then `grep -rn "badge\|tag-list\|\"panel\"" client/src` must print nothing, and every class used in `client/src/**/*.jsx` must have a rule in `styles.css` (list the class names with `grep -rhoE 'className="[^"]+"' client/src | sort -u` and check each).
- [ ] **Step 6: Verify.** `npm test -w client` and `npm run build` pass; the hex grep from task 1 step 7 still prints only `:root` lines. In the browser with the demo account: create and edit a challenge, add and reorder items; `/mods`, `/mods/new`, a mod's dashboard (create a key, see the secret box, revoke it), a link token, `/console` with one unlock request, and a nonsense URL. At 360px the keys table scrolls inside its card and the page does not. If no browser is available, say so in the report.
- [ ] **Step 7: Commit** `feat: restyle the editor, mods and console pages`.

### Task 6: README and final checks

**Files:**
- Modify: `README.md`

- [ ] **Step 1: README.** Update the "Landing and sign-in" paragraph to describe the new landing page (hero with the two sign-in buttons, example card, feature cards, "How it works", mod-author section, footer) and the signed-out header's "Sign in with Steam" link. Change "badge" to "pill" where the README names the Demo badge. Add a short "Design" subsection: the Harbor look, tokens as CSS variables at the top of `client/src/styles.css`, the Manrope font loaded from Google Fonts in `client/index.html`, and that the mockups live in `docs/superpowers/specs/mockups/`. Correct any other sentence the restyle made untrue; change nothing else.
- [ ] **Step 2: Full check.** With the local database running, `npm test` at the repo root passes (server and client) and `npm run build` succeeds. `git diff --stat main -- server PROPOSAL.md` is empty for the whole branch.
- [ ] **Step 3: Commit** `docs: describe the Harbor design and the new landing page`.
