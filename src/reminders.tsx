// Reminders (plan §1, slice C8): what and when (daily gratitude, weekly check-in, Big Five again every 3 months,
// own reminders on chosen days), kept as local rules in the account's time zone, and a calendar file (.ics) so the
// user's calendar app does the reminding. Email reminders, and with them next_at, come in C9; until then email = 0
// and next_at stays empty. A custom reminder's label is the user's own text, so it is encrypted (purpose "reminder").
import { Hono, type Context } from "hono";
import { hmac, randomToken } from "./crypto";
import { encryptJson } from "./crypt";
import { field, openBody, requireAccountForWriting } from "./forms";
import type { AppEnv } from "./http";
import { calendar, type CalendarEvent } from "./ics";
import { fill, translator, type Lang, type MsgKey, type T } from "./i18n";
import { shiftDay, todayIn } from "./journal";
import { Layout } from "./layout";
import { checkFormToken, cookieKey, formToken, sameOrigin, type Account } from "./session";

export const reminders = new Hono<AppEnv>();

reminders.use(
  "*",
  requireAccountForWriting(() => "/reminders?interrupted=1"),
);

export const KINDS = ["gratitude", "checkin", "big5_retake", "custom"] as const;
export type Kind = (typeof KINDS)[number];
export const MAX_REMINDERS = 20;
export const MAX_LABEL = 60;
export const RETAKE_MONTHS = 3;
const ALL_DAYS = 127;
const SUNDAY = 64; // bit 0 = Monday … bit 6 = Sunday

const ID = /^[A-Za-z0-9_-]{22}$/;
const TIME = /^([01]\d|2[0-3]):(00|15|30|45)$/;

const META: Record<Kind, { name: MsgKey; days: number; time: string; path: string; what: MsgKey }> = {
  gratitude: { name: "reminders.kind.gratitude", days: ALL_DAYS, time: "20:00", path: "/journal", what: "reminders.what.gratitude" },
  checkin: { name: "reminders.kind.checkin", days: SUNDAY, time: "18:00", path: "/week", what: "reminders.what.checkin" },
  big5_retake: { name: "reminders.kind.big5_retake", days: ALL_DAYS, time: "18:00", path: "/test", what: "reminders.what.big5_retake" },
  custom: { name: "reminders.kind.custom", days: ALL_DAYS, time: "09:00", path: "/reminders", what: "reminders.what.custom" },
};

const isKind = (k: unknown): k is Kind => typeof k === "string" && (KINDS as readonly string[]).includes(k);

type Row = { id: string; kind: string; label: string | null; days: number; every_months: number | null; time_local: string };
type Reminder = { id: string; kind: Kind; label: string | "unreadable" | null; days: number; time: string };

// ---- rules ----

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

// ---- texts ----

const LOCALE = (lang: Lang) => (lang === "en" ? "en-GB" : lang);

/** Weekday names Monday…Sunday in the user's language. */
function weekdays(lang: Lang, width: "long" | "short"): string[] {
  const f = new Intl.DateTimeFormat(LOCALE(lang), { weekday: width, timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2024, 0, 1 + i, 12)))); // 2024-01-01 is a Monday
}

function nameOf(r: Reminder, t: T): string {
  if (r.kind === "custom") return r.label === "unreadable" ? t("reminders.unreadable") : r.label || t(META.custom.name);
  return t(META[r.kind].name);
}

function whenText(r: Reminder, t: T, lang: Lang): string {
  if (r.kind === "big5_retake") return fill(t("reminders.when.months"), { n: String(RETAKE_MONTHS), time: r.time });
  if (r.days === ALL_DAYS) return fill(t("reminders.when.daily"), { time: r.time });
  const names = weekdays(lang, "short").filter((_, i) => (r.days >> i) & 1);
  return fill(t("reminders.when.days"), { days: names.join(", "), time: r.time });
}

