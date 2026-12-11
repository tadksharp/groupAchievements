// Small pure helpers for the challenge pages (kept out of the components so they can be tested without a browser).

// What useApiLoad shows for a stored result: the result only if it was requested for the current key, else "loading".
const LOADING = { data: null, error: null, status: null };

export function visibleLoad(state, key) {
  // a result stored for an older path (or an earlier reload) must never be shown for the current one
  return state.key === key ? { data: state.data, error: state.error, status: state.status } : LOADING;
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
