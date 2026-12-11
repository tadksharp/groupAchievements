// Unit tests for the seed CLI's safety check (src/seedTarget.js): no database needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSeedTarget } from '../src/seedTarget.js';

const REMOTE = 'postgres://neon_owner:s3cretPassw0rd@ep-cool-123.eu-central-1.aws.neon.tech/neondb?sslmode=require';

test('a local database is allowed without the flag', () => {
  for (const host of ['localhost:5433', '127.0.0.1', '[::1]:5432']) {
    const r = checkSeedTarget(`postgres://postgres:pw@${host}/groupachievements`, undefined);
    assert.equal(r.allowed, true, host);
    assert.match(r.target, /^database "groupachievements" on /);
  }
});

test('a remote database is refused unless SEED_ALLOW_REMOTE is exactly 1', () => {
  for (const flag of [undefined, '', '0', 'true', 'yes']) {
    const r = checkSeedTarget(REMOTE, flag);
    assert.equal(r.allowed, false, String(flag));
    assert.equal(r.message, 'Refusing to seed a remote database. Set SEED_ALLOW_REMOTE=1 to confirm.');
    assert.equal(r.target, 'database "neondb" on ep-cool-123.eu-central-1.aws.neon.tech');
  }
  assert.equal(checkSeedTarget(REMOTE, '1').allowed, true);
});

test('a malformed or empty URL is refused, even with the flag', () => {
  for (const url of [undefined, '', 'not a url', 'postgres:///db', 'http://']) {
    const r = checkSeedTarget(url, '1');
    assert.equal(r.allowed, false, String(url));
    assert.ok(r.message);
    assert.equal(r.target, undefined);
  }
});

test('the user, password and full URL never appear in any returned text', () => {
  for (const flag of [undefined, '1']) {
    const text = JSON.stringify(checkSeedTarget(REMOTE, flag));
    for (const secret of ['neon_owner', 's3cretPassw0rd', 'sslmode', 'postgres://']) assert.equal(text.includes(secret), false, secret);
  }
  assert.equal(JSON.stringify(checkSeedTarget('postgres://user:pw@bad host/db', '1')).includes('pw'), false);
});

test('a URL with a host or hostaddr parameter is refused, because it can point somewhere else', () => {
  for (const param of ['host=ep-cool-123.neon.tech', 'hostaddr=203.0.113.5']) {
    const r = checkSeedTarget(`postgres://postgres:pw@localhost:5433/groupachievements?${param}`, '1');
    assert.equal(r.allowed, false, param);
    assert.equal(r.message, 'DATABASE_URL has a host or hostaddr parameter, which could point at another server.');
    assert.equal(JSON.stringify(r).includes('203.0.113.5'), false);
  }
});
