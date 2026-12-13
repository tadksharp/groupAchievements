// Mod Test Console (/console?mod=<id>): plays the part of a game mod so the mod API can be tried without a game.
// This page is step 1 (choose a mod); ConsoleSession does the rest and is keyed by the mod id.
import { useSearchParams } from 'react-router-dom';
import ConsoleSession from '../components/ConsoleSession.jsx';
import ResetSampleData from '../components/ResetSampleData.jsx';
import { useAuth } from '../auth/AuthContext.jsx';
import { useApiLoad } from '../lib/useApiLoad.js';
import { usesSampleData } from '../lib/user.js';

export default function TestConsole() {
  const { user } = useAuth();
  const mods = useApiLoad('/mods');
  const [params, setParams] = useSearchParams();

  if (mods.error) {
    return <section><h1 className="page-title">Mod test console</h1><p className="error" role="alert">{mods.error}</p><button type="button" onClick={mods.reload}>Try again</button></section>;
  }
  if (mods.data === null) return <section><h1 className="page-title">Mod test console</h1><p role="status">Loading mods…</p></section>;

  const list = mods.data.mods;
  // An id that is not in the list (or not a number) leaves "Choose a mod…" selected.
  const wanted = params.get('mod') ?? '';
  const selected = list.some((m) => String(m.id) === wanted) ? wanted : '';
  // replace: choosing a mod updates the address (so it can be linked or reloaded) without a history entry per choice.
  const choose = (id) => setParams(id === '' ? {} : { mod: id }, { replace: true });

  return (
    <section>
      <h1 className="page-title">Mod test console</h1>
      <p>This page plays the part of a game mod. It calls the public mod API with an API key and your link token, exactly as a real mod would.</p>
      {/* A reset gives the sample mods new ids, so clear the selection and refresh the list. Quietly: reload() would
          replace the page with "Loading mods…" and unmount this button, and with it the "Sample data reset." message. */}
      <ResetSampleData onDone={() => { choose(''); mods.reloadQuietly(); }} />
      {usesSampleData(user) && <p className="muted">The demo account is shared: if your key or token stops working, someone else replaced it. Create a new one. Earlier visitors may already have unlocked the sample achievements.</p>}

      <h2 className="section-title">1. Mod</h2>
      {list.length === 0 ? (
        <p className="muted">There are no mods yet. Register one on the Mods page first.</p>
      ) : (
        <label className="field">
          Mod
          <select value={selected} onChange={(e) => choose(e.target.value)}>
            <option value="">Choose a mod…</option>
            {list.map((m) => <option key={m.id} value={m.id}>{m.name} (for {m.parentGame.name}){m.isOwner ? ' - yours' : ''}</option>)}
          </select>
        </label>
      )}
      {selected !== '' && <ConsoleSession key={selected} modId={selected} onGone={() => { choose(''); mods.reload(); }} />}
    </section>
  );
}
