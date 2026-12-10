// Lets the user pick one of their games, search its achievements and add them to the challenge.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import AchievementRow from './AchievementRow.jsx';

export const MAX_ITEMS = 100; // same limit the server enforces

export default function AchievementPicker({ selectedIds, onAdd }) {
  const { refresh } = useAuth();
  const [games, setGames] = useState(null); // null = still loading
  const [appId, setAppId] = useState(''); // '' = no game chosen
  const [game, setGame] = useState(null); // { game, achievements } for the chosen game, null while loading
  const [search, setSearch] = useState('');
  const [error, setError] = useState(null);

  // The game list is loaded once.
  useEffect(() => {
    let cancelled = false;
    api('/games')
      .then((result) => { if (!cancelled) setGames(result.games.filter((g) => g.achievementCount > 0)); })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401) refresh();
        setError(err.message);
      });
    return () => { cancelled = true; };
  }, []); // refresh is only called here, never a reason to reload

  // Each time another game is chosen, load its achievements.
  useEffect(() => {
    setGame(null);
    if (appId === '') return;
    let cancelled = false; // ignore a slow answer for a game the user already left
    api(`/games/${appId}`)
      .then((result) => { if (!cancelled) setGame(result); })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401) refresh();
        setError(err.message);
      });
    return () => { cancelled = true; };
  }, [appId]);

  function choose(e) {
    setAppId(e.target.value);
    setSearch('');
    setError(null);
  }

  if (games === null && error === null) return <p>Loading your games…</p>;
  if (games === null) return <p className="error" role="alert">{error}</p>;
  if (games.length === 0) {
    return (
      <p className="muted">
        Your library has no games with achievements yet. Sync your games on the <Link to="/library">Library page</Link> first.
      </p>
    );
  }

  const full = selectedIds.length >= MAX_ITEMS;
  const needle = search.trim().toLowerCase();
  // Derived during render, not stored.
  const shown = game === null ? [] : game.achievements.filter((a) => a.name.toLowerCase().includes(needle));

  return (
    <div>
      <div className="controls">
        <label>
          Game
          <select value={appId} onChange={choose}>
            <option value="">Choose a game…</option>
            {games.map((g) => <option key={g.appId} value={g.appId}>{g.name}</option>)}
          </select>
        </label>
        {game !== null && (
          <label>
            Search by name
            <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
        )}
      </div>
      {full && <p className="muted">A challenge can have at most {MAX_ITEMS} achievements.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {appId !== '' && game === null && !error && <p>Loading achievements…</p>}
      {game !== null && shown.length === 0 && <p className="muted">No achievements match.</p>}
      {shown.length > 0 && (
        <ul className="achievement-list picker-results">
          {shown.map((a) => {
            const added = selectedIds.includes(a.id);
            const add = { achievementId: a.id, note: '', name: a.name, iconUrl: a.iconUrl, gameName: game.game.name };
            return (
              <AchievementRow
                key={a.id}
                achievement={a}
                action={
                  <button type="button" disabled={added || full} onClick={() => onAdd(add)}>
                    {added ? 'Added' : 'Add'}
                  </button>
                }
              />
            );
          })}
        </ul>
      )}
    </div>
  );
}
