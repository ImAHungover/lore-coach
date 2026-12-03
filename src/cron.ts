// Hourly clean-up (plan §6 C2): data minimisation for what sign-in leaves behind.
import { EID_KEEP_MS, GONE_KEEP_MS, JTI_KEEP_MS } from "./lore/events";
import { DAY_MS } from "./reminder-email";
import { SESSION_MAX_MS } from "./session";

export async function runCleanup(db: D1Database, nowMs = Date.now()): Promise<void> {
  await db.batch([
    // Sessions end after 1 day at the latest (session.ts); their rows go too.
    db.prepare("DELETE FROM sessions WHERE created_at < ?").bind(nowMs - SESSION_MAX_MS),
    db.prepare("DELETE FROM lore_events WHERE id LIKE 'jti:%' AND received_at < ?").bind(nowMs - JTI_KEEP_MS),
    db.prepare("DELETE FROM lore_events WHERE id LIKE 'eid:%' AND received_at < ?").bind(nowMs - EID_KEEP_MS),
    db.prepare("DELETE FROM lore_events WHERE id LIKE 'gone:%' AND received_at < ?").bind(nowMs - GONE_KEEP_MS),
    // Confirmation sends count for a day (the sending limit); an address never confirmed goes a day after its link
    // expired (the reminders page shows it as expired until then).
    db.prepare("DELETE FROM confirm_sends WHERE sent_at < ?").bind(nowMs - DAY_MS),
    db.prepare("DELETE FROM reminder_email WHERE verified_at IS NULL AND (verify_expires_at IS NULL OR verify_expires_at < ?)").bind(nowMs - DAY_MS),
  ]);
}
