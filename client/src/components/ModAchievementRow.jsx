// One row of the author's achievement list: read-only with Edit/Delete, an edit form, or a delete question.
// Owns its own busy/error state, so an error (such as the 409 "used in a challenge") shows inside the row.
import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';

export default function ModAchievementRow({ mod, achievement: a, editing, deleting, onEdit, onAskDelete, onCancel, onChanged }) {
  const { refresh } = useAuth();
  const [draft, setDraft] = useState(null); // the edit form's values; null when not editing
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const url = `/mods/${mod.id}/achievements/${a.id}`;

  // Runs one request; `work` returns what to do after it succeeded.
  async function run(work) {
    setBusy(true);
    setError(null);
    try {
      await work();
      onChanged();
    } catch (err) {
      if (err.status === 401) refresh();
      else setError(err.message);
    }
    setBusy(false);
  }

  const save = (e) => {
    e.preventDefault();
    return run(() => api(url, { method: 'PATCH', body: { name: draft.name.trim(), description: draft.description, hidden: draft.hidden } }));
  };
  const remove = () => run(() => api(url, { method: 'DELETE' }));

  // The draft is rebuilt from the latest data on every Edit; an old error goes away once the row is back to normal.
  if (!editing && !deleting && error !== null) setError(null);
  const startEdit = () => { setDraft({ name: a.name, description: a.description, hidden: a.hidden }); onEdit(); };

  let body;
  if (editing && draft !== null) {
    const set = (field) => (e) => setDraft({ ...draft, [field]: e.target.value });
    body = (
      <form onSubmit={save} className="form">
        <p><code>{a.apiName}</code> <span className="muted">(the API name cannot be changed)</span></p>
        <fieldset disabled={busy} className="plain-fieldset">
          <label className="field">
            Name
            <input type="text" value={draft.name} onChange={set('name')} maxLength={100} required />
          </label>
          <label className="field">
            Description
            <textarea value={draft.description} onChange={set('description')} maxLength={500} rows={2} />
          </label>
          <label className="check">
            <input type="checkbox" checked={draft.hidden} onChange={(e) => setDraft({ ...draft, hidden: e.target.checked })} />
            Hidden
          </label>
        </fieldset>
        <div className="item-buttons">
          <button type="submit" disabled={busy || draft.name.trim() === ''}>{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel</button>
        </div>
      </form>
    );
  } else {
    body = (
      <>
        <div className="achievement-body">
          <h4 className="achievement-name">{a.name} {a.hidden && <span className="badge">Hidden</span>}</h4>
          <p className="muted"><code>{a.apiName}</code></p>
          {a.description !== '' && <p className="muted">{a.description}</p>}
        </div>
        {deleting ? (
          <div className="item-buttons">
            <span>Delete this achievement and its unlocks?</span>
            <button type="button" className="danger" disabled={busy} onClick={remove}>{busy ? 'Deleting…' : 'Yes, delete'}</button>
            <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel</button>
          </div>
        ) : (
          <div className="item-buttons">
            <button type="button" className="secondary" onClick={startEdit}>Edit</button>
            <button type="button" className="secondary" onClick={onAskDelete}>Delete</button>
          </div>
        )}
      </>
    );
  }

  return (
    <li className="item-row">
      {body}
      {error && <p className="error mod-row-error" role="alert">{error}</p>}
    </li>
  );
}
