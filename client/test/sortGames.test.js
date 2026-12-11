// Tests for sortGames and gamesToSync in src/lib/sortGames.js (plain functions, no browser needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sortGames, gamesToSync } from '../src/lib/sortGames.js';

const game = (name, unlockedCount, achievementCount, lastSyncedAt = '2025-01-01', playtimeMinutes = 10) =>
  ({ appId: name, name, unlockedCount, achievementCount, lastSyncedAt, playtimeMinutes });

test('a synced game with no achievements sorts last in both completion sorts', () => {
  const games = [game('None', 0, 0), game('Low', 1, 10), game('High', 9, 10), game('Never', 0, 0, null)];
  assert.deepEqual(sortGames(games, 'low').map((g) => g.name), ['Low', 'High', 'None', 'Never']);
  assert.deepEqual(sortGames(games, 'high').map((g) => g.name), ['High', 'Low', 'None', 'Never']);
});

test('gamesToSync keeps played games only and puts never-synced ones first', () => {
  const games = [game('Old', 1, 2, '2025-01-01'), game('Idle', 0, 0, null, 0), game('New', 0, 0, null)];
  assert.deepEqual(gamesToSync(games).map((g) => g.name), ['New', 'Old']);
  assert.deepEqual(gamesToSync([game('Idle', 0, 0, null, 0)]), []);
});
