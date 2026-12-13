// One member of a group challenge: avatar, name, role pills, their progress and completion date.
import ProgressBar from './ProgressBar.jsx';
import { completionPercent, formatDate, initials } from '../lib/format.js';

export default function MemberCard({ member: m, itemCount }) {
  const percent = completionPercent(m.unlockedCount, itemCount);
  return (
    <li className="card member-card">
      <div className="member-head">
        {m.avatarUrl
          ? <img className="avatar" src={m.avatarUrl} alt="" />
          : <span className="avatar" aria-hidden="true">{initials(m.displayName)}</span>}
        <span className="user-name">{m.displayName}</span>
        {m.isCreator && <span className="pill">Creator</span>}
        {m.isYou && <span className="pill">You</span>}
      </div>
      <p className="muted">{m.unlockedCount} of {itemCount} unlocked</p>
      <ProgressBar percent={percent} label={`${m.displayName} progress`} />
      {m.completedAt && <p className="pill-list challenge-item-row"><span className="pill pill-accent">Completed on {formatDate(m.completedAt)}</span></p>}
    </li>
  );
}
