-- Confirmation emails sent per account (C9 review): the 10-minute wait and the daily cap count these rows, so
-- removing the address or sending in parallel doesn't reset the limit. Rows older than a day are cleaned up hourly.
CREATE TABLE confirm_sends (
  account_id TEXT NOT NULL REFERENCES accounts (account_id) ON DELETE CASCADE,
  sent_at    INTEGER NOT NULL
) STRICT;
CREATE INDEX confirm_sends_by_account ON confirm_sends (account_id, sent_at);
CREATE INDEX confirm_sends_by_time ON confirm_sends (sent_at);
