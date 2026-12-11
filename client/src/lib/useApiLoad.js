// Loads one API path into { data, error, status }, reloading when the path changes or reload() is called.
// Each result is stored with the key it was requested for ("path#reloadCount"), and only shown while that key is current,
// so a new path never briefly shows the previous path's data.
// reload is a new function on every render, so never put it in a dependency list.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { visibleLoad } from './loadState.js';

export function useApiLoad(path) {
  const { refresh } = useAuth();
  const [state, setState] = useState({ key: null, data: null, error: null, status: null });
  const [reloadCount, setReloadCount] = useState(0);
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
        setState({ key, data: null, error: err.message, status: err.status ?? null });
      });
    return () => {
      cancelled = true;
    };
  }, [key]); // path and reloadCount are inside key; refresh is only called here, never a reason to reload

  return { ...visibleLoad(state, key), reload: () => setReloadCount((n) => n + 1) };
}
