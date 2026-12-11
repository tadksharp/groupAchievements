// Mod page (/mods/:id): the mod, its achievements and the player's link token. The author's dashboard shows only for the mod's owner.
import { Link, useParams } from 'react-router-dom';
import AchievementRow from '../components/AchievementRow.jsx';
import LinkTokenPanel from '../components/LinkTokenPanel.jsx';
import ModAchievementsEditor from '../components/ModAchievementsEditor.jsx';
import ModDetailsForm from '../components/ModDetailsForm.jsx';
import ModKeys from '../components/ModKeys.jsx';
import RefreshFailedNotice from '../components/RefreshFailedNotice.jsx';
import { isChallengeId } from '../lib/loadState.js';
import { useApiLoad } from '../lib/useApiLoad.js';
import NotFound from './NotFound.jsx';

// The key gives each mod fresh state (such as a shown link token) when the id in the URL changes.
export default function ModDetail() {
  const { id } = useParams();
  // isChallengeId is just a positive-integer check; "new" or "abc" matches :id but is not a mod, so never call the API.
  return isChallengeId(id) ? <ModView key={id} id={id} /> : <NotFound />;
}

function ModView({ id }) {
  const { data, error, status, refreshFailed, reload, reloadQuietly } = useApiLoad(`/mods/${id}`);
  const backLink = <Link to="/mods">← Mods</Link>;

  if (error) {
    const missing = status === 404 || status === 400;
    return (
      <section>
        {backLink}
        <p className="error" role="alert">{error}</p>
        {!missing && <button type="button" onClick={reload}>Try again</button>}
      </section>
    );
  }
  if (data === null) return <section>{backLink}<p role="status">Loading mod…</p></section>;

  const { mod } = data;
  return (
    <section>
      {backLink}
      <h1 className="page-title">{mod.name}</h1>
      {refreshFailed && <RefreshFailedNotice onRetry={reloadQuietly} />}
      <p className="muted">for {mod.parentGame.name} · by {mod.authorName}</p>
      {mod.description !== '' && <p>{mod.description}</p>}
      {!mod.parentInLibrary && (
        <p className="muted">
          You do not own {mod.parentGame.name}, so these achievements show as 'Not in your library' in challenges.
        </p>
      )}

      {mod.isOwner ? (
        <>
          <h2 className="section-title">Mod dashboard</h2>
          <ModDetailsForm mod={mod} onChanged={reloadQuietly} />
          <ModAchievementsEditor mod={mod} onChanged={reloadQuietly} />
          <ModKeys mod={mod} onChanged={reloadQuietly} />
        </>
      ) : (
        <>
          <h2 className="section-title">Achievements</h2>
          {mod.achievements.length === 0 ? (
            <p className="muted">This mod has no achievements yet.</p>
          ) : (
            <ol className="card-grid">
              {mod.achievements.map((a) => (
                <AchievementRow key={a.id} achievement={{ ...a, iconUrl: null, globalPct: null }} showRarity={false} />
              ))}
            </ol>
          )}
        </>
      )}

      <h2 className="section-title">Link this mod to your account</h2>
      <LinkTokenPanel mod={mod} onChanged={reloadQuietly} />
      <p><Link to={`/console?mod=${mod.id}`}>Open the test console for this mod</Link></p>
    </section>
  );
}
