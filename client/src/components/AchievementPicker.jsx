// Lets the user pick one of their games, search its achievements and add them to the challenge.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import AchievementRow from './AchievementRow.jsx';
import { DEMO_LIBRARY_MESSAGE } from '../lib/messages.js';
import { usesSampleData } from '../lib/user.js';

export const MAX_ITEMS = 100; // same limit the server enforces

export default function AchievementPicker({ selectedIds, onAdd }) {
  const { user, refresh } = useAuth();
  const [games, setGames] = useState(null); // null = still loading
  const [appId, setAppId] = useState(''); // '' = no game chosen
  const [game, setGame] = useState(null); // { game, achievements, modAchievements } for the chosen game, null while loading
  const [search, setSearch] = useState('');
  const [error, setError] = useState(null);
  const [reloadCount, setReloadCount] = useState(0);

  // The game list is loaded on mount and again when Try again is pressed.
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
  }, [reloadCount]); // refresh is only called here, never a reason to reload

  // Each time another game is chosen, load its achievements.
  useEffect(() => {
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
    setGame(null); // here, not in the effect, so the previous game's rows never show under the new selection
    setSearch('');
    setError(null);
  }

  if (games === null && error === null) return <p role="status">Loading your games…</p>;
  if (games === null) {
    return (
      <div>
        <p className="error" role="alert">{error}</p>
        <button type="button" onClick={() => { setError(null); setReloadCount((n) => n + 1); }}>Try again</button>
      </div>
    );
  }
  if (games.length === 0) {
    return (
      <p className="muted">
        {usesSampleData(user) ? DEMO_LIBRARY_MESSAGE : (
          <>Your library has no games with achievements yet. Sync your games on the <Link to="/library">Library page</Link> first.</>
        )}
      </p>
    );
  }

  const synced = game !== null && game.game.lastSyncedAt !== null; // this user's own sync, not just the shared list
  const full = selectedIds.length >= MAX_ITEMS;
  const needle = search.trim().toLowerCase();
  // Derived during render, not stored.
  const matches = (a) => a.name.toLowerCase().includes(needle);
  const shown = game === null ? [] : game.achievements.filter(matches);
  const shownMods = game === null ? [] : game.modAchievements.filter(matches);

  // modName is given for a mod achievement: its row is always "synced" and its item's game is the mod (as the server returns it).
  const renderRow = (a, modName) => {
    const added = selectedIds.includes(a.id);
    const add = { achievementId: a.id, note: '', name: a.name, iconUrl: a.iconUrl, gameName: modName ?? game.game.name };
    return (
      <AchievementRow
        key={a.id}
        achievement={a}
        synced={modName !== undefined || synced}
        showRarity={modName === undefined}
        action={
          <>
            {modName !== undefined && <span className="pill">Mod: {modName}</span>}
            <button type="button" className="compact" disabled={added || full} onClick={() => onAdd(add)}>
              {added ? 'Added' : 'Add'}
            </button>
          </>
        }
      />
    );
  };

  return (
    <div>
      <div className="controls">
        <label>
          Game
          <select value={appId} onChange={choose}>
            <option value="">Choose a game…</option>
            {games.map((g) => <option key={g.appId} value={g.appId}>{g.name}</option>)}
          </select>
          <span className="muted">Only games with synced achievements appear here.</span>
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
      {appId !== '' && game === null && !error && <p role="status">Loading achievements…</p>}
      {game !== null && shown.length === 0 && shownMods.length === 0 && <p className="muted">No achievements match.</p>}
      {shown.length + shownMods.length > 0 && (
        <ul className="card-grid picker-results">
          {/* Steam rows first, then mod rows */}
          {shown.map((a) => renderRow(a))}
          {shownMods.map((a) => renderRow(a, a.modName))}
        </ul>
      )}
    </div>
  );
}
