// Tests for visibleLoad, readBrowseFilters and isChallengeId in src/lib/loadState.js (plain functions, no browser needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visibleLoad, readBrowseFilters, isChallengeId } from '../src/lib/loadState.js';

const stored = { key: '/a#0', data: { x: 1 }, error: null, status: null };

test('visibleLoad shows the stored result for the same key', () => {
  assert.deepEqual(visibleLoad(stored, '/a#0'), { data: { x: 1 }, error: null, status: null });
});

test('visibleLoad shows loading for another path or another reload count', () => {
  const loading = { data: null, error: null, status: null };
  assert.deepEqual(visibleLoad(stored, '/b#0'), loading);
  assert.deepEqual(visibleLoad(stored, '/a#1'), loading);
});

test('visibleLoad shows nothing before the first result', () => {
  assert.deepEqual(visibleLoad({ key: null, data: null, error: null, status: null }, '/a#0'), { data: null, error: null, status: null });
});

test('visibleLoad passes an error and its status through', () => {
  const failed = { key: '/a#0', data: null, error: 'Nope', status: 404 };
  assert.deepEqual(visibleLoad(failed, '/a#0'), { data: null, error: 'Nope', status: 404 });
});

test('readBrowseFilters reads the three filters and lowercases the tag', () => {
  assert.deepEqual(readBrowseFilters(new URLSearchParams('tag=SoulsLike&appId=620&difficulty=4&other=x')),
    { tag: 'soulslike', appId: '620', difficulty: '4' });
  assert.deepEqual(readBrowseFilters(new URLSearchParams('')), { tag: '', appId: '', difficulty: '' });
});

test('isChallengeId accepts positive whole numbers only', () => {
  for (const id of ['1', '42', '2147483647']) assert.equal(isChallengeId(id), true, id);
  for (const id of ['filters', 'mine', 'abc', '0', '01', '-1', '1.5', '', '1a']) assert.equal(isChallengeId(id), false, id);
});
