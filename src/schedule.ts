// When reminders happen (plan §2 "Time": local rules plus the next send time in UTC). The rules are the account's
// own: days of the week and a time of day in its IANA zone, or every 3 months for the Big Five retake. next_at is
// the next email send time in UTC ms, kept only for reminders sent by email to a confirmed address (C9).
import { reviewDatesFrom } from "./goals-data";
import { shiftDay, todayIn } from "./journal";

// ALL_DAYS lives in reminder-kinds.ts, which imports nothing at run time. Defined here, it was still undefined when
// REMINDER_META was built (import cycle reminder-kinds → schedule → journal → … → reminder-kinds), so new forms had no days ticked.
export { ALL_DAYS } from "./reminder-kinds";
import { ALL_DAYS } from "./reminder-kinds";
export const RETAKE_MONTHS = 3;

/** Reminder kinds that repeat on days of the week (everything except the retake). */
export type RuleKind = "gratitude" | "checkin" | "big5_retake" | "programme" | "custom" | "quarter_review";

const dayIndex = (d: string) => (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 Monday … 6 Sunday

/** The first date from `today` on whose weekday is in the mask. */
export function firstDate(mask: number, today: string): string {
  for (let i = 0; i < 7; i++) {
    const d = shiftDay(today, i);
    if ((mask >> dayIndex(d)) & 1) return d;
  }
  return today;
}

const BYDAY = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
export function weeklyRule(mask: number): string {
  if (mask === ALL_DAYS) return "FREQ=DAILY";
  return `FREQ=WEEKLY;BYDAY=${BYDAY.filter((_, i) => (mask >> i) & 1).join(",")}`;
}

/** Date d plus n months, on day 28 at most (a monthly rule skips months that lack the day). */
export function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split("-").map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}-${String(Math.min(day, 28)).padStart(2, "0")}`;
}

/** The next Big Five retake: n months after the last test; from today if that has passed or there was no test. */
export function retakeDate(lastTest: string | null, today: string, n = RETAKE_MONTHS): string {
  if (!lastTest) return retakeFrom(today);
  const due = addMonths(lastTest, n);
  return due >= today ? due : retakeFrom(today);
}

/** From today, or the 1st of next month when today is the 29th–31st (a monthly rule skips months without the day). */
function retakeFrom(today: string): string {
  return Number(today.slice(8)) <= 28 ? today : addMonths(`${today.slice(0, 8)}01`, 1);
}

/** The zone's offset from UTC at instant ms, in ms. */
function offsetMs(tz: string, ms: number): number {
  const local = Date.parse(`${todayIn(tz, ms)}T${localTime(tz, ms)}:00Z`);
  return local - Math.floor(ms / 60_000) * 60_000;
}

function localTime(tz: string, ms: number): string {
  try {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).formatToParts(ms);
    const get = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
    return `${get("hour").padStart(2, "0")}:${get("minute").padStart(2, "0")}`;
  } catch {
    return new Date(ms).toISOString().slice(11, 16);
  }
}

/**
 * The UTC instant of local date and time in tz. A time that doesn't exist (the hour skipped when clocks go forward)
 * comes out shifted by the gap, i.e. as the clock reads just after the change; a repeated hour takes the first one.
 */
export function zonedToUtc(date: string, time: string, tz: string): number {
  const naive = Date.parse(`${date}T${time}:00Z`);
  // Every offset the zone has around that day (clock changes are months apart, so a day either side covers both).
  const offsets = [...new Set([naive - 86_400_000, naive, naive + 86_400_000].map((ms) => offsetMs(tz, ms)))];
  const instants = offsets.map((o) => naive - o);
  // An instant is right when the zone had that offset then, i.e. the clock read date and time.
  const valid = instants.filter((t, i) => offsetMs(tz, t) === offsets[i]);
  // Two readings (clocks go back): the first. None (clocks go forward over it): the latest instant, which is the
  // time read with the offset from before the change, i.e. as many minutes after the change as the time was into
  // the gap (02:30 in a 02:00→03:00 gap is 03:30).
  return valid.length ? Math.min(...valid) : Math.max(...instants);
}

export type Rule = { kind: RuleKind; days: number; time: string };

/**
 * The first send time after `afterMs`. The quarter review: 7 days before the quarter's last day. Weekly rules: the
 * next day in the mask at the time. The retake: `anchor` (the later of the last test and the last retake reminder
 * sent) plus 3 months; when that has passed, the next day from today whose time is still ahead (an overdue retake is
 * reminded of tomorrow, not 3 months later).
 */
export function nextSendAt(rule: Rule, tz: string, afterMs: number, anchor: string | null = null): number {
  const today = todayIn(tz, afterMs);
  if (rule.kind === "quarter_review") {
    // 7 days before each quarter ends (C13): the first of the next two such days whose time is still ahead.
    for (const d of reviewDatesFrom(today, 2)) {
      const t = zonedToUtc(d, rule.time, tz);
      if (t > afterMs) return t;
    }
  }
  if (rule.kind === "big5_retake") {
    let due = retakeDate(anchor, today);
    let t = zonedToUtc(due, rule.time, tz);
    if (t <= afterMs && due <= today) {
      due = retakeFrom(shiftDay(today, 1));
      t = zonedToUtc(due, rule.time, tz);
    }
    for (let i = 0; t <= afterMs && i < 8; i++) {
      due = addMonths(due, RETAKE_MONTHS);
      t = zonedToUtc(due, rule.time, tz);
    }
    return t;
  }
  const mask = rule.days & ALL_DAYS || ALL_DAYS;
  for (let i = 0; i <= 8; i++) {
    const d = shiftDay(today, i);
    if (!((mask >> dayIndex(d)) & 1)) continue;
    const t = zonedToUtc(d, rule.time, tz);
    if (t > afterMs) return t;
  }
  return zonedToUtc(shiftDay(today, 7), rule.time, tz); // not reached: some day in 8 matches
}

/**
 * Sets next_at for every reminder of the account that goes by email, from now; and clears it where nothing is to be
 * sent (no confirmed address, or email off). Run after anything that moves the times: a reminder saved, the address
 * confirmed or removed, the time zone changed, a Big Five test taken.
 */
export async function recomputeAccount(db: D1Database, accountId: string, nowMs = Date.now()): Promise<void> {
  const [acc, mail, lastTest, rows] = await Promise.all([
    db.prepare("SELECT time_zone FROM accounts WHERE account_id = ?").bind(accountId).first<{ time_zone: string }>(),
    db.prepare("SELECT verified_at FROM reminder_email WHERE account_id = ?").bind(accountId).first<{ verified_at: number | null }>(),
    db.prepare("SELECT MAX(taken_at) AS at FROM big5_results WHERE account_id = ?").bind(accountId).first<{ at: number | null }>(),
    db
      .prepare("SELECT id, kind, days, time_local, email, last_sent_at FROM reminders WHERE account_id = ?")
      .bind(accountId)
      .all<{ id: string; kind: RuleKind; days: number; time_local: string; email: number; last_sent_at: number | null }>(),
  ]);
  if (!acc) return;
  const on = !!mail?.verified_at;
  const tested = lastTest?.at ? todayIn(acc.time_zone, lastTest.at) : null;
  const stmts = rows.results.map((r) => {
    // The retake counts 3 months from the last test or the last retake reminder, whichever is later: a reminder sent
    // today doesn't come again today when the account is recomputed.
    const sent = r.last_sent_at ? todayIn(acc.time_zone, r.last_sent_at) : null;
    const anchor = tested && sent ? (tested > sent ? tested : sent) : (tested ?? sent);
    return db
      .prepare("UPDATE reminders SET next_at = ? WHERE id = ? AND account_id = ?")
      .bind(
        on && r.email === 1 ? nextSendAt({ kind: r.kind, days: r.days, time: r.time_local }, acc.time_zone, nowMs, anchor) : null,
        r.id,
        accountId,
      );
  });
  if (stmts.length) await db.batch(stmts);
}
