ALTER TABLE challenges ADD COLUMN is_group BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE challenge_invites (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at   TIMESTAMPTZ
);
-- At most one working link per challenge.
CREATE UNIQUE INDEX challenge_invites_one_active ON challenge_invites (challenge_id) WHERE revoked_at IS NULL;
