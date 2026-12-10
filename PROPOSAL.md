# Final Project Proposal: Achievement Challenge Platform

## Project Overview
A web app where players sync their Steam achievements, build **challenges** (curated, shareable sets of achievements that can span multiple games), and earn **custom mod achievements** that mod authors define through a public API. Steam tracks only official achievements, one game at a time. It gives players no way to plan or share themed goals across games (e.g., "Soulslike Marathon: every ending in 3 games"), and mod authors have no way to reward players for finishing their custom content. This app does both.

## Features and Scope
**Core**
- Sign in with Steam (OpenID); sync owned games, achievement progress, and global unlock rates from the Steam Web API
- Library and game views: completion %, achievement rarity, filters (locked, rarest, hidden)
- Challenge editor: pick achievements from any of your games, reorder them, add a name, quote, tags, difficulty, and notes per item
- Browse public challenges by tag, game, or difficulty; join one and see your progress update on each sync
- Mod author dashboard: register a mod, define custom achievements, and create or revoke API keys
- Mod Achievement API: `POST /api/v1/unlock` and `GET /api/v1/status`, authenticated with a mod API key plus a player link token that the player generates in the app
- Mod test console: a page that simulates a mod calling the API, so the mod features can be graded without installing a game mod
- Demo account with seed data (including a sample mod), so the app can be fully used without a Steam account or with a private profile

**Stretch** (in priority order)
1. Ratings and comments on challenges
2. Leaderboards (rarity-weighted score, fastest challenge completions)
3. AI challenge suggestions from the player's library (Claude API)

**Scope:** This is a solo project with a one-week build. The core is one outside integration (Steam), one public API with its own authentication, 8 views, and 12 tables. That is tight but achievable with heavy use of AI tools and daily work on the project. It is cut down from a much larger product idea: other platforms (Xbox, PlayStation, Epic, GOG), studio partnerships, and social features are left out or moved to stretch.

## Target Audience
Steam achievement hunters who want themed, shareable goals across games, especially in games with missable achievements or achievements tied to a single playthrough (soulslikes, RPGs).

## Team
Solo: Tad Sharp. I own design, implementation, and deployment.

## Technical Requirements
**Stack:** React SPA (Vite + React Router, client-side routing only) → Express JSON API → PostgreSQL. Hosted on Vercel, with Express running as serverless functions and Postgres on Neon. No substitutions.

**React views:** Landing/Sign-in · Library · Game Detail · Challenge Browse · Challenge Detail/Progress · Challenge Editor · Mod Dashboard · Mod Test Console

**Express endpoints (JSON):**
- Auth: `/api/auth/steam[/return]`, `/api/auth/demo`, `/api/auth/logout`, `/api/me`
- Data: `/api/sync[/:appId]`, `/api/games[/:appId]`
- Challenges: create/read/update/delete on `/api/challenges`, plus `/items` and `/join`
- Mods: create/read/update/delete on `/api/mods`, plus `/achievements`, `/keys`, and `/api/link-tokens`
- Public mod API: `POST /api/v1/unlock`, `GET /api/v1/status`

**Tables:**
- `users`
- `games` (Steam app or mod; a mod links to its parent game)
- `mods` (author → users, game → games)
- `api_keys` (mod → mods, stored as a hash, revoked_at)
- `link_tokens` (user → users, mod → mods, stored as a hash)
- `achievements` (game → games, source: `steam` or `mod`, api_name, name, hidden, global_pct)
- `user_games` (user → users, game → games, playtime)
- `user_achievements` (user → users, achievement → achievements, unlocked_at; unique per user and achievement)
- `challenges` (creator → users, name, quote, difficulty, public)
- `challenge_items` (challenge → challenges, achievement → achievements, position, note)
- `challenge_tags` (challenge → challenges, tag)
- `challenge_participants` (challenge → challenges, user → users, joined_at, completed_at)

**Meaningful database use:** The database is the core of the app. Steam data is copied into my own schema and joined with challenges that users create. Challenge progress, completion %, and rarity rankings are all join and aggregate queries. One `achievements` table holds both Steam and mod achievements, so a single challenge can mix them across games. A challenge counts as complete when the user has every one of its items unlocked. The unique constraint on `user_achievements` makes repeated unlock calls from mods safe (unlocking twice changes nothing).

## AI Use
- **Tools:** Claude Code as the main agent, with Claude chat for planning
- **Handed off:** scaffolding, migrations, create/read/update/delete endpoints, React components and styling, the Steam sync code, the test console, seed data
- **Verification:** I review every diff, test endpoints by hand, check the schema and queries in psql, test against my own Steam account, and send mod API calls with curl and from the test console
- **To learn:** OpenID sign-in, designing API-key authentication (keys stored only as hashes, keys can be revoked), serverless Express on Vercel
- **Risks / open questions:**
  - Mod unlocks are trust-based, because a key shipped inside a mod can be extracted by players. Per-mod keys, per-player tokens, rate limits, and the ability to revoke keys reduce abuse but cannot stop it.
  - Private Steam profiles return no data; the demo account covers grading.
  - Syncing a large library could hit serverless time limits, so sync runs one game at a time.
  - Steam limits each API key to 100k calls/day.
  - The one-week timeline means stretch goals are truly optional.

## Submission
Hosted: a live Vercel link plus the GitHub repository.
