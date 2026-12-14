// Tests for detailsToBody in src/lib/challengeBody.js (plain function, no browser needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detailsToBody } from '../src/lib/challengeBody.js';

const details = { name: 'Run', quote: 'Go', difficulty: '4', isPublic: true, isGroup: false, tagsText: 'a, b' };

test('detailsToBody: without loaded details (create) both flags are sent', () => {
  assert.deepEqual(detailsToBody(details), {
    name: 'Run', quote: 'Go', difficulty: 4, isPublic: true, isGroup: false, tags: ['a', 'b'],
  });
});

test('detailsToBody: flags equal to the loaded ones are left out', () => {
  const body = detailsToBody(details, { ...details });
  assert.equal('isPublic' in body, false);
  assert.equal('isGroup' in body, false);
  assert.equal(body.name, 'Run'); // other fields are always sent
  assert.deepEqual(body.tags, ['a', 'b']);
});

test('detailsToBody: only a flag that changed is sent', () => {
  const body = detailsToBody({ ...details, isGroup: true }, details);
  assert.equal('isPublic' in body, false);
  assert.equal(body.isGroup, true);
  const back = detailsToBody({ ...details, isPublic: false }, details);
  assert.equal(back.isPublic, false);
  assert.equal('isGroup' in back, false);
});
