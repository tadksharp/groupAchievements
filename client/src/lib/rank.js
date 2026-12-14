// Ranking helpers for group challenges. The server ranks members the same way (ties share a rank).

// "Rank 2 of 5"
export function rankLabel(rank, memberCount) {
  return `Rank ${rank} of ${memberCount}`;
}

// Ranks for members already sorted by unlockedCount, highest first. A member who ties the one before
// shares that rank; the next different count takes its position, so [5, 5, 2] becomes [1, 1, 3].
export function ranksFor(members) {
  const ranks = [];
  members.forEach((m, i) => {
    const tiedWithPrevious = i > 0 && m.unlockedCount === members[i - 1].unlockedCount;
    ranks.push(tiedWithPrevious ? ranks[i - 1] : i + 1);
  });
  return ranks;
}
