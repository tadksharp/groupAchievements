// Tests for browsePath in src/lib/browseQuery.js (plain function, no browser needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browsePath } from '../src/lib/browseQuery.js';

test('no filters gives the bare path', () => {
  assert.equal(browsePath({ tag: '', appId: '', difficulty: '' }), '/challenges');
});

test('one filter', () => {
  assert.equal(browsePath({ tag: 'soulslike', appId: '', difficulty: '' }), '/challenges?tag=soulslike');
});

test('all three filters, in the order tag, appId, difficulty', () => {
  assert.equal(
    browsePath({ difficulty: '4', appId: '620', tag: 'no-hit' }),
    '/challenges?tag=no-hit&appId=620&difficulty=4',
  );
});

test('values are URL-encoded', () => {
  assert.equal(browsePath({ tag: 'a b&c', appId: '', difficulty: '' }), '/challenges?tag=a+b%26c');
});
