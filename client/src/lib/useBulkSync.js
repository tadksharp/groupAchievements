// Hook that syncs achievements for many games, one request at a time, with progress and Stop.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

export const PRIVATE_ACHIEVEMENTS_MESSAGE =
  'Steam did not share your achievement progress. Set Game details to Public in your Steam privacy settings.';

// onGameSynced(appId, result) updates that card; onUnauthorized() is called on a 401.
export default function useBulkSync({ onGameSynced, onUnauthorized }) {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null); // { done, total, name } while running
  const [summary, setSummary] = useState(null); // { text, error } once finished

  // Refs, not state: the loop reads these between requests and must see the latest value,
  // while a state variable would be stale inside the already-running async function.
  const stopRef = useRef(false);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      // Leaving the page ends the loop after its current request and blocks later setState calls.
      mountedRef.current = false;
    };
  }, []);

  function stop() {
    stopRef.current = true;
  }

  // Requests are sequential on purpose: Steam rate limits, and each request must fit
  // a serverless time limit. `games` is the list to sync, already in the order to sync it.
  async function start(games) {
    stopRef.current = false;
    setRunning(true);
    setSummary(null);
    let synced = 0;
    let failed = 0;
    let sawPrivate = false;
    let fatal = null; // a message that ended the loop early (503, expired session)
    let stopped = false;

    for (let i = 0; i < games.length; i++) {
      if (!mountedRef.current) return;
      if (stopRef.current) {
        stopped = true;
        break;
      }
      const game = games[i];
      setProgress({ done: i + 1, total: games.length, name: game.name });
      try {
        const result = await api(`/sync/${game.appId}`, { method: 'POST' });
        if (!mountedRef.current) return;
        synced++;
        if (result.isPrivate) sawPrivate = true;
        else onGameSynced(game.appId, result);
      } catch (err) {
        if (!mountedRef.current) return;
        if (err.status === 401) {
          onUnauthorized();
          fatal = err.message;
          break;
        }
        // 503 means Steam is not set up or is rate limiting: more requests would just fail too.
        if (err.status === 503) {
          fatal = err.message;
          break;
        }
        failed++;
      }
    }

    const counts =
      `${stopped ? 'Stopped. ' : ''}Synced ${synced} ${synced === 1 ? 'game' : 'games'}` +
      (failed > 0 ? `, ${failed} failed.` : '.');
    setRunning(false);
    setProgress(null);
    // A fatal message replaces the counts: it is what the user needs to act on.
    setSummary({ text: fatal ?? counts, error: fatal !== null, sawPrivate });
  }

  return { running, progress, summary, start, stop };
}
