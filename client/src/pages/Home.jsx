// The signed-in landing page: stat pills, the viewer's group challenges with their standing,
// recent unlocks in those groups, and other joined challenges still in progress. Data: GET /api/dashboard.
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import ActivityList from '../components/ActivityList.jsx';
import ProgressBar from '../components/ProgressBar.jsx';
import { completionPercent, formatDate } from '../lib/format.js';
import { rankLabel } from '../lib/rank.js';
import { useApiLoad } from '../lib/useApiLoad.js';

// One group challenge: name link, pills, progress and standing.
function GroupCard({ group: g }) {
  const percent = completionPercent(g.unlockedCount, g.itemCount);
  return (
    <li className="card home-card">
      <h3 className="challenge-item-name"><Link to={`/challenges/${g.id}?tab=members`}>{g.name}</Link></h3>
      {(g.isOwner || g.completedAt) && (
        <p className="pill-list challenge-item-row">
          {g.isOwner && <span className="pill">Owner</span>}
          {g.completedAt && <span className="pill pill-accent">Completed on {formatDate(g.completedAt)}</span>}
        </p>
      )}
      {g.itemCount === 0 ? (
        <p className="muted">No achievements yet</p>
      ) : (
        <>
          <p className="muted">{g.unlockedCount} of {g.itemCount} unlocked</p>
          <ProgressBar percent={percent} label={`${g.name} progress`} />
        </>
      )}
      <p className="group-standing">{rankLabel(g.rank, g.memberCount)}</p>
      <p className="muted">
        {g.rank === 1 ? 'You are in the lead' : `Leader: ${g.leaderName} (${g.leaderUnlockedCount})`}
      </p>
    </li>
  );
}

export default function Home() {
  const { user } = useAuth();
  const { data, error, reload } = useApiLoad('/dashboard');

  if (error) {
    return (
      <section>
        <h1 className="page-title">Welcome back, {user.displayName}</h1>
        <p className="error" role="alert">{error}</p>
        <button type="button" onClick={reload}>Try again</button>
      </section>
    );
  }
  if (data === null) {
    return (
      <section>
        <h1 className="page-title">Welcome back, {user.displayName}</h1>
        <p role="status">Loading your home page…</p>
      </section>
    );
  }

  const { groups, activity, inProgress, stats } = data;
  return (
    <section>
      <h1 className="page-title">Welcome back, {user.displayName}</h1>
      <p className="pill-list home-stats">
        <span className="pill">{stats.groupCount} {stats.groupCount === 1 ? 'group' : 'groups'}</span>
        <span className="pill">{stats.joinedCount} joined</span>
        <span className="pill">{stats.completedCount} completed</span>
      </p>

      <h2 className="section-title">Your groups</h2>
      {groups.length === 0 ? (
        <>
          <p className="muted">You are not in any groups yet.</p>
          <div className="button-row">
            <Link className="button" to="/challenges/new">Create a challenge</Link>
            <Link className="button secondary" to="/challenges">Browse challenges</Link>
          </div>
        </>
      ) : (
        <ul className="card-grid">
          {groups.map((g) => <GroupCard key={g.id} group={g} />)}
        </ul>
      )}

      <h2 className="section-title">Recent activity</h2>
      <div className="card">
        <ActivityList items={activity} showChallenge emptyText="No unlocks in your groups yet." />
      </div>

      {inProgress.length > 0 && (
        <>
          <h2 className="section-title">In progress</h2>
          <ul className="card-grid">
            {inProgress.map((c) => (
              <li key={c.id} className="card home-card">
                <h3 className="challenge-item-name"><Link to={`/challenges/${c.id}`}>{c.name}</Link></h3>
                {c.itemCount === 0 ? (
                  <p className="muted">No achievements yet</p>
                ) : (
                  <>
                    <p className="muted">{c.unlockedCount} of {c.itemCount} unlocked</p>
                    <ProgressBar percent={completionPercent(c.unlockedCount, c.itemCount)} label={`${c.name} progress`} />
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
