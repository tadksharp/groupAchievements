// Tests for secrets.js: the format of generated keys and tokens, and the hash.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newSecret, hashSecret } from '../src/secrets.js';

test('a mod key looks like modkey_ plus 32 URL-safe characters', () => {
  const { plaintext, prefix, hash } = newSecret('modkey');
  assert.match(plaintext, /^modkey_[A-Za-z0-9_-]{32}$/);
  assert.equal(prefix, plaintext.slice(0, 'modkey'.length + 7));
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(hash, hashSecret(plaintext));
});

test('a link token looks like link_ plus 32 URL-safe characters', () => {
  const { plaintext, prefix, hash } = newSecret('link');
  assert.match(plaintext, /^link_[A-Za-z0-9_-]{32}$/);
  assert.equal(prefix, plaintext.slice(0, 'link'.length + 7));
  assert.equal(hash, hashSecret(plaintext));
});

test('two secrets differ, and hashing is stable', () => {
  assert.notEqual(newSecret('link').plaintext, newSecret('link').plaintext);
  assert.equal(hashSecret('abc'), hashSecret('abc'));
  assert.notEqual(hashSecret('abc'), hashSecret('abd'));
});
