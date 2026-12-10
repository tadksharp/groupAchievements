// Library page placeholder; real game list arrives after Steam sync is built.
import { useAuth } from '../auth/AuthContext.jsx';

export default function Library() {
  const { user } = useAuth();

  return (
    <section>
      <h1>Library</h1>
      <p>Welcome, {user.displayName}.</p>
      <p>Your games will appear here after the first sync.</p>
    </section>
  );
}
