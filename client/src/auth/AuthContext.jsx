// Holds the signed-in user for the whole app. Components read it with useAuth().
import { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // The session lives in an httpOnly cookie that JavaScript cannot read,
  // so on page load we ask the server who we are.
  useEffect(() => {
    api('/me')
      .then((data) => setUser(data.user))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  // These rethrow so the calling page can show the message next to its own button.
  async function loginDemo() {
    const data = await api('/auth/demo', { method: 'POST' });
    setUser(data.user);
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    setUser(null);
  }

  // Re-ask the server who we are. A page calls this when an API answer is 401 (session expired):
  // user becomes null, so RequireAuth sends the visitor back to the landing page.
  async function refresh() {
    try {
      const data = await api('/me');
      setUser(data.user);
      setError(null); // a successful answer clears an earlier "could not reach the server"
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <AuthContext.Provider value={{ user, loading, error, loginDemo, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
