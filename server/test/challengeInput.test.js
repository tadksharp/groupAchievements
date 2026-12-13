// Unit tests for the pure body checks in challengeInput.js (no database, no HTTP).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseChallengeFields, parseItems, parseBrowseQuery } from '../src/challengeInput.js';

const create = (body) => parseChallengeFields(body, { partial: false });
const patch = (body) => parseChallengeFields(body, { partial: true });

test('the body must be a plain object', () => {
  for (const bad of [undefined, null, [], 'x', 5]) {
    assert.deepEqual(create(bad), { error: 'Request body must be a JSON object' });
    assert.deepEqual(patch(bad), { error: 'Request body must be a JSON object' });
  }
});

test('create with only a name fills in the defaults', () => {
  assert.deepEqual(create({ name: 'Speedrun' }), {
    fields: { name: 'Speedrun', quote: '', difficulty: 3, isPublic: false, isGroup: false, tags: [] },
  });
});

test('isGroup must be a boolean and defaults to false on create', () => {
  assert.equal(create({ name: 'A', isGroup: true }).fields.isGroup, true);
  assert.equal(create({ name: 'A' }).fields.isGroup, false);
  assert.equal(patch({ name: 'A' }).fields.isGroup, undefined);
  for (const bad of ['yes', 1, null, 0]) {
    assert.deepEqual(create({ name: 'A', isGroup: bad }), { error: 'isGroup must be true or false' });
  }
});

test('unknown keys are ignored', () => {
  assert.deepEqual(create({ name: 'A', creatorId: 9 }).fields.creatorId, undefined);
});

test('name is required, trimmed and 1 to 100 characters', () => {
  assert.equal(create({ name: '  Hi  ' }).fields.name, 'Hi');
  for (const bad of [{}, { name: '' }, { name: '   ' }, { name: 5 }, { name: 'a'.repeat(101) }]) {
    assert.deepEqual(create(bad), { error: 'Name must be 1 to 100 characters' });
  }
  assert.deepEqual(patch({ name: '' }), { error: 'Name must be 1 to 100 characters' });
});

test('name length counts code points, so 100 emoji pass and 101 fail', () => {
  assert.ok(create({ name: '😀'.repeat(100) }).fields);
  assert.deepEqual(create({ name: '😀'.repeat(101) }), { error: 'Name must be 1 to 100 characters' });
});

test('quote is trimmed, may be empty, at most 280 characters', () => {
  assert.equal(create({ name: 'A', quote: '  hello ' }).fields.quote, 'hello');
  assert.equal(create({ name: 'A', quote: '' }).fields.quote, '');
  assert.ok(create({ name: 'A', quote: 'a'.repeat(280) }).fields);
  for (const bad of ['a'.repeat(281), 5, null]) {
    assert.deepEqual(create({ name: 'A', quote: bad }), { error: 'Quote must be 280 characters or fewer' });
  }
});

test('difficulty is an integer from 1 to 5', () => {
  assert.equal(create({ name: 'A', difficulty: 5 }).fields.difficulty, 5);
  for (const bad of [0, 6, 2.5, '3', null]) {
    assert.deepEqual(create({ name: 'A', difficulty: bad }), { error: 'Difficulty must be a whole number from 1 to 5' });
  }
});

test('isPublic must be a boolean', () => {
  assert.equal(create({ name: 'A', isPublic: true }).fields.isPublic, true);
  for (const bad of ['true', 1, null]) {
    assert.deepEqual(create({ name: 'A', isPublic: bad }), { error: 'isPublic must be true or false' });
  }
});

test('tags are trimmed, lowercased and de-duplicated', () => {
  assert.deepEqual(create({ name: 'A', tags: [' Speed ', 'speed', 'Co-op', 'b2'] }).fields.tags, ['speed', 'co-op', 'b2']);
});

test('bad tags are rejected', () => {
  const message = 'Tags are 1 to 30 characters: letters, numbers and hyphens, starting with a letter or number';
  for (const bad of [[''], ['-a'], ['a b'], ['a'.repeat(31)], [5], ['ünï']]) {
    assert.deepEqual(create({ name: 'A', tags: bad }), { error: message });
  }
  assert.deepEqual(create({ name: 'A', tags: 'speed' }), { error: message });
  assert.ok(create({ name: 'A', tags: ['a'.repeat(30)] }).fields);
});

test('at most 10 tags', () => {
  const ten = Array.from({ length: 10 }, (_, i) => `t${i}`);
  assert.equal(create({ name: 'A', tags: ten }).fields.tags.length, 10);
  assert.deepEqual(create({ name: 'A', tags: [...ten, 't10'] }), { error: 'Use at most 10 tags' });
});

