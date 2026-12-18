// One challenge in a list. Used for Browse and My challenges, so each field is optional.
import { Link } from 'react-router-dom';
import ProgressBar from './ProgressBar.jsx';
import { completionPercent } from '../lib/format.js';
import { formatRatingShort } from '../lib/rating.js';

// `extra` is an optional node shown at the bottom (My challenges passes a "View" link).
export default function ChallengeCard({ challenge: c, to, extra }) {
  // Build the list of fact pills ("Difficulty 3 / 5", "5 achievements", "12 joined", ...) from only the parts that exist.
  const facts = [`Difficulty ${c.difficulty} / 5`];
  if (c.itemCount !== undefined) facts.push(`${c.itemCount} ${c.itemCount === 1 ? 'achievement' : 'achievements'}`);
  if (c.participantCount !== undefined) facts.push(`${c.participantCount} joined`);
  // Browse rows and "Challenges I joined" rows (/challenges?joined=1) carry ratingAverage / ratingCount; "Challenges I made" rows
  // (/challenges/mine) do not. An unrated challenge (ratingCount 0 or missing) shows nothing.
  if (c.ratingCount > 0) facts.push(formatRatingShort(c.ratingAverage, c.ratingCount));
  if (c.isPublic !== undefined) facts.push(c.isPublic ? 'Public' : 'Private');
  if (c.isGroup) facts.push('Group');

  const showProgress = c.joined === true && c.unlockedCount !== undefined;
  const percent = showProgress ? completionPercent(c.unlockedCount, c.itemCount) : 0;

  return (
    <li className="card">
      <h3 className="challenge-item-name"><Link to={to}>{c.name}</Link></h3>
      {c.creatorName !== undefined && <p className="muted">by {c.creatorName}</p>}
      {c.quote !== '' && <p className="muted">{c.quote}</p>}
      <p className="pill-list challenge-item-row">
        {facts.map((fact) => <span key={fact} className="pill">{fact}</span>)}
      </p>
      {c.gameNames !== undefined && c.gameNames.length > 0 && (
        <p className="muted">{c.gameNames.join(', ')}</p>
      )}
      {c.tags.length > 0 && (
        <p className="pill-list challenge-item-row">
          {c.tags.map((tag) => <span key={tag} className="pill">{tag}</span>)}
        </p>
      )}
      {showProgress && (
        <>
          <ProgressBar percent={percent} label={`${c.name} progress`} />
          <p className="muted">{c.unlockedCount} / {c.itemCount} ({percent}%)</p>
        </>
      )}
      {c.completedAt && <p className="pill-list challenge-item-row"><span className="pill pill-accent">Completed</span></p>}
      {extra && <p className="muted">{extra}</p>}
    </li>
  );
}
