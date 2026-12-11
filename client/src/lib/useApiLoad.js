// Loads one API path into { data, error, status }, reloading when the path changes or reload() is called.
// Each result is stored with the key it was requested for ("path#reloadCount"), and only shown while that key is current,
// so a new path never briefly shows the previous path's data.
// reload() and reloadQuietly() are new functions on every render, so never put them in a dependency list.
// Use reload() after an error, or when a "Loading..." state is wanted: the key changes, so the old data disappears.
// Use reloadQuietly() after a change the page just made: the key stays the same, so the current data stays on screen
// until the fresh answer replaces it. A failed quiet refetch keeps the old data too (stateAfterError), so a secret shown once
// is not lost; only a 401 does something (refresh). A failed normal load or reload() still shows the error.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { stateAfterError, visibleLoad } from './loadState.js';

export function useApiLoad(path) {
  const { refresh } = useAuth();
  const [state, setState] = useState({ key: null, data: null, error: null, status: null });
  const [reloadCount, setReloadCount] = useState(0);
  const [quietCount, setQuietCount] = useState(0); // an effect dependency but not part of key, so data stays visible
  const key = `${path}#${reloadCount}`;

  useEffect(() => {
    let cancelled = false; // set when the key changes or the page unmounts, so a late response is ignored
    api(path)
      .then((result) => {
        if (!cancelled) setState({ key, data: result, error: null, status: null });
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401) refresh();
        setState((prev) => stateAfterError(prev, key, err));
      });
    return () => {
      cancelled = true;
    };
  }, [key, quietCount]); // path and reloadCount are inside key; refresh is only called here, never a reason to reload

  return {
    ...visibleLoad(state, key),
    reload: () => setReloadCount((n) => n + 1),
    reloadQuietly: () => setQuietCount((n) => n + 1),
  };
}
