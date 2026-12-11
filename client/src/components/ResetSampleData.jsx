// Demo-only button that restores the sample games, challenges and mods. It asks for confirmation in place (no browser
// dialog) and calls onDone() after a successful reset; the page decides what to reload. Renders nothing for other users.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';

export default function ResetSampleData({ onDone }) {
  const { user, refresh } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false); // the last reset succeeded; cleared when the button is pressed again
  // A ref, not state: the request may finish after the page was left, and then nothing may be set or called (as in useBulkSync).
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  if (!user.isDemo) return null;

  async function reset() {
    setBusy(true);
    setError(null);
    try {
      await api('/demo/reset', { method: 'POST' });
      if (!mountedRef.current) return;
      setConfirming(false);
      setDone(true);
      onDone();
    } catch (err) {
      if (!mountedRef.current) return;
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
        <>
          {done && <p role="status">Sample data reset.</p>}
          <button type="button" className="secondary compact" disabled={busy} onClick={() => { setDone(false); setConfirming(true); }}>Reset sample data</button>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
