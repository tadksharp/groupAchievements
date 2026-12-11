// Builds the API path for the Browse list from the three filter values.

// Only non-empty filters are sent; URLSearchParams does the URL-encoding (and keeps insertion order).
export function browsePath({ tag, appId, difficulty }) {
  const params = new URLSearchParams();
  if (tag) params.set('tag', tag);
  if (appId) params.set('appId', appId);
  if (difficulty) params.set('difficulty', difficulty);
  const query = params.toString();
  return query === '' ? '/challenges' : `/challenges?${query}`;
}
