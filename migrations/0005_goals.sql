-- Quarterly goals (plan §6.2, slice C13): 1–3 goals a calendar quarter, a weekly progress check, and the
-- end-of-quarter review. Texts are encrypted (purpose "goal"); numbers, keys and dates are not.
CREATE TABLE goals (
  id           TEXT PRIMARY KEY,                                       -- random, 22 characters
  account_id   TEXT NOT NULL REFERENCES accounts (account_id) ON DELETE CASCADE,
  quarter      TEXT NOT NULL,                                          -- YYYY-Qn, in the account's time zone
  value_slot   TEXT,                                                   -- one of the person's values (value_choices.slot), or none
  body_enc     TEXT NOT NULL,                                          -- JSON {what, why, when, then}, encrypted
  outcome      TEXT CHECK (outcome IN ('done','partly','not_yet')),    -- the review: how it went
  next_step    TEXT CHECK (next_step IN ('keep','change','let_go')),   -- the review: what happens next
  review_enc   TEXT,                                                   -- JSON {helped}, encrypted
  reviewed_at  INTEGER,
  carried_from TEXT,                                                   -- the goal this one was copied from at a review
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
) STRICT;
CREATE INDEX goals_by_quarter ON goals (account_id, quarter);
CREATE UNIQUE INDEX goals_carried_once ON goals (carried_from) WHERE carried_from IS NOT NULL;

CREATE TABLE goal_checks (
  account_id  TEXT NOT NULL REFERENCES accounts (account_id) ON DELETE CASCADE,
  goal_id     TEXT NOT NULL REFERENCES goals (id) ON DELETE CASCADE,
  week        TEXT NOT NULL,                                           -- the local Monday, YYYY-MM-DD
  progress    INTEGER NOT NULL CHECK (progress BETWEEN 0 AND 100 AND progress % 10 = 0),
  note_enc    TEXT,                                                    -- an optional line, encrypted
  checked_at  INTEGER NOT NULL,                                        -- UTC ms of the last save that week
  PRIMARY KEY (account_id, goal_id, week)
) STRICT;
CREATE INDEX goal_checks_by_time ON goal_checks (account_id, checked_at);
CREATE INDEX goal_checks_by_goal ON goal_checks (goal_id, week);

-- The "quarter review" reminder kind: SQLite can't change a CHECK, so the table is rebuilt with the same rows.
CREATE TABLE reminders_new (
  id           TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL REFERENCES accounts (account_id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('gratitude','checkin','big5_retake','programme','custom','quarter_review')),
  label        TEXT,
  days         INTEGER NOT NULL DEFAULT 127 CHECK (days BETWEEN 0 AND 127),  -- bit mask Mon..Sun
  every_months INTEGER,
  time_local   TEXT NOT NULL,                                          -- 'HH:MM'
  email        INTEGER NOT NULL DEFAULT 0 CHECK (email IN (0,1)),
  enabled      INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  next_at      INTEGER,
  last_sent_at INTEGER
) STRICT;
INSERT INTO reminders_new (id, account_id, kind, label, days, every_months, time_local, email, enabled, next_at, last_sent_at)
  SELECT id, account_id, kind, label, days, every_months, time_local, email, enabled, next_at, last_sent_at FROM reminders ORDER BY rowid;
DROP TABLE reminders;
ALTER TABLE reminders_new RENAME TO reminders;
CREATE INDEX reminders_by_account ON reminders (account_id);
CREATE INDEX reminders_due ON reminders (next_at) WHERE enabled = 1 AND email = 1;
