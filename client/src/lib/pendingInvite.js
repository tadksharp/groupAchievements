// Remembers an invite token across the trip to Steam and back.
// The token lives in sessionStorage (this tab only, gone when it closes), never in a URL the server sees.
// Every function takes the storage as its last argument so tests can pass a fake.

const KEY = 'pendingInvite';

// Same shape the server makes: "inv_" plus 32 URL-safe characters.
export function isInviteToken(text) {
  return typeof text === 'string' && /^inv_[A-Za-z0-9_-]{32}$/.test(text);
}

export function savePendingInvite(token, storage) {
  if (!isInviteToken(token)) return;
  try {
    (storage ?? window.sessionStorage).setItem(KEY, token);
  } catch {
    // Storage blocked (private mode, full): the visitor just opens the link again after signing in.
  }
}

// Returns the stored token and removes it, so it is used at most once. null when there is none or it is malformed.
export function takePendingInvite(storage) {
  try {
    const store = storage ?? window.sessionStorage; // reading this can itself throw when storage is blocked
    const value = store.getItem(KEY);
    store.removeItem(KEY);
    return isInviteToken(value) ? value : null;
  } catch {
    return null;
  }
}
