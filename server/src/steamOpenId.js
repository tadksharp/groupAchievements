// Steam OpenID 2.0 by hand: build the login URL and verify the assertion Steam sends back.
// Knows nothing about Express or the database. Never throws; failure is always `null`.

export const STEAM_OPENID_URL = 'https://steamcommunity.com/openid/login';
const SELECT = 'http://specs.openid.net/auth/2.0/identifier_select';
const CLAIMED_ID = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/;
const MUST_BE_SIGNED = ['claimed_id', 'identity', 'return_to', 'response_nonce', 'op_endpoint'];

export const returnToUrl = (appUrl, state) => `${appUrl}/api/auth/steam/return?state=${state}`;

// Where we send the browser to ask Steam who the visitor is.
export function buildLoginUrl(appUrl, state) {
  const params = new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'checkid_setup',
    'openid.return_to': returnToUrl(appUrl, state),
    'openid.realm': appUrl,
    'openid.identity': SELECT,
    'openid.claimed_id': SELECT,
  });
  return `${STEAM_OPENID_URL}?${params}`;
}

// Returns the 17-digit SteamID if Steam confirms the assertion, otherwise null.
export async function verifyAssertion(params, { appUrl, state, fetchImpl = fetch }) {
  // No state cookie means this browser did not start the login (login CSRF): refuse.
  if (typeof state !== 'string' || !state) return null;
  try {
    // Repeated query keys arrive as arrays; an array could smuggle in a second value.
    const entries = Object.entries(params).filter(([key]) => key.startsWith('openid.'));
    if (!entries.every(([, value]) => typeof value === 'string')) return null;

    // 1. Only a positive assertion counts (a cancelled login has mode=cancel).
    if (params['openid.mode'] !== 'id_res') return null;
    // 2. It must come from Steam's endpoint, not a look-alike server.
    if (params['openid.op_endpoint'] !== STEAM_OPENID_URL) return null;
    // 3. It must have been made for this site AND this browser's login attempt. return_to is covered
    //    by Steam's signature, so the state inside it cannot be swapped without breaking the signature.
    if (params['openid.return_to'] !== returnToUrl(appUrl, state)) return null;
    // 4. Strict claimed_id shape (right host, https, exactly 17 digits); identity must agree.
    const match = CLAIMED_ID.exec(params['openid.claimed_id']);
    if (!match || params['openid.identity'] !== params['openid.claimed_id']) return null;
    // 5. Steam's signature must cover every value we rely on, or an attacker could alter them.
    const signed = (params['openid.signed'] ?? '').split(',');
    if (!MUST_BE_SIGNED.every((field) => signed.includes(field))) return null;

    // 6. Ask Steam to confirm the signature is genuine: send everything back with a new mode.
    const body = new URLSearchParams(entries);
    body.set('openid.mode', 'check_authentication');
    const res = await fetchImpl(STEAM_OPENID_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(5000), // never hang the request if Steam is slow
    });
    if (res.status !== 200) return null;
    const lines = (await res.text()).split('\n').map((line) => line.trim());
    return lines.includes('is_valid:true') ? match[1] : null;
  } catch (err) {
    console.warn('Steam verification failed:', err.message); // so a Steam outage differs from a bug in the logs
    return null; // network error, timeout, or anything unexpected: treat as a failed login
  }
}
