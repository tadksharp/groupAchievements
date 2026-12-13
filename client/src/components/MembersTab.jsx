// The Members tab of a group challenge: the creator's invite panel, then one card per member.
// The parent gives this a new `key` after the viewer joins or leaves, which loads the list again.
import { useApiLoad } from '../lib/useApiLoad.js';
import InvitePanel from './InvitePanel.jsx';
import MemberCard from './MemberCard.jsx';

export default function MembersTab({ challenge: c, onInviteChanged }) {
  const { data, error, reload } = useApiLoad(`/challenges/${c.id}/members`);

  return (
    <div>
      {c.isOwner && <InvitePanel challengeId={c.id} invite={c.invite ?? null} onChanged={onInviteChanged} />}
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
