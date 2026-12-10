# Achievement Challenge Platform

A web app where players sync their Steam achievements and build shareable challenges that can span multiple games. Mod authors can also define custom achievements through a public API and reward players for finishing their content.

## Prerequisites

- Node 22+
- PostgreSQL

## Setup

1. `npm install`
2. Copy `.env.example` to `.env` and fill in the values.
3. Create two databases: `groupachievements` (dev) and `groupachievements_test` (tests).
4. `npm run migrate`
5. In two terminals, run `npm run server-dev` and `npm run client-dev`.
6. Open http://localhost:5173

## Scripts

| Script | What it does |
| --- | --- |
| `npm run client-dev` | Vite dev server for the React app (port 5173, proxies `/api` to the server) |
| `npm run server-dev` | Express API with auto-restart (port 3000) |
| `npm run migrate` | Applies new SQL files from `server/migrations/` |
| `npm run seed` | Loads demo data (arrives in build step 6) |
| `npm test` | Runs the server tests against the test database |
| `npm run build` | Builds the client into `client/dist/` |

## Environment variables

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string (Neon pooled URL in production) |
| `TEST_DATABASE_URL` | Test database; its name must end in `_test` |
| `STEAM_API_KEY` | Steam Web API key (server-side only) |
| `SESSION_SECRET` | Long random string for session security |
| `APP_URL` | Public URL of the site, e.g. `http://localhost:5173` |

## Schema

See `server/migrations/`.
