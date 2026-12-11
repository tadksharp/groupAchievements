// Fixed-window request counter per API key, stored in Postgres so every serverless instance shares it.

// db: anything with .query (the pool or a client). Counts this request and says whether it is allowed.
export async function countRequest(db, keyId, { limit, windowSeconds }) {
  // One statement on purpose: the upsert locks the key's row, so simultaneous requests are counted one
  // after another and exactly `limit` of them get through (a separate SELECT then UPDATE could not promise that).
  const { rows } = await db.query(
    `INSERT INTO api_rate_limits (key_id, window_start, request_count)
     VALUES ($1, now(), 1)
     ON CONFLICT (key_id) DO UPDATE
       SET -- the stored window is over: start a new one at this request
           window_start  = CASE WHEN api_rate_limits.window_start < now() - make_interval(secs => $2)
                                THEN now() ELSE api_rate_limits.window_start END,
           request_count = CASE WHEN api_rate_limits.window_start < now() - make_interval(secs => $2)
                                THEN 1 ELSE api_rate_limits.request_count + 1 END
     RETURNING request_count,
               -- whole seconds until the window ends, rounded up
               ceil(extract(epoch FROM (window_start + make_interval(secs => $2) - now())))::int AS seconds_left`,
    [keyId, windowSeconds],
  );
  const { request_count: count, seconds_left: secondsLeft } = rows[0];
  // Never tell a client to retry in 0 seconds (it would be refused again at once).
  return { allowed: count <= limit, retryAfterSeconds: Math.max(1, secondsLeft) };
}
