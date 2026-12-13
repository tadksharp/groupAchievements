// Helpers about the signed-in user.

// True for the shared demo account and the sample players: none of them has a Steam library to sync,
// so the pages show the sample-data messages instead of the Steam ones.
export function usesSampleData(user) {
  return Boolean(user && (user.isDemo || user.isSample));
}