/** A reminder from the export, in words (for the printable "My data" page). */
export function describeExported(row: Record<string, unknown>, t: T, lang: Lang): { name: string; when: string } {
  const kind = isKind(row.kind) ? row.kind : null;
  const time = typeof row.time === "string" ? row.time : "";
  const days = typeof row.daysMask === "number" ? row.daysMask : ALL_DAYS;
  if (!kind) return { name: String(row.kind ?? ""), when: time };
  const label = typeof row.label === "string" ? row.label : row.label ? "unreadable" : null;
  const r: Reminder = { id: "", kind, label, days, time };
  return { name: nameOf(r, t), when: whenText(r, t, lang) };
}

// ---- data ----

async function load(c: Context<AppEnv>, account: Account, row: Row): Promise<Reminder | null> {
  if (!isKind(row.kind)) return null; // 'programme' arrives with C9
  const label = row.kind === "custom" && row.label ? await openBody<string>(c, account, "reminder", row.label) : null;
  return { id: row.id, kind: row.kind, label, days: row.days, time: row.time_local };
}

async function list(c: Context<AppEnv>, account: Account): Promise<Reminder[]> {
  const rows = (
    await c.env.DB.prepare("SELECT id, kind, label, days, every_months, time_local FROM reminders WHERE account_id = ? ORDER BY rowid LIMIT ?")
      .bind(account.account_id, MAX_REMINDERS + 5)
      .all<Row>()
  ).results;
  return (await Promise.all(rows.map((r) => load(c, account, r)))).filter((r): r is Reminder => r !== null);
}

async function one(c: Context<AppEnv>, account: Account, id: string): Promise<Reminder | null> {
  if (!ID.test(id)) return null;
  const row = await c.env.DB.prepare("SELECT id, kind, label, days, every_months, time_local FROM reminders WHERE id = ? AND account_id = ?")
    .bind(id, account.account_id)
    .first<Row>();
  return row ? load(c, account, row) : null;
}

// ---- list ----

type ListNotice = "added" | "deleted" | "full" | "interrupted";

reminders.get("/", async (c) => {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const items = await list(c, account);
  const q = c.req.query();
  const notice: ListNotice | null = q.added === "1" ? "added" : q.deleted === "1" ? "deleted" : q.full === "1" ? "full" : q.interrupted === "1" ? "interrupted" : null;
  const messages: Record<ListNotice, { cls: "ok" | "error"; text: string }> = {
    added: { cls: "ok", text: t("reminders.added") },
    deleted: { cls: "ok", text: t("reminders.deleted") },
    full: { cls: "error", text: fill(t("reminders.full"), { n: String(MAX_REMINDERS) }) },
    interrupted: { cls: "error", text: t("reminders.interrupted") },
  };
  const n = notice ? messages[notice] : null;
  return c.html(
    <Layout lang={lang} t={t} title={t("nav.reminders")} path="/reminders" account={account} csrf={csrf}>
      <h1>{t("nav.reminders")}</h1>
      <p class="lead">{t("reminders.intro")}</p>
      {n ? (
        <p class={n.cls} role={n.cls === "ok" ? "status" : "alert"}>
          {n.text}
        </p>
      ) : null}
      {items.length === 0 ? (
        <p class="note">{t("reminders.none")}</p>
      ) : (
        <>
          <ul class="entries">
            {items.map((r) => (
              <li>
                <strong>{nameOf(r, t)}</strong>
                <br />
                <span class="note">{whenText(r, t, lang)}</span>
                <br />
                <a href={`/reminders/${r.id}`}>
                  {t("reminders.edit")}
                  <span class="sr-only"> ({nameOf(r, t)})</span>
                </a>
                {" · "}
                <a href={`/reminders/${r.id}/calendar.ics`}>
                  {t("reminders.addOne")}
                  <span class="sr-only"> ({nameOf(r, t)})</span>
                </a>
              </li>
            ))}
          </ul>
          <p>
            <a class="button" href="/reminders/calendar.ics">
              {t("reminders.addAll")}
            </a>
          </p>
        </>
      )}
      <h2>{t("reminders.addTitle")}</h2>
      {items.length >= MAX_REMINDERS ? (
        <p class="note">{fill(t("reminders.full"), { n: String(MAX_REMINDERS) })}</p>
      ) : (
        <p class="buttons">
          {KINDS.map((k) => (
            <a class="button secondary" href={`/reminders/new?kind=${k}`}>
              {t(META[k].name)}
            </a>
          ))}
        </p>
      )}
      <h2>{t("reminders.howTitle")}</h2>
      <p>{fill(t("reminders.how"), { tz: account.time_zone })}</p>
      <p class="note">{t("reminders.privacy")}</p>
      <p class="note">{t("reminders.emailLater")}</p>
    </Layout>,
  );
});

