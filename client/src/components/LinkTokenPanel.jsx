// The player's link token for one mod: generate, replace or revoke it; the plaintext is shown once in a SecretBox.
// The plaintext lives in this component's state, so the page's quiet reload (onChanged) does not clear it.
import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { formatDate } from '../lib/format.js';
import SecretBox from './SecretBox.jsx';

export default function LinkTokenPanel({ mod, onChanged }) {
  const { refresh } = useAuth();
  const [plaintext, setPlaintext] = useState(null); // the new token, until "Done" or revoke
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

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

  const generate = () =>
    run(async () => {
      const result = await api('/link-tokens', { method: 'POST', body: { modId: mod.id } });
      setPlaintext(result.plaintext); // a regenerated token replaces the one shown before
    });

  const revoke = () =>
    run(async () => {
      await api(`/link-tokens/${mod.linkToken.id}`, { method: 'DELETE' });
      setPlaintext(null);
    });

  return (
    <div>
      <p className="muted">A link token lets this mod unlock its achievements for you. Paste it into the mod's settings.</p>
      {plaintext !== null && (
        <SecretBox label="Your link token" value={plaintext} onDismiss={() => setPlaintext(null)} />
      )}
      {mod.linkToken === null ? (
        <button type="button" disabled={busy} onClick={generate}>
          {busy ? 'Working…' : 'Generate link token'}
        </button>
      ) : (
        <>
          <p>You generated a link token on {formatDate(mod.linkToken.createdAt)}.</p>
          <div className="button-row">
            <button type="button" disabled={busy} onClick={generate}>Generate a new one</button>
            <span className="muted">The old token stops working.</span>
            <button type="button" className="danger" disabled={busy} onClick={revoke}>Revoke</button>
          </div>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
