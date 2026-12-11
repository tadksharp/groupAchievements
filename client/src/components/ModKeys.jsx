// The author's API keys for one mod: list, create (plaintext shown once in a SecretBox) and revoke with a confirm.
// The new key's plaintext lives in this component's state, so the page's quiet reload does not clear it.
import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { formatDate } from '../lib/format.js';
import SecretBox from './SecretBox.jsx';

const KEY_LIMIT = 5; // active keys per mod; the server enforces it too (409)

export default function ModKeys({ mod, onChanged }) {
  const { refresh } = useAuth();
  const [label, setLabel] = useState('');
  const [shown, setShown] = useState(null); // { id, plaintext } of the new key, until "Done" or until that key is revoked
  const [revokingId, setRevokingId] = useState(null); // the key whose "Revoke?" question is open
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const activeCount = mod.keys.filter((k) => k.revokedAt === null).length;
  const full = activeCount >= KEY_LIMIT;

  // Runs one request; `work` sends it and updates local state, and onChanged (reload the page) runs only if it succeeded.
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

  const create = (e) => {
    e.preventDefault();
    return run(async () => {
      const result = await api(`/mods/${mod.id}/keys`, { method: 'POST', body: { label: label.trim() } });
      setShown({ id: result.key.id, plaintext: result.plaintext });
      setLabel('');
    });
  };

  const revoke = (keyId) =>
    run(async () => {
      await api(`/mods/${mod.id}/keys/${keyId}`, { method: 'DELETE' });
      setRevokingId(null);
      if (shown?.id === keyId) setShown(null); // a revoked key's plaintext is useless, so stop showing it
    });

  return (
    <div>
      <h3 className="subsection-title">API keys</h3>
      <p className="muted">
        A key lets your mod call the unlock API. Anyone holding it can unlock this mod's achievements, so revoke a key that leaks.
      </p>
      {/* key: a new key gets a fresh box, so its "Copied" label starts over */}
      {shown !== null && <SecretBox key={shown.plaintext} label="Your new API key" value={shown.plaintext} onDismiss={() => setShown(null)} />}

      {mod.keys.length > 0 && (
        <div className="card table-scroll">
          <table className="key-table">
            <thead>
              <tr><th>Key</th><th>Label</th><th>Created</th><th>Last used</th><th>Status</th><th><span className="visually-hidden">Actions</span></th></tr>
            </thead>
            <tbody>
              {mod.keys.map((k) => (
                <tr key={k.id}>
                  <td><code>{k.prefix}…</code></td>
                  <td>{k.label}</td>
                  <td>{formatDate(k.createdAt)}</td>
                  <td>{k.lastUsedAt === null ? 'Never' : formatDate(k.lastUsedAt)}</td>
                  <td>{k.revokedAt === null ? 'Active' : `Revoked on ${formatDate(k.revokedAt)}`}</td>
                  <td>
                    {k.revokedAt === null && (revokingId === k.id ? (
                      <div className="item-buttons">
                        <span>Revoke this key?</span>
                        <button type="button" className="danger compact" disabled={busy} onClick={() => revoke(k.id)}>Yes, revoke</button>
                        <button type="button" className="secondary compact" disabled={busy} onClick={() => setRevokingId(null)}>Cancel</button>
                      </div>
                    ) : (
                      <button type="button" className="secondary compact" disabled={busy} aria-label={`Revoke key ${k.prefix}`} onClick={() => setRevokingId(k.id)}>Revoke</button>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <form onSubmit={create}>
        <fieldset disabled={busy || full} className="plain-fieldset">
          <div className="form">
            <label className="field">
              Label (optional)
              <input type="text" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={50} />
            </label>
            <div className="button-row">
              <button type="submit" disabled={busy || full}>Create key</button>
              {full && <span className="muted">5 active keys is the limit. Revoke one first.</span>}
            </div>
          </div>
        </fieldset>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
