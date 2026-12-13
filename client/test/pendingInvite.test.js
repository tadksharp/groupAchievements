// Tests for src/lib/pendingInvite.js, using a fake storage object instead of sessionStorage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isInviteToken, savePendingInvite, takePendingInvite } from '../src/lib/pendingInvite.js';

const TOKEN = 'inv_' + 'a'.repeat(32);

function fakeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
    has: (key) => map.has(key),
  };
}

// Every method throws, like sessionStorage in a browser that blocks storage.
const brokenStorage = {
  getItem() { throw new Error('blocked'); },
  setItem() { throw new Error('blocked'); },
  removeItem() { throw new Error('blocked'); },
};

test('isInviteToken accepts the inv_ prefix plus 32 URL-safe characters', () => {
  assert.equal(isInviteToken(TOKEN), true);
  assert.equal(isInviteToken('inv_' + 'Ab0_-'.repeat(6) + 'Ab'), true);
});

test('isInviteToken rejects wrong prefix, wrong length, bad characters and non-strings', () => {
  assert.equal(isInviteToken('modkey_' + 'a'.repeat(32)), false);
  assert.equal(isInviteToken('inv_' + 'a'.repeat(31)), false);
  assert.equal(isInviteToken('inv_' + 'a'.repeat(33)), false);
  assert.equal(isInviteToken('inv_' + 'a'.repeat(31) + '!'), false);
  assert.equal(isInviteToken(TOKEN + '\n'), false);
  assert.equal(isInviteToken(''), false);
  assert.equal(isInviteToken(undefined), false);
  assert.equal(isInviteToken(null), false);
});

test('savePendingInvite then takePendingInvite returns the token once and removes it', () => {
  const storage = fakeStorage();
  savePendingInvite(TOKEN, storage);
  assert.equal(takePendingInvite(storage), TOKEN);
  assert.equal(storage.has('pendingInvite'), false);
  assert.equal(takePendingInvite(storage), null);
});

test('savePendingInvite ignores a token that is not valid', () => {
  const storage = fakeStorage();
  savePendingInvite('not-a-token', storage);
  assert.equal(storage.has('pendingInvite'), false);
});

test('takePendingInvite returns null, and clears the key, for a stored value that is not a token', () => {
  const storage = fakeStorage();
  storage.setItem('pendingInvite', '<script>');
  assert.equal(takePendingInvite(storage), null);
  assert.equal(storage.has('pendingInvite'), false);
});

test('takePendingInvite returns null when nothing is stored', () => {
  assert.equal(takePendingInvite(fakeStorage()), null);
});

test('neither save nor take throws when storage is unavailable', () => {
  assert.doesNotThrow(() => savePendingInvite(TOKEN, brokenStorage));
  assert.equal(takePendingInvite(brokenStorage), null);
  assert.equal(takePendingInvite(undefined), null);
});
