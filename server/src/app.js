// Builds the Express app (no listen). dev.js and Vercel's index.js both import this.
import express from 'express';
import { loadUser } from './middleware/auth.js';
import authRouter from './routes/auth.js';
import syncRouter from './routes/sync.js';
import gamesRouter from './routes/games.js';
import browseRouter from './routes/browse.js';
import challengesRouter from './routes/challenges.js';
import invitesRouter from './routes/invites.js';
import membersRouter from './routes/members.js';
import ratingsRouter from './routes/ratings.js';
import commentsRouter from './routes/comments.js';
import modsRouter from './routes/mods.js';
import modKeysRouter from './routes/modKeys.js';
import linkTokensRouter from './routes/linkTokens.js';
import dashboardRouter from './routes/dashboard.js';
import leaderboardsRouter from './routes/leaderboards.js';
import demoRouter from './routes/demo.js';
import v1Router from './routes/v1.js';

const app = express();
app.disable('x-powered-by'); // do not advertise the framework

// The default 100 kB limit is too small for 100 items with 500-character non-ASCII notes (a 413).
app.use(express.json({ limit: '1mb' }));
// The public mod API comes before loadUser: it never uses the session, so a game's request does no session lookup.
app.use('/api', v1Router); // authenticated by key + token headers, not by the session
app.use(loadUser); // sets req.user (or null) on every other request

app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

// ---- Mount routers here (above the 404 handler) ----
app.use('/api', authRouter);
app.use('/api', syncRouter);
app.use('/api', gamesRouter);
app.use('/api', browseRouter); // before challengesRouter: /challenges/filters must not match /challenges/:id
app.use('/api', challengesRouter);
app.use('/api', invitesRouter); // /invites/* and /challenges/:id/invite: no existing route matches either
app.use('/api', membersRouter); // /challenges/:id/members: no existing route matches it
app.use('/api', ratingsRouter); // /challenges/:id/rating: no existing route matches it
app.use('/api', commentsRouter); // /challenges/:id/comments: no existing route matches it
app.use('/api', dashboardRouter); // /dashboard: no existing route matches it
app.use('/api', leaderboardsRouter); // /leaderboards: no existing route matches it
app.use('/api', demoRouter);
app.use('/api', modsRouter);
app.use('/api', modKeysRouter);
app.use('/api', linkTokensRouter);

// Anything else under /api is unknown: answer with JSON, not Express's HTML page.
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Express recognizes error handlers by their four arguments, so `next` must stay.
app.use((err, req, res, next) => {
  // Errors on the public mod API (bad JSON, too large) must not be cached either; the v1 router never got to set this.
  if (/^\/api\/v1(\/|\?|$)/.test(req.originalUrl)) res.set('Cache-Control', 'no-store');
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON' });
  }
  // Express gives client mistakes (bad percent-escape in a URL, oversized body) a 4xx status. Not our bug: no log.
  if (Number.isInteger(err.status) && err.status >= 400 && err.status <= 499) {
    return res.status(err.status).json({ error: 'Bad request' });
  }
  // Log details on the server only; never leak err.message to the client.
  console.error(err);
  res.status(500).json({ error: 'Something went wrong' });
});

export default app;
