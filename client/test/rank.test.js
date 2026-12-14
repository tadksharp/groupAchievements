// Tests for the rank helpers in src/lib/rank.js (plain functions, no browser needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankLabel, ranksFor } from '../src/lib/rank.js';

test('rankLabel: "Rank r of m"', () => {
  assert.equal(rankLabel(1, 4), 'Rank 1 of 4');
  assert.equal(rankLabel(3, 3), 'Rank 3 of 3');
});

test('ranksFor: empty list gives no ranks', () => {
  assert.deepEqual(ranksFor([]), []);
});

test('ranksFor: everyone tied shares rank 1', () => {
  assert.deepEqual(ranksFor([{ unlockedCount: 4 }, { unlockedCount: 4 }, { unlockedCount: 4 }]), [1, 1, 1]);
});

test('ranksFor: no ties counts 1, 2, 3', () => {
  assert.deepEqual(ranksFor([{ unlockedCount: 9 }, { unlockedCount: 5 }, { unlockedCount: 0 }]), [1, 2, 3]);
});

test('ranksFor: ties share a rank and the next rank skips ([5,5,2] gives [1,1,3])', () => {
  assert.deepEqual(ranksFor([{ unlockedCount: 5 }, { unlockedCount: 5 }, { unlockedCount: 2 }]), [1, 1, 3]);
});
