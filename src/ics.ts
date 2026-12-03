// Calendar files (RFC 5545) for reminders (plan §1, slice C8). Each reminder becomes a repeating event with an alarm
// in the account's time zone, so the user's calendar app reminds them; nothing leaves Coach except as this download.
//
// The time zone goes in as a VTIMEZONE computed from the runtime's own zone data (Intl): RFC 5545 needs one for every
// TZID. Zones with daylight saving get one yearly rule per change ("last Sunday in March", "Sunday on or after the
// 2nd", …), checked against last year and the next six; zones whose changes follow no such rule get the changes of
// those years listed one by one.

const CRLF = "\r\n";

/** Text values: backslash, semicolon, comma and line breaks are escaped (RFC 5545 §3.3.11). */
export function escapeText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n?|\n/g, "\\n");
}

/** Lines longer than 75 octets are folded: CRLF and a space, never inside a UTF-8 character (§3.1). */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  let curBytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74; // continuation lines start with one space
    if (curBytes + n > limit) {
      out.push(cur);
      cur = "";
      curBytes = 0;
    }
    cur += ch;
    curBytes += n;
  }
  out.push(cur);
  return out.join(`${CRLF} `);
}

// ---- time zones ----

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    });
    formatters.set(tz, f);
  }
  return f;
}

/** The zone's offset from UTC at instant ms, in minutes (east positive). */
export function offsetMinutes(tz: string, ms: number): number {
  const p = formatter(tz).formatToParts(ms);
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value ?? "0");
  const local = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"));
  const whole = Math.floor(ms / 60_000) * 60_000;
  return Math.round((local - whole) / 60_000);
}

type Change = { at: number; from: number; to: number };

const WEEK = 7 * 86_400_000;

