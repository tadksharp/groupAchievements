// Shared page frame: header with app name and nav, then the current page via <Outlet />.
import { NavLink, Outlet } from 'react-router-dom';

export default function Layout() {
  return (
    <>
      <header className="site-header">
        <div className="container header-inner">
          <span className="brand">Achievement Challenges</span>
          <nav>
            <NavLink to="/" end>Home</NavLink>
            <NavLink to="/library">Library</NavLink>
          </nav>
        </div>
      </header>
      <main className="container">
        <Outlet />
      </main>
    </>
  );
}
