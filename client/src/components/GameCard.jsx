// One game in the Library grid: icon, name, playtime, completion, and a per-game Sync button.
import { Link } from 'react-router-dom';
import { completionPercent, firstLetter, formatPlaytime } from '../lib/format.js';
import ProgressBar from './ProgressBar.jsx';

// canSync is false for the demo user; busy disables the button while any sync request runs;
// error is this card's own inline message (or null).
export default function GameCard({ game, canSync, busy, syncing, error, onSync }) {
  const percent = completionPercent(game.unlockedCount, game.achievementCount);
  const summary = `${game.unlockedCount} / ${game.achievementCount} (${percent}%)`;

  let progress;
  if (game.lastSyncedAt === null) {
    progress = <p className="muted">Not synced yet</p>;
  } else if (game.achievementCount === 0) {
    progress = <p className="muted">No achievements</p>;
  } else {
    progress = (
      <>
        <p className="muted">{summary}</p>
        <ProgressBar percent={percent} label={`${game.name} completion`} />
      </>
    );
  }

  return (
    <li className="card game-card">
      <div className="game-card-head">
        <span className="icon-tile game-card-icon">
          {/* No icon: the first letter stands in. */}
          {game.iconUrl ? (
            <img src={game.iconUrl} alt="" width="40" height="40" loading="lazy" />
          ) : (
            <span aria-hidden="true">{firstLetter(game.name)}</span>
          )}
        </span>
        <div className="game-card-title">
          <h2 className="game-name"><Link to={`/games/${game.appId}`}>{game.name}</Link></h2>
          <p className="muted">{formatPlaytime(game.playtimeMinutes)}</p>
        </div>
      </div>
      {progress}
      {canSync && (
        <button
          type="button"
          className="secondary compact"
          onClick={() => onSync(game.appId)}
          disabled={busy}
          aria-label={`Sync ${game.name}`}
        >
          {syncing ? 'Syncing…' : 'Sync'}
        </button>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </li>
  );
}
