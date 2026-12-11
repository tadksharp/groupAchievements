// Shown by a page that reloads quietly (useApiLoad's reloadQuietly) when the refetch failed: the old data stays on screen.
export default function RefreshFailedNotice({ onRetry }) {
  return (
    <div className="notice button-row">
      <p className="error" role="alert">Could not refresh. The page may be out of date.</p>
      <button type="button" onClick={onRetry}>Try again</button>
    </div>
  );
}
