// The player's link token for one mod: generate, replace or revoke it; the plaintext is shown once in a SecretBox.
// The plaintext and `mine` live in this component's state, so the page's quiet reload (onChanged) does not clear them.
import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { formatDate } from '../lib/format.js';
import SecretBox from './SecretBox.jsx';

export default function LinkTokenPanel({ mod, onChanged }) {
  const { refresh } = useAuth();
  const [plaintext, setPlaintext] = useState(null); // the new token, until "Done" or revoke
  // What this panel last did: undefined = nothing yet, a token = generated, null = revoked.
  // It wins over mod.linkToken, which is stale until the page's quiet reload lands (or forever if that fails).
  const [mine, setMine] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const token = mine === undefined ? mod.linkToken : mine;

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

  const generate = () =>
    run(async () => {
      const result = await api('/link-tokens', { method: 'POST', body: { modId: mod.id } });
      setPlaintext(result.plaintext); // a regenerated token replaces the one shown before
      setMine(result.linkToken);
    });

  const revoke = () =>
    run(async () => {
      await api(`/link-tokens/${token.id}`, { method: 'DELETE' });
      setPlaintext(null);
      setMine(null);
    });

  return (
    <div>
      <p className="muted panel-intro">A link token lets this mod unlock its achievements for you. Paste it into the mod's settings.</p>
      {/* key: a new token gets a fresh box, so its "Copied" label starts over */}
      {plaintext !== null && (
        <SecretBox key={plaintext} label="Your link token" value={plaintext} onDismiss={() => setPlaintext(null)} />
      )}
      {token === null ? (
        <button type="button" disabled={busy} onClick={generate}>
          {busy ? 'Working…' : 'Generate link token'}
        </button>
      ) : (
        <>
          <p>You generated a link token on {formatDate(token.createdAt)}.</p>
          <div className="button-row">
            <button type="button" disabled={busy} onClick={generate}>{busy ? 'Working…' : 'Generate a new one'}</button>
            <span className="muted">The old token stops working.</span>
            <button type="button" className="danger" disabled={busy} onClick={revoke}>{busy ? 'Working…' : 'Revoke'}</button>
          </div>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
