// Tests for the display helpers in src/lib/format.js (plain functions, no browser needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatRarity, completionPercent, formatPlaytime, initials, firstLetter } from '../src/lib/format.js';

test('formatRarity: unknown, under 0.1, and one decimal otherwise', () => {
  assert.equal(formatRarity(null), 'Rarity unknown');
  assert.equal(formatRarity(0), 'Under 0.1% of players');
  assert.equal(formatRarity(0.05), 'Under 0.1% of players');
  assert.equal(formatRarity(0.1), '0.1% of players');
  assert.equal(formatRarity(4.25), '4.3% of players');
  assert.equal(formatRarity(100), '100.0% of players');
});

test('completionPercent rounds down and treats 0 of 0 as 0', () => {
  assert.equal(completionPercent(0, 0), 0);
  assert.equal(completionPercent(199, 200), 99);
  assert.equal(completionPercent(200, 200), 100);
});

test('formatPlaytime: never, minutes, then hours with one decimal', () => {
  assert.equal(formatPlaytime(0), 'Never played');
  assert.equal(formatPlaytime(45), '45 min');
  assert.equal(formatPlaytime(60), '1.0 h');
  assert.equal(formatPlaytime(756), '12.6 h');
});

test('initials takes the first letter of the first two words, upper case', () => {
  assert.equal(initials('Demo Player'), 'DP');
  assert.equal(initials('ada lovelace king'), 'AL');
});

test('initials handles one word, extra spaces and empty names', () => {
  assert.equal(initials('gustave'), 'G');
  assert.equal(initials('  Demo   Player  '), 'DP');
  assert.equal(initials(''), '?');
  assert.equal(initials('   '), '?');
});

test('initials keeps a whole emoji instead of half a character', () => {
  assert.equal(initials('😀bob Smith'), '😀S');
});

test('firstLetter: first character upper-cased, empty for a blank name', () => {
  assert.equal(firstLetter('emberfall'), 'E');
  assert.equal(firstLetter('  tide'), 'T');
  assert.equal(firstLetter(''), '');
  assert.equal(firstLetter('😀x'), '😀');
});
