// The Library: every owned game with its completion, plus the buttons that sync from Steam.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import GameCard from '../components/GameCard.jsx';
import { completionPercent } from '../lib/format.js';
import useBulkSync, { PRIVATE_ACHIEVEMENTS_MESSAGE } from '../lib/useBulkSync.js';

const PRIVATE_GAMES_MESSAGE =
  'Steam did not share your games list. In Steam, open Edit Profile → Privacy Settings and set Game details to Public, then sync again.';

const SORTS = {
  name: 'Name',
  played: 'Most played',
  high: 'Highest completion',
  low: 'Lowest completion',
};

// Returns a new sorted array. Games never synced have no completion, so they go last in both
// completion sorts.
function sortGames(games, sort) {
  const byName = (a, b) => a.name.localeCompare(b.name);
  const percent = (g) => completionPercent(g.unlockedCount, g.achievementCount);
  const copy = [...games];
  if (sort === 'played') return copy.sort((a, b) => b.playtimeMinutes - a.playtimeMinutes || byName(a, b));
  if (sort === 'high' || sort === 'low') {
    const direction = sort === 'high' ? -1 : 1;
    return copy.sort((a, b) => {
      if ((a.lastSyncedAt === null) !== (b.lastSyncedAt === null)) return a.lastSyncedAt === null ? 1 : -1;
      return direction * (percent(a) - percent(b)) || byName(a, b);
    });
  }
  return copy.sort(byName);
}

export default function Library() {
  const { user, refresh } = useAuth();
  const [data, setData] = useState(null); // { librarySyncedAt, games }
  const [loadError, setLoadError] = useState(null);
  const [reloadCount, setReloadCount] = useState(0);
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState('name');
  const [libraryBusy, setLibraryBusy] = useState(false);
  const [libraryMessage, setLibraryMessage] = useState(null); // { text, error }
  const [gameBusyId, setGameBusyId] = useState(null);
  const [gameErrors, setGameErrors] = useState({}); // appId -> message

  // Copy one game's fresh counts from a sync response into the list.
  function applyGameResult(appId, result) {
    setData((current) => ({
      ...current,
      games: current.games.map((g) =>
        g.appId === appId
          ? { ...g, achievementCount: result.achievementCount, unlockedCount: result.unlockedCount, lastSyncedAt: new Date().toISOString() }
          : g,
      ),
    }));
  }

  const bulk = useBulkSync({ onGameSynced: applyGameResult, onUnauthorized: refresh });

  // Load the list on mount and whenever reloadCount changes (Try again, after Sync library).
  useEffect(() => {
    let cancelled = false; // the page may unmount before the response arrives
    api('/games')
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401) refresh();
        else setLoadError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadCount]); // refresh is only called here, never a reason to reload

  const busy = libraryBusy || bulk.running || gameBusyId !== null;

  async function syncLibrary() {
    setLibraryBusy(true);
    setLibraryMessage(null);
    try {
      const result = await api('/sync', { method: 'POST' });
      if (result.isPrivate) setLibraryMessage({ text: PRIVATE_GAMES_MESSAGE, error: false });
      setReloadCount((n) => n + 1);
    } catch (err) {
      if (err.status === 401) refresh();
      else setLibraryMessage({ text: err.message, error: true });
    }
    setLibraryBusy(false);
  }

  async function syncOneGame(appId) {
    setGameBusyId(appId);
    setGameErrors((errors) => ({ ...errors, [appId]: null }));
    try {
      const result = await api(`/sync/${appId}`, { method: 'POST' });
      if (result.isPrivate) setGameErrors((errors) => ({ ...errors, [appId]: PRIVATE_ACHIEVEMENTS_MESSAGE }));
      else applyGameResult(appId, result);
    } catch (err) {
      if (err.status === 401) refresh();
      else setGameErrors((errors) => ({ ...errors, [appId]: err.message }));
    }
    setGameBusyId(null);
  }

  function syncAchievements() {
    // Only games that were played can have unlocks; never-synced ones go first.
    const todo = data.games
      .filter((g) => g.playtimeMinutes > 0)
      .sort((a, b) => (a.lastSyncedAt === null ? 0 : 1) - (b.lastSyncedAt === null ? 0 : 1));
    bulk.start(todo);
  }

  if (loadError) {
    return (
      <section>
        <h1>Library</h1>
        <p className="error" role="alert">{loadError}</p>
        <button type="button" onClick={() => { setLoadError(null); setReloadCount((n) => n + 1); }}>
          Try again
        </button>
      </section>
    );
  }
  if (data === null) {
    return (
      <section>
        <h1>Library</h1>
        <p>Loading your library…</p>
      </section>
    );
  }

  // Derived during render, not stored: it always matches the list, filter, and sort.
  const needle = filter.trim().toLowerCase();
  const shown = sortGames(data.games.filter((g) => g.name.toLowerCase().includes(needle)), sort);
  const firstRun = !user.isDemo && data.librarySyncedAt === null;

  return (
    <section>
      <h1>Library</h1>

      {user.isDemo ? (
        <p className="muted">
          The demo account uses sample data. Sample games arrive with the seed data in a later build step.
        </p>
      ) : (
        <div className="toolbar">
          {firstRun && (
            <div className="panel">
              <h2>Sync your Steam library to get started</h2>
            </div>
          )}
          <div className="button-row">
            <button type="button" onClick={syncLibrary} disabled={busy}>
              {libraryBusy ? 'Syncing…' : 'Sync library'}
            </button>
            {!firstRun && (
              <button type="button" onClick={syncAchievements} disabled={busy || data.games.length === 0}>
                Sync achievements
              </button>
            )}
            {bulk.running && (
              <button type="button" className="secondary" onClick={bulk.stop}>Stop</button>
            )}
          </div>
          {libraryMessage && (
            <p className={libraryMessage.error ? 'error' : 'muted'} role="alert">{libraryMessage.text}</p>
          )}
          {/* Always rendered with a fixed height so the grid does not jump when text appears. */}
          <p className="sync-status" role="status" aria-live="polite">
            {bulk.progress && `Syncing ${bulk.progress.done} of ${bulk.progress.total}: ${bulk.progress.name}`}
            {bulk.summary && !bulk.summary.error && bulk.summary.text}
          </p>
          {bulk.summary?.error && <p className="error" role="alert">{bulk.summary.text}</p>}
          {bulk.summary?.sawPrivate && <p className="muted">{PRIVATE_ACHIEVEMENTS_MESSAGE}</p>}
        </div>
      )}

      {data.games.length > 0 && (
        <>
          <div className="controls">
            <label>
              Filter by name
              <input type="text" value={filter} onChange={(e) => setFilter(e.target.value)} />
            </label>
            <label>
              Sort by
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                {Object.entries(SORTS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <p className="muted">Showing {shown.length} of {data.games.length} games</p>
          </div>
          <ul className="game-grid">
            {shown.map((game) => (
              <GameCard
                key={game.appId}
                game={game}
                canSync={!user.isDemo}
                busy={busy}
                syncing={gameBusyId === game.appId}
                error={gameErrors[game.appId]}
                onSync={syncOneGame}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
