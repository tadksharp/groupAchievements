// The signed-in user's own challenges (each links to its editor) and the challenges they joined.
import { Link } from 'react-router-dom';
import ChallengeCard from '../components/ChallengeCard.jsx';
import { LIST_LIMIT_NOTE } from '../lib/messages.js';
import { useApiLoad } from '../lib/useApiLoad.js';

export default function MyChallenges() {
  const mine = useApiLoad('/challenges/mine');
  const joined = useApiLoad('/challenges?joined=1');

  return (
    <section>
      <h1 className="page-title">My challenges</h1>
      <p className="challenge-page-action"><Link className="button" to="/challenges/new">New challenge</Link></p>

      <h2 className="section-title">Challenges I made</h2>

      {mine.error && (
        <>
          <p className="error" role="alert">{mine.error}</p>
          <button type="button" onClick={mine.reload}>Try again</button>
        </>
      )}
      {!mine.error && mine.data === null && <p role="status">Loading your challenges…</p>}
      {mine.data !== null && mine.data.challenges.length === 0 && (
        <p className="muted">You have not made any challenges yet.</p>
      )}
      {mine.data !== null && mine.data.challenges.length > 0 && (
        <ul className="card-grid">
          {mine.data.challenges.map((c) => (
            <ChallengeCard
              key={c.id}
              challenge={c}
              to={`/challenges/${c.id}/edit`}
              extra={<Link to={`/challenges/${c.id}`} aria-label={`View ${c.name}`}>View</Link>}
            />
          ))}
        </ul>
      )}

      <h2 className="section-title">Challenges I joined</h2>
      {joined.error && (
        <>
          <p className="error" role="alert">{joined.error}</p>
          <button type="button" onClick={joined.reload}>Try again</button>
        </>
      )}
      {!joined.error && joined.data === null && <p role="status">Loading joined challenges…</p>}
      {joined.data !== null && joined.data.challenges.length === 0 && (
        <p className="muted">
          You have not joined any challenges yet. <Link to="/challenges">Browse challenges</Link> to find one.
        </p>
      )}
      {joined.data !== null && joined.data.challenges.length === 100 && <p className="muted">{LIST_LIMIT_NOTE}</p>}
      {joined.data !== null && joined.data.challenges.length > 0 && (
        <ul className="card-grid">
          {joined.data.challenges.map((c) => (
            <ChallengeCard key={c.id} challenge={c} to={`/challenges/${c.id}`} />
          ))}
        </ul>
      )}
    </section>
  );
}
