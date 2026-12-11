// One achievement in the Game Detail list: icon, name, description, rarity and unlock status.
// `action` is an optional node shown on the right (the challenge editor passes an "Add" button).
// `showRarity` is false for mod achievements: Steam has no global percentage for them, so "Rarity unknown" would be noise.
// `synced` is false when this user has not synced the game yet: their progress is unknown, so never say "Locked".
import { formatDate, formatRarity } from '../lib/format.js';
import StatusIcon from './StatusIcon.jsx';

export default function AchievementRow({ achievement, action, synced = true, showRarity = true }) {
  const { name, description, iconUrl, hidden, globalPct, unlocked, unlockedAt } = achievement;

  let status = synced ? 'Locked' : 'Not synced';
  if (unlocked) status = unlockedAt === null ? 'Unlocked' : `Unlocked ${formatDate(unlockedAt)}`;

  // Steam hides the text of secret achievements until they are unlocked.
  const text = description === '' && hidden ? 'Hidden achievement: the description is secret.' : description;

  return (
    <li className="card achievement-card">
      <span className={unlocked ? 'icon-tile unlocked' : 'icon-tile'}>
        {iconUrl ? (
          <img
            className={unlocked || !synced ? undefined : 'locked'}
            src={iconUrl}
            alt=""
            width="48"
            height="48"
            loading="lazy"
          />
        ) : (
          // Not synced: no padlock (it would say "Locked"), so the tile stays empty.
          (synced || unlocked) && <StatusIcon unlocked={unlocked} />
        )}
      </span>
      <div className="achievement-card-body">
        <h3 className="achievement-name">
          {name} {hidden && <span className="pill">Hidden</span>}
        </h3>
        {text !== '' && <p className="achievement-text">{text}</p>}
        <p className="achievement-meta">{showRarity && `${formatRarity(globalPct)} · `}{status}</p>
      </div>
      {action}
    </li>
  );
}
