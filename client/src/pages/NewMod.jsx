// Register a mod (/mods/new): a name, a description and one game from your library.
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { DEMO_LIBRARY_MESSAGE } from '../lib/messages.js';
import { useApiLoad } from '../lib/useApiLoad.js';
import { usesSampleData } from '../lib/user.js';

export default function NewMod() {
  const { user, refresh } = useAuth();
  const navigate = useNavigate();
  const games = useApiLoad('/games');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [appId, setAppId] = useState(''); // the select's value is always a string; '' = nothing chosen
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const backLink = <Link to="/mods">← Mods</Link>;

  if (games.error) {
    return (
      <section>
        {backLink}
        <p className="error" role="alert">{games.error}</p>
        <button type="button" onClick={games.reload}>Try again</button>
      </section>
    );
  }
  if (games.data === null) return <section>{backLink}<p role="status">Loading your games…</p></section>;

  if (games.data.games.length === 0) {
    return (
      <section>
        {backLink}
        <h1 className="page-title">Register a mod</h1>
        {usesSampleData(user) ? (
          <p className="muted">{DEMO_LIBRARY_MESSAGE}</p>
        ) : (
          <p>A mod belongs to a game in your library. Sync your library first. <Link to="/library">Go to Library</Link></p>
        )}
      </section>
    );
  }

  async function create(e) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { mod } = await api('/mods', {
        method: 'POST',
        body: { name: name.trim(), description, parentAppId: Number(appId) }, // the API wants a number, not "620"
      });
      navigate(`/mods/${mod.id}`, { replace: true }); // replace: Back skips the empty form
    } catch (err) {
      if (err.status === 401) refresh();
      else setError(err.message);
      setSaving(false);
    }
  }

  return (
    <section>
      {backLink}
      <h1 className="page-title">Register a mod</h1>
      <form onSubmit={create}>
        <fieldset disabled={saving} className="plain-fieldset">
          <div className="form">
            <label className="field">
              Name
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required />
            </label>
            <label className="field">
              Description
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} rows={4} />
            </label>
            <label className="field">
              Game
              <select value={appId} onChange={(e) => setAppId(e.target.value)} required>
                <option value="">Choose a game…</option>
                {games.data.games.map((g) => <option key={g.appId} value={g.appId}>{g.name}</option>)}
              </select>
            </label>
            <div className="button-row">
              <button type="submit" disabled={saving || name.trim() === '' || appId === ''}>
                {saving ? 'Registering…' : 'Register mod'}
              </button>
              {error && <p className="error" role="alert">{error}</p>}
            </div>
          </div>
        </fieldset>
      </form>
    </section>
  );
}
