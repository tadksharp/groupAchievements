// Tests for filterAndSort in src/lib/sortAchievements.js (plain function, no browser needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterAndSort } from '../src/lib/sortAchievements.js';

// Only the fields the function reads; `id` makes results easy to compare.
const make = (id, extra = {}) => ({ id, name: `Ach ${id}`, hidden: false, globalPct: null, unlocked: false, unlockedAt: null, ...extra });
const ids = (list) => list.map((a) => a.id);

test('filters: all, locked, unlocked, hidden', () => {
  const list = [
    make(1, { unlocked: true }),
    make(2),
    make(3, { hidden: true, unlocked: true }),
    make(4, { hidden: true }),
  ];
  assert.deepEqual(ids(filterAndSort(list, 'all', 'default', '')), [1, 2, 3, 4]);
  assert.deepEqual(ids(filterAndSort(list, 'locked', 'default', '')), [2, 4]);
  assert.deepEqual(ids(filterAndSort(list, 'unlocked', 'default', '')), [1, 3]);
  assert.deepEqual(ids(filterAndSort(list, 'hidden', 'default', '')), [3, 4]);
});

test('default sort keeps the input order', () => {
  const list = [make(3), make(1), make(2)];
  assert.deepEqual(ids(filterAndSort(list, 'all', 'default', '')), [3, 1, 2]);
});

test('rarest first and most common first put unknown rarity last in both', () => {
  const list = [make(1, { globalPct: 50 }), make(2), make(3, { globalPct: 1.5 }), make(4, { globalPct: 20 })];
  assert.deepEqual(ids(filterAndSort(list, 'all', 'rarest', '')), [3, 4, 1, 2]);
  assert.deepEqual(ids(filterAndSort(list, 'all', 'common', '')), [1, 4, 3, 2]);
});

test('name sort is alphabetical', () => {
  const list = [make(1, { name: 'Charlie' }), make(2, { name: 'alpha' }), make(3, { name: 'Bravo' })];
  assert.deepEqual(ids(filterAndSort(list, 'all', 'name', '')), [2, 3, 1]);
});

test('recent sort: dated unlocks newest first, then undated unlocks, then locked', () => {
  const list = [
    make(1),
    make(2, { unlocked: true }),
    make(3, { unlocked: true, unlockedAt: '2026-01-01T00:00:00Z' }),
    make(4, { unlocked: true, unlockedAt: '2026-06-01T00:00:00Z' }),
    make(5),
  ];
  assert.deepEqual(ids(filterAndSort(list, 'all', 'recent', '')), [4, 3, 2, 1, 5]);
});

test('ties keep the original order (stable sort)', () => {
  const list = [make(1, { globalPct: 5 }), make(2, { globalPct: 5 }), make(3, { globalPct: 5 }), make(4), make(5)];
  assert.deepEqual(ids(filterAndSort(list, 'all', 'rarest', '')), [1, 2, 3, 4, 5]);
  assert.deepEqual(ids(filterAndSort(list, 'all', 'recent', '')), [1, 2, 3, 4, 5]);
});

test('the input array is not changed', () => {
  const list = [make(2, { globalPct: 9 }), make(1, { globalPct: 1 })];
  const copy = [...list];
  filterAndSort(list, 'all', 'rarest', '');
  assert.deepEqual(list, copy);
});

test('search is a case-insensitive substring of the name, trimmed; empty matches all', () => {
  const list = [make(1, { name: 'Speed Runner' }), make(2, { name: 'Collector' }), make(3, { name: 'SPEEDY' })];
  assert.deepEqual(ids(filterAndSort(list, 'all', 'default', ' speed ')), [1, 3]);
  assert.deepEqual(ids(filterAndSort(list, 'all', 'default', '')), [1, 2, 3]);
  assert.deepEqual(ids(filterAndSort(list, 'all', 'default', 'zzz')), []);
});
