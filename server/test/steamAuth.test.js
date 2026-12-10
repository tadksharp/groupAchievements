// Route tests for Steam sign-in. Steam is faked with app.set('steamFetch', ...); nothing leaves the machine.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import { pool } from '../src/db.js';
import { STEAM_OPENID_URL, returnToUrl } from '../src/steamOpenId.js';
import { startTestServer, resetDatabase, cookieFrom } from './helpers.js';

const appUrl = 'http://localhost:5173';
const STEAM_ID = '76561198000000001';

let server;
before(async () => {
  await resetDatabase();
  server = await startTestServer(app);
});
afterEach(() => {
  app.set('steamFetch', undefined);
});
after(async () => {
  await server.close();
  await pool.end();
});

function steamSays(body) {
  app.set('steamFetch', async () => new Response(body, { status: 200 }));
}

// The query string Steam would send the browser back with, as a URL path for our return route.
function returnPath(steamId = STEAM_ID) {
  const claimed = `https://steamcommunity.com/openid/id/${steamId}`;
  const params = new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'id_res',
    'openid.op_endpoint': STEAM_OPENID_URL,
    'openid.claimed_id': claimed,
    'openid.identity': claimed,
    'openid.return_to': returnToUrl(appUrl),
    'openid.response_nonce': '2026-12-10T00:00:00Zabc',
    'openid.signed': 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce',
    'openid.sig': 'c2ln',
  });
  return `/api/auth/steam/return?${params}`;
}

const get = (path, headers = {}) => fetch(`${server.url}${path}`, { redirect: 'manual', headers });
const userCount = async () => (await pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n;

test('GET /api/auth/steam redirects to steamcommunity.com', async () => {
  const res = await get('/api/auth/steam');
  assert.equal(res.status, 302);
  assert.ok(res.headers.get('location').startsWith(STEAM_OPENID_URL));
});

test('a verified return creates the user, sets the cookie, redirects to /library', async () => {
  steamSays('is_valid:true\n');
  const res = await get(returnPath());
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), `${appUrl}/library`);
  const cookie = cookieFrom(res);
  const { user } = await (await get('/api/me', { cookie })).json();
  assert.equal(user.steamId, STEAM_ID);
  assert.equal(user.isDemo, false);
  assert.equal(user.displayName, 'Steam user 0001');
});

test('a second login for the same SteamID reuses the user row', async () => {
  steamSays('is_valid:true\n');
  const ids = [];
  for (let i = 0; i < 2; i++) {
    const res = await get(returnPath());
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), `${appUrl}/library`);
    const { user } = await (await get('/api/me', { cookie: cookieFrom(res) })).json();
    ids.push(user.id);
  }
  assert.equal(ids[0], ids[1]);
  assert.equal(await userCount(), 1);
});

test('a rejected return redirects to /?error=steam_login_failed with no cookie and no user row', async () => {
  await pool.query('DELETE FROM users');
  steamSays('is_valid:false\n');
  const res = await get(returnPath('76561198000000002'));
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), `${appUrl}/?error=steam_login_failed`);
  assert.equal(res.headers.get('set-cookie'), null);
  assert.equal(await userCount(), 0);
});

test('a SteamID in the query string alone signs nobody in', async () => {
  const res = await get(`/api/auth/steam/return?steamid=${STEAM_ID}&openid.mode=id_res`);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), `${appUrl}/?error=steam_login_failed`);
  assert.equal(res.headers.get('set-cookie'), null);
});
