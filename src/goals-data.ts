// Quarters and the limits of quarterly goals (plan §6.2, slice C13). A quarter is a calendar quarter (Q8: Jan–Mar,
// Apr–Jun, Jul–Sep, Oct–Dec) in the account's time zone, written "YYYY-Qn". Dates are local YYYY-MM-DD.
import { shiftDay } from "./journal";

export const MAX_GOALS = 3;
/** Values one goal can serve (owner, 2026-12-13: "the goal can connect to multiple values"). */
export const MAX_GOAL_VALUES = 3;
export const MAX_WHAT = 120;
export const MAX_WHY = 300;
export const MAX_PLAN = 160;
export const MAX_CHECK_NOTE = 200;
export const MAX_HELPED = 300;
/** Progress is the person's own estimate in steps of 10 (Q9). */
export const PROGRESS_STEPS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100] as const;
/** The review opens this many days before the quarter's last day, and stays open after it. */
export const REVIEW_OPENS_DAYS = 14;
/** The quarter review reminder comes this many days before the quarter's last day. */
export const REVIEW_REMINDER_DAYS = 7;
/** Today offers the last quarter's review for this many days into the next quarter. */
export const REVIEW_LATE_DAYS = 30;

export const OUTCOMES = ["done", "partly", "not_yet"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const NEXT_STEPS = ["keep", "change", "let_go"] as const;
export type NextStep = (typeof NEXT_STEPS)[number];
export const isOutcome = (v: unknown): v is Outcome => typeof v === "string" && (OUTCOMES as readonly string[]).includes(v);
export const isNextStep = (v: unknown): v is NextStep => typeof v === "string" && (NEXT_STEPS as readonly string[]).includes(v);

const QUARTER_RE = /^(\d{4})-Q([1-4])$/;

/** A quarter between 2000 and 2100. */
export function isQuarter(q: string | undefined): q is string {
  const m = q ? QUARTER_RE.exec(q) : null;
  return !!m && Number(m[1]) >= 2000 && Number(m[1]) <= 2100;
}

/** The quarter that contains local date d. */
export function quarterOf(d: string): string {
  return `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
}

function parts(q: string): [number, number] {
  return [Number(q.slice(0, 4)), Number(q.slice(6))];
}

/** First day of the quarter. */
export function quarterStart(q: string): string {
  const [y, n] = parts(q);
  return `${y}-${String((n - 1) * 3 + 1).padStart(2, "0")}-01`;
}

/** Last day of the quarter. */
export function quarterEnd(q: string): string {
  return shiftDay(quarterStart(shiftQuarter(q, 1)), -1);
}

/** The quarter n quarters later (or earlier, n < 0). */
export function shiftQuarter(q: string, n: number): string {
  const [y, k] = parts(q);
  const total = y * 4 + (k - 1) + n;
  return `${Math.floor(total / 4)}-Q${(total % 4) + 1}`;
}

/** The first day the quarter's review is offered. */
export const reviewOpens = (q: string) => shiftDay(quarterEnd(q), -REVIEW_OPENS_DAYS);
/** The day of the quarter review reminder. */
export const reviewReminderDate = (q: string) => shiftDay(quarterEnd(q), -REVIEW_REMINDER_DAYS);

/** Whether the review of quarter q can be done on local date today. */
export const reviewOpen = (q: string, today: string) => today >= reviewOpens(q);

/**
 * Where a goal kept or changed at a review goes: the quarter after its own, or the current one when that has
 * already passed (a late review doesn't put goals into a quarter that is over).
 */
export function carryTarget(q: string, today: string): string {
  const next = shiftQuarter(q, 1);
  const now = quarterOf(today);
  return next > now ? next : now;
}

/** The next quarter review dates from `from` on (local), as many as asked. */
export function reviewDatesFrom(from: string, count: number): string[] {
  const out: string[] = [];
  for (let q = quarterOf(from); out.length < count; q = shiftQuarter(q, 1)) {
    const d = reviewReminderDate(q);
    if (d >= from) out.push(d);
  }
  return out;
}
