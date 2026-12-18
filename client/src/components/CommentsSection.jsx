// The Comments section of a challenge: a form to add a comment, then the newest comments first (the server sends at most 100).
// It loads with its own request, so a failure here shows an error with Try again and never breaks the rest of the page.
import { useRef, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiLoad } from '../lib/useApiLoad.js';
import CommentRow from './CommentRow.jsx';

const MAX_COMMENTS_SHOWN = 100; // the server's limit; a full list means older comments exist
const MAX_LENGTH = 1000; // the server's limit on one comment

export default function CommentsSection({ challengeId }) {
  const { refresh } = useAuth();
  const { data, error, reload, reloadQuietly } = useApiLoad(`/challenges/${challengeId}/comments`);
  const [text, setText] = useState('');
  const [posting, setPosting] = useState(false); // true while the POST runs; the button is disabled, the textarea is not, so focus stays in it
  const [postError, setPostError] = useState(null);
  const heading = useRef(null);

  async function post(event) {
    event.preventDefault();
    setPosting(true);
    setPostError(null);
    try {
      await api(`/challenges/${challengeId}/comments`, { method: 'POST', body: { body: text } });
      setText('');
      reloadQuietly(); // the list refreshes in place (no "Loading" flash) and the new comment appears at the top
    } catch (err) {
      if (err.status === 401) refresh();
      else setPostError(err.message);
    }
    setPosting(false);
  }

  // The deleted row (and the button that had focus) leaves the page, so move focus to the heading instead of letting it drop to the top.
  function handleDeleted() {
    heading.current?.focus();
    reloadQuietly();
  }

  const comments = data === null ? null : data.comments;

  return (
    <div className="comments-section">
      <h2 className="section-title" ref={heading} tabIndex={-1}>{comments === null ? 'Comments' : `Comments (${comments.length})`}</h2>

      <form className="form comments-form" onSubmit={post}>
        <label className="field">
          Add a comment
          <textarea rows={3} maxLength={MAX_LENGTH} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <div className="button-row">
          <button type="submit" disabled={posting || text.trim() === ''}>{posting ? 'Posting…' : 'Post comment'}</button>
        </div>
        {postError && <p className="error" role="alert">{postError}</p>}
      </form>

      {error ? (
        <>
          <p className="error" role="alert">{error}</p>
          <button type="button" onClick={reload}>Try again</button>
        </>
      ) : comments === null ? (
        <p role="status">Loading comments…</p>
      ) : comments.length === 0 ? (
        <p className="muted">No comments yet.</p>
      ) : (
        <>
          <ul className="comment-list">
            {comments.map((c) => <CommentRow key={c.id} comment={c} challengeId={challengeId} onDeleted={handleDeleted} />)}
          </ul>
          {comments.length === MAX_COMMENTS_SHOWN && <p className="muted">Showing the 100 newest comments.</p>}
        </>
      )}
    </div>
  );
}
