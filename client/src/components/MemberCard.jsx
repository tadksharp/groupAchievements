// One member of a group challenge: rank, avatar, name, role pills, their progress and completion date.
// The creator also gets a Remove button on every other member's card (`canRemove`); it asks for confirmation first.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import ProgressBar from './ProgressBar.jsx';
import { completionPercent, formatDate, initials } from '../lib/format.js';

export default function MemberCard({ member: m, itemCount, rank, challengeId, canRemove, onRemoved }) {
  const { refresh } = useAuth();
  const [confirming, setConfirming] = useState(false); // true after Remove is pressed, until Confirm or Cancel
  const [busy, setBusy] = useState(false); // true while the DELETE request runs
  const [error, setError] = useState(null);
  const percent = completionPercent(m.unlockedCount, itemCount);

  // Focus: Confirm remove takes it when it appears (autoFocus); when the Remove button comes back, it gets it back.
  const removeButton = useRef(null);
  const returnFocus = useRef(false); // set when Cancel or a failure swaps Confirm remove away, so focus is not lost
  useEffect(() => {
    if (!confirming && returnFocus.current) {
      returnFocus.current = false;
      removeButton.current?.focus();
    }
  }, [confirming]);

  function startRemove() {
    setError(null);
    setConfirming(true);
  }
  function cancelRemove() {
    setError(null);
    returnFocus.current = true;
    setConfirming(false);
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api(`/challenges/${challengeId}/members/${m.userId}`, { method: 'DELETE' });
      onRemoved(); // the card disappears when the list reloads; busy stays true until then, so Confirm cannot be pressed twice
    } catch (err) {
      if (err.status === 401) refresh();
      else setError(err.message);
      returnFocus.current = true;
      setConfirming(false);
      setBusy(false);
    }
  }

  return (
    <li className="card member-card">
      <div className="member-head">
        <span className="rank-badge">
          <span aria-hidden="true">#{rank}</span>
          <span className="visually-hidden">Rank {rank}</span>
        </span>
        {m.avatarUrl
          ? <img className="avatar" src={m.avatarUrl} alt="" />
          : <span className="avatar" aria-hidden="true">{initials(m.displayName)}</span>}
        <span className="user-name">{m.displayName}</span>
        {m.isCreator && <span className="pill">Creator</span>}
        {m.isYou && <span className="pill">You</span>}
      </div>
      <p className="muted">{m.unlockedCount} of {itemCount} unlocked</p>
      <ProgressBar percent={percent} label={`${m.displayName} progress`} />
      {m.completedAt && <p className="pill-list challenge-item-row"><span className="pill pill-accent">Completed on {formatDate(m.completedAt)}</span></p>}
      {canRemove && !m.isYou && (
        <div className="button-row member-actions">
          {confirming ? (
            <>
              <button type="button" className="danger compact" autoFocus disabled={busy} onClick={remove}>{busy ? 'Removing…' : 'Confirm remove'}</button>
              <button type="button" className="secondary compact" disabled={busy} onClick={cancelRemove}>Cancel</button>
            </>
          ) : (
            <button type="button" ref={removeButton} className="danger compact" aria-label={`Remove ${m.displayName}`} onClick={startRemove}>Remove</button>
          )}
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </li>
  );
}
