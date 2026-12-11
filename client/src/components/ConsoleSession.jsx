// Steps 2-4 of the Test Console for one mod: get a key and a link token, call the mod API, and see the log.
// The key, the token and the log live only in this component's state; the page keys it by mod id, so choosing
// another mod remounts it and everything is cleared with no reset code.
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiLoad } from '../lib/useApiLoad.js';
import { callModApi, curlFor } from '../lib/modApi.js';
import ConsoleLog from './ConsoleLog.jsx';

const LOG_LIMIT = 20;

export default function ConsoleSession({ modId }) {
  const { refresh } = useAuth();
  const { data, error: loadError, reload } = useApiLoad(`/mods/${modId}`);
  const [key, setKey] = useState('');
  const [token, setToken] = useState('');
  const [pick, setPick] = useState(''); // chosen achievement apiName; '' = the first one
  const [other, setOther] = useState(''); // free-text apiName, for trying a name the mod does not have
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null); // { message, status } from a key or token request
  const [log, setLog] = useState([]);
  const [unlocked, setUnlocked] = useState(false); // true when the latest unlock call succeeded
  const nextId = useRef(1); // React keys for log entries

  if (loadError) return <><p className="error" role="alert">{loadError}</p><button type="button" onClick={reload}>Try again</button></>;
  if (data === null) return <p>Loading mod…</p>;
  const { mod } = data;
  const achievements = mod.achievements;
  const chosen = pick === '' ? (achievements[0]?.apiName ?? '') : pick;
  const apiName = other.trim() !== '' ? other.trim() : chosen; // what "Send unlock" will send
  const ready = key !== '' && token !== '' && !busy;

  // Runs a key or token request. A 401 means the session ended, so refresh() sends the user to sign in.
  async function session(work) {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (err) {
      if (err.status === 401) refresh();
      else setProblem({ message: err.message, status: err.status });
    }
    setBusy(false);
  }

  const createKey = () => session(async () => {
    const result = await api(`/mods/${mod.id}/keys`, { method: 'POST', body: { label: 'Test console' } });
    setKey(result.plaintext);
  });
  const generateToken = () => session(async () => {
    const result = await api('/link-tokens', { method: 'POST', body: { modId: mod.id } });
    setToken(result.plaintext);
  });

  // Calls the mod API. A 401 here is a normal answer to show in the log, not a lost session, so no refresh().
  async function send(method, path, body) {
    setBusy(true);
    const result = await callModApi({ method, path, key, token, body });
    const entry = {
      id: nextId.current++,
      time: new Date().toLocaleTimeString(),
      method,
      path: `/api/v1${path}`,
      curl: curlFor({ method, path, body, origin: window.location.origin }),
      ...result,
    };
    setLog((prev) => [entry, ...prev].slice(0, LOG_LIMIT));
    setUnlocked(path === '/unlock' && result.status === 200);
    setBusy(false);
  }

  return (
    <>
      <h2>2. API key</h2>
      <label className="field">
        API key
        <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
      </label>
      {mod.isOwner ? (
        <div className="button-row">
          <button type="button" disabled={busy} onClick={createKey}>Create a key for me</button>
        </div>
      ) : (
        <p className="muted">Only the mod's author can create keys. Paste one if you have it.</p>
      )}
      {problem?.status === 409 && <p className="error" role="alert">{problem.message} <Link to={`/mods/${mod.id}`}>Open the mod page</Link></p>}

      <h2>3. Link token</h2>
      <label className="field">
        Link token
        <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
      </label>
      <div className="button-row">
        <button type="button" disabled={busy} onClick={generateToken}>Generate a link token for me</button>
        <span className="muted">This replaces any link token you already have for this mod.</span>
      </div>
      {problem && problem.status !== 409 && <p className="error" role="alert">{problem.message}</p>}

      <h2>4. Call the API</h2>
      <div className="form">
        {achievements.length === 0 ? (
          <p className="muted">This mod has no achievements yet.</p>
        ) : (
          <label className="field">
            Achievement
            <select value={chosen} onChange={(e) => setPick(e.target.value)}>
              {achievements.map((a) => <option key={a.id} value={a.apiName}>{a.name} ({a.apiName})</option>)}
            </select>
          </label>
        )}
        <label className="field">
          Other API name (optional, to try a 404)
          <input type="text" value={other} onChange={(e) => setOther(e.target.value)} maxLength={64} />
        </label>
      </div>
      <p className="muted">{apiName === '' ? 'Nothing to unlock yet: type an API name.' : <>Send unlock will send <code>{apiName}</code>.</>}</p>
      <div className="button-row">
        <button type="button" disabled={!ready || apiName === ''} onClick={() => send('POST', '/unlock', { achievement: apiName })}>Send unlock</button>
        <button type="button" className="secondary" disabled={!ready} onClick={() => send('GET', '/status')}>Get status</button>
      </div>
      {unlocked && <p>Unlocked. Open a challenge that uses this achievement to see your progress change. <Link to="/challenges/mine">My challenges</Link></p>}

      <h2>Log</h2>
      <ConsoleLog entries={log} onClear={() => setLog([])} />
    </>
  );
}
