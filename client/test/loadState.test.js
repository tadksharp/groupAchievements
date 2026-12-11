// Tests for visibleLoad, stateAfterError, readBrowseFilters and isChallengeId in src/lib/loadState.js (plain functions, no browser needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stateAfterError, visibleLoad, readBrowseFilters, isChallengeId } from '../src/lib/loadState.js';

const stored = { key: '/a#0', data: { x: 1 }, error: null, status: null };

test('visibleLoad shows the stored result for the same key', () => {
  assert.deepEqual(visibleLoad(stored, '/a#0'), { data: { x: 1 }, error: null, status: null, refreshFailed: false });
});

test('visibleLoad shows loading for another path or another reload count', () => {
  const loading = { data: null, error: null, status: null, refreshFailed: false };
  assert.deepEqual(visibleLoad(stored, '/b#0'), loading);
  assert.deepEqual(visibleLoad(stored, '/a#1'), loading);
});

test('visibleLoad shows nothing before the first result', () => {
  assert.deepEqual(visibleLoad({ key: null, data: null, error: null, status: null }, '/a#0'), { data: null, error: null, status: null, refreshFailed: false });
});

test('visibleLoad passes an error and its status through', () => {
  const failed = { key: '/a#0', data: null, error: 'Nope', status: 404 };
  assert.deepEqual(visibleLoad(failed, '/a#0'), { data: null, error: 'Nope', status: 404, refreshFailed: false });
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

test('stateAfterError keeps the data on screen when a quiet reload fails (same key)', () => {
  assert.equal(stateAfterError(stored, '/a#0', true, new Error('Boom')).data, stored.data);
});

test('stateAfterError shows the error when a quiet reload fails but nothing is on screen yet', () => {
  const nothing = { key: '/a#0', data: null, error: null, status: null };
  assert.deepEqual(stateAfterError(nothing, '/a#0', true, new Error('Boom')), { key: '/a#0', data: null, error: 'Boom', status: null });
});

test('stateAfterError shows the error when a normal load fails, even if the key already has data (path A, B, A)', () => {
  const err = Object.assign(new Error('Boom'), { status: 500 });
  assert.deepEqual(stateAfterError(stored, '/a#0', false, err), { key: '/a#0', data: null, error: 'Boom', status: 500 });
});

test('stateAfterError shows the error when the key is new (first load, reload() or another path)', () => {
  const err = Object.assign(new Error('Boom'), { status: 500 });
  const failed = { key: '/a#1', data: null, error: 'Boom', status: 500 };
  assert.deepEqual(stateAfterError(stored, '/a#1', false, err), failed);
  assert.deepEqual(stateAfterError({ key: null, data: null, error: null, status: null }, '/a#1', false, err), failed);
  assert.deepEqual(stateAfterError(stored, '/b#0', false, err), { ...failed, key: '/b#0' });
  // even a "quiet" flag cannot keep data that belongs to another key
  assert.deepEqual(stateAfterError(stored, '/b#0', true, err), { ...failed, key: '/b#0' });
});

test('stateAfterError replaces an earlier error for the same key and defaults status to null', () => {
  const earlier = { key: '/a#0', data: null, error: 'Old', status: 500 };
  assert.deepEqual(stateAfterError(earlier, '/a#0', false, new Error('New')), { key: '/a#0', data: null, error: 'New', status: null });
});

test('a quiet reload that fails keeps the data and raises the refreshFailed flag', () => {
  const next = stateAfterError(stored, '/a#0', true, new Error('Boom'));
  assert.deepEqual(visibleLoad(next, '/a#0'), { data: { x: 1 }, error: null, status: null, refreshFailed: true });
});
