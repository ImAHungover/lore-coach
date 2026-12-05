// The kinds of reminder (plan §3 reminders.kind) and what each is about: its name, default days and time, the Coach
// page it opens and one line on what to do. Shared by the reminders page, the calendar file and the emails.
import type { MsgKey } from "./i18n";
import { ALL_DAYS } from "./schedule";

export const KINDS = ["gratitude", "checkin", "big5_retake", "programme", "quarter_review", "custom"] as const;
export type Kind = (typeof KINDS)[number];
export const isKind = (k: unknown): k is Kind => typeof k === "string" && (KINDS as readonly string[]).includes(k);

const SUNDAY = 64; // bit 0 = Monday … bit 6 = Sunday

/**
 * Kinds without a choice of days: the retake (every 3 months), the programme (every day while it runs) and the
 * quarter review (7 days before each quarter ends, C13).
 */
export const FIXED_DAYS: readonly Kind[] = ["big5_retake", "programme", "quarter_review"];

export const REMINDER_META: Record<Kind, { name: MsgKey; days: number; time: string; path: string; what: MsgKey }> = {
  gratitude: { name: "reminders.kind.gratitude", days: ALL_DAYS, time: "20:00", path: "/journal", what: "reminders.what.gratitude" },
  checkin: { name: "reminders.kind.checkin", days: SUNDAY, time: "18:00", path: "/week", what: "reminders.what.checkin" },
  big5_retake: { name: "reminders.kind.big5_retake", days: ALL_DAYS, time: "18:00", path: "/test", what: "reminders.what.big5_retake" },
  programme: { name: "reminders.kind.programme", days: ALL_DAYS, time: "08:00", path: "/programme", what: "reminders.what.programme" },
  quarter_review: { name: "reminders.kind.quarter_review", days: ALL_DAYS, time: "18:00", path: "/goals/review", what: "reminders.what.quarter_review" },
  custom: { name: "reminders.kind.custom", days: ALL_DAYS, time: "09:00", path: "/reminders", what: "reminders.what.custom" },
};
