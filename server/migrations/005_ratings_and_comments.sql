-- One rating per user and challenge; rating again replaces it.
CREATE TABLE challenge_ratings (
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating       SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (challenge_id, user_id)
);
CREATE INDEX challenge_ratings_user_id ON challenge_ratings (user_id);

CREATE TABLE challenge_comments (
  id           INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body         TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- The comment list of one challenge, newest first.
CREATE INDEX challenge_comments_challenge_created ON challenge_comments (challenge_id, created_at DESC);
CREATE INDEX challenge_comments_user_id ON challenge_comments (user_id);
