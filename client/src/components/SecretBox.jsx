// Shows a secret (API key or link token) exactly once, with a Copy button; "Done" hides it for good.
import { useEffect, useRef, useState } from 'react';

export default function SecretBox({ label, value, onDismiss }) {
  const [copied, setCopied] = useState(false);
  const inputRef = useRef(null);

  // The box appears after a button press and the secret is easy to miss, so move keyboard and screen-reader focus to it.
  useEffect(() => {
    inputRef.current.focus();
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      // clipboard blocked: the user can still select the text by hand
    }
  }

  return (
    <div className="card secret-box">
      <label className="field">
        {label}
        {/* readOnly (not disabled) so the text can be selected; one click selects all of it */}
        <input ref={inputRef} type="text" readOnly value={value} onFocus={(e) => e.target.select()} />
      </label>
      <div className="button-row">
        <button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
        <button type="button" className="secondary" onClick={onDismiss}>Done</button>
      </div>
      <p className="muted">Copy it now. It will not be shown again.</p>
    </div>
  );
}
