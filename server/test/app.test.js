// Tests for the bare Express app: health check and JSON error handling.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { startTestServer } from './helpers.js';

let server;
before(async () => {
  server = await startTestServer(app);
});
after(() => server.close());

test('GET /api/health returns ok', async () => {
  const res = await fetch(`${server.url}/api/health`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
});

test('unknown /api path returns JSON 404', async () => {
  const res = await fetch(`${server.url}/api/nope`);
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type'), /json/);
  assert.deepEqual(await res.json(), { error: 'Not found' });
});

test('a malformed percent-escape in a URL is a JSON 400', async () => {
  const res = await fetch(`${server.url}/api/sync/%E0%A4%A`);
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: 'Bad request' });
});

test('malformed JSON body returns JSON 400', async () => {
  const res = await fetch(`${server.url}/api/health`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{oops',
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(typeof body.error, 'string');
});
