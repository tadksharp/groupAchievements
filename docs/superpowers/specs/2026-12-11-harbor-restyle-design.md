# Harbor restyle and public landing page: design

Date: 2026-12-11. Status: awaiting approval.

Mockups (the visual source of truth): https://claude.ai/artifact/Y8smewMN9pkGLmTbC4soYq
Use the two "C · Harbor" boards: Challenge Detail and the landing page. Boards A and B were rejected.
The mockup source is also saved in the repo-external scratchpad; the plan will copy the exact colour and size values into its tasks so implementers do not need the link.

## Intent

The app works but looks unfinished: one flat stylesheet, default system font, every surface the same grey box. The owner wants the whole client restyled so it looks like a designed product, and wants `/` to be a real public landing page instead of one paragraph and two buttons.

## Goals

- Every existing page and component uses the Harbor look.
- `/` becomes a full landing page for signed-out visitors.
- The result still reads well on a phone-width screen.

## Non-goals

- No signed-in dashboard or home view. The owner called that "a separate entity"; it is not part of this work.
- No server, API, schema or route changes. No new views beyond the rebuilt landing page.
- No light theme, no theme switcher.
- No new npm dependencies and no UI framework (CLAUDE.md).

## Anti-goals

- A "gamer" look: neon, glows, angular shapes, RGB gradients.
- A large progress ring. The owner rejected it; progress is always a number plus a horizontal bar.
- Losing behaviour while restyling: every loading, empty, error and disabled state that exists today must still appear and still be announced (`role="status"`, `role="alert"`, the progress bar's aria attributes).

## Constraints

- Plain CSS in the one global stylesheet `client/src/styles.css` (CLAUDE.md allows one global stylesheet or CSS modules; the project already uses the global file).
- The owner must be able to explain every line, so: CSS variables for all tokens, short comments per section, no clever selectors, no CSS nesting, no preprocessors.
- PROPOSAL.md is never edited. README.md is updated where it describes the look or the landing page.
- The existing client tests (`client/test/*.test.js`, pure logic) must stay green; `npm run build` in `client/` must succeed.

## Approaches considered

Three visual directions were mocked up on the same Challenge Detail page:

- **A · Graphite**: neutral near-black, Inter, hairline borders, one bordered list. Safest and densest; least character.
- **B · Almanac**: warm charcoal, serif headings, left sidebar, ledger rows. Most distinctive; needs a new layout and more care on form-heavy pages.
- **C · Harbor**: blue slate, Manrope, large radii, borderless filled cards, mint accent. Friendliest; costs some density.

**The owner picked C · Harbor**, minus the progress ring, plus a full public landing page.

How to build it (Claude's call, the owner handed over the how):

- Rewrite `styles.css` around a token set and adjust JSX markup/class names where the new layout needs it. Chosen: it keeps one stylesheet to explain and matches the current project.
- CSS modules per component: rejected, it would touch every file for no visible gain.
- A UI framework or Tailwind: ruled out by CLAUDE.md.

## Design

### Tokens (CSS variables on `:root`)

| Token | Value | Use |
|---|---|---|
| `--bg` | `#0f151c` | page ground, code blocks |
| `--surface` | `#17202a` | cards, panels, nav track, inputs |
| `--surface-2` | `#1e2a36` | panels nested inside a card, notes |
| `--raised` | `#22303d` | neutral pills, secondary buttons |
| `--raised-2` | `#2a3a49` | active nav tab, hover on raised |
| `--track` | `#2f4050` | progress bar track, input borders |
| `--text` | `#e9eef3` | primary text |
| `--text-2` | `#b4c2cf` | body copy on surfaces |
| `--muted` | `#9fb0c0` | meta text |
| `--accent` | `#6fdcb4` | primary buttons, progress fill, brand mark |
| `--accent-text` | `#8fe6c6` | links, "Unlocked" text |
| `--accent-surface` | `#1d3a33` | unlocked icon tile and pill background |
| `--danger` | a red that passes 4.5:1 on `--bg` and `--surface` | error text |
| `--danger-surface` | dark red tint | danger button background, with light text |

Text on `--accent` is `--bg` (dark on mint). All text must reach 4.5:1 contrast on its background.

Radii: 24px hero panels, 16-20px cards, 12px inner tiles and inputs, 999px buttons, pills and progress bars. Cards are filled, not outlined; separation comes from the surface colours.

Type: Manrope (weights 400, 500, 600, 700) loaded with a Google Fonts `<link>` plus `preconnect` in `client/index.html`, falling back to `system-ui`. Monospace stays the system stack. Page titles 32-40px/700 with slight negative tracking, section headings 20px/700, body 15px, meta 13-14px.

Focus: a visible 2px outline in `--accent-text` with offset on every interactive element.

### Shared components

- **Header**: brand mark (mint circle with a check) and name on the left. Signed in: the five nav links as pill tabs in a rounded `--surface` track, active tab `--raised-2`; on the right an initials avatar circle, the display name, the Demo pill and a Sign out pill button. Signed out: only the brand and a "Sign in with Steam" link button. Wraps at narrow widths; no hamburger menu.
- **Buttons**: primary (mint, dark text, 700), secondary (`--raised`), danger. Minimum height 44px; compact 36px variant for buttons inside rows and tables. Disabled is dimmed with `not-allowed`.
- **Pills** replace `.badge`: neutral, accent (Unlocked, Completed) and plain tag.
- **Progress**: label and "x of y" above a 10px rounded bar; a large percentage only on Challenge Detail's hero panel.
- **Cards**: game, challenge, achievement, console entry and panel all share the card recipe.
- **Forms**: labels above inputs; inputs on `--surface` with a `--track` border, 12px radius, 44px tall; forms sit in a card with a max width of about 640px.
- **Tables** (API keys): card-wrapped, row dividers in `--raised`, horizontal scroll box at phone width.
- **Messages**: error text keeps `role="alert"`; errors that stand alone on a page sit in a tinted box; loading text is muted.

### Pages

Each page keeps its content, behaviour and data exactly; only arrangement and style change.

- **Challenge Detail**: as mocked. Hero card with back link, title, quote, meta pills, action buttons and a nested progress panel (percentage, "3 of 5 unlocked", bar, joined date). Achievements in a responsive card grid; unlocked rows have a mint check tile, locked rows a grey lock tile, when the achievement has no icon image. Real Steam icons, when present, are shown in the tile, greyscale when locked as today.
- **Library**: page title, sync panel as a card, filter/sort controls in one row, game cards in a grid with icon, name, playtime, bar and a compact Sync button.
- **Game Detail**: hero card with icon, name, completion bar and sync; achievement cards below, same recipe as Challenge Detail rows.
- **Challenge Browse / My challenges**: filter bar in a card; challenge cards in a grid with title, creator, pills for facts and tags, and the progress bar when joined.
- **Challenge Editor, New Mod, Mod Detail**: form cards; item lists as cards with compact buttons.
- **Mods**: mod cards; link-token and secret boxes as accent-outlined cards with a monospace field.
- **Test Console**: form card and log entries as cards with `--bg` code blocks.
- **Not Found / server-unreachable**: centred card with a title, one line and a button.

### Landing page (`/`)

Rebuilt `Landing.jsx`, as mocked, top to bottom:

1. **Hero**: headline "Turn your achievements into challenges.", one supporting sentence, "Sign in with Steam" (primary, still a plain `<a href="/api/auth/steam">`) and "Try the demo account" (secondary), and the line "The demo account comes with sample games and challenges. No Steam account needed." Beside it, a static example challenge card (title, facts, progress bar, three achievement rows). It is decoration built from hard-coded sample text, not live data, and is marked so screen readers know it is an example.
2. **Three feature cards**: Sync your Steam library; Build and share challenges; Earn mod achievements. Each has a small inline SVG icon.
3. **How it works**: three numbered steps: sign in with Steam, sync a game, join or build a challenge.
4. **For mod authors**: a card with a short explanation and the `POST /api/v1/unlock` curl example from the README.
5. **Footer**: "Achievement Challenges · a CS 2610 project" and "Not affiliated with Valve or Steam."

All existing landing behaviour stays: the loading state, the redirect to `/library` when signed in, the `?error=steam_login_failed` message, the demo button's busy and error states. The landing page uses the full page width for its sections (inner content capped at 1160px), so `Layout` must allow a page to opt out of the narrow container or the container is widened for all pages to 1160px (builder's choice).

No invented numbers, testimonials or logos anywhere on the page.

## Where the mockups and this document disagree

These are Claude's calls, made after a builder review of this document; the owner can overrule any of them.

- **Wording.** The mockups set the look, not the copy. Existing strings and the existing date format (`formatDate`) stay as they are, with two exceptions the design names: the hero progress panel reads "x of y unlocked" beside a separate percentage, and the challenge facts (creator, difficulty, joined count) become separate pills instead of one dotted line. The creator's note keeps its current text with no added prefix. Sample text in the mockups (game names, "Edit challenge") is not a copy change.
- **States the mockup does not show.** Everything Challenge Detail shows today stays and is placed by the builder: the Join state, the "Completed on" pill, the sync/demo explanation, the private-leave warning, the empty state, the refresh-failed notice and the action error. The same holds for every other page.
- **Values.** The token table wins wherever it names a role. Secondary buttons are `--raised` with `--raised-2` on hover. Button heights are 44px and the 36px compact variant; Sign out is a compact secondary button.
- **Two more tokens.** `--pill-text: #c9d6e2` (pill and code text) and `--accent-hover: #c2f3e1` (link hover).
- **Landing-only exceptions.** The hero headline is 54px (scaling down on phones) and the example card has a soft drop shadow. Nothing else uses either.
- **Pills.** Two kinds only, neutral and accent; tags are neutral pills.
- **Curl example.** Use the README's full version with the production host, not the mockup's shortened path.

## Left to the builder

- Exact class names, and how the stylesheet is sectioned.
- Exact spacing values and breakpoints, guided by the mockups.
- The danger colour values, within the contrast rule.
- The inline SVG icon paths (simple stroke icons; no icon library).
- Whether small presentational components (for example a `Pill`) are worth extracting.

## Verification

- `npm test` at the root and `npm run build` in `client/` pass.
- Every route is opened in a browser at desktop and phone width, signed out and signed in with the demo account, and checked against the mockups: `/`, `/library`, a game, `/challenges`, a challenge, `/challenges/mine`, the editor, `/mods`, a mod, `/mods/new`, `/console`, and a not-found URL.
- Keyboard pass: every control reachable with Tab and showing a focus ring.
