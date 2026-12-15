-- Weekly catch-ups in programmes (plan §6.5, slice R2b, choice Q13): up to three short answers per programme run and
-- week, encrypted (purpose "catchup"). A run is its start date: a programme started again keeps its old catch-ups.
CREATE TABLE programme_catchups (
  account_id     TEXT NOT NULL REFERENCES accounts (account_id) ON DELETE CASCADE,
  programme      TEXT NOT NULL,                                       -- e.g. 'mindful-6w@1'
  run_started_on TEXT NOT NULL,                                       -- the run's local start date YYYY-MM-DD
  week           INTEGER NOT NULL CHECK (week BETWEEN 1 AND 12),
  body_enc       TEXT NOT NULL,                                       -- {how, helped, next}
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL,
  PRIMARY KEY (account_id, programme, run_started_on, week)
) STRICT;
CREATE INDEX catchups_by_time ON programme_catchups (account_id, created_at);
