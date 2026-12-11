// Shared page frame: header with app name, nav and user info, then the current page via <Outlet />.
import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [signOutError, setSignOutError] = useState(null);

  async function handleSignOut() {
    setSignOutError(null);
    try {
      await logout();
      navigate('/');
    } catch (err) {
      setSignOutError(err.message);
    }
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
              <button type="button" className="secondary" onClick={handleSignOut}>
                Sign out
              </button>
            </div>
          )}
        </div>
        {signOutError && (
          <p className="error container" role="alert">{signOutError}</p>
        )}
      </header>
      <main className="container">
        <Outlet />
      </main>
    </>
  );
}
