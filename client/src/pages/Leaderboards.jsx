// Two boards from one request (GET /api/leaderboards): rarest collections and fastest completions.
import { Link } from 'react-router-dom';
import { initials } from '../lib/format.js';
import { formatDuration } from '../lib/duration.js';
import { useApiLoad } from '../lib/useApiLoad.js';

// Avatar, name and the "You" pill, as on a member card.
function Person({ row }) {
  return (
    <span className="board-person">
      {row.avatarUrl
        ? <img className="avatar" src={row.avatarUrl} alt="" />
        : <span className="avatar" aria-hidden="true">{initials(row.displayName)}</span>}
      <span className="user-name">{row.displayName}</span>
      {row.isYou && <span className="pill">You</span>}
    </span>
  );
}

function RankBadge({ rank }) {
  return (
    <span className="rank-badge">
      <span aria-hidden="true">#{rank}</span>
      <span className="visually-hidden">Rank {rank}</span>
    </span>
  );
}

// "1 achievement" but "2 achievements".
const countLabel = (n) => `${n} ${n === 1 ? 'achievement' : 'achievements'}`;

function RarityBoard({ rarity }) {
  const { top, you } = rarity;
  const youOutsideTop = you && !top.some((r) => r.isYou);
  return (
    <div className="card board-card">
      <h2 className="section-title" id="rarity-heading">Rarest collections</h2>
      <p className="muted">Each unlocked achievement is worth 100 minus the percent of players who have it, so rare ones count most.</p>
      {top.length === 0 ? (
        <p className="muted">No scores yet.</p>
      ) : (
        <div className="table-scroll">
          <table className="board-table" aria-labelledby="rarity-heading">
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Player</th>
                <th scope="col">Score</th>
                <th scope="col">Achievements</th>
              </tr>
            </thead>
            <tbody>
              {top.map((r) => (
                <tr key={r.userId}>
                  <td><RankBadge rank={r.rank} /></td>
                  <td><Person row={r} /></td>
                  <td>{r.score} points</td>
                  <td>{countLabel(r.unlockedCount)}</td>
                </tr>
              ))}
              {youOutsideTop && (
                <tr className="board-you-row">
                  <td colSpan={2}>Your rank: #{you.rank}</td>
                  <td>{you.score} points</td>
                  <td>{countLabel(you.unlockedCount)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {!you && <p className="muted">Unlock an achievement with a known rarity to get on the board.</p>}
    </div>
  );
}

function FastestBoard({ fastest }) {
  return (
    <div className="card board-card">
      <h2 className="section-title" id="fastest-heading">Fastest completions</h2>
      <p className="muted">Time from joining a public challenge to finishing it. Challenges that were already finished when joined are left out.</p>
      {fastest.length === 0 ? (
        <p className="muted">No completions yet.</p>
      ) : (
        <div className="table-scroll">
          <table className="board-table" aria-labelledby="fastest-heading">
            <thead>
              <tr>
                <th scope="col">Position</th>
                <th scope="col">Player</th>
                <th scope="col">Challenge</th>
                <th scope="col">Time</th>
              </tr>
            </thead>
            <tbody>
              {fastest.map((f, i) => (
                // A user can finish several challenges, so the key pairs user and challenge.
                <tr key={`${f.userId}-${f.challengeId}`}>
                  <td><RankBadge rank={i + 1} /></td>
                  <td><Person row={f} /></td>
                  <td><Link to={`/challenges/${f.challengeId}`}>{f.challengeName}</Link></td>
                  <td>{formatDuration(f.seconds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function Leaderboards() {
  const { data, error, reload } = useApiLoad('/leaderboards');

  if (error) {
    return (
      <section>
        <h1 className="page-title">Leaderboards</h1>
        <p className="error" role="alert">{error}</p>
        <button type="button" onClick={reload}>Try again</button>
      </section>
    );
  }
  if (data === null) {
    return (
      <section>
        <h1 className="page-title">Leaderboards</h1>
        <p role="status">Loading leaderboards…</p>
      </section>
    );
  }

  return (
    <section>
      <h1 className="page-title">Leaderboards</h1>
      <div className="stack-list">
        <RarityBoard rarity={data.rarity} />
        <FastestBoard fastest={data.fastest} />
      </div>
    </section>
  );
}
