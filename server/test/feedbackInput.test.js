// Unit tests for the rating and comment body checks (no database).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRating, parseComment } from '../src/feedbackInput.js';

test('parseRating accepts whole numbers 1 to 5 only', () => {
  for (const r of [1, 2, 3, 4, 5]) assert.deepEqual(parseRating({ rating: r }), { rating: r });
  for (const bad of [0, 6, 2.5, '4', null, undefined, NaN, true, -1]) {
    assert.deepEqual(parseRating({ rating: bad }), { error: 'Rating must be a whole number from 1 to 5' });
  }
  for (const body of [undefined, null, [], 'x', 5]) {
    assert.deepEqual(parseRating(body), { error: 'Request body must be a JSON object' });
  }
});

test('parseComment trims, and counts code points between 1 and 1000', () => {
  assert.deepEqual(parseComment({ body: '  hi \n' }), { body: 'hi' });
  assert.deepEqual(parseComment({ body: '😀'.repeat(1000) }), { body: '😀'.repeat(1000) }); // 1000 characters, 2000 UTF-16 units
  for (const bad of ['', '  ', 'a'.repeat(1001), '😀'.repeat(1001), 'a\0b', 5, null, undefined]) {
    assert.deepEqual(parseComment({ body: bad }), { error: 'Comment must be 1 to 1000 characters' });
  }
  assert.deepEqual(parseComment(undefined), { error: 'Request body must be a JSON object' });
  assert.deepEqual(parseComment([]), { error: 'Request body must be a JSON object' });
});
