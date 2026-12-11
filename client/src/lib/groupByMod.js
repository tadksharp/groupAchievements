// Groups the server's flat, ordered modAchievements list into one { modId, modName, achievements } per mod.

export function groupByMod(modAchievements) {
  const groups = [];
  for (const a of modAchievements) {
    // The server orders by mod, so an achievement belongs to the last group or starts a new one.
    const last = groups[groups.length - 1];
    if (last && last.modId === a.modId) last.achievements.push(a);
    else groups.push({ modId: a.modId, modName: a.modName, achievements: [a] });
  }
  return groups;
}
