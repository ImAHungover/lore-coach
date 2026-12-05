-- Values (plan §6.2, slice C12): the 3–5 values a person picked, and the weekly "how much did I live by this?" check.
CREATE TABLE value_choices (
  account_id  TEXT NOT NULL REFERENCES accounts (account_id) ON DELETE CASCADE,
  slot        TEXT NOT NULL,                                          -- a key of content/<lang>/values.md, or own1 / own2
  rank        INTEGER NOT NULL,                                       -- 1 = most important
  body_enc    TEXT NOT NULL,                                          -- JSON {note, name}, encrypted (name only for own1/own2)
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (account_id, slot)
) STRICT;

CREATE TABLE value_checks (
  account_id  TEXT NOT NULL REFERENCES accounts (account_id) ON DELETE CASCADE,
  week        TEXT NOT NULL,                                          -- the local Monday, YYYY-MM-DD
  slot        TEXT NOT NULL,
  score       INTEGER NOT NULL CHECK (score BETWEEN 1 AND 5),
  checked_at  INTEGER NOT NULL,                                       -- UTC ms of the last save that week
  PRIMARY KEY (account_id, week, slot)
) STRICT;
CREATE INDEX value_checks_by_time ON value_checks (account_id, checked_at);
