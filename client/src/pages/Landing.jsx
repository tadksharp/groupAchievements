// Public landing page: Steam sign-in link and demo login button.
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

  async function handleDemo() {
    setBusy(true);
    setError(null);
    try {
      await loginDemo();
      navigate('/library');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <section>
      <h1>Achievement Challenges</h1>
      <p>
        Sync your Steam achievements, build challenges (curated, shareable sets of achievements
        that can span multiple games), and earn custom mod achievements that mod authors define
        through a public API.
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
        <button type="button" onClick={handleDemo} disabled={busy}>
          Try the demo account
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
