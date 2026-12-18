// Text for a challenge's rating summary: the long form for the detail page, the short form for cards.

// "No ratings yet", or "★ 4.3 (12 ratings)". toFixed(1) keeps one decimal, so a whole average shows as "5.0".
export function formatRating(average, count) {
  if (count === 0) return 'No ratings yet';
  return `★ ${average.toFixed(1)} (${count} ${count === 1 ? 'rating' : 'ratings'})`;
}

// "★ 4.3 (12)"; callers only use it when count is above 0.
export function formatRatingShort(average, count) {
  return `★ ${average.toFixed(1)} (${count})`;
}