/** Offset changes between two instants: a weekly scan up to and including endMs, then a search down to the minute. */
function changes(tz: string, startMs: number, endMs: number): Change[] {
  const out: Change[] = [];
  let prevT = startMs;
  let prevO = offsetMinutes(tz, prevT);
  for (let step = startMs + WEEK; ; step += WEEK) {
    const t = Math.min(step, endMs);
    const o = offsetMinutes(tz, t);
    if (o !== prevO) {
      let lo = prevT;
      let hi = t;
      while (hi - lo > 60_000) {
        const mid = lo + Math.floor((hi - lo) / 120_000) * 60_000;
        if (offsetMinutes(tz, mid) === prevO) lo = mid;
        else hi = mid;
      }
      // Two changes inside one week would be missed; no zone does that.
      out.push({ at: hi, from: prevO, to: o });
      prevO = o;
    }
    prevT = t;
    if (t >= endMs) break;
  }
  return out;
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

function offsetText(min: number): string {
  const s = min < 0 ? "-" : "+";
  const a = Math.abs(min);
  return `${s}${pad(Math.floor(a / 60))}${pad(a % 60)}`;
}

/** A floating local date-time (YYYYMMDDTHHMMSS) for instant ms seen at offset min. */
function localStamp(ms: number, offsetMin: number): string {
  const d = new Date(ms + offsetMin * 60_000);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00`;
}

const DAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;

/** A yearly rule for a change: the nth or last weekday of a month, or the first weekday on or after a day. */
export type YearlyRule = { month: number; weekday: number } & ({ kind: "nth"; n: number } | { kind: "last" } | { kind: "from"; day: number });

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const weekdayOf = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay();

/** The day of the month the rule picks in year y. */
export function ruleDay(y: number, r: YearlyRule): number {
  if (r.kind === "last") {
    const dim = daysIn(y, r.month);
    return dim - ((weekdayOf(y, r.month, dim) - r.weekday + 7) % 7);
  }
  const from = r.kind === "nth" ? 1 + (r.n - 1) * 7 : r.day;
  return from + ((r.weekday - weekdayOf(y, r.month, from) + 7) % 7);
}

export function ruleText(r: YearlyRule): string {
  const w = DAY_CODES[r.weekday];
  if (r.kind === "nth") return `RRULE:FREQ=YEARLY;BYMONTH=${r.month};BYDAY=${r.n}${w}`;
  if (r.kind === "last") return `RRULE:FREQ=YEARLY;BYMONTH=${r.month};BYDAY=-1${w}`;
  const days = Array.from({ length: 7 }, (_, i) => r.day + i).join(",");
  return `RRULE:FREQ=YEARLY;BYMONTH=${r.month};BYDAY=${w};BYMONTHDAY=${days}`;
}

/** A change as seen on the local clock before it. */
function localOf(c: Change) {
  const d = new Date(c.at + c.from * 60_000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: d.getUTCDay(), hm: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

/** Rules that pick this change's day, simplest first. */
function candidates(c: Change): YearlyRule[] {
  const l = localOf(c);
  const out: YearlyRule[] = [{ month: l.m, weekday: l.w, kind: "nth", n: Math.ceil(l.d / 7) }];
  if (l.d + 7 > daysIn(l.y, l.m)) out.push({ month: l.m, weekday: l.w, kind: "last" });
  for (let day = Math.max(1, l.d - 6); day <= l.d; day++) if (day + 6 <= 31) out.push({ month: l.m, weekday: l.w, kind: "from", day });
  return out.filter((r) => r.kind !== "nth" || r.n <= 4);
}

/** Years checked: the one before now (so the rules cover today) and the next six. */
const YEARS_BACK = 1;
const YEARS_AHEAD = 6;

/** The VTIMEZONE lines for tz, valid from the start of the year before `nowMs`. */
export function vtimezone(tz: string, nowMs: number): string[] {
  const year = new Date(nowMs).getUTCFullYear();
  const first = year - YEARS_BACK;
  const start = Date.UTC(first, 0, 1);
  const all = changes(tz, start, Date.UTC(year + YEARS_AHEAD + 1, 0, 1));
  const lines = ["BEGIN:VTIMEZONE", `TZID:${tz}`];
  const sub = (c: Change, rrule: string | null) => {
    const kind = c.to > c.from ? "DAYLIGHT" : "STANDARD";
    lines.push(
      `BEGIN:${kind}`,
      `DTSTART:${localStamp(c.at, c.from)}`,
      `TZOFFSETFROM:${offsetText(c.from)}`,
      `TZOFFSETTO:${offsetText(c.to)}`,
      ...(rrule ? [rrule] : []),
      `END:${kind}`,
    );
  };
  if (all.length === 0) {
    // No changes: one standard time from long ago.
    const o = offsetMinutes(tz, nowMs);
    lines.push("BEGIN:STANDARD", "DTSTART:19700101T000000", `TZOFFSETFROM:${offsetText(o)}`, `TZOFFSETTO:${offsetText(o)}`, "END:STANDARD");
    lines.push("END:VTIMEZONE");
    return lines;
  }
  // The same changes every year (count, offsets, clock time), each following one rule in every checked year.
  const byYear = new Map<number, Change[]>();
  for (const c of all) {
    const y = localOf(c).y;
    byYear.set(y, [...(byYear.get(y) ?? []), c]);
  }
  const base = byYear.get(first) ?? [];
  const years = Array.from({ length: YEARS_BACK + YEARS_AHEAD + 1 }, (_, i) => first + i);
  const rules: YearlyRule[] = [];
  const regular =
    base.length > 0 &&
    years.every((y) => byYear.get(y)?.length === base.length) &&
    base.every((c, i) => {
      const same = years.map((y) => byYear.get(y)![i]!);
      if (!same.every((x) => x.from === c.from && x.to === c.to && localOf(x).hm === localOf(c).hm)) return false;
      const r = candidates(c).find((cand) => same.every((x) => localOf(x).m === cand.month && localOf(x).d === ruleDay(localOf(x).y, cand)));
      if (r) rules.push(r);
      return r !== undefined;
    });
  if (regular) {
    base.forEach((c, i) => sub(c, ruleText(rules[i]!)));
  } else {
    // Irregular changes: the offset in force at the start, then each change of the checked years one by one.
    const o = offsetMinutes(tz, start);
    lines.push("BEGIN:STANDARD", `DTSTART:${localStamp(start, o)}`, `TZOFFSETFROM:${offsetText(o)}`, `TZOFFSETTO:${offsetText(o)}`, "END:STANDARD");
    for (const c of all) sub(c, null);
  }
  lines.push("END:VTIMEZONE");
  return lines;
}

// ---- events ----

export type CalendarEvent = {
  uid: string;
  /** First occurrence, local date YYYY-MM-DD. */
  date: string;
  /** Local time HH:MM. */
  time: string;
  /** RRULE value, e.g. "FREQ=WEEKLY;BYDAY=MO,WE". */
  rrule: string;
  summary: string;
  description: string;
  url: string;
};

const utcStamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** A whole calendar file: one VTIMEZONE and one repeating event with an alarm per reminder. */
export function calendar(tz: string, events: CalendarEvent[], nowMs = Date.now()): string {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Lore Dungeon//Coach//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  lines.push(...vtimezone(tz, nowMs));
  for (const e of events) {
    const start = `${e.date.replace(/-/g, "")}T${e.time.replace(":", "")}00`;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}`,
      `DTSTAMP:${utcStamp(nowMs)}`,
      `DTSTART;TZID=${tz}:${start}`,
      "DURATION:PT10M",
      `RRULE:${e.rrule}`,
      `SUMMARY:${escapeText(e.summary)}`,
      `DESCRIPTION:${escapeText(e.description)}`,
      `URL:${e.url}`,
      "TRANSP:TRANSPARENT",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeText(e.summary)}`,
      "TRIGGER:PT0M",
      "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join(CRLF) + CRLF;
}
