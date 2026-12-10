// One game in the Library grid: icon, name, playtime, completion, and a per-game Sync button.
import { Link } from 'react-router-dom';
import { completionPercent, formatPlaytime } from '../lib/format.js';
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
        <ProgressBar percent={percent} label={`${game.name} completion`} />
        <p className="muted">{summary}</p>
      </>
    );
  }

  return (
    <li className="game-card">
      <div className="game-card-head">
        {game.iconUrl ? (
          <img className="game-icon" src={game.iconUrl} alt="" width="32" height="32" loading="lazy" />
        ) : (
          <span className="game-icon game-icon-placeholder" />
        )}
        <div>
          <h2 className="game-name"><Link to={`/games/${game.appId}`}>{game.name}</Link></h2>
          <p className="muted">{formatPlaytime(game.playtimeMinutes)}</p>
        </div>
      </div>
      {progress}
      {canSync && (
        <button
          type="button"
          className="secondary"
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
