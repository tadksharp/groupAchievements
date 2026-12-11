// Unit tests for the mod and mod-achievement body checks (no database).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseModFields, parseAchievementFields, parseKeyLabel } from '../src/modInput.js';

const mod = (body, partial = false) => parseModFields(body, { partial });
const ach = (body, partial = false) => parseAchievementFields(body, { partial });

test('mod create fills defaults and trims the name', () => {
  assert.deepEqual(mod({ name: '  Cool  ', parentAppId: 570 }), { fields: { name: 'Cool', description: '', parentAppId: 570 } });
});

test('mod create requires name and parentAppId', () => {
  assert.equal(mod({ parentAppId: 570 }).error, 'Name must be 1 to 100 characters');
  assert.equal(mod({ name: 'x' }).error, 'Pick a game from your library');
});

test('mod name and description limits count code points', () => {
  assert.ok(mod({ name: '😀'.repeat(100), parentAppId: 1 }).fields);
  assert.equal(mod({ name: '😀'.repeat(101), parentAppId: 1 }).error, 'Name must be 1 to 100 characters');
  assert.equal(mod({ name: '   ', parentAppId: 1 }).error, 'Name must be 1 to 100 characters');
  assert.ok(mod({ name: 'x', parentAppId: 1, description: 'd'.repeat(1000) }).fields);
  assert.equal(mod({ name: 'x', parentAppId: 1, description: 'd'.repeat(1001) }).error, 'Description must be 1000 characters or fewer');
});

test('parentAppId must be an integer from 1 to 2147483647', () => {
  for (const bad of ['570', 0, -1, 1.5, 2147483648, null, true]) {
    assert.equal(mod({ name: 'x', parentAppId: bad }).error, 'Pick a game from your library', String(bad));
  }
  assert.ok(mod({ name: 'x', parentAppId: 2147483647 }).fields);
});

test('mod partial returns only sent keys and refuses parentAppId', () => {
  assert.deepEqual(mod({ description: ' hi ' }, true), { fields: { description: 'hi' } });
  assert.deepEqual(mod({}, true), { fields: {} });
  assert.equal(mod({ parentAppId: 570 }, true).error, "A mod's game cannot be changed");
  assert.equal(mod({ name: '' }, true).error, 'Name must be 1 to 100 characters');
});

test('NUL is rejected in every mod text field', () => {
  assert.equal(mod({ name: 'a\0b', parentAppId: 1 }).error, 'Name must be 1 to 100 characters');
  assert.equal(mod({ name: 'x', parentAppId: 1, description: 'a\0' }).error, 'Description must be 1000 characters or fewer');
});

test('bodies must be objects', () => {
  for (const bad of [null, [], 'text', undefined]) {
    assert.equal(mod(bad).error, 'Request body must be a JSON object');
    assert.equal(ach(bad, true).error, 'Request body must be a JSON object');
  }
});

test('achievement create fills defaults', () => {
  assert.deepEqual(ach({ apiName: 'FIRST_WIN', name: ' First win ' }), {
    fields: { apiName: 'FIRST_WIN', name: 'First win', description: '', hidden: false },
  });
});

test('achievement create requires apiName and name', () => {
  assert.match(ach({ name: 'x' }).error, /^API name must be/);
  assert.equal(ach({ apiName: 'a' }).error, 'Achievement name must be 1 to 100 characters');
});

test('apiName pattern: no space, not empty, at most 64, not trimmed', () => {
  const bad = ['has space', '', 'a'.repeat(65), ' a', 'a\0', 'é', 5];
  for (const apiName of bad) assert.match(ach({ apiName, name: 'x' }).error, /^API name must be 1 to 64/, JSON.stringify(apiName));
  assert.ok(ach({ apiName: 'a'.repeat(64), name: 'x' }).fields);
  assert.ok(ach({ apiName: 'A_b.c-1', name: 'x' }).fields);
});

test('achievement name, description and hidden messages', () => {
  assert.equal(ach({ apiName: 'a', name: 'n'.repeat(101) }).error, 'Achievement name must be 1 to 100 characters');
  assert.ok(ach({ apiName: 'a', name: '😀'.repeat(100) }).fields);
  assert.equal(ach({ apiName: 'a', name: 'x', description: 'd'.repeat(501) }).error, 'Achievement description must be 500 characters or fewer');
  assert.equal(ach({ apiName: 'a', name: 'x', hidden: 'yes' }).error, 'hidden must be true or false');
  assert.equal(ach({ apiName: 'a', name: 'x\0' }).error, 'Achievement name must be 1 to 100 characters');
  assert.equal(ach({ apiName: 'a', name: 'x', description: '\0' }).error, 'Achievement description must be 500 characters or fewer');
});

test('achievement partial returns only sent keys and refuses apiName', () => {
  assert.deepEqual(ach({ hidden: true }, true), { fields: { hidden: true } });
  assert.equal(ach({ apiName: 'new' }, true).error, "An achievement's API name cannot be changed");
  assert.equal(ach({ hidden: 1 }, true).error, 'hidden must be true or false');
});

test('key label is optional, trimmed, at most 50 code points', () => {
  assert.deepEqual(parseKeyLabel({}), { label: '' });
  assert.deepEqual(parseKeyLabel({ label: '  build server ' }), { label: 'build server' });
  assert.deepEqual(parseKeyLabel({ label: '\u{1F600}'.repeat(50) }), { label: '\u{1F600}'.repeat(50) });
  const tooLong = { error: 'Label must be 50 characters or fewer' };
  assert.deepEqual(parseKeyLabel({ label: 'x'.repeat(51) }), tooLong);
  assert.deepEqual(parseKeyLabel({ label: 5 }), tooLong);
  assert.deepEqual(parseKeyLabel({ label: 'a\0b' }), tooLong);
  assert.deepEqual(parseKeyLabel([]), { error: 'Request body must be a JSON object' });
});
