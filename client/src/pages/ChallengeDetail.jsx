// Challenge Detail (/challenges/:id): the challenge, the viewer's own progress, and join / leave.
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import ChallengeItemRow from '../components/ChallengeItemRow.jsx';
import ProgressBar from '../components/ProgressBar.jsx';
import RefreshFailedNotice from '../components/RefreshFailedNotice.jsx';
import { completionPercent, formatDate } from '../lib/format.js';
import { isChallengeId } from '../lib/loadState.js';
import { useApiLoad } from '../lib/useApiLoad.js';
import NotFound from './NotFound.jsx';

// The key gives each challenge fresh state (busy flag, error, override) when the id in the URL changes.
export default function ChallengeDetail() {
  const { id } = useParams();
  // "filters" or "abc" in the address bar matches :id but is not a challenge: show the not-found page, never call the API.
  return isChallengeId(id) ? <ChallengeView key={id} id={id} /> : <NotFound />;
}

function ChallengeView({ id }) {
  const { user, refresh } = useAuth();
  const { data, error, status, refreshFailed, reload, reloadQuietly } = useApiLoad(`/challenges/${id}`);
  const [busy, setBusy] = useState(false); // true while a join or leave request runs
  const [actionError, setActionError] = useState(null);
  const [gone, setGone] = useState(null); // the server's message once a join or leave answers 404: the challenge was deleted
  // The challenge from the last join response, remembered with the load it replaced.
  // Once a reload gives a new `data` object, base no longer matches and the override is ignored.
  const [override, setOverride] = useState(null);
  const backLink = <Link to="/challenges">← Challenges</Link>;

  if (gone !== null) {
    return <section>{backLink}<p className="error" role="alert">{gone}</p></section>;
  }
  if (error) {
    const missing = status === 404 || status === 400;
    return (
      <section>
        {backLink}
        <p className="error" role="alert">{error}</p>
        {!missing && <button type="button" onClick={reload}>Try again</button>}
      </section>
    );
  }
  if (data === null) return <section>{backLink}<p role="status">Loading challenge…</p></section>;

  const c = override && override.base === data ? override.challenge : data.challenge;
  const percent = completionPercent(c.unlockedCount, c.itemCount);

  // Join keeps the page on screen by using the response; leave reloads quietly, so the page does not flash "Loading…".
  async function changeMembership(joining) {
    setBusy(true);
    setActionError(null);
    try {
      if (joining) {
        const result = await api(`/challenges/${id}/join`, { method: 'POST' });
        setOverride({ base: data, challenge: result.challenge });
      } else {
        await api(`/challenges/${id}/join`, { method: 'DELETE' });
        // A private challenge cannot be opened again by someone who left it, so show that answer (a normal reload) instead of keeping stale data.
        if (!c.isPublic && !c.isOwner) reload();
        else reloadQuietly();
      }
    } catch (err) {
      if (err.status === 401) refresh();
      else if (err.status === 404) setGone(err.message); // replace the stale challenge with the not-found state
      else setActionError(err.message);
    }
    setBusy(false);
  }

  return (
    <section>
      {backLink}
      <h1>{c.name}</h1>
      {refreshFailed && <RefreshFailedNotice onRetry={reloadQuietly} />}
      {c.quote !== '' && <p className="muted">{c.quote}</p>}
      <p className="muted">
        by {c.creatorName} · Difficulty {c.difficulty} / 5 · {c.participantCount} joined
      </p>
      {(c.tags.length > 0 || !c.isPublic) && (
        <p className="tag-list">
          {c.tags.map((tag) => <span key={tag} className="badge">{tag}</span>)}
          {!c.isPublic && <span className="badge">Private</span>}
        </p>
      )}
      {c.isOwner && <Link className="button" to={`/challenges/${c.id}/edit`}>Edit</Link>}

      <h2>Your progress</h2>
      {c.itemCount === 0 ? (
        <p className="muted">This challenge has no achievements yet.</p>
      ) : (
        <>
          <ProgressBar percent={percent} label={`${c.name} progress`} />
          <p className="muted">{c.unlockedCount} / {c.itemCount} achievements ({percent}%)</p>
          {c.completedAt && <p><span className="badge badge-done">Completed on {formatDate(c.completedAt)}</span></p>}
        </>
      )}
      <p className="muted">
        {user.isDemo
          ? <>The demo account cannot sync with Steam. Mod achievements unlock through the <Link to="/console">Test console</Link>.</>
          : 'Progress updates when you sync a game on the Library or game page. Mod achievements unlock when the mod reports them.'}
      </p>

      <div className="button-row">
        {c.joined ? (
          <>
            <span>You joined on {formatDate(c.joinedAt)}</span>
            <button type="button" className="secondary" disabled={busy} onClick={() => changeMembership(false)}>
              {busy ? 'Leaving…' : 'Leave challenge'}
            </button>
            {!c.isPublic && !c.isOwner && (
              <span className="muted">This challenge is private. If you leave, you will not be able to open it again.</span>
            )}
          </>
        ) : (
          <button type="button" disabled={busy} onClick={() => changeMembership(true)}>
            {busy ? 'Joining…' : 'Join challenge'}
          </button>
        )}
        {actionError && <p className="error" role="alert">{actionError}</p>}
      </div>

      <h2>Achievements</h2>
      <ol className="achievement-list">
        {c.items.map((item, index) => <ChallengeItemRow key={item.achievementId} item={item} position={index + 1} />)}
      </ol>
    </section>
  );
}
