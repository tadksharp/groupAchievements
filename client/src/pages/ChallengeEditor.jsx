// Create a challenge (/challenges/new) or edit one (/challenges/:id/edit): details, ordered achievements, delete.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import AchievementPicker from '../components/AchievementPicker.jsx';
import ChallengeDetailsForm from '../components/ChallengeDetailsForm.jsx';
import ChallengeItemList from '../components/ChallengeItemList.jsx';
import { isChallengeId } from '../lib/loadState.js';
import { detailsToBody } from '../lib/challengeBody.js';
import useChallengeEditor, { EMPTY_DETAILS } from '../lib/useChallengeEditor.js';
import NotFound from './NotFound.jsx';

// One route component for both modes: no id in the URL means "new".
export default function ChallengeEditor() {
  const { id } = useParams();
  // The key makes React start with fresh state whenever the challenge in the URL changes.
  if (id === undefined) return <NewChallenge />;
  // a non-numeric id ("filters", "mine") is not a challenge: show not-found instead of calling the API
  return isChallengeId(id) ? <EditChallenge key={id} id={id} /> : <NotFound />;
}

function NewChallenge() {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [details, setDetails] = useState(EMPTY_DETAILS);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState(null);

  async function create(e) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const { challenge } = await api('/challenges', { method: 'POST', body: detailsToBody(details) });
      navigate(`/challenges/${challenge.id}/edit`, { replace: true }); // replace: Back skips the empty form
    } catch (err) {
      if (err.status === 401) refresh();
      else setError(err.message);
      setCreating(false);
    }
  }

  return (
    <section>
      <Link to="/challenges/mine">← My challenges</Link>
      <h1 className="page-title">New challenge</h1>
      <form onSubmit={create}>
        {/* A disabled fieldset disables every control inside it, so nothing can be edited while the request runs. */}
        <fieldset disabled={creating} className="plain-fieldset">
          <ChallengeDetailsForm value={details} onChange={setDetails}>
            <div className="button-row">
              <button type="submit" disabled={creating}>{creating ? 'Creating…' : 'Create challenge'}</button>
              {error && <p className="error" role="alert">{error}</p>}
            </div>
          </ChallengeDetailsForm>
        </fieldset>
      </form>
    </section>
  );
}

function EditChallenge({ id }) {
  const editor = useChallengeEditor(id);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const backLink = <Link to="/challenges/mine">← My challenges</Link>;

  if (editor.loadError) {
    return (
      <section>
        {backLink}
        <p className="error" role="alert">{editor.loadError.message}</p>
        {!editor.loadError.notFound && <button type="button" onClick={editor.retry}>Try again</button>}
      </section>
    );
  }
  if (editor.details === null) {
    return <section>{backLink}<p role="status">Loading challenge…</p></section>;
  }
  if (!editor.isOwner) {
    return <section>{backLink}<p>You can only edit your own challenges.</p></section>;
  }

  const busy = editor.saving || editor.deleting;
  const selectedIds = editor.items.map((item) => item.achievementId);

  return (
    <section>
      {backLink}
      <h1 className="page-title">Edit challenge</h1>
      <p><Link to={`/challenges/${id}`}>View challenge</Link></p>
      {/* A disabled fieldset disables every control inside it, so edits made during a save cannot be lost. */}
      <fieldset disabled={busy} className="plain-fieldset">
        <ChallengeDetailsForm value={editor.details} onChange={editor.changeDetails} />

        <h2 className="section-title">Achievements</h2>
        <ChallengeItemList items={editor.items} onChange={editor.changeItems} />

        <h2 className="section-title">Add achievements</h2>
        <AchievementPicker
          selectedIds={selectedIds}
          onAdd={(item) => editor.changeItems([...editor.items, item])}
        />
      </fieldset>

      <div className="button-row">
        <button type="button" onClick={editor.save} disabled={busy}>
          {editor.saving ? 'Saving…' : 'Save changes'}
        </button>
        {editor.dirty && <span className="muted">Unsaved changes</span>}
        {editor.message && (
          <p className={editor.message.error ? 'error' : 'muted'} role={editor.message.error ? 'alert' : 'status'}>
            {editor.message.text}
          </p>
        )}
        {confirmingDelete ? (
          <>
            <span>Delete this challenge for good?</span>
            <button type="button" className="danger" onClick={editor.remove} disabled={busy}>
              {editor.deleting ? 'Deleting…' : 'Yes, delete'}
            </button>
            <button type="button" className="secondary" onClick={() => setConfirmingDelete(false)} disabled={busy}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="secondary" onClick={() => setConfirmingDelete(true)} disabled={busy}>
            Delete challenge
          </button>
        )}
      </div>
    </section>
  );
}
