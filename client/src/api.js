// The one fetch helper every view uses to call the Express API (same origin, so the session cookie rides along).

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    // fetch only rejects when the request never got a response (server down, offline).
    throw new ApiError('Could not reach the server', 0);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // Our API always answers JSON, so a non-JSON error came from something in front of it
    // (the dev proxy or the host) because the API itself was unreachable.
    if (data === null) throw new ApiError('Could not reach the server', res.status);
    throw new ApiError(data.error ?? 'Request failed', res.status);
  }
  return data ?? {};
}
