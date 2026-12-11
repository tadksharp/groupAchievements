// Route guard: signed-in users see the nested page, everyone else is sent to the landing page.
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';

export default function RequireAuth() {
  const { user, loading } = useAuth();

  // Wait for /api/me first, otherwise a refresh on /library would bounce signed-in users away.
  if (loading) return <p role="status">Loading…</p>;
  if (!user) return <Navigate to="/" replace />;
  return <Outlet />;
}