// ---- calendar files (before /:id) ----

async function events(c: Context<AppEnv>, account: Account, items: Reminder[]): Promise<CalendarEvent[]> {
  const t = translator(c.get("lang"));
  const tz = account.time_zone;
  const today = todayIn(tz);
  const origin = new URL(c.req.url).origin;
  const host = new URL(c.req.url).hostname;
  let lastTest: string | null | undefined;
  const out: CalendarEvent[] = [];
  for (const r of items) {
    if (r.kind === "custom" && r.label === "unreadable") continue;
    let date: string;
    let rrule: string;
    if (r.kind === "big5_retake") {
      if (lastTest === undefined) {
        const row = await c.env.DB.prepare("SELECT MAX(taken_at) AS at FROM big5_results WHERE account_id = ?")
          .bind(account.account_id)
          .first<{ at: number | null }>();
        lastTest = row?.at ? todayIn(tz, row.at) : null;
      }
      date = retakeDate(lastTest, today);
      rrule = `FREQ=MONTHLY;INTERVAL=${RETAKE_MONTHS}`;
    } else {
      date = firstDate(r.days, today);
      rrule = weeklyRule(r.days);
    }
    const url = origin + META[r.kind].path;
    out.push({
      uid: `${r.id}@${host}`,
      date,
      time: r.time,
      rrule,
      summary: `Coach: ${nameOf(r, t)}`,
      description: `${t(META[r.kind].what)}\n${url}`,
      url,
    });
  }
  return out;
}

function sendCalendar(c: Context<AppEnv>, body: string, name: string) {
  c.header("Content-Type", "text/calendar; charset=utf-8");
  c.header("Content-Disposition", `attachment; filename="${name}.ics"`);
  return c.body(body);
}

reminders.get("/calendar.ics", async (c) => {
  const account = c.get("account") as Account;
  const items = await list(c, account);
  return sendCalendar(c, calendar(account.time_zone, await events(c, account, items)), "coach-reminders");
});

reminders.get("/:id/calendar.ics", async (c) => {
  const account = c.get("account") as Account;
  const r = await one(c, account, c.req.param("id"));
  if (!r) return c.notFound();
  return sendCalendar(c, calendar(account.time_zone, await events(c, account, [r])), `coach-${r.kind.replace("_", "-")}`);
});

// ---- form ----

type Draft = { kind: Kind; label: string; days: number; time: string };
type FormNotice = "saved" | "stale" | "gone" | "days" | "label" | "time" | "full";

function times(): string[] {
  const out: string[] = [];
  for (let h = 0; h < 24; h++) for (const m of ["00", "15", "30", "45"]) out.push(`${String(h).padStart(2, "0")}:${m}`);
  return out;
}

