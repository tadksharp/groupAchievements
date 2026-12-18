// The viewer's own rating of a challenge: five star buttons and a Clear rating button.
// The server answers every change with the new rating summary, which goes to the page through `onChange`.
import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';

const STARS = [1, 2, 3, 4, 5];

export default function RatingControl({ challengeId, mine, onChange }) {
  const { refresh } = useAuth();
  const [busy, setBusy] = useState(false); // true while a request runs; every button is disabled meanwhile
  const [error, setError] = useState(null);

  // Pressing a star sends PUT; Clear rating sends DELETE. Both answer { rating: summary }.
  async function send(method, body) {
    setBusy(true);
    setError(null);
    try {
      const result = await api(`/challenges/${challengeId}/rating`, { method, body });
      onChange(result.rating);
    } catch (err) {
      if (err.status === 401) refresh();
      else setError(err.message);
    }
    setBusy(false);
  }

  return (
    <div className="rating-control">
      <div role="group" aria-label="Your rating" className="button-row">
        <span className="rating-label" aria-hidden="true">Your rating</span>
        {STARS.map((n) => (
          <button
            key={n}
            type="button"
            className={`secondary compact rating-star${mine !== null && n <= mine ? ' rating-star-on' : ''}`}
            aria-label={n === 1 ? '1 star' : `${n} stars`}
            aria-pressed={mine !== null && n <= mine} // every star up to the viewer's rating counts as pressed
            disabled={busy}
            onClick={() => send('PUT', { rating: n })}
          >
            ★
          </button>
        ))}
        {mine !== null && (
          <button type="button" className="secondary compact" disabled={busy} onClick={() => send('DELETE')}>Clear rating</button>
        )}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
