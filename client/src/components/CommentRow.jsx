// One comment: avatar, name, date, the text, and (when allowed) a Delete button that asks for confirmation first.
// Same pattern as MemberCard's Remove button; the page's list reloads after a delete, so the row disappears then.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { formatDate, initials } from '../lib/format.js';

export default function CommentRow({ comment: c, challengeId, onDeleted }) {
  const { refresh } = useAuth();
  const [confirming, setConfirming] = useState(false); // true after Delete is pressed, until Confirm or Cancel
  const [busy, setBusy] = useState(false); // true while the DELETE request runs
  const [error, setError] = useState(null);

  // Focus: Confirm delete takes it when it appears (autoFocus); when the Delete button comes back, it gets it back.
  const deleteButton = useRef(null);
  const returnFocus = useRef(false); // set when Cancel or a failure swaps Confirm delete away, so focus is not lost
  useEffect(() => {
    if (!confirming && returnFocus.current) {
      returnFocus.current = false;
      deleteButton.current?.focus();
    }
  }, [confirming]);

  function startDelete() {
    setError(null);
    setConfirming(true);
  }
  function cancelDelete() {
    setError(null);
    returnFocus.current = true;
    setConfirming(false);
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api(`/challenges/${challengeId}/comments/${c.id}`, { method: 'DELETE' });
      onDeleted(); // the row disappears when the list reloads; busy stays true until then, so Confirm cannot be pressed twice
    } catch (err) {
      if (err.status === 404) { onDeleted(); return; } // 'Comment not found': it is already gone, so just drop the row
      if (err.status === 401) refresh();
      else setError(err.message);
      returnFocus.current = true;
      setConfirming(false);
      setBusy(false);
    }
  }

  return (
    <li className="card comment-row">
      <div className="member-head">
        {c.avatarUrl
          ? <img className="avatar" src={c.avatarUrl} alt="" />
          : <span className="avatar" aria-hidden="true">{initials(c.displayName)}</span>}
        <span className="user-name">{c.isYou ? 'You' : c.displayName}</span>
        <span className="muted">{formatDate(c.createdAt)}</span>
      </div>
      {/* React escapes text, so a comment can never inject HTML; pre-wrap in the CSS keeps the author's line breaks. */}
      <p className="comment-body">{c.body}</p>
      {c.canDelete && (
        <div className="button-row member-actions">
          {confirming ? (
            <>
              <button type="button" className="danger compact" autoFocus disabled={busy} onClick={remove}>{busy ? 'Deleting…' : 'Confirm delete'}</button>
              <button type="button" className="secondary compact" disabled={busy} onClick={cancelDelete}>Cancel</button>
            </>
          ) : (
            <button type="button" ref={deleteButton} className="danger compact" aria-label={`Delete comment by ${c.isYou ? 'you' : c.displayName}`} onClick={startDelete}>Delete</button>
          )}
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </li>
  );
}
