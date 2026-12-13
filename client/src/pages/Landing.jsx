// Public landing page: hero with Steam sign-in link, demo login button and an example challenge card,
// then feature cards, how-it-works steps, a mod-author section and a footer.
import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';

export default function Landing() {
  const { user, loading, loginDemo } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // The server sends failed Steam logins back here with ?error=steam_login_failed.
  const steamFailed = searchParams.get('error') === 'steam_login_failed';

  // Wait for /api/me first, so a signed-in visitor never sees this page flash before being sent on.
  if (loading) return <p role="status">Loading…</p>;
  // Already signed in: skip the landing page.
  if (user) return <Navigate to="/library" replace />;

  // persona is undefined for Demo Player, or 'author' | 'player' | 'rival' for a sample player.
  async function handleDemo(persona) {
    setBusy(true);
    setError(null);
    try {
      await loginDemo(persona);
      navigate('/library');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <section className="landing-hero">
        <div className="landing-hero-text">
          <h1 className="landing-title">Turn your achievements into challenges.</h1>
          <p className="landing-lead">
            Sync your Steam achievements, build curated sets that span several games, and share
            them for other players to finish.
          </p>
          {steamFailed && (
            <p className="error" role="alert">
              Steam sign-in did not complete. Please try again, or use the demo account.
            </p>
          )}
          <div className="button-row">
            {/* A plain link, not fetch or a router Link: OpenID sends the whole browser to Steam
                and back, so this is the one intentional full-page navigation. */}
            <a className="button" href="/api/auth/steam">Sign in with Steam</a>
            <button type="button" className="secondary" onClick={() => handleDemo()} disabled={busy}>
              Try the demo account
            </button>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <p className="muted">
            The demo account comes with sample games and challenges. No Steam account needed.
          </p>
          <p className="muted landing-sample-label">Or sign in as a sample player:</p>
          <div className="button-row landing-sample-row">
            <button type="button" className="secondary compact" onClick={() => handleDemo('author')} disabled={busy}>
              Sample Author
            </button>
            <button type="button" className="secondary compact" onClick={() => handleDemo('player')} disabled={busy}>
              Sample Player
            </button>
            <button type="button" className="secondary compact" onClick={() => handleDemo('rival')} disabled={busy}>
              Sample Rival
            </button>
          </div>
        </div>

        {/* One description for the whole fake card, so screen readers do not read made-up content. */}
        <div
          className="landing-example"
          role="img"
          aria-label="Example of a challenge: The Long Weekend, 3 of 5 achievements unlocked"
        >
          <div className="card landing-example-card">
            <div className="landing-example-head">
              <span className="landing-example-title">The Long Weekend</span>
              <span className="pill">Difficulty 3 / 5</span>
            </div>
            <p className="muted">5 achievements · 3 games · 12 joined</p>
            <div className="landing-example-progress-label">
              <span>Your progress</span>
              <span>3 of 5</span>
            </div>
            <div className="progress">
              <div className="progress-fill" style={{ width: '60%' }} />
            </div>
            <ul className="landing-example-list">
              <li className="landing-mini">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2.6" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                <span className="landing-mini-name">First Harvest</span>
                <span className="landing-mini-game">Hollow Orchard</span>
              </li>
              <li className="landing-mini">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2.6" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                <span className="landing-mini-name">Night Shift</span>
                <span className="landing-mini-game">Starlane Freight</span>
              </li>
              <li className="landing-mini">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="2" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
                <span className="landing-mini-name landing-mini-locked">Dead Reckoning</span>
                <span className="landing-mini-game">Starlane Freight</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section className="landing-section landing-features">
        <div className="card">
          <span className="landing-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" aria-hidden="true"><path d="M20 12a8 8 0 0 1-14 5.3M4 12a8 8 0 0 1 14-5.3" /><path d="M18 3v4h-4M6 21v-4h4" /></svg>
          </span>
          <h2 className="landing-card-title">Sync your Steam library</h2>
          <p className="landing-card-text">Pull in your games and achievements, with how rare each one is, and see your completion for every game in one place.</p>
        </div>
        <div className="card">
          <span className="landing-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" aria-hidden="true"><path d="M4 6h10M4 12h10M4 18h6" /><path d="M17 15l2 2 3-4" /></svg>
          </span>
          <h2 className="landing-card-title">Build and share challenges</h2>
          <p className="landing-card-text">Pick achievements from any of your games, put them in order, add notes, and publish the set for others to join.</p>
        </div>
        <div className="card">
          <span className="landing-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" aria-hidden="true"><path d="M9 4H5a1 1 0 0 0-1 1v4a2 2 0 1 1 0 4v6a1 1 0 0 0 1 1h5a2 2 0 1 1 4 0h5a1 1 0 0 0 1-1v-5a2 2 0 1 0 0-4V5a1 1 0 0 0-1-1h-6a2 2 0 1 0-4 0z" /></svg>
          </span>
          <h2 className="landing-card-title">Earn mod achievements</h2>
          <p className="landing-card-text">Mods can define their own achievements. Link a mod once and its unlocks count toward your challenges.</p>
        </div>
      </section>

      <section className="landing-section">
        <h2 className="landing-heading">How it works</h2>
        <ol className="landing-steps">
          <li>
            <span className="landing-step-number">1</span>
            <div>
              <h3 className="landing-step-title">Sign in with Steam</h3>
              <p className="landing-card-text">Steam confirms who you are. This site never sees your password.</p>
            </div>
          </li>
          <li>
            <span className="landing-step-number">2</span>
            <div>
              <h3 className="landing-step-title">Sync a game</h3>
              <p className="landing-card-text">Choose a game in your library to load its achievements and your unlocks.</p>
            </div>
          </li>
          <li>
            <span className="landing-step-number">3</span>
            <div>
              <h3 className="landing-step-title">Join or build a challenge</h3>
              <p className="landing-card-text">Browse public challenges, or make your own. Progress updates each time you sync.</p>
            </div>
          </li>
        </ol>
      </section>

      <section className="landing-section">
        <div className="card card-hero landing-mods">
          <div className="landing-mods-text">
            <span className="pill">For mod authors</span>
            <h2 className="landing-heading landing-mods-heading">Add achievements to your mod with one request</h2>
            <p className="landing-card-text">Register your mod, define its achievements, and create an API key. Players link their account with a token, and your mod reports unlocks over HTTP.</p>
          </div>
          <pre className="landing-code">{`curl -X POST https://group-achievements.vercel.app/api/v1/unlock \\
  -H "Authorization: Bearer modkey_YOUR_KEY" \\
  -H "X-Link-Token: link_YOUR_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"achievement":"FIRST_JUMP"}'`}</pre>
        </div>
      </section>

      <footer className="landing-footer">
        <span>Achievement Challenges · a CS 2610 project</span>
        <span>Not affiliated with Valve or Steam.</span>
      </footer>
    </>
  );
}
