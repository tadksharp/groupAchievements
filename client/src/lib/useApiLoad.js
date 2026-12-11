// Loads one API path into { data, error, status }, reloading when the path changes or reload() is called.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';

export function useApiLoad(path) {
  const { refresh } = useAuth();
  const [data, setData] = useState(null); // null = still loading (or failed: check error)
  const [error, setError] = useState(null);
  const [status, setStatus] = useState(null); // HTTP status of the failure, null when there is none
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    let cancelled = false; // set when the path changes or the page unmounts, so a late response is ignored
    setData(null);
    setError(null);
    setStatus(null);
    api(path)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err.status === 401) refresh();
        setError(err.message);
        setStatus(err.status ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [path, reloadCount]); // refresh is only called here, never a reason to reload

  return { data, error, status, reload: () => setReloadCount((n) => n + 1) };
}
