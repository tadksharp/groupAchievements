// Filter, sort and search options for the Game Detail page, and the pure function that applies them.

export const FILTERS = {
  all: 'All',
  locked: 'Locked',
  unlocked: 'Unlocked',
  hidden: 'Hidden',
};

export const SORTS = {
  default: 'Steam order',
  rarest: 'Rarest first',
  common: 'Most common first',
  name: 'Name',
  recent: 'Recently unlocked',
};

const matchesFilter = {
  all: () => true,
  locked: (a) => !a.unlocked,
  unlocked: (a) => a.unlocked,
  hidden: (a) => a.hidden, // hidden achievements, whether or not they are unlocked
};

// Case-insensitive substring on the name; an empty search matches everything.
function matchesSearch(achievement, search) {
  return achievement.name.toLowerCase().includes(search.trim().toLowerCase());
}

// Unknown rarity (null) always goes last, so the direction only applies to known values.
function byRarity(direction) {
  return (a, b) => {
    if (a.globalPct === null || b.globalPct === null) {
      return (a.globalPct === null) - (b.globalPct === null);
    }
    return direction * (a.globalPct - b.globalPct);
  };
}

const byName = (a, b) => a.name.localeCompare(b.name);

// Unlocked with a date first, then unlocked without a date, then locked.
function recentGroup(a) {
  if (!a.unlocked) return 2;
  return a.unlockedAt === null ? 1 : 0;
}

function byRecent(a, b) {
  const groupDifference = recentGroup(a) - recentGroup(b);
  if (groupDifference !== 0) return groupDifference;
  if (recentGroup(a) === 0) return new Date(b.unlockedAt) - new Date(a.unlockedAt); // newest first
  return 0;
}

const comparators = {
  rarest: byRarity(1),
  common: byRarity(-1),
  name: byName,
  recent: byRecent,
};

// Returns a new array and never changes the input. Array.sort is stable, so ties keep the
// order the API returned (Steam order); 'default' does no sorting at all.
export function filterAndSort(achievements, filter, sort, search) {
  const kept = achievements.filter((a) => matchesFilter[filter](a) && matchesSearch(a, search));
  const compare = comparators[sort];
  return compare ? kept.sort(compare) : kept; // filter() already made a copy, so sorting it is safe
}
