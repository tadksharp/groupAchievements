// One owned game: header with progress and a Sync button, then its achievements with filter, sort and search,
// then a "Mod achievements" section (grouped by mod) when the game has mods.
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import AchievementRow from '../components/AchievementRow.jsx';
import ProgressBar from '../components/ProgressBar.jsx';
import { completionPercent, firstLetter, formatPlaytime } from '../lib/format.js';
import { PRIVATE_ACHIEVEMENTS_MESSAGE } from '../lib/useBulkSync.js';
import { FILTERS, SORTS, filterAndSort } from '../lib/sortAchievements.js';
import { groupByMod } from '../lib/groupByMod.js';
import { usesSampleData } from '../lib/user.js';

// The key makes React start with fresh state (filters, errors) whenever the game in the URL changes.
export default function GameDetail() {
  const { appId } = useParams();
  return <GameDetailPage key={appId} appId={appId} />;
}

function GameDetailPage({ appId }) {
  const { user, refresh } = useAuth();
  const [data, setData] = useState(null); // { game, achievements, modAchievements }
  const [loadError, setLoadError] = useState(null); // { message, notFound }
  const [reloadCount, setReloadCount] = useState(0);
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('default');
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState(null); // { text, error }

  // Load on mount, when the game changes, and when reloadCount changes (Try again, after a sync).
  useEffect(() => {
    let cancelled = false; // the page may unmount before the response arrives
    api(`/games/${appId}`)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        // Refresh the session, and also show the error, so a failed refresh never leaves "Loading" forever.
        if (err.status === 401) refresh();
        // 404 (not in your library) and 400 (bad id in the URL) will not change on a retry.
        setLoadError({ message: err.message, retryable: err.status !== 404 && err.status !== 400 });
      });
    return () => {
      cancelled = true;
    };
  }, [appId, reloadCount]); // refresh is only called here, never a reason to reload

  async function syncGame() {
    setSyncing(true);
    setSyncMessage(null);
    try {
      const result = await api(`/sync/${appId}`, { method: 'POST' });
      if (result.isPrivate) setSyncMessage({ text: PRIVATE_ACHIEVEMENTS_MESSAGE, error: false });
      setReloadCount((n) => n + 1);
    } catch (err) {
      if (err.status === 401) refresh();
      else setSyncMessage({ text: err.message, error: true });
    }
    setSyncing(false);
  }

  const backLink = <Link to="/library">← Library</Link>;

  if (loadError) {
    return (
      <section>
        {backLink}
        <p className="error" role="alert">{loadError.message}</p>
        {loadError.retryable && (
          <button type="button" onClick={() => { setLoadError(null); setReloadCount((n) => n + 1); }}>
            Try again
          </button>
        )}
      </section>
    );
  }
  if (data === null) {
    return (
      <section>
        {backLink}
        <p role="status">Loading game…</p>
      </section>
    );
  }

  const { game, achievements, modAchievements } = data;
  const synced = game.lastSyncedAt !== null;
  const percent = completionPercent(game.unlockedCount, game.achievementCount);
  // Derived during render, not stored: it always matches the data, filter, sort and search.
  const shown = filterAndSort(achievements, filter, sort, search);

  return (
    <section>
      {backLink}
      <div className="card card-hero game-hero">
        <div className="game-hero-head">
          <span className="icon-tile game-hero-icon">
            {/* No icon: the first letter stands in. */}
            {game.iconUrl ? (
              <img src={game.iconUrl} alt="" width="64" height="64" />
            ) : (
              <span aria-hidden="true">{firstLetter(game.name)}</span>
            )}
          </span>
          <div className="game-hero-title">
            <h1 className="page-title">{game.name}</h1>
            <p className="muted">{formatPlaytime(game.playtimeMinutes)}</p>
          </div>
        </div>

        {game.lastSyncedAt !== null && game.achievementCount > 0 && (
          <div className="game-hero-progress">
            <p className="muted">{game.unlockedCount} / {game.achievementCount} ({percent}%)</p>
            <ProgressBar percent={percent} label={`${game.name} completion`} />
          </div>
        )}
        {!usesSampleData(user) && (
          <button type="button" className="game-hero-sync" onClick={syncGame} disabled={syncing}>
            {syncing ? 'Syncing…' : 'Sync this game'}
          </button>
        )}
        {syncMessage && (
          <p className={syncMessage.error ? 'error' : 'muted'} role="alert">{syncMessage.text}</p>
        )}
      </div>

      {game.lastSyncedAt === null && <p className="muted">This game has not been synced yet.</p>}
      {game.lastSyncedAt !== null && game.achievementCount === 0 && (
        <p className="muted">This game has no Steam achievements.</p>
      )}

      {achievements.length > 0 && (
        <>
          <h2 className="section-title">Achievements</h2>
          <div className="controls">
            <label>
              Show
              <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                {Object.entries(FILTERS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label>
              Sort
              <select value={sort} onChange={(e) => setSort(e.target.value)}>
                {Object.entries(SORTS).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label>
              Search by name
              <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
            <p className="muted" role="status">Showing {shown.length} of {achievements.length} achievements</p>
          </div>
          {shown.length === 0 ? (
            <p className="muted">No achievements match.</p>
          ) : (
            <ul className="card-grid">
              {shown.map((achievement) => (
                <AchievementRow key={achievement.id} achievement={achievement} synced={synced} />
              ))}
            </ul>
          )}
        </>
      )}

      {modAchievements.length > 0 && (
        <>
          <h2 className="section-title">Mod achievements</h2>
          {groupByMod(modAchievements).map((group) => (
            <div key={group.modId}>
              <h3 className="subsection-title"><Link to={`/mods/${group.modId}`}>{group.modName}</Link></h3>
              <ul className="card-grid">
                {/* synced is always true: a mod unlock does not depend on a Steam sync */}
                {group.achievements.map((a) => <AchievementRow key={a.id} achievement={a} synced showRarity={false} />)}
              </ul>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
