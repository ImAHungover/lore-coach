// What was done and what is planned, for the Today, Calendar, History and entry pages (plan §6.1, slice C10a).
// Reads the tables the other pages read and decrypts in memory, as "Your week" does; stores nothing.
import type { Context } from "hono";
import { openBody } from "./forms";
import type { AppEnv } from "./http";
import { fill, type Lang, type MsgKey, type T } from "./i18n";
import { shiftDay, todayIn, type GratitudeBody } from "./journal";
import { reviewDatesFrom } from "./goals-data";
import { isDone, programmeById, START, taskOf, type Programme } from "./programme-data";
import { catchupPath, type CatchupBody } from "./catchups";
import { isKind, REMINDER_META } from "./reminder-kinds";
import { ALL_DAYS, retakeDate } from "./schedule";
import type { Account } from "./session";
import type { Mood, ThoughtBody } from "./thoughts";

export const KINDS = ["journal", "thought", "test", "programme", "values", "goals", "reminder"] as const;
export type Kind = (typeof KINDS)[number];
export const KIND_LABEL: Record<Kind, MsgKey> = {
  journal: "kind.journal",
  thought: "kind.thought",
  test: "kind.test",
  programme: "kind.programme",
  values: "kind.values",
  goals: "kind.goals",
  reminder: "kind.reminder",
};

/** Something done, on a local date. `ms` is null when only the day is known (a ticked programme day). */
export type Item = { kind: Kind; date: string; ms: number | null; title: string; meta: string; href: string };
/** A reminder on a local date. `daily` ones are left out of month cells (they would fill every day). */
export type Planned = { kind: Kind; date: string; time: string; title: string; how: string; daily: boolean; href: string };

/** Most rows read per table and call (a day, a month grid or 90 days of history). */
export const READ_LIMIT = 500;

// ---- dates (YYYY-MM-DD local dates; formatted at noon UTC so the date never shifts) ----

export const DAY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** A real date between 2000-01-01 and 2100-12-31. */
export function isDay(d: string | undefined): d is string {
  if (!d || !DAY_RE.test(d) || d < "2000-01-01" || d > "2100-12-31") return false;
  return new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;
}
export const isMonth = (m: string | undefined): m is string => !!m && MONTH_RE.test(m) && m >= "2000-01" && m <= "2100-12";

/** 0 = Monday … 6 = Sunday. */
export const weekdayOf = (d: string) => (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7;
export const mondayOf = (d: string) => shiftDay(d, -weekdayOf(d));
export function shiftMonth(m: string, n: number): string {
  const [y, mo] = m.split("-").map(Number) as [number, number];
  const total = y * 12 + mo - 1 + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}
export const monthEnd = (m: string) => shiftDay(`${shiftMonth(m, 1)}-01`, -1);

export const locale = (lang: Lang) => (lang === "en" ? "en-GB" : lang);
export function fmtDay(d: string, lang: Lang, o: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(locale(lang), { ...o, timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
}
export const dayShort = (d: string, lang: Lang) => fmtDay(d, lang, { weekday: "short", day: "numeric", month: "short" });
export const dayLong = (d: string, lang: Lang) => fmtDay(d, lang, { weekday: "long", day: "numeric", month: "long" });
export const monthName = (m: string, lang: Lang) => fmtDay(`${m}-01`, lang, { month: "long", year: "numeric" });
/** Monday … Sunday, short, in the page's language. */
export const weekdayNames = (lang: Lang) => Array.from({ length: 7 }, (_, i) => fmtDay(shiftDay("2024-01-01", i), lang, { weekday: "short" }));

export function timeOf(ms: number, tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz }).format(ms);
  } catch {
    return new Date(ms).toISOString().slice(11, 16);
  }
}

/** "Today, 12:03", "Yesterday", "Tue 1 Dec". */
export function whenLabel(it: Item, today: string, tz: string, t: T, lang: Lang): string {
  const time = it.ms !== null ? timeOf(it.ms, tz) : null;
  const day = it.date === today ? t("when.today") : it.date === shiftDay(today, -1) ? t("when.yesterday") : dayShort(it.date, lang);
  return time && (it.date === today || it.date === shiftDay(today, -1)) ? `${day}, ${time}` : day;
}

