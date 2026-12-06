-- The personal shield (plan §6.2, slice C14): a coat of arms in four parts and a motto. The symbols and colours are
-- Coach's own fixed keys (not encrypted); the motto and the "proud" lines are encrypted (purpose "shield").
CREATE TABLE shield (
  account_id   TEXT PRIMARY KEY REFERENCES accounts (account_id) ON DELETE CASCADE,
  parts        TEXT NOT NULL,                                          -- JSON [{sym, tint}] × 4: values, strengths, quarter, proud
  body_enc     TEXT NOT NULL,                                          -- JSON {motto, proud: string[]}, encrypted
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
) STRICT;

-- "Keep this quarter's shield": a frozen copy of everything the shield showed, one per quarter (the latest wins).
CREATE TABLE shield_snapshots (
  account_id   TEXT NOT NULL REFERENCES accounts (account_id) ON DELETE CASCADE,
  quarter      TEXT NOT NULL,                                          -- YYYY-Qn, in the account's time zone
  data_enc     TEXT NOT NULL,                                          -- JSON of the whole shield as shown, encrypted
  kept_at      INTEGER NOT NULL,
  PRIMARY KEY (account_id, quarter)
) STRICT;
