// Browse public challenges. The three filters live in the URL so a filtered view can be linked and survives reload.
import { Link, useSearchParams } from 'react-router-dom';
import ChallengeCard from '../components/ChallengeCard.jsx';
import { browsePath } from '../lib/browseQuery.js';
import { readBrowseFilters } from '../lib/loadState.js';
import { DIFFICULTIES, LIST_LIMIT_NOTE } from '../lib/messages.js';
import { useApiLoad } from '../lib/useApiLoad.js';

export default function ChallengeBrowse() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { tag, appId, difficulty } = readBrowseFilters(searchParams);
  const anyFilter = tag !== '' || appId !== '' || difficulty !== '';

  const list = useApiLoad(browsePath({ tag, appId, difficulty }));
  const filters = useApiLoad('/challenges/filters');

  // Copy the current params, change one key, and write them back to the URL.
  function setFilter(name, value) {
    const next = new URLSearchParams(searchParams);
    if (value === '') next.delete(name);
    else next.set(name, value);
    setSearchParams(next);
  }
  // Delete only the three filter keys, so any other parameter in the URL stays.
  function clearFilters() {
    const next = new URLSearchParams(searchParams);
    for (const name of ['tag', 'appId', 'difficulty']) next.delete(name);
    setSearchParams(next);
  }

  // The options come from the server; keep a URL value that is not among them so the select still shows it.
  const tagOptions = filters.data ? filters.data.tags : [];
  const gameOptions = filters.data ? filters.data.games : [];
  const tagMissing = tag !== '' && !tagOptions.some((t) => t.tag === tag);
  const difficultyMissing = difficulty !== '' && !DIFFICULTIES.some((_, i) => String(i + 1) === difficulty);
  const gameMissing = appId !== '' && !gameOptions.some((g) => String(g.appId) === appId);

  const challenges = list.data ? list.data.challenges : null;

  return (
    <section>
      <h1 className="page-title">Challenges</h1>
      <div className="card filter-bar challenge-filters">
        <label className="field">
          Tag
          <select value={tag} onChange={(e) => setFilter('tag', e.target.value)}>
            <option value="">Any tag</option>
            {tagMissing && <option value={tag}>{tag}</option>}
            {tagOptions.map((t) => <option key={t.tag} value={t.tag}>{t.tag} ({t.count})</option>)}
          </select>
        </label>
        <label className="field">
          Game
          <select value={appId} onChange={(e) => setFilter('appId', e.target.value)}>
            <option value="">Any game</option>
            {gameMissing && <option value={appId}>{appId}</option>}
            {gameOptions.map((g) => <option key={g.appId} value={String(g.appId)}>{g.name} ({g.count})</option>)}
          </select>
        </label>
        <label className="field">
          Difficulty
          <select value={difficulty} onChange={(e) => setFilter('difficulty', e.target.value)}>
            <option value="">Any difficulty</option>
            {difficultyMissing && <option value={difficulty}>{difficulty}</option>}
            {DIFFICULTIES.map((label, i) => <option key={label} value={String(i + 1)}>{label}</option>)}
          </select>
        </label>
        {anyFilter && <button type="button" className="secondary" onClick={clearFilters}>Clear filters</button>}
      </div>
      {filters.error && <p className="muted">Filter options could not be loaded.</p>}

      {list.error && (
        <>
          <p className="error" role="alert">{list.error}</p>
          <div className="button-row">
            {list.status === 400
              ? <button type="button" onClick={clearFilters}>Clear filters</button>
              : <button type="button" onClick={list.reload}>Try again</button>}
          </div>
        </>
      )}
      {!list.error && challenges === null && <p role="status">Loading challenges…</p>}
      {challenges !== null && challenges.length === 0 && (
        anyFilter
          ? <p className="muted">No challenges match these filters.</p>
          : <p className="muted">No public challenges yet. A challenge appears here once it is public and has at least one achievement. Make one from <Link to="/challenges/mine">My challenges</Link>.</p>
      )}
      {challenges !== null && challenges.length > 0 && (
        <>
          <h2 className="section-title">Results</h2>
          <p className="muted" role="status">
            Showing {challenges.length} {challenges.length === 1 ? 'challenge' : 'challenges'}
            {challenges.length === 100 && `. ${LIST_LIMIT_NOTE}`}
          </p>
          <ul className="card-grid challenge-results">
            {challenges.map((c) => <ChallengeCard key={c.id} challenge={c} to={`/challenges/${c.id}`} />)}
          </ul>
        </>
      )}
    </section>
  );
}
