// One challenge in a list. Used for Browse and (later) My challenges, so each field is optional.
import { Link } from 'react-router-dom';
import ProgressBar from './ProgressBar.jsx';
import { completionPercent } from '../lib/format.js';

// `extra` is an optional node shown at the bottom (My challenges passes a "View" link).
export default function ChallengeCard({ challenge: c, to, extra }) {
  // Build the "Difficulty 3 / 5 · 5 achievements · 12 joined" line from only the parts that exist.
  const facts = [`Difficulty ${c.difficulty} / 5`];
  if (c.itemCount !== undefined) facts.push(`${c.itemCount} ${c.itemCount === 1 ? 'achievement' : 'achievements'}`);
  if (c.participantCount !== undefined) facts.push(`${c.participantCount} joined`);
  if (c.isPublic !== undefined) facts.push(c.isPublic ? 'Public' : 'Private');

  const showProgress = c.joined === true && c.unlockedCount !== undefined;
  const percent = showProgress ? completionPercent(c.unlockedCount, c.itemCount) : 0;

  return (
    <li className="challenge-card">
      <h2 className="challenge-name"><Link to={to}>{c.name}</Link></h2>
      {c.creatorName !== undefined && <p className="muted">by {c.creatorName}</p>}
      {c.quote !== '' && <p className="muted">{c.quote}</p>}
      <p className="muted">{facts.join(' · ')}</p>
      {c.gameNames !== undefined && c.gameNames.length > 0 && (
        <p className="muted">{c.gameNames.join(', ')}</p>
      )}
      {c.tags.length > 0 && (
        <p className="tag-list">
          {c.tags.map((tag) => <span key={tag} className="badge">{tag}</span>)}
        </p>
      )}
      {showProgress && (
        <>
          <ProgressBar percent={percent} label={`${c.name} progress`} />
          <p className="muted">{c.unlockedCount} / {c.itemCount} ({percent}%)</p>
        </>
      )}
      {c.completedAt && <p className="tag-list"><span className="badge badge-done">Completed</span></p>}
      {extra && <p className="muted">{extra}</p>}
    </li>
  );
}
