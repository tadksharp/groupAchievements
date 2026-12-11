// The author's form for a mod's name and description, plus the two-step "Delete mod".
// Inputs are seeded from `mod` once (the page is keyed by mod id); "unchanged" compares them with the latest `mod`.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';

export default function ModDetailsForm({ mod, onChanged }) {
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState(mod.name);
  const [description, setDescription] = useState(mod.description);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  // The server trims both, so compare the trimmed text: a saved trailing newline must not leave Save enabled.
  const unchanged = name.trim() === mod.name && description.trim() === mod.description;

  // Runs one request; `work` sends it and updates the page (reload or navigate) when it succeeded.
  async function run(work) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      if (err.status === 401) refresh();
      else setError(err.message); // includes the 409 "used in challenges" message when deleting
    }
    setBusy(false);
  }

  const save = (e) => {
    e.preventDefault();
    return run(async () => {
      await api(`/mods/${mod.id}`, { method: 'PATCH', body: { name: name.trim(), description } });
      onChanged();
    });
  };

  const remove = () =>
    run(async () => {
      await api(`/mods/${mod.id}`, { method: 'DELETE' });
      navigate('/mods'); // the mod is gone, so there is nothing to reload; this component unmounts, so run's later setBusy(false) is ignored
    });

  return (
    <form onSubmit={save}>
      <fieldset disabled={busy} className="plain-fieldset">
        <div className="form">
          <label className="field">
            Name
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />
          </label>
          <label className="field">
            Description
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} rows={4} />
          </label>
          <div className="button-row">
            <button type="submit" disabled={busy || unchanged || name.trim() === ''}>
              Save details
            </button>
          </div>
        </div>
      </fieldset>
      <div className="button-row">
        {confirmingDelete ? (
          <>
            <span>Delete this mod for good? Its achievements, keys and players' unlocks go with it.</span>
            <button type="button" className="danger" disabled={busy} onClick={remove}>
              {busy ? 'Deleting…' : 'Yes, delete'}
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={() => setConfirmingDelete(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className="secondary" disabled={busy} onClick={() => setConfirmingDelete(true)}>
            Delete mod
          </button>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