async function formPage(c: Context<AppEnv>, id: string | null, d: Draft, notice: FormNotice | null, rid?: string, unreadable = false) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const messages: Record<FormNotice, { cls: "ok" | "error"; text: string }> = {
    saved: { cls: "ok", text: t("reminders.saved") },
    stale: { cls: "error", text: fill(t("reminders.stale"), { name: account.name }) },
    gone: { cls: "error", text: t("reminders.gone") },
    days: { cls: "error", text: t("reminders.problem.days") },
    label: { cls: "error", text: fill(t("reminders.problem.label"), { n: String(MAX_LABEL) }) },
    time: { cls: "error", text: t("reminders.problem.time") },
    full: { cls: "error", text: fill(t("reminders.full"), { n: String(MAX_REMINDERS) }) },
  };
  const n = notice ? messages[notice] : null;
  const days = weekdays(lang, "long");
  const isError = n?.cls === "error";
  return c.html(
    <Layout lang={lang} t={t} title={t("nav.reminders")} path={id ? `/reminders/${id}` : `/reminders/new?kind=${d.kind}`} account={account} csrf={csrf}>
      <h1>{id ? t("reminders.editTitle") : t("reminders.newTitle")}</h1>
      <p class="lead">
        <strong>{t(META[d.kind].name)}</strong>: {t(META[d.kind].what)}
      </p>
      {n ? (
        <p class={n.cls} role={n.cls === "ok" ? "status" : "alert"}>
          {n.text}
        </p>
      ) : null}
      {unreadable ? (
        <p class="notice" role="alert">
          {t("reminders.unreadableLong")}
        </p>
      ) : null}
      <form method="post" action={id ? `/reminders/${id}` : "/reminders"} class="stack">
        <input type="hidden" name="_csrf" value={csrf} />
        <input type="hidden" name="kind" value={d.kind} />
        {id ? null : <input type="hidden" name="rid" value={rid ?? randomToken(16)} />}
        {d.kind === "custom" ? (
          <p>
            <label for="label">{t("reminders.label")}</label>
            <input
              type="text"
              id="label"
              name="label"
              value={d.label}
              maxlength={MAX_LABEL}
              required
              autocomplete="off"
              aria-invalid={notice === "label" ? "true" : undefined}
            />
          </p>
        ) : null}
        {d.kind === "big5_retake" ? (
          <p>{fill(t("reminders.retakeHow"), { n: String(RETAKE_MONTHS) })}</p>
        ) : (
          <fieldset class="column" aria-invalid={notice === "days" ? "true" : undefined}>
            <legend>{t("reminders.days")}</legend>
            <div class="days-choice">
              {days.map((name, i) => (
                <label>
                  <input type="checkbox" name="day" value={String(i)} checked={((d.days >> i) & 1) === 1} /> {name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <p>
          <label for="time">{t("reminders.time")}</label>
          <select id="time" name="time">
            {times().map((x) => (
              <option value={x} selected={x === d.time}>
                {x}
              </option>
            ))}
          </select>
        </p>
        <p class="buttons">
          <button class="button" type="submit">
            {t("reminders.save")}
          </button>
          <a class="button secondary" href="/reminders">
            {t("reminders.back")}
          </a>
        </p>
      </form>
      {id ? (
        <form method="post" action={`/reminders/${id}/delete`}>
          <input type="hidden" name="_csrf" value={csrf} />
          <button class="link" type="submit">
            {t("reminders.delete")}
          </button>
        </form>
      ) : null}
    </Layout>,
    isError ? 400 : 200,
  );
}

const defaults = (kind: Kind): Draft => ({ kind, label: "", days: META[kind].days, time: META[kind].time });

reminders.get("/new", async (c) => {
  const kind = c.req.query("kind");
  if (!isKind(kind)) return c.redirect("/reminders", 303);
  return formPage(c, null, defaults(kind), null);
});

reminders.get("/:id", async (c) => {
  const account = c.get("account") as Account;
  const r = await one(c, account, c.req.param("id"));
  if (!r) return c.notFound();
  const unreadable = r.label === "unreadable";
  const draft: Draft = { kind: r.kind, label: unreadable ? "" : (r.label ?? ""), days: r.days, time: r.time };
  return formPage(c, r.id, draft, c.req.query("saved") === "1" ? "saved" : null, undefined, unreadable);
});

function readForm(form: FormData, kind: Kind): { draft: Draft; problem: FormNotice | null } {
  let days = 0;
  for (const v of form.getAll("day")) if (typeof v === "string" && /^[0-6]$/.test(v)) days |= 1 << Number(v);
  const label = field(form, "label");
  const time = field(form, "time");
  const draft: Draft = { kind, label: label.slice(0, MAX_LABEL), days: kind === "big5_retake" ? ALL_DAYS : days, time: TIME.test(time) ? time : META[kind].time };
  let problem: FormNotice | null = null;
  if (kind === "custom" && (!label || label.length > MAX_LABEL)) problem = "label";
  else if (kind !== "big5_retake" && days === 0) problem = "days";
  else if (!TIME.test(time)) problem = "time";
  return { draft, problem };
}

/** A new reminder's row id: from the form's random rid and the account, so the same form saved twice is one reminder. */
async function newRowId(c: Context<AppEnv>, account: Account, rid: string): Promise<string> {
  return (await hmac(cookieKey(c), "reminder", `${account.account_id}|${rid}`)).slice(0, 22);
}

async function save(c: Context<AppEnv>, id: string | null) {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const account = c.get("account") as Account;
  let existing: Reminder | null = null;
  if (id) {
    existing = await one(c, account, id);
    if (!existing) {
      const k = form.get("kind");
      return formPage(c, null, readForm(form, isKind(k) ? k : "custom").draft, "gone", randomToken(16));
    }
  }
  const kindRaw = form.get("kind");
  const kind: Kind | null = existing ? existing.kind : isKind(kindRaw) ? kindRaw : null;
  if (!kind) return c.redirect("/reminders", 303);
  const ridRaw = form.get("rid");
  const rid = typeof ridRaw === "string" && ID.test(ridRaw) ? ridRaw : randomToken(16);
  const { draft, problem } = readForm(form, kind);
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return formPage(c, id, draft, "stale", rid);
  if (problem) return formPage(c, id, draft, problem, rid);
  const label = kind === "custom" ? await encryptJson(c.env.COACH_DATA_KEY, account.account_id, "reminder", draft.label) : null;
  const months = kind === "big5_retake" ? RETAKE_MONTHS : null;
  if (existing) {
    const res = await c.env.DB.prepare("UPDATE reminders SET label = ?, days = ?, every_months = ?, time_local = ? WHERE id = ? AND account_id = ?")
      .bind(label, draft.days, months, draft.time, existing.id, account.account_id)
      .run();
    // Deleted in another tab between reading and saving: offered as a new reminder, as above.
    if (res.meta.changes === 0) return formPage(c, null, draft, "gone", randomToken(16));
    return c.redirect(`/reminders/${existing.id}?saved=1`, 303);
  }
  const newId = await newRowId(c, account, rid);
  // The same form sent again (double click, Back and Save, a lost response) is the same reminder: its latest days,
  // time and text win, so what the user last saved is what the calendar file has. A new reminder needs room under
  // MAX_REMINDERS, checked in the same statement as the insert.
  const update = c.env.DB.prepare(
    "UPDATE reminders SET label = ?, days = ?, every_months = ?, time_local = ? WHERE id = ? AND account_id = ? AND kind = ?",
  ).bind(label, draft.days, months, draft.time, newId, account.account_id, kind);
  const insert = c.env.DB.prepare(
    `INSERT INTO reminders (id, account_id, kind, label, days, every_months, time_local, email, enabled)
     SELECT ?, ?, ?, ?, ?, ?, ?, 0, 1
     WHERE (SELECT COUNT(*) FROM reminders WHERE account_id = ?) < ?
     ON CONFLICT (id) DO NOTHING`,
  ).bind(newId, account.account_id, kind, label, draft.days, months, draft.time, account.account_id, MAX_REMINDERS);
  const [updated, inserted] = await c.env.DB.batch([update, insert]);
  if (updated!.meta.changes === 0 && inserted!.meta.changes === 0) {
    // Not there before and not inserted: full, unless a parallel send of this same form inserted it meanwhile.
    const exists = await c.env.DB.prepare("SELECT 1 AS x FROM reminders WHERE id = ? AND account_id = ?").bind(newId, account.account_id).first();
    if (!exists) return formPage(c, null, draft, "full", rid);
    await update.run();
  }
  return c.redirect("/reminders?added=1", 303);
}

reminders.post("/", (c) => save(c, null));
reminders.post("/:id", (c) => save(c, c.req.param("id")));

reminders.post("/:id/delete", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return c.text("Forbidden", 403);
  const account = c.get("account") as Account;
  const id = c.req.param("id");
  if (!ID.test(id)) return c.notFound();
  await c.env.DB.prepare("DELETE FROM reminders WHERE id = ? AND account_id = ?").bind(id, account.account_id).run();
  return c.redirect("/reminders?deleted=1", 303);
});
