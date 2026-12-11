// Tests for curlFor and callModApi in src/lib/modApi.js (fetch is stubbed, so no server or browser is needed).
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { callModApi, curlFor } from '../src/lib/modApi.js';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

// Stubs fetch with a fixed answer and records the call it received.
function stubFetch(answer) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return answer;
  };
  return calls;
}

const jsonAnswer = (status, data) => ({ status, json: async () => data });

test('curlFor builds a GET with placeholders and no secret', () => {
  const text = curlFor({ method: 'GET', path: '/status', origin: 'https://app.example' });
  assert.equal(
    text,
    'curl https://app.example/api/v1/status \\\n  -H "Authorization: Bearer $MOD_KEY" \\\n  -H "X-Link-Token: $LINK_TOKEN"',
  );
});

test('curlFor builds a POST with a JSON body in single quotes', () => {
  const text = curlFor({ method: 'POST', path: '/unlock', body: { achievement: 'lava_walker' }, origin: 'https://app.example' });
  assert.match(text, /^curl -X POST https:\/\/app\.example\/api\/v1\/unlock/);
  assert.match(text, /-H "Content-Type: application\/json"/);
  assert.match(text, /-d '\{"achievement":"lava_walker"\}'$/);
  assert.match(text, /\$MOD_KEY/);
  assert.match(text, /\$LINK_TOKEN/);
});

test('curlFor escapes a single quote in the body for the shell', () => {
  const text = curlFor({ method: 'POST', path: '/unlock', body: { achievement: "it's" }, origin: 'http://x' });
  assert.ok(text.endsWith(`-d '{"achievement":"it'\\''s"}'`));
});

test('curlFor never includes a key or token it is handed', () => {
  const text = curlFor({
    method: 'POST', path: '/unlock', body: { achievement: 'a' }, origin: 'https://app.example',
    key: 'modkey_SECRETSECRETSECRET', token: 'link_SECRETSECRETSECRET',
  });
  assert.equal(text.includes('SECRET'), false);
});

test('callModApi sends both headers, a JSON body and no cookies', async () => {
  const calls = stubFetch(jsonAnswer(200, { ok: true }));
  const result = await callModApi({ method: 'POST', path: '/unlock', key: 'K', token: 'T', body: { achievement: 'a' } });
  assert.deepEqual(result, { status: 200, body: { ok: true } });
  assert.equal(calls[0].url, '/api/v1/unlock');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer K');
  assert.equal(calls[0].init.headers['X-Link-Token'], 'T');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.equal(calls[0].init.body, '{"achievement":"a"}');
});

test('callModApi sends a GET without a body or content type', async () => {
  const calls = stubFetch(jsonAnswer(200, {}));
  await callModApi({ method: 'GET', path: '/status', key: 'K', token: 'T' });
  assert.equal(calls[0].init.body, undefined);
  assert.equal(calls[0].init.headers['Content-Type'], undefined);
});

test('callModApi returns an HTTP error instead of throwing', async () => {
  stubFetch(jsonAnswer(401, { error: 'Missing or invalid API key' }));
  const result = await callModApi({ method: 'GET', path: '/status', key: 'bad', token: 'T' });
  assert.deepEqual(result, { status: 401, body: { error: 'Missing or invalid API key' } });
});

test('callModApi turns a non-JSON answer into a null body', async () => {
  stubFetch({ status: 502, json: async () => { throw new Error('not json'); } });
  const result = await callModApi({ method: 'GET', path: '/status', key: 'K', token: 'T' });
  assert.deepEqual(result, { status: 502, body: null });
});

test('callModApi reports a network failure as status 0', async () => {
  globalThis.fetch = async () => {
    throw new TypeError('fetch failed');
  };
  const result = await callModApi({ method: 'GET', path: '/status', key: 'K', token: 'T' });
  assert.deepEqual(result, { status: 0, body: { error: 'Could not reach the server' } });
});
