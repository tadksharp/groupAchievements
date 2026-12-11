// Mods list (/mods): the mods you registered, then everyone else's.
import { Link } from 'react-router-dom';
import { useApiLoad } from '../lib/useApiLoad.js';

function ModList({ mods }) {
  return (
    // achievement-list is reused only for its list reset (no bullets or padding); challenge-card does the styling
    <ul className="achievement-list challenge-list">
      {mods.map((m) => (
        <li key={m.id} className="challenge-card">
          <h3 className="challenge-name"><Link to={`/mods/${m.id}`}>{m.name}</Link></h3>
          <p className="muted">
            for {m.parentGame.name} · by {m.authorName} · {m.achievementCount} {m.achievementCount === 1 ? 'achievement' : 'achievements'}
          </p>
          {m.description !== '' && <p>{m.description}</p>}
          {m.linked && <span className="badge">Linked</span>}
        </li>
      ))}
    </ul>
  );
}

export default function Mods() {
  const { data, error, reload } = useApiLoad('/mods');
  const mine = data === null ? [] : data.mods.filter((m) => m.isOwner);
  const others = data === null ? [] : data.mods.filter((m) => !m.isOwner);

  return (
    <section>
      <h1>Mods</h1>
      <Link className="button" to="/mods/new">Register a mod</Link>

      {error && (
        <>
          <p className="error" role="alert">{error}</p>
          <button type="button" onClick={reload}>Try again</button>
        </>
      )}
      {!error && data === null && <p role="status">Loading mods…</p>}
      {data !== null && (
        <>
          <h2>My mods</h2>
          {mine.length === 0 ? <p className="muted">You have not registered any mods yet.</p> : <ModList mods={mine} />}
          <h2>All mods</h2>
          {others.length === 0 ? <p className="muted">No other mods yet.</p> : <ModList mods={others} />}
        </>
      )}
    </section>
  );
}
