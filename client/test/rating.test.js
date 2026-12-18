// Tests for the rating text helpers in src/lib/rating.js (plain functions, no browser needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatRating, formatRatingShort } from '../src/lib/rating.js';

test('formatRating: no ratings', () => {
  assert.equal(formatRating(null, 0), 'No ratings yet');
});

test('formatRating: plural and singular', () => {
  assert.equal(formatRating(4.3, 12), '★ 4.3 (12 ratings)');
  assert.equal(formatRating(5, 1), '★ 5.0 (1 rating)');
});

test('formatRating: the average always shows one decimal', () => {
  assert.equal(formatRating(3, 2), '★ 3.0 (2 ratings)');
});

test('formatRatingShort: compact form for cards', () => {
  assert.equal(formatRatingShort(4.3, 12), '★ 4.3 (12)');
  assert.equal(formatRatingShort(5, 1), '★ 5.0 (1)');
});
