// Sort options for the Library and the function that applies them.
import { completionPercent } from './format.js';

export const SORTS = {
  name: 'Name',
  played: 'Most played',
  high: 'Highest completion',
  low: 'Lowest completion',
};

// Returns a new sorted array. Games never synced have no completion, so they go last in both
// completion sorts.
export function sortGames(games, sort) {
  const byName = (a, b) => a.name.localeCompare(b.name);
  const percent = (g) => completionPercent(g.unlockedCount, g.achievementCount);
  const copy = [...games];
  if (sort === 'played') return copy.sort((a, b) => b.playtimeMinutes - a.playtimeMinutes || byName(a, b));
  if (sort === 'high' || sort === 'low') {
    const direction = sort === 'high' ? -1 : 1;
    return copy.sort((a, b) => {
      if ((a.lastSyncedAt === null) !== (b.lastSyncedAt === null)) return a.lastSyncedAt === null ? 1 : -1;
      return direction * (percent(a) - percent(b)) || byName(a, b);
    });
  }
  return copy.sort(byName);
}