test('partial returns only the keys that were sent', () => {
  assert.deepEqual(patch({ difficulty: 2 }), { fields: { difficulty: 2 } });
  assert.deepEqual(patch({ quote: ' x ', tags: ['A'] }), { fields: { quote: 'x', tags: ['a'] } });
});

test('partial with none of the five keys is Nothing to update', () => {
  assert.deepEqual(patch({}), { error: 'Nothing to update' });
  assert.deepEqual(patch({ other: 1 }), { error: 'Nothing to update' });
});

test('parseItems accepts a list and defaults the note', () => {
  assert.deepEqual(parseItems({ items: [{ achievementId: 4 }, { achievementId: 7, note: '  hi ' }] }), {
    items: [{ achievementId: 4, note: '' }, { achievementId: 7, note: 'hi' }],
  });
  assert.deepEqual(parseItems({ items: [] }), { items: [] });
});

test('parseItems rejects a non-list', () => {
  for (const body of [{}, { items: 'x' }, { items: {} }, undefined, null]) {
    assert.deepEqual(parseItems(body), { error: 'items must be a list' });
  }
});

test('parseItems allows at most 100 entries', () => {
  const make = (n) => Array.from({ length: n }, (_, i) => ({ achievementId: i + 1 }));
  assert.equal(parseItems({ items: make(100) }).items.length, 100);
  assert.deepEqual(parseItems({ items: make(101) }), { error: 'A challenge can have at most 100 achievements' });
});

test('parseItems rejects bad achievement ids', () => {
  for (const bad of [0, 1.5, '3', null, 2147483648, undefined]) {
    assert.deepEqual(parseItems({ items: [{ achievementId: bad }] }), { error: 'Each item needs a valid achievementId' });
  }
  assert.deepEqual(parseItems({ items: [5] }), { error: 'Each item needs a valid achievementId' });
  assert.ok(parseItems({ items: [{ achievementId: 2147483647 }] }).items);
});

test('parseItems limits notes to 500 characters', () => {
  assert.ok(parseItems({ items: [{ achievementId: 1, note: 'a'.repeat(500) }] }).items);
  for (const bad of ['a'.repeat(501), 5]) {
    assert.deepEqual(parseItems({ items: [{ achievementId: 1, note: bad }] }), { error: 'Notes must be 500 characters or fewer' });
  }
});

test('parseItems rejects a repeated achievement', () => {
  assert.deepEqual(parseItems({ items: [{ achievementId: 1 }, { achievementId: 1 }] }), {
    error: 'An achievement can only appear once in a challenge',
  });
});

test('a NUL character is rejected with the field error (Postgres text cannot store it)', () => {
  assert.deepEqual(create({ name: 'a\u0000b' }), { error: 'Name must be 1 to 100 characters' });
  assert.deepEqual(create({ name: 'A', quote: 'a\u0000b' }), { error: 'Quote must be 280 characters or fewer' });
  assert.deepEqual(parseItems({ items: [{ achievementId: 1, note: 'a\u0000b' }] }), {
    error: 'Notes must be 500 characters or fewer',
  });
});

test('browse query: nothing given means no filters', () => {
  assert.deepEqual(parseBrowseQuery({}), { filters: { tag: null, appId: null, difficulty: null, joined: false } });
  assert.deepEqual(parseBrowseQuery({ tag: '', difficulty: '', appId: '', joined: '', other: 'x' }), {
    filters: { tag: null, appId: null, difficulty: null, joined: false },
  });
});

test('browse query: valid values are normalised', () => {
  const { filters } = parseBrowseQuery({ tag: ' SoulsLike ', appId: '620', difficulty: '5', joined: '1' });
  assert.deepEqual(filters, { tag: 'soulslike', appId: 620, difficulty: 5, joined: true });
});

test('browse query: bad values give the matching message', () => {
  const cases = [
    [{ tag: 'a b' }, 'Invalid tag'],
    [{ appId: 'abc' }, 'Invalid app id'],
    [{ appId: '0' }, 'Invalid app id'],
    [{ difficulty: '9' }, 'Invalid difficulty'],
    [{ difficulty: '1.5' }, 'Invalid difficulty'],
    [{ difficulty: '10' }, 'Invalid difficulty'],
    [{ joined: 'yes' }, 'Invalid joined filter'],
    [{ joined: '0' }, 'Invalid joined filter'],
  ];
  for (const [query, error] of cases) assert.deepEqual(parseBrowseQuery(query), { error }, JSON.stringify(query));
});

test('browse query: an array or object value is Invalid filter', () => {
  for (const query of [{ tag: ['a', 'b'] }, { appId: { x: '1' } }, { difficulty: ['1'] }, { joined: ['1', '1'] }]) {
    assert.deepEqual(parseBrowseQuery(query), { error: 'Invalid filter' }, JSON.stringify(query));
  }
});
