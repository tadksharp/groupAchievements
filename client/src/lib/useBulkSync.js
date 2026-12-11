// Hook that syncs achievements for many games, one request at a time, with progress and Stop.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

export const PRIVATE_ACHIEVEMENTS_MESSAGE =
  'Steam did not share your achievement progress. Set Game details to Public in your Steam privacy settings.';

// onGameSynced(appId, result) updates that card; onUnauthorized() is called on a 401.
export default function useBulkSync({ onGameSynced, onUnauthorized }) {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(null); // { done, total, name } while running
  const [stopping, setStopping] = useState(false); // Stop was pressed; true until the loop ends
  // Once finished: { text, fatal, sawPrivate }. text is the counts line, fatal is the message that
  // ended the loop early (or null), sawPrivate is true if any game's progress was hidden.
  const [summary, setSummary] = useState(null);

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
    setStopping(true); // the current request still finishes, so the page shows "Stopping…" meanwhile
  }

  // Requests are sequential on purpose: Steam rate limits, and each request must fit
  // a serverless time limit. `games` is the list to sync, already in the order to sync it.
  async function start(games) {
    stopRef.current = false;
    setStopping(false);
    setRunning(true);
    setSummary(null);
    let synced = 0;
    let failed = 0;
    let streak = 0; // failures in a row; one success resets it
    let lastError = null; // message of the most recent failure
    let sawPrivate = false;
    let fatal = null; // a message that ended the loop early (503, expired session, 3 failures in a row)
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
        streak = 0;
        if (result.isPrivate) sawPrivate = true;
        else onGameSynced(game.appId, result);
      } catch (err) {
        if (!mountedRef.current) return;
        if (err.status === 401) {
          onUnauthorized();
          fatal = err.message;
          break;
        }
        // 429 is our own per-game cooldown: the game was synced seconds ago (for example by an earlier Sync press),
        // so it is up to date. Count it as synced and keep the failure streak at zero.
        if (err.status === 429) {
          synced++;
          streak = 0;
          continue;
        }
        // 503 means Steam is not set up or is rate limiting: more requests would just fail too.
        if (err.status === 503) {
          fatal = err.message;
          break;
        }
        failed++;
        streak++;
        lastError = err.message;
        // Three failures in a row means something is wrong for every game (for example a rejected key).
        if (streak >= 3) {
          fatal = lastError;
          break;
        }
      }
    }

    const counts =
      `${stopped ? 'Stopped. ' : ''}Synced ${synced} ${synced === 1 ? 'game' : 'games'}` +
      (failed > 0 ? `, ${failed} failed (${lastError}).` : '.');
    setRunning(false);
    setStopping(false);
    setProgress(null);
    // Both are kept: the counts say what got done, the fatal message says why the loop ended.
    setSummary({ text: counts, fatal, sawPrivate });
  }

  return { running, stopping, progress, summary, start, stop };
}
