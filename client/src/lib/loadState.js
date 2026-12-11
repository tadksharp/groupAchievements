// Small pure helpers for the challenge pages (kept out of the components so they can be tested without a browser).

// What useApiLoad shows for a stored result: the result only if it was requested for the current key, else "loading".
const LOADING = { data: null, error: null, status: null };

export function visibleLoad(state, key) {
  // a result stored for an older path (or an earlier reload) must never be shown for the current one
  return state.key === key ? { data: state.data, error: state.error, status: state.status } : LOADING;
}

// What useApiLoad stores when a request fails. If data for this very key is already on screen, the failed request can only
// be a quiet reload (a normal load or reload() changes the key first), so keep that data: it may hold a secret shown once.
export function stateAfterError(state, key, err) {
  if (state.key === key && state.data !== null) return state;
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
