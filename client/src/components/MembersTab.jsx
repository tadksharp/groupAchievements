// The Members tab of a group challenge: the creator's invite panel, one card per member, then the recent unlocks.
// The page bumps `reloadSignal` after the viewer joins or leaves; that reloads the list without unmounting the invite panel.
// `onGone` asks the page to reload the challenge, used when the list answers 404 or 403 (group turned off, or no longer a member).
// `onChanged` asks the page to reload the challenge quietly; it runs after a removal so "Members (N)" updates.
import { useEffect, useRef } from 'react';
import { useAuth } from '../auth/AuthContext.jsx';
import { ranksFor } from '../lib/rank.js';
import { useApiLoad } from '../lib/useApiLoad.js';
import ActivityList from './ActivityList.jsx';
import InvitePanel from './InvitePanel.jsx';
import MemberCard from './MemberCard.jsx';

export default function MembersTab({ challenge: c, url, onUrl, onChanged, reloadSignal, onGone }) {
  const { user } = useAuth();
  const { data, error, status, reload, reloadQuietly } = useApiLoad(`/challenges/${c.id}/members`);
  const activity = useApiLoad(`/challenges/${c.id}/activity`);

  // Reload both lists (quietly, so they stay on screen) when the signal changes. The ref skips the first run, which already loads them.
  const seenSignal = useRef(reloadSignal);
  useEffect(() => {
    if (seenSignal.current === reloadSignal) return;
    seenSignal.current = reloadSignal;
    reloadQuietly();
    activity.reloadQuietly();
  }, [reloadSignal]); // the reload functions are new on every render, so they are not dependencies

  // 404 or 403 means "Try again" can never succeed. Reload the challenge once per failed load: the effect only runs
  // when error or status changes, and the reload makes the tabs (or the whole page) go away.
  useEffect(() => {
    if (error && (status === 404 || status === 403)) onGone();
  }, [error, status]); // onGone is a new function every render, so it is not a dependency

  // After a removal: refresh the member list, the unlocks (the removed member's disappear) and the page's member count.
  function handleRemoved() {
    reloadQuietly();
    activity.reloadQuietly();
    onChanged();
  }

  const ranks = data === null ? [] : ranksFor(data.members);
  // The activity route does not say which rows are yours, so compare user ids here.
  const unlocks = activity.data === null ? [] : activity.data.activity.map((a) => ({ ...a, isYou: a.userId === user.id }));

  return (
    <div>
      {c.isOwner && <InvitePanel challengeId={c.id} invite={c.invite ?? null} url={url} onUrl={onUrl} onChanged={onChanged} />}
      {error ? (
        <>
          <p className="error" role="alert">{error}</p>
          <button type="button" onClick={reload}>Try again</button>
        </>
      ) : data === null ? (
        <p role="status">Loading members…</p>
      ) : (
        <>
          <ul className="card-grid">
            {data.members.map((m, i) => (
              <MemberCard
                key={m.userId}
                member={m}
                itemCount={data.itemCount}
                rank={ranks[i]}
                challengeId={c.id}
                canRemove={c.isOwner}
                onRemoved={handleRemoved}
              />
            ))}
          </ul>
          {c.isOwner && (
            <p className="muted members-note">Removed members can rejoin with the invite link. Create a new link to stop that.</p>
          )}
        </>
      )}

      {/* Shown even when the member list failed, so one failing request never hides the other. */}
      <h3 className="subsection-title members-section-title">Recent unlocks</h3>
      {activity.error ? (
        <>
          <p className="error" role="alert">{activity.error}</p>
          <button type="button" onClick={activity.reload}>Try again</button>
        </>
      ) : activity.data === null ? (
        <p role="status">Loading recent unlocks…</p>
      ) : (
        <ActivityList items={unlocks} showChallenge={false} emptyText="No unlocks yet." />
      )}
    </div>
  );
}
