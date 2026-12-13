// The Members tab of a group challenge: the creator's invite panel, then one card per member.
// The page bumps `reloadSignal` after the viewer joins or leaves; that reloads the list without unmounting the invite panel.
// `onGone` asks the page to reload the challenge, used when the list answers 404 or 403 (group turned off, or no longer a member).
import { useEffect, useRef } from 'react';
import { useApiLoad } from '../lib/useApiLoad.js';
import InvitePanel from './InvitePanel.jsx';
import MemberCard from './MemberCard.jsx';

export default function MembersTab({ challenge: c, url, onUrl, onChanged, reloadSignal, onGone }) {
  const { data, error, status, reload, reloadQuietly } = useApiLoad(`/challenges/${c.id}/members`);

  // Reload (quietly, so the list stays on screen) when the signal changes. The ref skips the first run, which already loads the list.
  const seenSignal = useRef(reloadSignal);
  useEffect(() => {
    if (seenSignal.current === reloadSignal) return;
    seenSignal.current = reloadSignal;
    reloadQuietly();
  }, [reloadSignal]); // reloadQuietly is a new function every render, so it is not a dependency

  // 404 or 403 means "Try again" can never succeed. Reload the challenge once per failed load: the effect only runs
  // when error or status changes, and the reload makes the tabs (or the whole page) go away.
  useEffect(() => {
    if (error && (status === 404 || status === 403)) onGone();
  }, [error, status]); // onGone is a new function every render, so it is not a dependency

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
        <ul className="card-grid">
          {data.members.map((m) => <MemberCard key={m.userId} member={m} itemCount={data.itemCount} />)}
        </ul>
      )}
    </div>
  );
}
