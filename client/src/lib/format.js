// Small display helpers for the Library: playtime text and completion percentage.

export function formatPlaytime(minutes) {
  if (minutes === 0) return 'Never played';
  if (minutes < 60) return `${minutes} min`;
  return `${(minutes / 60).toFixed(1)} h`;
}

// Whole-number percent from 0 to 100, rounded down so 199 of 200 never shows as 100%; a game with no achievements counts as 0.
export function completionPercent(unlocked, total) {
  if (total === 0) return 0;
  return Math.floor((unlocked / total) * 100);
}
