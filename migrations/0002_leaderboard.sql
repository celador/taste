-- The leaderboard. A player is 3 arcade initials and the sha256 of a random token their browser
-- keeps. Initials are not unique (two players can both be JAN); the token identifies the player.
-- No IP addresses, no cookies, no email. Each document counts once per player: first answer wins.
CREATE TABLE IF NOT EXISTS players (
  id         INTEGER PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,     -- sha256(token), hex; the token itself is never stored
  name       TEXT NOT NULL,            -- the initials: 3 letters A-Z
  created_at INTEGER NOT NULL          -- ms since epoch
);

CREATE TABLE IF NOT EXISTS answers (
  player_id   INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  doc_id      TEXT NOT NULL,
  picks       TEXT NOT NULL,           -- the option ids picked, comma-separated
  caught      INTEGER NOT NULL,        -- 1 if the picks include the guest's point; computed by the Worker
  answered_at INTEGER NOT NULL,        -- ms since epoch
  PRIMARY KEY (player_id, doc_id)
);

CREATE INDEX IF NOT EXISTS answers_player_time ON answers (player_id, answered_at);
