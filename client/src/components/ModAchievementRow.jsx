// One row of the author's achievement list: read-only with Edit/Delete, an edit form, or a delete question.
// The editor owns the requests, `busy` and the error (shown inside the row, such as the 409 "used in a challenge");
// this component only keeps the edit form's draft.
import { useState } from 'react';

export default function ModAchievementRow({
  achievement: a, editing, deleting, busy, error, onEdit, onAskDelete, onCancel, onSave, onDelete,
}) {
  const [draft, setDraft] = useState(null); // the edit form's values; null when not editing

  const save = (e) => {
    e.preventDefault();
    onSave({ name: draft.name.trim(), description: draft.description, hidden: draft.hidden });
  };
  // The draft is rebuilt from the latest data on every Edit.
  const startEdit = () => { setDraft({ name: a.name, description: a.description, hidden: a.hidden }); onEdit(); };

  let body;
  if (editing && draft !== null) {
    const set = (field) => (e) => setDraft({ ...draft, [field]: e.target.value });
    body = (
      <form onSubmit={save} className="row-form">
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
          <button type="submit" className="compact" disabled={busy || draft.name.trim() === ''}>{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" className="secondary compact" disabled={busy} onClick={onCancel}>Cancel</button>
        </div>
      </form>
    );
  } else {
    body = (
      <>
        <div className="achievement-card-body">
          <h4 className="achievement-name">{a.name} {a.hidden && <span className="pill">Hidden</span>}</h4>
          <p className="achievement-text"><code>{a.apiName}</code></p>
          {a.description !== '' && <p className="achievement-text">{a.description}</p>}
        </div>
        {deleting ? (
          <div className="item-buttons">
            <span>Delete this achievement and its unlocks?</span>
            <button type="button" className="danger compact" disabled={busy} onClick={onDelete}>{busy ? 'Deleting…' : 'Yes, delete'}</button>
            <button type="button" className="secondary compact" disabled={busy} onClick={onCancel}>Cancel</button>
          </div>
        ) : (
          <div className="item-buttons">
            <button type="button" className="secondary compact" disabled={busy} aria-label={`Edit ${a.name}`} onClick={startEdit}>Edit</button>
            <button type="button" className="secondary compact" disabled={busy} aria-label={`Delete ${a.name}`} onClick={onAskDelete}>Delete</button>
          </div>
        )}
      </>
    );
  }

  return (
    <li className="card item-row">
      {body}
      {error && <p className="error mod-row-error" role="alert">{error}</p>}
    </li>
  );
}
