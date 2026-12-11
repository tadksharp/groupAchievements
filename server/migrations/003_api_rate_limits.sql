-- 003_api_rate_limits.sql
-- Request counter for the public mod API (/api/v1/*): one row per API key, so the limit
-- is shared by every serverless instance (an in-memory counter would not be).

CREATE TABLE api_rate_limits (
  -- The key being limited. One row per key; deleting the key deletes its counter.
  key_id        INTEGER PRIMARY KEY REFERENCES api_keys(id) ON DELETE CASCADE,
  -- When the current fixed window began. A request older than the window length restarts it.
  window_start  TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Requests counted in the current window (this one included); a row exists only after a first request.
  request_count INTEGER NOT NULL DEFAULT 1 CHECK (request_count >= 1)
);