export const cut = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const firstLine = (s: string) => s.trim().split("\n")[0] ?? "";
export const strongest = (m: Mood[]) => (m.length ? Math.max(...m.map((x) => x.rate)) : null);
/** A thought record's title: the first line of its situation. */
export const thoughtTitle = (b: ThoughtBody | "unreadable", t: T) => (b === "unreadable" ? t("act.unreadable") : cut(firstLine(b.situation)));

// ---- reading ----

type ProgRow = { programme: string; started_on: string; done_days: number; stopped_at: number | null; finished_at: number | null };
export type ProgRun = ProgRow & { p: Programme };

/** The account's programme rows, each with its programme (rows of a programme Coach no longer has are left out). */
export async function programmeRows(c: Context<AppEnv>, a: Account): Promise<ProgRun[]> {
  const rows = await c.env.DB.prepare("SELECT programme, started_on, done_days, stopped_at, finished_at FROM programmes WHERE account_id = ?")
    .bind(a.account_id)
    .all<ProgRow>();
  return rows.results.flatMap((r) => {
    const p = programmeById(r.programme);
    return p ? [{ ...r, p }] : [];
  });
}

/** Whether a run is going on (not stopped, not finished); it may still be past its last day until the page is opened. */
export const runs = (r: ProgRow) => !r.stopped_at && !r.finished_at;

/** Filled in by `activities` when a kind had more than READ_LIMIT rows: entries on and before `cutAt` were left out. */
export type ReadInfo = { cutAt?: string };

