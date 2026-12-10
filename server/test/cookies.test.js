// Unit tests for the cookie helpers (no server or database needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCookies, sessionCookie, clearedSessionCookie } from '../src/cookies.js';

test('parseCookies reads multiple cookies and decodes values', () => {
  assert.deepEqual(parseCookies('a=1; sid=abc%20d'), { a: '1', sid: 'abc d' });
});

test('parseCookies returns {} for undefined, empty, and junk input', () => {
  assert.deepEqual(parseCookies(undefined), {});
  assert.deepEqual(parseCookies(''), {});
  assert.deepEqual(parseCookies(';;; =x; novalue'), {});
});

test('parseCookies keeps the raw value when the percent-escape is malformed', () => {
  assert.deepEqual(parseCookies('sid=%E0%A4%A'), { sid: '%E0%A4%A' });
});

test('sessionCookie sets HttpOnly, SameSite=Lax, Path=/ and Max-Age', () => {
  const cookie = sessionCookie('tok', 60);
  assert.match(cookie, /^sid=tok;/);
  assert.match(cookie, /Path=\//);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Max-Age=60/);
});

test('clearedSessionCookie expires the cookie immediately', () => {
  assert.match(clearedSessionCookie(), /^sid=;.*Max-Age=0/);
});
