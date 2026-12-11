// Small display helpers: playtime, completion percentage, achievement rarity and dates.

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

// Rarity line for an achievement: what share of all players unlocked it (null = Steam did not say).
export function formatRarity(globalPct) {
  if (globalPct === null) return 'Rarity unknown';
  if (globalPct < 0.1) return 'Under 0.1% of players'; // toFixed(1) would show a misleading "0.0%"
  return `${globalPct.toFixed(1)}% of players`;
}

// The viewer's local date, e.g. "3/14/2025".
export function formatDate(iso) {
  return new Date(iso).toLocaleDateString();
}

// Up to two upper-case initials from a display name, for the avatar circle; "?" when the name is blank.
// Array.from splits by whole characters, so an emoji is not cut in half the way w[0] would.
export function initials(displayName) {
  const words = displayName.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  return words.slice(0, 2).map((w) => Array.from(w)[0].toUpperCase()).join('');
}

// First character of a name, upper-cased, for the icon fallback tiles; '' for an empty or blank name.
export function firstLetter(name) {
  return Array.from(name.trim())[0]?.toUpperCase() ?? '';
}
