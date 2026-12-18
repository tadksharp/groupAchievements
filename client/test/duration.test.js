// Tests for formatDuration in src/lib/duration.js (a plain function, no browser needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration } from '../src/lib/duration.js';

test('formatDuration: under a minute shows seconds', () => {
  assert.equal(formatDuration(0), '0 s');
  assert.equal(formatDuration(59), '59 s');
});

test('formatDuration: minutes, rounded down', () => {
  assert.equal(formatDuration(60), '1 min');
  assert.equal(formatDuration(3599), '59 min');
});

test('formatDuration: hours, with minutes omitted when 0', () => {
  assert.equal(formatDuration(3600), '1 h');
  assert.equal(formatDuration(3660), '1 h 1 min');
  assert.equal(formatDuration(11100), '3 h 5 min');
  assert.equal(formatDuration(86399), '23 h 59 min');
});

test('formatDuration: days, with hours omitted when 0', () => {
  assert.equal(formatDuration(86400), '1 d');
  assert.equal(formatDuration(90000), '1 d 1 h');
  assert.equal(formatDuration(2 * 86400 + 4 * 3600 + 900), '2 d 4 h');
  assert.equal(formatDuration(5 * 86400 + 59 * 60), '5 d');
});
