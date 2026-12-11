// The author's list of a mod's achievements (edit in place, two-step delete) and the "Add achievement" form.
// The list renders from `mod` (props), so it updates when the page's quiet reload brings the new data.
import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import ModAchievementRow from './ModAchievementRow.jsx';

const EMPTY = { apiName: '', name: '', description: '', hidden: false };
const ACHIEVEMENT_LIMIT = 100; // per mod; the server enforces it too (409)

export default function ModAchievementsEditor({ mod, onChanged }) {
  const { refresh } = useAuth();
  // At most one row is being edited or asked "delete?", and never both: starting one cancels the other.
  const [editingId, setEditingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  // One request at a time across all rows, and its error ({ id, message }) is shown inside the row it belongs to.
  const [rowBusy, setRowBusy] = useState(false);
  const [rowError, setRowError] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState(null);

  const startEdit = (id) => { setEditingId(id); setDeletingId(null); setRowError(null); };
  const startDelete = (id) => { setDeletingId(id); setEditingId(null); setRowError(null); };
  const cancel = () => { setEditingId(null); setDeletingId(null); setRowError(null); };
  const full = mod.achievements.length >= ACHIEVEMENT_LIMIT;

  // Runs one row request; `work` sends it, and onChanged (reload the page) runs only if it succeeded.
  async function runRow(id, work) {
    setRowBusy(true);
    setRowError(null);
    try {
      await work();
      cancel();
      onChanged();
    } catch (err) {
      if (err.status === 401) refresh();
      else setRowError({ id, message: err.message });
    }
    setRowBusy(false);
  }
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function add(e) {
    e.preventDefault();
    setAdding(true);
    setAddError(null);
    try {
      await api(`/mods/${mod.id}/achievements`, {
        method: 'POST',
        body: { ...form, apiName: form.apiName.trim(), name: form.name.trim() },
      });
      setForm(EMPTY); // cleared only on success, so an error keeps what was typed
      onChanged();
    } catch (err) {
      if (err.status === 401) refresh();
      else setAddError(err.message);
    }
    setAdding(false);
  }

  return (
    <div>
      <h3 className="section-title mod-group-title">Achievements ({mod.achievements.length} of {ACHIEVEMENT_LIMIT})</h3>
      {mod.achievements.length === 0 && <p className="muted">This mod has no achievements yet.</p>}
      <ul className="stack-list">
        {mod.achievements.map((a) => (
          <ModAchievementRow
            key={a.id}
            achievement={a}
            editing={editingId === a.id} // if the row vanishes, editingId just matches nothing
            deleting={deletingId === a.id}
            busy={rowBusy}
            error={rowError?.id === a.id ? rowError.message : null}
            onEdit={() => startEdit(a.id)}
            onAskDelete={() => startDelete(a.id)}
            onCancel={cancel}
            onSave={(body) => runRow(a.id, () => api(`/mods/${mod.id}/achievements/${a.id}`, { method: 'PATCH', body }))}
            onDelete={() => runRow(a.id, () => api(`/mods/${mod.id}/achievements/${a.id}`, { method: 'DELETE' }))}
          />
        ))}
      </ul>

      <h4 className="section-title mod-group-title">Add achievement</h4>
      <form onSubmit={add}>
        <fieldset disabled={adding || full} className="plain-fieldset">
          <div className="form">
            <label className="field">
              API name
              <input type="text" value={form.apiName} onChange={set('apiName')} maxLength={64} required />
              <span className="muted">The id your mod sends, for example boss_rush_complete. It cannot be changed later.</span>
            </label>
            <label className="field">
              Name
              <input type="text" value={form.name} onChange={set('name')} maxLength={100} required />
            </label>
            <label className="field">
              Description
              <textarea value={form.description} onChange={set('description')} maxLength={500} rows={2} />
            </label>
            <label className="check">
              <input type="checkbox" checked={form.hidden} onChange={(e) => setForm({ ...form, hidden: e.target.checked })} />
              Hidden: the description stays secret until a player unlocks it
            </label>
          </div>
        </fieldset>
        <div className="button-row">
          <button type="submit" disabled={adding || full || form.apiName.trim() === '' || form.name.trim() === ''}>
            {adding ? 'Adding…' : 'Add achievement'}
          </button>
          {full && <span className="muted">{ACHIEVEMENT_LIMIT} achievements is the limit.</span>}
        </div>
        {addError && <p className="error" role="alert">{addError}</p>}
      </form>
    </div>
  );
}
