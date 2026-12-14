// The creator's invite link for a group challenge: create, replace or revoke it; the link is shown once in a SecretBox.
// The page (ChallengeView) owns the just-created link (`url`), so it survives a tab switch or a join/leave that remounts this panel.
// Whether a link exists comes from `invite` (the server's answer, refreshed by the page's quiet reload) or from `url` (just created).
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { formatDate } from '../lib/format.js';
import SecretBox from './SecretBox.jsx';

export default function InvitePanel({ challengeId, invite, url, onUrl, onChanged }) {
  const { refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // Set after a successful revoke so the no-link state shows at once, before the reload brings `invite` up to date.
  const [revoked, setRevoked] = useState(false);
  // A fresh `invite` from the server is the truth again, so the local flag is dropped.
  useEffect(() => {
    setRevoked(false);
  }, [invite]);
  // The new link counts as "a link exists" even before the reload brings `invite` up to date.
  const hasLink = !revoked && (invite !== null || url !== null);

  // Runs one request; `work` sends it and updates the page's link, and onChanged (reload the challenge) runs only if it succeeded.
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
      setRevoked(false);
      onUrl(result.url); // a replaced link shows the new one instead of the old one
    });

  const revoke = () =>
    run(async () => {
      await api(`/challenges/${challengeId}/invite`, { method: 'DELETE' });
      setRevoked(true);
      onUrl(null);
    });

  return (
    <div className="card invite-panel">
      <p className="muted panel-intro">Anyone with the invite link can join this challenge and see its members.</p>
      {/* key: a new link gets a fresh box, so its "Copied" label starts over */}
      {url !== null && <SecretBox key={url} label="Invite link" value={url} onDismiss={() => onUrl(null)} />}
      {!hasLink ? (
        <button type="button" disabled={busy} onClick={create}>{busy ? 'Working…' : 'Create invite link'}</button>
      ) : (
        <>
          {invite && <p>Link created on {formatDate(invite.createdAt)}</p>}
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
