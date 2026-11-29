-- Coach v1 schema (docs/plan.md §3). Every table keys on account_id = the Lore Dungeon account's per-app `sub`
-- (u_…). ON DELETE CASCADE from accounts: deleting the accounts row deletes all Coach data for that account.
-- Times are unix MILLISECONDS unless the column name ends in _s (seconds).
-- *_enc columns hold AES-GCM ciphertext with a version prefix ('v1:…', plan §2, C5) so the key can be rotated.

CREATE TABLE accounts (
  account_id      TEXT PRIMARY KEY,                                   -- token sub (u_…)
  name            TEXT NOT NULL,                                      -- display name, display only
  lang            TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en','hu','de')),
  time_zone       TEXT NOT NULL DEFAULT 'Europe/Budapest',            -- IANA name
  consent_version TEXT NOT NULL,                                      -- e.g. 'coach-consent-1'
  consent_at      INTEGER NOT NULL,                                   -- unix ms
  created_at      INTEGER NOT NULL,
  sva_s           INTEGER NOT NULL DEFAULT 0                          -- Lore Online sessions-valid-after, unix SECONDS
) STRICT;

CREATE TABLE sessions (
  id_hash      TEXT PRIMARY KEY,                                      -- SHA-256 of the cookie value
  account_id   TEXT NOT NULL REFERENCES accounts (account_id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_by_account ON sessions (account_id);
CREATE INDEX sessions_by_last_seen ON sessions (last_seen_at);

CREATE TABLE big5_results (
  id                  TEXT PRIMARY KEY,
  account_id          TEXT NOT NULL REFERENCES accounts (account_id) ON DELETE CASCADE,
  taken_at            INTEGER NOT NULL,
  lang                TEXT NOT NULL CHECK (lang IN ('en','hu','de')),
  item_set            TEXT NOT NULL,                                  -- 'ipip-bfm-50@1'
  answers             TEXT NOT NULL,                                  -- JSON array of 50 integers 1..5
  extraversion        INTEGER NOT NULL CHECK (extraversion BETWEEN 0 AND 100),
  agreeableness       INTEGER NOT NULL CHECK (agreeableness BETWEEN 0 AND 100),
  conscientiousness   INTEGER NOT NULL CHECK (conscientiousness BETWEEN 0 AND 100),
  emotional_stability INTEGER NOT NULL CHECK (emotional_stability BETWEEN 0 AND 100),
  intellect           INTEGER NOT NULL CHECK (intellect BETWEEN 0 AND 100)
) STRICT;
CREATE INDEX big5_by_account ON big5_results (account_id, taken_at);

CREATE TABLE gratitude_entries (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL REFERENCES accounts (account_id) ON DELETE CASCADE,
  entry_date  TEXT NOT NULL,                                          -- local date YYYY-MM-DD
  body_enc    TEXT NOT NULL,                                          -- JSON {items, note}, encrypted
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  UNIQUE (account_id, entry_date)
) STRICT;

CREATE TABLE thought_records (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL REFERENCES accounts (account_id) ON DELETE CASCADE,
  body_enc    TEXT NOT NULL,                                          -- JSON of the 7 columns, encrypted
  mood_before INTEGER CHECK (mood_before BETWEEN 0 AND 100),
  mood_after  INTEGER CHECK (mood_after BETWEEN 0 AND 100),
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
) STRICT;
CREATE INDEX thought_by_account ON thought_records (account_id, created_at);

CREATE TABLE programmes (
  account_id  TEXT PRIMARY KEY REFERENCES accounts (account_id) ON DELETE CASCADE,
  programme   TEXT NOT NULL DEFAULT 'start-4w@1',
  started_on  TEXT NOT NULL,                                          -- local date YYYY-MM-DD
  done_days   INTEGER NOT NULL DEFAULT 0,                             -- bit mask of the 28 days
  finished_at INTEGER,
  stopped_at  INTEGER
) STRICT;

CREATE TABLE reminder_email (
  account_id        TEXT PRIMARY KEY REFERENCES accounts (account_id) ON DELETE CASCADE,
  email_enc         TEXT NOT NULL,
  verified_at       INTEGER,
  verify_hash       TEXT,
  verify_expires_at INTEGER,
  unsubscribe_hash  TEXT NOT NULL
) STRICT;
CREATE UNIQUE INDEX reminder_email_unsubscribe ON reminder_email (unsubscribe_hash);
CREATE UNIQUE INDEX reminder_email_verify ON reminder_email (verify_hash) WHERE verify_hash IS NOT NULL;

CREATE TABLE reminders (
  id           TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL REFERENCES accounts (account_id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('gratitude','checkin','big5_retake','programme','custom')),
  label        TEXT,
  days         INTEGER NOT NULL DEFAULT 127 CHECK (days BETWEEN 0 AND 127),  -- bit mask Mon..Sun
  every_months INTEGER,
  time_local   TEXT NOT NULL,                                          -- 'HH:MM'
  email        INTEGER NOT NULL DEFAULT 0 CHECK (email IN (0,1)),
  enabled      INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  next_at      INTEGER,
  last_sent_at INTEGER
) STRICT;
CREATE INDEX reminders_by_account ON reminders (account_id);
CREATE INDEX reminders_due ON reminders (next_at) WHERE enabled = 1 AND email = 1;

-- Idempotency (eid) and replay guard (jti) for Lore Online's events (plan §5.7). No account IDs here.
CREATE TABLE lore_events (
  id          TEXT PRIMARY KEY,                                       -- 'eid:…' or 'jti:…'
  received_at INTEGER NOT NULL
) STRICT;
CREATE INDEX lore_events_by_time ON lore_events (received_at);
