// A list of recent unlocks: avatar, "<name> unlocked <achievement>", optionally the challenge it was in, and the date.
// Used on Home (showChallenge) and on a challenge's Members tab (without it), so isYou, challengeId and challengeName are optional.
import { Link } from 'react-router-dom';
import { formatDate, initials } from '../lib/format.js';

export default function ActivityList({ items, showChallenge, emptyText }) {
  if (items.length === 0) return <p className="muted">{emptyText}</p>;

  return (
    <ul className="activity-list">
      {items.map((a, i) => (
        // The index at the end keeps two identical-looking rows from sharing a key.
        <li key={`${a.userId}-${a.challengeId ?? ''}-${a.achievementName}-${a.unlockedAt}-${i}`} className="activity-row">
          {a.avatarUrl
            ? <img className="avatar" src={a.avatarUrl} alt="" />
            : <span className="avatar" aria-hidden="true">{initials(a.displayName)}</span>}
          <span className="activity-text">
            <span className="user-name">{a.isYou ? 'You' : a.displayName}</span> unlocked {a.achievementName}
          </span>
          {showChallenge && (
            <Link className="activity-challenge" to={`/challenges/${a.challengeId}?tab=members`}>{a.challengeName}</Link>
          )}
          <span className="muted activity-date">{formatDate(a.unlockedAt)}</span>
        </li>
      ))}
    </ul>
  );
}
