// Challenge Detail (/challenges/:id): the challenge, the viewer's own progress, and join / leave.
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import ChallengeItemRow from '../components/ChallengeItemRow.jsx';
import CommentsSection from '../components/CommentsSection.jsx';
import MembersTab from '../components/MembersTab.jsx';
import ProgressBar from '../components/ProgressBar.jsx';
import RatingControl from '../components/RatingControl.jsx';
import RefreshFailedNotice from '../components/RefreshFailedNotice.jsx';
import { completionPercent, formatDate } from '../lib/format.js';
import { isChallengeId } from '../lib/loadState.js';
import { formatRating } from '../lib/rating.js';
import { usesSampleData } from '../lib/user.js';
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
  const [searchParams, setSearchParams] = useSearchParams();
  const [membershipChanges, setMembershipChanges] = useState(0); // counts joins and leaves; the Members tab reloads when it changes
  // The invite link just created, shown once. It lives here (not in the invite panel) so it survives tab switches and joins/leaves.
  const [inviteUrl, setInviteUrl] = useState(null);
  const [busy, setBusy] = useState(false); // true while a join or leave request runs
  const [actionError, setActionError] = useState(null);
  const [gone, setGone] = useState(null); // the server's message once a join or leave answers 404: the challenge was deleted
  // The challenge from the last join response, remembered with the load it replaced.
  // Once a reload gives a new `data` object, base no longer matches and the override is ignored.
  const [override, setOverride] = useState(null);
  // The rating summary from the last rate or clear response. Unlike `override` it is kept across reloads: a quiet reload that
  // was already under way could bring back the old summary, and the viewer's latest answer from the server should not flicker back.
  // Another person's new rating shows up on the next full page load.
  const [ratingOverride, setRatingOverride] = useState(null);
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
  const rating = ratingOverride ?? c.rating;
  const percent = completionPercent(c.unlockedCount, c.itemCount);
  // Group challenges show tabs to the creator and the members; everyone else (a public group's visitors) sees the plain page.
  const showTabs = c.isGroup && (c.isOwner || c.joined);
  const tab = showTabs && searchParams.get('tab') === 'members' ? 'members' : 'achievements'; // anything else is Achievements
  const chooseTab = (next) => setSearchParams(next === 'members' ? { tab: 'members' } : {}, { replace: true });
  // Left/Right arrows pick the other tab (there are only two) and move focus to it.
  function onTabKeyDown(event) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    if (event.altKey || event.ctrlKey || event.metaKey) return; // Alt+Left is the browser's Back; leave shortcuts alone
    event.preventDefault();
    const next = tab === 'members' ? 'achievements' : 'members';
    chooseTab(next);
    document.getElementById(`tab-${next}`).focus();
  }

  // Join keeps the page on screen by using the response; leave reloads quietly, so the page does not flash "Loading…".
  async function changeMembership(joining) {
    setBusy(true);
    setActionError(null);
    try {
      if (joining) {
        const result = await api(`/challenges/${id}/join`, { method: 'POST' });
        setOverride({ base: data, challenge: result.challenge });
        setMembershipChanges((n) => n + 1);
      } else {
        await api(`/challenges/${id}/join`, { method: 'DELETE' });
        // A private challenge cannot be opened again by someone who left it, so show that answer (a normal reload) instead of keeping stale data.
        if (!c.isPublic && !c.isOwner) reload();
        else reloadQuietly();
        // Only the owner stays on the Members tab after leaving; for anyone else the tabs disappear, and asking the list would answer 403.
        if (c.isOwner) setMembershipChanges((n) => n + 1);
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
      {refreshFailed && <RefreshFailedNotice onRetry={reloadQuietly} />}
      <div className="card card-hero challenge-hero">
        <div className="challenge-hero-main">
          {backLink}
          <h1 className="page-title">{c.name}</h1>
          {c.quote !== '' && <p className="challenge-quote">{c.quote}</p>}
          <p className="pill-list">
            <span className="pill">by {c.creatorName}</span>
            <span className="pill">Difficulty {c.difficulty} / 5</span>
            <span className="pill">{c.participantCount} joined</span>
            <span className="pill">{formatRating(rating.average, rating.count)}</span>
            {c.tags.map((tag) => <span key={tag} className="pill">{tag}</span>)}
            {!c.isPublic && <span className="pill">Private</span>}
            {c.isGroup && <span className="pill">Group</span>}
          </p>

          <div className="button-row">
            {c.isOwner && <Link className="button secondary" to={`/challenges/${c.id}/edit`}>Edit</Link>}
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
              <>
                <button type="button" disabled={busy} onClick={() => changeMembership(true)}>
                  {busy ? 'Joining…' : 'Join challenge'}
                </button>
                {c.isGroup && <span className="muted">Members can see your name and progress.</span>}
              </>
            )}
            {actionError && <p className="error" role="alert">{actionError}</p>}
          </div>
          {/* A creator cannot rate their own challenge (the server answers 403), so they do not get the control. */}
          {!c.isOwner && <RatingControl challengeId={c.id} mine={rating.mine} onChange={setRatingOverride} />}
        </div>

        <div className="card-inset challenge-progress">
          <h2 className="challenge-progress-label">Your progress</h2>
          {c.itemCount === 0 ? (
            <p className="muted">This challenge has no achievements yet.</p>
          ) : (
            <>
              <p className="muted">{c.unlockedCount} of {c.itemCount} unlocked</p>
              <p className="challenge-progress-percent">{percent}%</p>
              <ProgressBar percent={percent} label={`${c.name} progress`} />
              {c.completedAt && <p className="challenge-completed"><span className="pill pill-accent">Completed on {formatDate(c.completedAt)}</span></p>}
            </>
          )}
        </div>
      </div>

      {showTabs && (
        <div className="challenge-tabs" role="tablist" aria-label="Challenge sections" onKeyDown={onTabKeyDown}>
          <button type="button" role="tab" id="tab-achievements" aria-selected={tab === 'achievements'} tabIndex={tab === 'achievements' ? 0 : -1} aria-controls="panel-achievements" onClick={() => chooseTab('achievements')}>
            Achievements
          </button>
          <button type="button" role="tab" id="tab-members" aria-selected={tab === 'members'} tabIndex={tab === 'members' ? 0 : -1} aria-controls="panel-members" onClick={() => chooseTab('members')}>
            Members ({c.participantCount})
          </button>
        </div>
      )}

      {/* With tabs, both panels stay in the page and the unselected one is hidden, so each tab's aria-controls points at a real element
          and switching tabs does not throw away the invite panel's state. Without tabs the page is just the achievements panel. */}
      <div role={showTabs ? 'tabpanel' : undefined} id="panel-achievements" aria-labelledby={showTabs ? 'tab-achievements' : undefined} hidden={tab !== 'achievements'}>
        <p className="muted challenge-note">
          {usesSampleData(user)
            ? <>The demo account cannot sync with Steam. Mod achievements unlock through the <Link to="/console">Test console</Link>.</>
            : 'Progress updates when you sync a game on the Library or game page. Mod achievements unlock when the mod reports them.'}
        </p>

        <h2 className="section-title">Achievements</h2>
        <ol className="card-grid">
          {c.items.map((item, index) => <ChallengeItemRow key={item.achievementId} item={item} position={index + 1} />)}
        </ol>

        <CommentsSection challengeId={c.id} />
      </div>
      {/* Mounted only when tabs are shown, so someone who is not a member never triggers the members request. */}
      {showTabs && (
        <div role="tabpanel" id="panel-members" aria-labelledby="tab-members" hidden={tab !== 'members'}>
          <MembersTab
            challenge={c}
            url={inviteUrl}
            onUrl={setInviteUrl}
            onChanged={reloadQuietly}
            reloadSignal={membershipChanges}
            onGone={reload}
          />
        </div>
      )}
    </section>
  );
}