/** What was done between two local dates (inclusive), newest first. */
export async function activities(
  c: Context<AppEnv>,
  a: Account,
  t: T,
  from: string,
  to: string,
  kinds?: readonly Kind[],
  info?: ReadInfo,
): Promise<Item[]> {
  const db = c.env.DB;
  const id = a.account_id;
  const tz = a.time_zone;
  const lang = c.get("lang");
  const want = (k: Kind) => !kinds || kinds.includes(k);
  // Times are UTC ms: read a day either side, then keep what falls in the range in the account's zone.
  const fromMs = Date.parse(`${shiftDay(from, -1)}T00:00:00Z`);
  const toMs = Date.parse(`${shiftDay(to, 2)}T00:00:00Z`);
  const inRange = (d: string) => d >= from && d <= to;
  const [g, th, b5, prog, vc, gc, gr, cu] = await Promise.all([
    want("journal")
      ? db.prepare("SELECT entry_date, body_enc, created_at FROM gratitude_entries WHERE account_id = ? AND entry_date BETWEEN ? AND ? ORDER BY entry_date DESC LIMIT ?")
          .bind(id, from, to, READ_LIMIT)
          .all<{ entry_date: string; body_enc: string; created_at: number }>()
      : null,
    want("thought")
      ? db.prepare("SELECT id, body_enc, mood_before, mood_after, created_at FROM thought_records WHERE account_id = ? AND created_at BETWEEN ? AND ? ORDER BY created_at DESC LIMIT ?")
          .bind(id, fromMs, toMs, READ_LIMIT)
          .all<{ id: string; body_enc: string; mood_before: number | null; mood_after: number | null; created_at: number }>()
      : null,
    want("test")
      ? db.prepare("SELECT id, taken_at FROM big5_results WHERE account_id = ? AND taken_at BETWEEN ? AND ? ORDER BY taken_at DESC LIMIT ?")
          .bind(id, fromMs, toMs, READ_LIMIT)
          .all<{ id: string; taken_at: number }>()
      : null,
    want("programme") ? programmeRows(c, a) : null,
    // Values checks (C12): one item per week, on the day of its last save.
    want("values")
      ? db.prepare("SELECT week, MAX(checked_at) AS at, COUNT(*) AS n FROM value_checks WHERE account_id = ? AND checked_at BETWEEN ? AND ? GROUP BY week ORDER BY at DESC LIMIT ?")
          .bind(id, fromMs, toMs, READ_LIMIT)
          .all<{ week: string; at: number; n: number }>()
      : null,
    // Goals (C13): the weekly check, one item per week; the review, one item per quarter.
    want("goals")
      ? db.prepare("SELECT week, MAX(checked_at) AS at, COUNT(*) AS n FROM goal_checks WHERE account_id = ? AND checked_at BETWEEN ? AND ? GROUP BY week ORDER BY at DESC LIMIT ?")
          .bind(id, fromMs, toMs, READ_LIMIT)
          .all<{ week: string; at: number; n: number }>()
      : null,
    want("goals")
      ? db.prepare("SELECT quarter, MAX(reviewed_at) AS at, COUNT(*) AS n FROM goals WHERE account_id = ? AND reviewed_at BETWEEN ? AND ? GROUP BY quarter ORDER BY at DESC LIMIT ?")
          .bind(id, fromMs, toMs, READ_LIMIT)
          .all<{ quarter: string; at: number; n: number }>()
      : null,
    // Programme catch-ups (R2b), on the day they were first written.
    want("programme")
      ? db.prepare("SELECT programme, run_started_on, week, body_enc, created_at FROM programme_catchups WHERE account_id = ? AND created_at BETWEEN ? AND ? ORDER BY created_at DESC LIMIT ?")
          .bind(id, fromMs, toMs, READ_LIMIT)
          .all<{ programme: string; run_started_on: string; week: number; body_enc: string; created_at: number }>()
      : null,
  ]);
  // A kind that hit the limit may be missing older rows: everything from its oldest day read back is left out
  // (that day may be partial), so a page never shows a gap without saying so. If even `to` was cut, `to` is kept.
  const full = <R,>(rows: R[] | undefined, day: (r: R) => string) =>
    rows && rows.length >= READ_LIMIT ? [day(rows[rows.length - 1]!)] : [];
  const cuts = [
    ...full(g?.results, (r) => r.entry_date),
    ...full(th?.results, (r) => todayIn(tz, r.created_at)),
    ...full(b5?.results, (r) => todayIn(tz, r.taken_at)),
    ...full(vc?.results, (r) => todayIn(tz, r.at)),
    ...full(gc?.results, (r) => todayIn(tz, r.at)),
    ...full(gr?.results, (r) => todayIn(tz, r.at)),
    ...full(cu?.results, (r) => todayIn(tz, r.created_at)),
  ].sort();
  const last = cuts[cuts.length - 1];
  // A cut before `from` fell in the read-around buffer: every day in range was read in full, so nothing is cut.
  const cutAt = last === undefined || last < from ? undefined : last < to ? last : to;
  if (info) info.cutAt = cutAt;
  const keep = (d: string) => !cutAt || d > cutAt || (cutAt === to && d === to);
  const out: Item[] = [];
  for (const r of g?.results ?? []) {
    if (!keep(r.entry_date)) continue;
    const body = await openBody<GratitudeBody>(c, a, "gratitude", r.body_enc);
    const items = body === "unreadable" ? [] : body.items.filter(Boolean);
    const title = body === "unreadable" ? t("act.unreadable") : cut(items[0] || firstLine(body.note) || t("kind.journal"));
    const meta =
      items.length > 1 ? fill(t("act.more"), { n: String(items.length - 1) }) : body !== "unreadable" && body.note && items.length ? t("act.withNote") : "";
    // The time is shown only when the entry was written on its own day (past days can be written later).
    out.push({ kind: "journal", date: r.entry_date, ms: todayIn(tz, r.created_at) === r.entry_date ? r.created_at : null, title, meta, href: `/journal/${r.entry_date}` });
  }
  for (const r of th?.results ?? []) {
    const d = todayIn(tz, r.created_at);
    if (!inRange(d) || !keep(d)) continue;
    const body = await openBody<ThoughtBody>(c, a, "thought", r.body_enc);
    const meta = r.mood_before !== null && r.mood_after !== null ? fill(t("act.mood"), { before: String(r.mood_before), after: String(r.mood_after) }) : "";
    out.push({ kind: "thought", date: d, ms: r.created_at, title: thoughtTitle(body, t), meta, href: `/thoughts/${r.id}` });
  }
  for (const r of b5?.results ?? []) {
    const d = todayIn(tz, r.taken_at);
    if (inRange(d) && keep(d)) out.push({ kind: "test", date: d, ms: r.taken_at, title: t("act.testTaken"), meta: t("act.testMeta"), href: `/results/${r.id}` });
  }
  for (const r of vc?.results ?? []) {
    const d = todayIn(tz, r.at);
    if (inRange(d) && keep(d)) out.push({ kind: "values", date: d, ms: r.at, title: t("act.valuesChecked"), meta: fill(t("act.valuesMeta"), { n: String(r.n) }), href: "/values" });
  }
  for (const r of gc?.results ?? []) {
    const d = todayIn(tz, r.at);
    if (inRange(d) && keep(d)) out.push({ kind: "goals", date: d, ms: r.at, title: t("act.goalsChecked"), meta: fill(t("act.goalsMeta"), { n: String(r.n) }), href: "/goals" });
  }
  for (const r of gr?.results ?? []) {
    const d = todayIn(tz, r.at);
    const q = { n: r.quarter.slice(6), year: r.quarter.slice(0, 4) };
    if (inRange(d) && keep(d))
      out.push({ kind: "goals", date: d, ms: r.at, title: t("act.quarterReviewed"), meta: fill(t("goals.quarterName"), q), href: `/goals?q=${r.quarter}` });
  }
  for (const r of cu?.results ?? []) {
    const p = programmeById(r.programme);
    const d = todayIn(tz, r.created_at);
    if (!p || !inRange(d) || !keep(d)) continue;
    const body = await openBody<CatchupBody>(c, a, "catchup", r.body_enc);
    const first = body === "unreadable" ? "" : [body.how, body.helped, body.next].find((x) => typeof x === "string" && x) ?? "";
    const meta = body === "unreadable" ? t("act.unreadable") : cut(firstLine(first), 70);
    const href = catchupPath(p, r.run_started_on, r.week);
    out.push({ kind: "programme", date: d, ms: r.created_at, title: fill(t("act.catchup"), { name: t(p.name), n: String(r.week) }), meta, href });
  }
  for (const r of prog ?? []) {
    for (let n = 1; n <= r.p.days; n++) {
      const d = shiftDay(r.started_on, n - 1);
      if (!isDone(r.done_days, n) || !inRange(d) || !keep(d)) continue;
      const title = fill(t("act.programmeTicked"), { name: t(r.p.name), n: String(n) });
      out.push({ kind: "programme", date: d, ms: null, title, meta: cut(taskOf(r.p, lang, n), 70), href: `/programme/${r.p.slug}` });
    }
  }
  return out.sort((x, y) => (x.date !== y.date ? (x.date < y.date ? 1 : -1) : (y.ms ?? 0) - (x.ms ?? 0)));
}

