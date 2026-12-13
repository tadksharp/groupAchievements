// Tests for usesSampleData in src/lib/user.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usesSampleData } from '../src/lib/user.js';

test('usesSampleData is true for the demo user and for a sample player', () => {
  assert.equal(usesSampleData({ isDemo: true, isSample: false }), true);
  assert.equal(usesSampleData({ isDemo: false, isSample: true }), true);
});

test('usesSampleData is false for a real user, a user without the flags, and no user', () => {
  assert.equal(usesSampleData({ isDemo: false, isSample: false }), false);
  assert.equal(usesSampleData({}), false);
  assert.equal(usesSampleData(null), false);
});
