// The Test Console's request log: newest first, each entry shows the call as curl, the status in words and the JSON answer.
// Entries hold no key or token (curl text uses placeholders), so nothing secret is ever rendered here.

const STATUS_WORDS = {
  0: 'No response',
  200: 'OK',
  400: 'Bad request',
  401: 'Unauthorized',
  404: 'Not found',
  429: 'Too many requests',
};

// "401 Unauthorized"; a status without a plain-words label shows just the number.
export function statusLabel(status) {
  const words = STATUS_WORDS[status];
  return words === undefined ? String(status) : `${status} ${words}`;
}

export default function ConsoleLog({ entries, onClear }) {
  if (entries.length === 0) return <p className="muted">No calls yet. Send one above and it appears here.</p>;
  return (
    <div>
      <div className="button-row">
        <button type="button" className="secondary" onClick={onClear}>Clear log</button>
        <span className="muted">The newest 20 calls are kept.</span>
      </div>
      <ul className="console-log">
        {entries.map((e) => (
          <li key={e.id} className="console-entry">
            <p className="console-entry-head">
              <span className="muted">{e.time}</span> <strong>{e.method} {e.path}</strong>{' '}
              <span className={e.status === 200 ? 'badge badge-done' : 'badge'}>{statusLabel(e.status)}</span>
            </p>
            <pre className="console-pre">{e.curl}</pre>
            <pre className="console-pre">{JSON.stringify(e.body, null, 2)}</pre>
          </li>
        ))}
      </ul>
    </div>
  );
}
