// Tests for groupByMod.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupByMod } from '../src/lib/groupByMod.js';

test('an empty list gives no groups', () => {
  assert.deepEqual(groupByMod([]), []);
});

test('consecutive achievements of one mod share a group, in order', () => {
  const list = [
    { id: 1, modId: 7, modName: 'Alpha' },
    { id: 2, modId: 7, modName: 'Alpha' },
    { id: 3, modId: 9, modName: 'Zed' },
  ];
  const groups = groupByMod(list);
  assert.deepEqual(groups.map((g) => [g.modId, g.modName, g.achievements.map((a) => a.id)]), [[7, 'Alpha', [1, 2]], [9, 'Zed', [3]]]);
});
