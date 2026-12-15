-- Several programmes at once (plan §6.5, slice R2a): one row per account and programme, and a programme reminder
-- names its programme. The existing rows are all the 4-week start programme and keep their runs and ticks.
CREATE TABLE programmes_new (
  account_id  TEXT NOT NULL REFERENCES accounts (account_id) ON DELETE CASCADE,
  programme   TEXT NOT NULL DEFAULT 'start-4w@1',                     -- e.g. 'start-4w@1', 'mindful-6w@1'
  started_on  TEXT NOT NULL,                                          -- local date YYYY-MM-DD
  done_days   INTEGER NOT NULL DEFAULT 0,                             -- bit mask of the days (up to 42)
  finished_at INTEGER,
  stopped_at  INTEGER,
  PRIMARY KEY (account_id, programme)
) STRICT;
INSERT INTO programmes_new (account_id, programme, started_on, done_days, finished_at, stopped_at)
  SELECT account_id, programme, started_on, done_days, finished_at, stopped_at FROM programmes;
DROP TABLE programmes;
ALTER TABLE programmes_new RENAME TO programmes;

ALTER TABLE reminders ADD COLUMN programme TEXT;
UPDATE reminders SET programme = 'start-4w@1' WHERE kind = 'programme';
