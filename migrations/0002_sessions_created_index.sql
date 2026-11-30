-- The clean-up cron deletes sessions by created_at (src/cron.ts, C2 review).
CREATE INDEX sessions_by_created ON sessions (created_at);
