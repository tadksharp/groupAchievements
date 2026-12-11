// Demo-only button that restores the sample games, challenges and mods. It asks for confirmation in place (no browser
// dialog) and calls onDone() after a successful reset; the page decides what to reload. Renders nothing for other users.
import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';

export default function ResetSampleData({ onDone }) {
  const { user, refresh } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (!user.isDemo) return null;

  async function reset() {
    setBusy(true);
    setError(null);
    try {
      await api('/demo/reset', { method: 'POST' });
      setConfirming(false);
      onDone();
    } catch (err) {
      // The server's text is ready to show, including the "reset less than two minutes ago" 429.
      if (err.status === 401) refresh();
      else setError(err.message);
      setConfirming(false);
    }
    setBusy(false);
  }

  return (
    <div className="reset-sample">
      {confirming ? (
        <>
          <p>This restores the sample games, challenges and mods for everyone using the demo account.</p>
          <div className="button-row">
            <button type="button" className="danger" disabled={busy} onClick={reset}>Yes, reset</button>
            <button type="button" className="secondary" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </>
      ) : (
        <button type="button" className="secondary" disabled={busy} onClick={() => setConfirming(true)}>Reset sample data</button>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
