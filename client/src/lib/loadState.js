// Small pure helpers for the challenge pages (kept out of the components so they can be tested without a browser).

// What useApiLoad shows for a stored result: the result only if it was requested for the current key, else "loading".
const LOADING = { data: null, error: null, status: null, refreshFailed: false };

export function visibleLoad(state, key) {
  // a result stored for an older path (or an earlier reload) must never be shown for the current one
  return state.key === key
    ? { data: state.data, error: state.error, status: state.status, refreshFailed: state.refreshFailed === true }
    : LOADING;
}

// What useApiLoad stores when a request fails. `quiet` is true only for a reloadQuietly() request: if data for this very key
// is already on screen, keep it (it may hold a secret shown once) and raise refreshFailed so the page can say it may be
// out of date. Any other failed load shows the error. The next stored result drops the flag, because it has no refreshFailed.
export function stateAfterError(state, key, quiet, err) {
  if (quiet && state.key === key && state.data !== null) return { ...state, refreshFailed: true };
  return { key, data: null, error: err.message, status: err.status ?? null };
}

// A challenge id in the URL is a positive whole number; anything else ("filters", "abc") is not a challenge.
export const isChallengeId = (id) => /^[1-9]\d*$/.test(id);

// Which filters the Browse page reads from the URL. The tag is lowercased because the server stores tags in lowercase.
export function readBrowseFilters(searchParams) {
  return {
    tag: (searchParams.get('tag') ?? '').toLowerCase(),
    appId: searchParams.get('appId') ?? '',
    difficulty: searchParams.get('difficulty') ?? '',
  };
}
