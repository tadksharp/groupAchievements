// Sort options for the Library and the function that applies them.
import { completionPercent } from './format.js';

export const SORTS = {
  name: 'Name',
  played: 'Most played',
  high: 'Highest completion',
  low: 'Lowest completion',
};

// Returns a new sorted array. Games never synced, and synced games with no achievements, have no completion,
// so they go last in both completion sorts (never-synced after no-achievements).
export function sortGames(games, sort) {
  const byName = (a, b) => a.name.localeCompare(b.name);
  const percent = (g) => completionPercent(g.unlockedCount, g.achievementCount);
  const copy = [...games];
  if (sort === 'played') return copy.sort((a, b) => b.playtimeMinutes - a.playtimeMinutes || byName(a, b));
  if (sort === 'high' || sort === 'low') {
    const direction = sort === 'high' ? -1 : 1;
    // 0 = has a completion, 1 = synced but no achievements, 2 = never synced
    const rank = (g) => (g.lastSyncedAt === null ? 2 : g.achievementCount === 0 ? 1 : 0);
    return copy.sort((a, b) => {
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      return direction * (percent(a) - percent(b)) || byName(a, b);
    });
  }
  return copy.sort(byName);
}

// The games the Library's "Sync achievements" button works through: only played games can have unlocks,
// and never-synced ones go first. Returns a new array.
export function gamesToSync(games) {
  return games
    .filter((g) => g.playtimeMinutes > 0)
    .sort((a, b) => (a.lastSyncedAt === null ? 0 : 1) - (b.lastSyncedAt === null ? 0 : 1));
}
