// Unit tests for the hand-rolled Steam OpenID logic. Steam is faked through fetchImpl.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STEAM_OPENID_URL, buildLoginUrl, returnToUrl, verifyAssertion } from '../src/steamOpenId.js';

const appUrl = 'http://localhost:5173';
const STEAM_ID = '76561198000000001';
const state = 'abc123state';

// A complete, correct assertion as Steam would send it back to our return URL.
function validParams() {
  return {
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'id_res',
    'openid.op_endpoint': STEAM_OPENID_URL,
    'openid.claimed_id': `https://steamcommunity.com/openid/id/${STEAM_ID}`,
    'openid.identity': `https://steamcommunity.com/openid/id/${STEAM_ID}`,
    'openid.return_to': returnToUrl(appUrl, state),
    'openid.response_nonce': '2026-12-10T00:00:00Zabc',
    'openid.assoc_handle': '1234567890',
    'openid.signed': 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
    'openid.sig': 'c2lnbmF0dXJl',
  };
}

// A fake fetch that records its calls and answers with a fixed body and status.
function fakeFetch(body, status = 200) {
  const calls = [];
  const impl = async (url, options) => {
    calls.push({ url, options });
    return new Response(body, { status });
  };
  impl.calls = calls;
  return impl;
}

const validReply = 'ns:http://specs.openid.net/auth/2.0\nis_valid:true\n';

test('buildLoginUrl points at Steam with return_to and realm for this app', () => {
  const url = new URL(buildLoginUrl(appUrl, state));
  assert.equal(`${url.origin}${url.pathname}`, STEAM_OPENID_URL);
  const p = url.searchParams;
  assert.equal(p.get('openid.ns'), 'http://specs.openid.net/auth/2.0');
  assert.equal(p.get('openid.mode'), 'checkid_setup');
  assert.equal(p.get('openid.return_to'), `${appUrl}/api/auth/steam/return?state=${state}`);
  assert.equal(p.get('openid.realm'), appUrl);
  const select = 'http://specs.openid.net/auth/2.0/identifier_select';
  assert.equal(p.get('openid.identity'), select);
  assert.equal(p.get('openid.claimed_id'), select);
});

test('a valid assertion returns the SteamID', async () => {
  const fetchImpl = fakeFetch(validReply);
  assert.equal(await verifyAssertion(validParams(), { appUrl, state, fetchImpl }), STEAM_ID);
});

test('verification POSTs every param back with mode=check_authentication', async () => {
  const fetchImpl = fakeFetch(validReply);
  const params = validParams();
  await verifyAssertion(params, { appUrl, state, fetchImpl });
  assert.equal(fetchImpl.calls.length, 1);
  const { url, options } = fetchImpl.calls[0];
  assert.equal(url, STEAM_OPENID_URL);
  assert.equal(options.method, 'POST');
  assert.equal(options.headers['Content-Type'], 'application/x-www-form-urlencoded');
  const sent = new URLSearchParams(options.body);
  assert.equal(sent.get('openid.mode'), 'check_authentication');
  for (const [key, value] of Object.entries(params)) {
    if (key !== 'openid.mode') assert.equal(sent.get(key), value);
  }
});

test('rejects when Steam answers is_valid:false', async () => {
  const fetchImpl = fakeFetch('ns:http://specs.openid.net/auth/2.0\nis_valid:false\n');
  assert.equal(await verifyAssertion(validParams(), { appUrl, state, fetchImpl }), null);
});

test('rejects when Steam answers with a non-200 status', async () => {
  const fetchImpl = fakeFetch(validReply, 500);
  assert.equal(await verifyAssertion(validParams(), { appUrl, state, fetchImpl }), null);
});

test('rejects when fetch throws (Steam unreachable or timed out)', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {}); // keep test output quiet
  const fetchImpl = async () => {
    throw new Error('network down');
  };
  assert.equal(await verifyAssertion(validParams(), { appUrl, state, fetchImpl }), null);
  assert.equal(warn.mock.callCount(), 1);
});

// Run an altered assertion and check it is refused before Steam is ever asked.
async function rejectedWithoutSteam(changes) {
  const fetchImpl = fakeFetch(validReply);
  const result = await verifyAssertion({ ...validParams(), ...changes }, { appUrl, state, fetchImpl });
  assert.equal(result, null);
  assert.equal(fetchImpl.calls.length, 0);
}

test('rejects a claimed_id on another host', async () => {
  const evil = `https://evil.example/openid/id/${STEAM_ID}`;
  await rejectedWithoutSteam({ 'openid.claimed_id': evil, 'openid.identity': evil });
});

test('rejects a claimed_id with extra characters or the wrong length', async () => {
  const base = 'https://steamcommunity.com/openid/id/';
  const bad = [
    `${base}${STEAM_ID}/x`,
    `${base}${STEAM_ID.slice(1)}`,
    `${base}${STEAM_ID}0`,
    `http://steamcommunity.com/openid/id/${STEAM_ID}`,
  ];
  for (const id of bad) {
    await rejectedWithoutSteam({ 'openid.claimed_id': id, 'openid.identity': id });
  }
});

test('rejects when identity differs from claimed_id', async () => {
  await rejectedWithoutSteam({
    'openid.identity': 'https://steamcommunity.com/openid/id/76561198000000002',
  });
});

test('rejects a wrong op_endpoint without calling Steam', async () => {
  await rejectedWithoutSteam({ 'openid.op_endpoint': 'https://evil.example/openid/login' });
});

test('rejects a return_to for a different site without calling Steam', async () => {
  await rejectedWithoutSteam({ 'openid.return_to': 'https://other.example/api/auth/steam/return' });
});

test('rejects when openid.signed does not cover claimed_id', async () => {
  await rejectedWithoutSteam({ 'openid.signed': 'signed,op_endpoint,identity,return_to,response_nonce' });
});

test('rejects mode=cancel', async () => {
  await rejectedWithoutSteam({ 'openid.mode': 'cancel' });
});

test('rejects array-valued params', async () => {
  const id = `https://steamcommunity.com/openid/id/${STEAM_ID}`;
  await rejectedWithoutSteam({ 'openid.claimed_id': [id, id] });
});

test('rejects when no state is given', async () => {
  const fetchImpl = fakeFetch(validReply);
  for (const missing of [undefined, '', 42]) {
    assert.equal(await verifyAssertion(validParams(), { appUrl, state: missing, fetchImpl }), null);
  }
  assert.equal(fetchImpl.calls.length, 0);
});

test('rejects when return_to carries a different state', async () => {
  await rejectedWithoutSteam({ 'openid.return_to': returnToUrl(appUrl, 'other-state') });
});