type RRow = { kind: string; label: string | null; days: number; time_local: string; email: number; enabled: number; programme: string | null };

/** Reminders on each day between two local dates, from today on (a reminder is not shown on past days). */
export async function planned(c: Context<AppEnv>, a: Account, t: T, from: string, to: string): Promise<Planned[]> {
  const tz = a.time_zone;
  const today = todayIn(tz);
  const start = from < today ? today : from;
  if (start > to) return [];
  const [rows, prog, last] = await Promise.all([
    c.env.DB.prepare("SELECT kind, label, days, time_local, email, enabled, programme FROM reminders WHERE account_id = ? ORDER BY rowid LIMIT 50")
      .bind(a.account_id)
      .all<RRow>(),
    programmeRows(c, a),
    c.env.DB.prepare("SELECT MAX(taken_at) AS t FROM big5_results WHERE account_id = ?").bind(a.account_id).first<{ t: number | null }>(),
  ]);
  const out: Planned[] = [];
  for (const r of rows.results) {
    if (!isKind(r.kind) || r.enabled !== 1) continue;
    const meta = REMINDER_META[r.kind];
    let title = t(meta.name);
    let href = meta.path;
    // A programme reminder only while its programme runs, from its first to its last day.
    const run = r.kind === "programme" ? prog.find((x) => x.programme === (r.programme ?? START.id) && runs(x)) : undefined;
    if (r.kind === "programme") {
      if (!run) continue;
      title = t(run.p.name);
      href = `/programme/${run.p.slug}`;
    }
    if (r.kind === "custom" && r.label) {
      const label = await openBody<string>(c, a, "reminder", r.label);
      if (label !== "unreadable" && label) title = label;
    }
    const kind: Kind =
      r.kind === "gratitude" ? "journal" : r.kind === "big5_retake" ? "test" : r.kind === "programme" ? "programme" : r.kind === "quarter_review" ? "goals" : "reminder";
    const how = r.email ? t("reminders.byEmail") : t("plan.calendarApp");
    const base = { kind, time: r.time_local, title, how, href };
    if (r.kind === "big5_retake") {
      const d = retakeDate(last?.t ? todayIn(tz, last.t) : null, today);
      if (d >= start && d <= to) out.push({ ...base, date: d, daily: false });
      continue;
    }
    if (r.kind === "quarter_review") {
      for (const d of reviewDatesFrom(start, 4)) if (d <= to) out.push({ ...base, date: d, daily: false });
      continue;
    }
    const mask = r.days & ALL_DAYS || ALL_DAYS;
    for (let d = start; d <= to; d = shiftDay(d, 1)) {
      if (!((mask >> weekdayOf(d)) & 1)) continue;
      if (run && (d < run.started_on || d > shiftDay(run.started_on, run.p.days - 1))) continue;
      out.push({ ...base, date: d, daily: mask === ALL_DAYS });
    }
  }
  return out.sort((x, y) => (x.date + x.time < y.date + y.time ? -1 : x.date + x.time > y.date + y.time ? 1 : 0));
}

