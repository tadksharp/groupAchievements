// Shared page frame: header with app name, nav and user info, then the current page via <Outlet />.
import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';

export default function Layout() {
  const { user, error, loading, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const [signOutError, setSignOutError] = useState(null);
  const [signingOut, setSigningOut] = useState(false);
  const [retrying, setRetrying] = useState(false);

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
          <span className="brand">Achievement Challenges</span>
          {user && (
            <div className="header-user">
              <nav>
                <NavLink to="/library">Library</NavLink>
                <NavLink to="/challenges" end>Challenges</NavLink>
                <NavLink to="/challenges/mine">My challenges</NavLink>
                <NavLink to="/mods">Mods</NavLink>
                <NavLink to="/console">Test console</NavLink>
              </nav>
              <span className="user-name">{user.displayName}</span>
              {user.isDemo && <span className="badge">Demo</span>}
              <button type="button" className="secondary" onClick={handleSignOut} disabled={signingOut}>
                {signingOut ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          )}
        </div>
        {signOutError && (
          <p className="error container" role="alert">{signOutError}</p>
        )}
      </header>
      <main className="container">
        {/* The first /api/me failed, so we do not know whether anyone is signed in: say so instead of a wrong page. */}
        {!loading && !user && error ? (
          <section>
            <h1>Something went wrong</h1>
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
