// Mods list (/mods): the mods you registered, then everyone else's.
import { Link } from 'react-router-dom';
import { useApiLoad } from '../lib/useApiLoad.js';

function ModList({ mods }) {
  return (
    // Same card look as the challenge cards in Browse.
    <ul className="card-grid">
      {mods.map((m) => (
        <li key={m.id} className="card">
          <h3 className="challenge-item-name"><Link to={`/mods/${m.id}`}>{m.name}</Link></h3>
          <p className="muted">
            for {m.parentGame.name} · by {m.authorName} · {m.achievementCount} {m.achievementCount === 1 ? 'achievement' : 'achievements'}
          </p>
          {m.description !== '' && <p>{m.description}</p>}
          {m.linked && <p className="pill-list challenge-item-row"><span className="pill">Linked</span></p>}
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
      <h1 className="page-title">Mods</h1>
      <p className="challenge-page-action"><Link className="button" to="/mods/new">Register a mod</Link></p>

      {error && (
        <>
          <p className="error" role="alert">{error}</p>
          <button type="button" onClick={reload}>Try again</button>
        </>
      )}
      {!error && data === null && <p role="status">Loading mods…</p>}
      {data !== null && (
        <>
          <h2 className="section-title">My mods</h2>
          {mine.length === 0 ? <p className="muted">You have not registered any mods yet.</p> : <ModList mods={mine} />}
          <h2 className="section-title">All mods</h2>
          {others.length === 0 ? <p className="muted">No other mods yet.</p> : <ModList mods={others} />}
        </>
      )}
    </section>
  );
}
