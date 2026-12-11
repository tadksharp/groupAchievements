// One achievement inside a challenge: icon, text, the creator's note, rarity, game link and the viewer's status.
import { Link } from 'react-router-dom';
import { formatRarity } from '../lib/format.js';
import StatusIcon from './StatusIcon.jsx';

// `position` is the 1-based place in the challenge's order (the list's own numbers are hidden by the list reset).
export default function ChallengeItemRow({ item, position }) {
  const { name, description, iconUrl, hidden, globalPct, unlocked, inLibrary, gameName, gameAppId, note } = item;

  // Three states. An achievement from a game the viewer does not own can never be unlocked by them yet.
  let status = 'Locked';
  if (unlocked) status = 'Unlocked';
  else if (!inLibrary) status = 'Not in your library';

  // Steam hides the text of secret achievements until they are unlocked.
  const text = description === '' && hidden ? 'Hidden achievement: the description is secret.' : description;

  return (
    <li className="card achievement-card">
      <span className={unlocked ? 'icon-tile unlocked' : 'icon-tile'}>
        {iconUrl ? (
          <img
            className={unlocked ? undefined : 'locked'}
            src={iconUrl}
            alt=""
            width="48"
            height="48"
            loading="lazy"
          />
        ) : (
          <StatusIcon unlocked={unlocked} />
        )}
      </span>
      <div className="achievement-card-body">
        <h3 className="achievement-name">
          {position}. {name}
        </h3>
        {text !== '' && <p className="achievement-text">{text}</p>}
        {note !== '' && <p className="item-note">{note}</p>}
        <p className="achievement-meta">
          {formatRarity(globalPct)} ·{' '}
          {inLibrary && gameAppId !== null ? <Link to={`/games/${gameAppId}`}>{gameName}</Link> : gameName}
        </p>
        <p className="pill-list achievement-status">
          {hidden && <span className="pill">Hidden</span>}
          <span className={unlocked ? 'pill pill-accent' : 'pill'}>{status}</span>
        </p>
      </div>
    </li>
  );
}