/** How many entries of each kind there are (History's filter counts), without decrypting anything. */
export async function counts(c: Context<AppEnv>, a: Account): Promise<Record<Exclude<Kind, "reminder">, number>> {
  const db = c.env.DB;
  const id = a.account_id;
  const n = (sql: string) => db.prepare(sql).bind(id).first<{ n: number }>().then((r) => r?.n ?? 0);
  const [journal, thought, test, prog, values, goalWeeks, reviews, catchups] = await Promise.all([
    n("SELECT COUNT(*) AS n FROM gratitude_entries WHERE account_id = ?"),
    n("SELECT COUNT(*) AS n FROM thought_records WHERE account_id = ?"),
    n("SELECT COUNT(*) AS n FROM big5_results WHERE account_id = ?"),
    programmeRows(c, a),
    n("SELECT COUNT(DISTINCT week) AS n FROM value_checks WHERE account_id = ?"),
    n("SELECT COUNT(DISTINCT week) AS n FROM goal_checks WHERE account_id = ?"),
    n("SELECT COUNT(DISTINCT quarter) AS n FROM goals WHERE account_id = ? AND reviewed_at IS NOT NULL"),
    n("SELECT COUNT(*) AS n FROM programme_catchups WHERE account_id = ?"),
  ]);
  let programme = catchups;
  for (const r of prog) for (let d = 1; d <= r.p.days; d++) if (isDone(r.done_days, d)) programme++;
  return { journal, thought, test, programme, values, goals: goalWeeks + reviews };
}

/** The local date of the account's earliest entry, of one kind or of all (History's month list starts there), or null. */
export async function firstEntryDate(c: Context<AppEnv>, a: Account, kind?: Exclude<Kind, "reminder">): Promise<string | null> {
  const id = a.account_id;
  const tz = a.time_zone;
  const row = await c.env.DB.prepare(
    `SELECT (SELECT MIN(entry_date) FROM gratitude_entries WHERE account_id = ?1) AS g,
            (SELECT MIN(created_at) FROM thought_records WHERE account_id = ?1) AS th,
            (SELECT MIN(taken_at) FROM big5_results WHERE account_id = ?1) AS b,
            (SELECT MIN(checked_at) FROM value_checks WHERE account_id = ?1) AS v,
            MIN(COALESCE((SELECT MIN(checked_at) FROM goal_checks WHERE account_id = ?1), 9e15),
                COALESCE((SELECT MIN(reviewed_at) FROM goals WHERE account_id = ?1), 9e15)) AS gl,
            (SELECT MIN(created_at) FROM programme_catchups WHERE account_id = ?1) AS cu`,
  )
    .bind(id)
    .first<{ g: string | null; th: number | null; b: number | null; v: number | null; gl: number | null; cu: number | null }>();
  if (!row) return null;
  // A programme counts from its first ticked day (a programme with nothing ticked has no entries) or catch-up.
  let firstTick: string | null = row.cu !== null ? todayIn(tz, row.cu) : null;
  for (const r of await programmeRows(c, a)) {
    for (let n = 1; n <= r.p.days; n++) {
      if (!isDone(r.done_days, n)) continue;
      const d = shiftDay(r.started_on, n - 1);
      if (!firstTick || d < firstTick) firstTick = d;
      break;
    }
  }
  const byKind: Record<Exclude<Kind, "reminder">, string | null> = {
    journal: row.g,
    thought: row.th !== null ? todayIn(tz, row.th) : null,
    test: row.b !== null ? todayIn(tz, row.b) : null,
    programme: firstTick,
    values: row.v !== null ? todayIn(tz, row.v) : null,
    goals: row.gl !== null && row.gl < 9e15 ? todayIn(tz, row.gl) : null,
  };
  const dates = (kind ? [byKind[kind]] : Object.values(byKind)).filter((d): d is string => !!d);
  return dates.length ? dates.sort()[0]! : null;
}
