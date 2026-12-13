// The creator's invite link for a group challenge: create, replace or revoke it; the link is shown once in a SecretBox.
// The link and `mine` live in this component's state, so the page's quiet reload (onChanged) does not clear them.
import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { formatDate } from '../lib/format.js';
import SecretBox from './SecretBox.jsx';

export default function InvitePanel({ challengeId, invite, onChanged }) {
  const { refresh } = useAuth();
  const [url, setUrl] = useState(null); // the new link, until "Done" or revoke
  // What this panel last did: undefined = nothing yet, { createdAt } = created, null = revoked.
  // It wins over the invite prop, which is stale until the page's quiet reload lands (or forever if that fails).
  const [mine, setMine] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const current = mine === undefined ? invite : mine;

  // Runs one request; `work` sends it and updates local state, and onChanged (reload the challenge) runs only if it succeeded.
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

  const create = () =>
    run(async () => {
      const result = await api(`/challenges/${challengeId}/invite`, { method: 'POST' });
      setUrl(result.url); // a replaced link shows the new one instead of the old one
      setMine({ createdAt: result.createdAt });
    });

  const revoke = () =>
    run(async () => {
      await api(`/challenges/${challengeId}/invite`, { method: 'DELETE' });
      setUrl(null);
      setMine(null);
    });

  return (
    <div className="card invite-panel">
      <p className="muted panel-intro">Anyone with the invite link can join this challenge and see its members.</p>
      {/* key: a new link gets a fresh box, so its "Copied" label starts over */}
      {url !== null && <SecretBox key={url} label="Invite link" value={url} onDismiss={() => setUrl(null)} />}
      {!current ? (
        <button type="button" disabled={busy} onClick={create}>{busy ? 'Working…' : 'Create invite link'}</button>
      ) : (
        <>
          <p>Link created on {formatDate(current.createdAt)}</p>
          <div className="button-row">
            <button type="button" className="secondary" disabled={busy} onClick={create}>{busy ? 'Working…' : 'Create a new link'}</button>
            <button type="button" className="danger" disabled={busy} onClick={revoke}>{busy ? 'Working…' : 'Revoke link'}</button>
          </div>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
