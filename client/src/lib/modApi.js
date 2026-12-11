// What the Mod Test Console needs to play a game mod: call the public /api/v1 with a key and a link token,
// and show the same call as a curl command. Neither function ever stores or prints a secret.

// Sends one mod API call. Resolves to { status, body } for every answer, including errors; it never throws.
export async function callModApi({ method, path, key, token, body }) {
  const headers = { Authorization: `Bearer ${key}`, 'X-Link-Token': token };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  try {
    const res = await fetch(`/api/v1${path}`, {
      method,
      // 'omit': send no session cookie, to show that the mod API identifies the caller only by the two headers.
      credentials: 'omit',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // A non-JSON answer (a proxy error page) becomes a null body rather than an exception.
    return { status: res.status, body: await res.json().catch(() => null) };
  } catch {
    // fetch rejects only when no answer arrived at all; status 0 is the console's "No response".
    return { status: 0, body: { error: 'Could not reach the server' } };
  }
}

// The same call as a copyable curl command, with $MOD_KEY and $LINK_TOKEN where the secrets would go.
export function curlFor({ method, path, body, origin }) {
  const url = `${origin}/api/v1${path}`;
  const lines = [method === 'GET' ? `curl ${url}` : `curl -X ${method} ${url}`];
  lines.push('-H "Authorization: Bearer $MOD_KEY"', '-H "X-Link-Token: $LINK_TOKEN"');
  if (body !== undefined) {
    lines.push('-H "Content-Type: application/json"');
    // Inside single quotes the shell treats everything literally except a single quote, which is closed, escaped and reopened.
    lines.push(`-d '${JSON.stringify(body).replaceAll("'", "'\\''")}'`);
  }
  return lines.join(' \\\n  ');
}
