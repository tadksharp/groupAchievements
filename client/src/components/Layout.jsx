// Shared page frame: header with app name, nav and user info, then the current page via <Outlet />.
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import { initials } from '../lib/format.js';
import { savePendingInvite, takePendingInvite } from '../lib/pendingInvite.js';
import { usesSampleData } from '../lib/user.js';

export default function Layout() {
  const { user, error, loading, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [signOutError, setSignOutError] = useState(null);
  const [signingOut, setSigningOut] = useState(false);
  const [retrying, setRetrying] = useState(false);

  // Steam sends a returning invitee to /home. Once a user is known, a token stored before the
  // trip to Steam is taken (which removes it, so this runs at most once per token) and the visitor goes back to the invite.
  useEffect(() => {
    if (!user) return;
    const token = takePendingInvite();
    if (token) navigate('/invite#' + token, { replace: true });
  }, [user, navigate]);

  async function handleSignOut() {
    setSignOutError(null);
    setSigningOut(true);
    try {
      await logout();
      navigate('/');
    } catch (err) {
      setSignOutError(err.message);
    }
    setSigningOut(false);
  }

  async function retry() {
    setRetrying(true);
    await refresh(); // clears the error on success, sets it again on failure
    setRetrying(false);
  }

  return (
    <>
      <header className="site-header">
        <div className="container header-inner">
          <Link to={user ? '/home' : '/'} className="brand">
            <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="11" fill="var(--accent)" />
              <path d="M7 12.5l3.5 3.5L17 9" fill="none" stroke="var(--bg)" strokeWidth="2.6" />
            </svg>
            Achievement Challenges
          </Link>
          {user && (
            <>
              <nav className="nav-tabs">
                <NavLink to="/home">Home</NavLink>
                <NavLink to="/library">Library</NavLink>
                <NavLink to="/challenges" end>Challenges</NavLink>
                <NavLink to="/challenges/mine">My challenges</NavLink>
                <NavLink to="/leaderboards">Leaderboards</NavLink>
                <NavLink to="/mods">Mods</NavLink>
                <NavLink to="/console">Test console</NavLink>
              </nav>
              <div className="header-user">
                <span className="avatar" aria-hidden="true">{initials(user.displayName)}</span>
                <span className="user-name">{user.displayName}</span>
                {usesSampleData(user) && <span className="pill">Demo</span>}
                <button type="button" className="secondary compact" onClick={handleSignOut} disabled={signingOut}>
                  {signingOut ? 'Signing out…' : 'Sign out'}
                </button>
              </div>
            </>
          )}
          {!user && !loading && (
            // On the invite page the token is in the address; store it first (as the page's own button does) so the invite survives the trip to Steam.
            <a
              className="button secondary compact header-signin"
              href="/api/auth/steam"
              onClick={() => { if (location.pathname === '/invite') savePendingInvite(location.hash.slice(1)); }}
            >
              Sign in with Steam
            </a>
          )}
        </div>
        {signOutError && (
          <p className="error container" role="alert">{signOutError}</p>
        )}
      </header>
      <main className="container">
        {/* The first /api/me failed, so we do not know whether anyone is signed in: say so instead of a wrong page. */}
        {!loading && !user && error ? (
          <section className="notice not-found">
            <h1 className="page-title">Something went wrong</h1>
            <p className="error" role="alert">Could not reach the server.</p>
            <button type="button" onClick={retry} disabled={retrying}>{retrying ? 'Trying…' : 'Try again'}</button>
          </section>
        ) : (
          <Outlet />
        )}
      </main>
    </>
  );
}
