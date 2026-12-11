// The signed-in user's own challenges, each linking to its editor.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';

export default function MyChallenges() {
  const { refresh } = useAuth();
  const [challenges, setChallenges] = useState(null); // null = still loading
  const [loadError, setLoadError] = useState(null);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    let cancelled = false; // the page may unmount before the response arrives
    api('/challenges/mine')
      .then((result) => {
        if (cancelled) return;
        setChallenges(result.challenges);
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401) refresh();
        setLoadError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadCount]); // refresh is only called here, never a reason to reload

  if (loadError) {
    return (
      <section>
        <h1>My challenges</h1>
        <p className="error" role="alert">{loadError}</p>
        <button type="button" onClick={() => { setLoadError(null); setReloadCount((n) => n + 1); }}>
          Try again
        </button>
      </section>
    );
  }
  if (challenges === null) {
    return (
      <section>
        <h1>My challenges</h1>
        <p>Loading your challenges…</p>
      </section>
    );
  }

  return (
    <section>
      <h1>My challenges</h1>
      <Link className="button" to="/challenges/new">New challenge</Link>
      {challenges.length === 0 && <p className="muted">You have not made any challenges yet.</p>}
      {challenges.length > 0 && (
        <ul className="achievement-list challenge-list">
          {challenges.map((c) => (
            <li key={c.id} className="challenge-card">
              <h2 className="challenge-name"><Link to={`/challenges/${c.id}/edit`}>{c.name}</Link></h2>
              {c.quote !== '' && <p className="muted">{c.quote}</p>}
              <p className="muted">
                Difficulty {c.difficulty} / 5 · {c.itemCount} {c.itemCount === 1 ? 'achievement' : 'achievements'} · {c.isPublic ? 'Public' : 'Private'}
              </p>
              {c.tags.length > 0 && (
                <p className="tag-list">
                  {c.tags.map((tag) => <span key={tag} className="badge">{tag}</span>)}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
