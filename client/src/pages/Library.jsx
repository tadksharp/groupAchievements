// The Library: every owned game with its completion, plus the buttons that sync from Steam.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import GameCard from '../components/GameCard.jsx';
import ResetSampleData from '../components/ResetSampleData.jsx';
import { SORTS, gamesToSync, sortGames } from '../lib/sortGames.js';
import { DEMO_LIBRARY_MESSAGE } from '../lib/messages.js';
import useBulkSync, { PRIVATE_ACHIEVEMENTS_MESSAGE } from '../lib/useBulkSync.js';
import { usesSampleData } from '../lib/user.js';

const PRIVATE_GAMES_MESSAGE =
  'Steam did not share your games list. In Steam, open Edit Profile → Privacy Settings and set Game details to Public, then sync again.';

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
        // Refresh the session, and also show the error, so a failed refresh never leaves "Loading" forever.
        if (err.status === 401) refresh();
        setLoadError(err.message);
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
      refresh(); // the sync stored the real Steam name and avatar; update the header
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
    bulk.start(gamesToSync(data.games));
  }

  if (loadError) {
    return (
      <section>
        <h1 className="page-title">Library</h1>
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
        <h1 className="page-title">Library</h1>
        <p role="status">Loading your library…</p>
      </section>
    );
  }

  // Derived during render, not stored: it always matches the list, filter, and sort.
  const needle = filter.trim().toLowerCase();
  const shown = sortGames(data.games.filter((g) => g.name.toLowerCase().includes(needle)), sort);
  const firstRun = !usesSampleData(user) && data.librarySyncedAt === null;

  return (
    <section>
      <h1 className="page-title">Library</h1>

      {usesSampleData(user) ? (
        <>
          {data.games.length === 0 && <p className="muted">{DEMO_LIBRARY_MESSAGE}</p>}
          {/* Every sample id changes in a reset, so reload the list instead of patching it. */}
          <ResetSampleData onDone={() => setReloadCount((n) => n + 1)} />
        </>
      ) : (
        <div className="card sync-card">
          {firstRun && <h2 className="sync-heading">Sync your Steam library to get started</h2>}
          <div className="button-row">
            <button type="button" onClick={syncLibrary} disabled={busy}>
              {libraryBusy ? 'Syncing…' : 'Sync library'}
            </button>
            {!firstRun && (
              <button type="button" onClick={syncAchievements} disabled={busy || gamesToSync(data.games).length === 0}>
                Sync achievements
              </button>
            )}
            {bulk.running && (
              <button type="button" className="secondary" onClick={bulk.stop} disabled={bulk.stopping}>
                {bulk.stopping ? 'Stopping…' : 'Stop'}
              </button>
            )}
          </div>
          {libraryMessage && (
            <p className={libraryMessage.error ? 'error' : 'muted'} role="alert">{libraryMessage.text}</p>
          )}
          {/* Always rendered with a fixed height so the grid does not jump when text appears. */}
          <p className="sync-status" role="status" aria-live="polite">
            {bulk.progress && `Syncing ${bulk.progress.done} of ${bulk.progress.total}: ${bulk.progress.name}`}
            {bulk.summary && bulk.summary.text}
          </p>
          {bulk.summary?.fatal && <p className="error" role="alert">{bulk.summary.fatal}</p>}
          {bulk.summary?.sawPrivate && <p className="muted">{PRIVATE_ACHIEVEMENTS_MESSAGE}</p>}
        </div>
      )}

      {!usesSampleData(user) && data.librarySyncedAt !== null && data.games.length === 0 && (
        // The private-profile hint is already on screen when this page's own sync just reported it, so show it only once.
        <p className="muted">No games found in your Steam library. {libraryMessage?.text === PRIVATE_GAMES_MESSAGE ? '' : PRIVATE_GAMES_MESSAGE}</p>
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
            <p className="muted" role="status">Showing {shown.length} of {data.games.length} games</p>
          </div>
          <ul className="game-grid">
            {shown.map((game) => (
              <GameCard
                key={game.appId}
                game={game}
                canSync={!usesSampleData(user)}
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
