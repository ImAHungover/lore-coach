// Reminders (plan §1, slices C8 and C9): what and when (daily gratitude, weekly check-in, Big Five again every 3
// months, programme days, the quarter review (C13), own reminders on chosen days), kept as local rules in the
// account's time zone. Each can go into the user's calendar app as a calendar file (.ics), and by email to a confirmed
// address (src/reminder-email.tsx, sent by src/mail-cron.ts). next_at is set only for reminders that go by email
// (src/schedule.ts). A custom reminder's label is the user's own text, so it is encrypted (purpose "reminder").
import { Hono, type Context } from "hono";
import { hmac, randomToken } from "./crypto";
import { encryptJson } from "./crypt";
import { field, openBody, requireAccountForWriting } from "./forms";
import type { AppEnv } from "./http";
import { calendar, type CalendarEvent } from "./ics";
import { fill, translator, type Lang, type T } from "./i18n";
import { todayIn } from "./journal";
import { Layout } from "./layout";
import { Purpose } from "./ui";
import { dayOf } from "./programme";
import { programmeById, programmeBySlug, PROGRAMMES, START } from "./programme-data";
import { REVIEW_REMINDER_DAYS, reviewDatesFrom } from "./goals-data";
import { emailState, MAX_EMAIL, type EmailState } from "./reminder-email";
import { FIXED_DAYS, isKind, KINDS, REMINDER_META as META, type Kind } from "./reminder-kinds";
import { ALL_DAYS, firstDate, recomputeAccount, retakeDate, RETAKE_MONTHS, weeklyRule } from "./schedule";
import { checkFormToken, cookieKey, formToken, sameOrigin, type Account } from "./session";

export { addMonths, firstDate, retakeDate, weeklyRule, RETAKE_MONTHS } from "./schedule";
export { KINDS, type Kind } from "./reminder-kinds";

export const reminders = new Hono<AppEnv>();

reminders.use(
  "*",
  requireAccountForWriting(() => "/reminders?interrupted=1"),
);

export const MAX_REMINDERS = 20;
export const MAX_LABEL = 60;

const ID = /^[A-Za-z0-9_-]{22}$/;
const TIME = /^([01]\d|2[0-3]):(00|15|30|45)$/;

type Row = { id: string; kind: string; label: string | null; days: number; every_months: number | null; time_local: string; email: number; programme: string | null };
// A programme reminder names its programme (R2a); rows from before R2a were given the start programme by the migration.
type Reminder = { id: string; kind: Kind; label: string | "unreadable" | null; days: number; time: string; email: boolean; programme: string | null };

// ---- texts ----

const LOCALE = (lang: Lang) => (lang === "en" ? "en-GB" : lang);

/** Weekday names Monday…Sunday in the user's language. */
function weekdays(lang: Lang, width: "long" | "short"): string[] {
  const f = new Intl.DateTimeFormat(LOCALE(lang), { weekday: width, timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2024, 0, 1 + i, 12)))); // 2024-01-01 is a Monday
}

function nameOf(r: Reminder, t: T): string {
  if (r.kind === "custom") return r.label === "unreadable" ? t("reminders.unreadable") : r.label || t(META.custom.name);
  if (r.kind === "programme") return t((programmeById(r.programme ?? START.id) ?? START).name);
  return t(META[r.kind].name);
}

function whenText(r: Reminder, t: T, lang: Lang): string {
  if (r.kind === "programme") return fill(t("reminders.when.programme"), { time: r.time });
  if (r.kind === "big5_retake") return fill(t("reminders.when.months"), { n: String(RETAKE_MONTHS), time: r.time });
  if (r.kind === "quarter_review") return fill(t("reminders.when.quarter"), { n: String(REVIEW_REMINDER_DAYS), time: r.time });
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
  const programme = typeof row.programme === "string" ? row.programme : null;
  const r: Reminder = { id: "", kind, label, days, time, email: row.byEmail === true, programme };
  return { name: nameOf(r, t), when: whenText(r, t, lang) + (r.email ? ` · ${t("reminders.byEmail")}` : "") };
}

// ---- data ----

async function load(c: Context<AppEnv>, account: Account, row: Row): Promise<Reminder | null> {
  if (!isKind(row.kind)) return null;
  const label = row.kind === "custom" && row.label ? await openBody<string>(c, account, "reminder", row.label) : null;
  return { id: row.id, kind: row.kind, label, days: row.days, time: row.time_local, email: row.email === 1, programme: row.programme };
}

async function list(c: Context<AppEnv>, account: Account): Promise<Reminder[]> {
  const rows = (
    await c.env.DB.prepare("SELECT id, kind, label, days, every_months, time_local, email, programme FROM reminders WHERE account_id = ? ORDER BY rowid LIMIT ?")
      .bind(account.account_id, MAX_REMINDERS + 5)
      .all<Row>()
  ).results;
  return (await Promise.all(rows.map((r) => load(c, account, r)))).filter((r): r is Reminder => r !== null);
}

async function one(c: Context<AppEnv>, account: Account, id: string): Promise<Reminder | null> {
  if (!ID.test(id)) return null;
  const row = await c.env.DB.prepare("SELECT id, kind, label, days, every_months, time_local, email, programme FROM reminders WHERE id = ? AND account_id = ?")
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
  const [items, mail] = await Promise.all([list(c, account), emailState(c, account)]);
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
      <Purpose t={t} hint="reminders" />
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
                <span class="note">
                  {whenText(r, t, lang)}
                  {r.email ? ` · ${t("reminders.byEmail")}` : ""}
                </span>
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
      <EmailSection mail={mail} notice={q.email} csrf={csrf} t={t} />
      <h2>{t("reminders.howTitle")}</h2>
      <p>{fill(t("reminders.how"), { tz: account.time_zone })}</p>
      <p class="note">{t("reminders.privacy")}</p>
    </Layout>,
  );
});

const EMAIL_NOTICES: Record<string, { cls: "ok" | "error"; key: Parameters<T>[0] }> = {
  sent: { cls: "ok", key: "email.notice.sent" },
  same: { cls: "ok", key: "email.notice.same" },
  removed: { cls: "ok", key: "email.notice.removed" },
  invalid: { cls: "error", key: "email.notice.invalid" },
  wait: { cls: "error", key: "email.notice.wait" },
  failed: { cls: "error", key: "email.notice.failed" },
  stale: { cls: "error", key: "email.notice.stale" },
};

/** The address for reminder emails: add one, see whether it is confirmed, send the link again, change or remove it. */
function EmailSection({ mail, notice, csrf, t }: { mail: EmailState; notice: string | undefined; csrf: string; t: T }) {
  const n = notice && Object.hasOwn(EMAIL_NOTICES, notice) ? EMAIL_NOTICES[notice]! : null;
  return (
    <section aria-labelledby="email">
      <h2 id="email">{t("email.title")}</h2>
      {n ? (
        <p class={n.cls} role={n.cls === "ok" ? "status" : "alert"}>
          {t(n.key)}
        </p>
      ) : null}
      {mail.state === "verified" ? <p>{fill(t("email.verified"), { email: mail.email })}</p> : null}
      {mail.state === "pending" ? <p>{fill(t("email.pending"), { email: mail.email })}</p> : null}
      {mail.state === "expired" ? <p class="notice">{fill(t("email.expired"), { email: mail.email })}</p> : null}
      {mail.state === "unreadable" ? <p class="notice">{t("email.unreadable")}</p> : null}
      {mail.state === "none" ? <p>{t("email.intro")}</p> : null}
      <form method="post" action="/reminders/email" class="stack">
        <input type="hidden" name="_csrf" value={csrf} />
        <p>
          <label for="email-address">{mail.state === "none" ? t("email.address") : t("email.newAddress")}</label>
          <input
            type="email"
            id="email-address"
            name="email"
            value={mail.state === "pending" || mail.state === "expired" ? mail.email : ""}
            maxlength={MAX_EMAIL}
            autocomplete="email"
            required
            aria-invalid={notice === "invalid" ? "true" : undefined}
          />
        </p>
        <p>
          <button class="button secondary" type="submit">
            {mail.state === "pending" || mail.state === "expired" ? t("email.resend") : t("email.send")}
          </button>
        </p>
      </form>
      {mail.state !== "none" ? (
        <form method="post" action="/reminders/email/delete">
          <input type="hidden" name="_csrf" value={csrf} />
          <button class="link" type="submit">
            {t("email.remove")}
          </button>
        </form>
      ) : null}
      <p class="note">{t("email.privacy")}</p>
    </section>
  );
}

// ---- calendar files (before /:id) ----

async function events(c: Context<AppEnv>, account: Account, items: Reminder[]): Promise<CalendarEvent[]> {
  const t = translator(c.get("lang"));
  const tz = account.time_zone;
  const today = todayIn(tz);
  const origin = new URL(c.req.url).origin;
  const host = new URL(c.req.url).hostname;
  let lastTest: string | null | undefined;
  type Run = { programme: string; started_on: string; stopped_at: number | null; finished_at: number | null };
  let runs: Run[] | undefined;
  const out: CalendarEvent[] = [];
  for (const r of items) {
    if (r.kind === "custom" && r.label === "unreadable") continue;
    let date: string;
    let rrule: string;
    let url = origin + META[r.kind].path;
    if (r.kind === "programme") {
      // Every day from today to its programme's last day; nothing while that programme doesn't run.
      // NULL: a row written by code from before R2a, which had only the start programme.
      const p = programmeById(r.programme ?? START.id);
      runs ??= (
        await c.env.DB.prepare("SELECT programme, started_on, stopped_at, finished_at FROM programmes WHERE account_id = ?")
          .bind(account.account_id)
          .all<Run>()
      ).results;
      const prog = runs.find((x) => x.programme === p?.id);
      if (!p || !prog || prog.stopped_at || prog.finished_at) continue;
      // From today, or the first day when the programme starts later; up to its last day.
      date = prog.started_on > today ? prog.started_on : today;
      const left = p.days - dayOf(prog.started_on, date) + 1;
      if (left < 1) continue;
      rrule = `FREQ=DAILY;COUNT=${left}`;
      url = `${origin}/programme/${p.slug}`;
    } else if (r.kind === "big5_retake") {
      if (lastTest === undefined) {
        const row = await c.env.DB.prepare("SELECT MAX(taken_at) AS at FROM big5_results WHERE account_id = ?")
          .bind(account.account_id)
          .first<{ at: number | null }>();
        lastTest = row?.at ? todayIn(tz, row.at) : null;
      }
      date = retakeDate(lastTest, today);
      rrule = `FREQ=MONTHLY;INTERVAL=${RETAKE_MONTHS}`;
    } else if (r.kind === "quarter_review") {
      // 7 days before the last day of March, June, September and December (BYMONTHDAY=-8: the 8th day from the end).
      date = reviewDatesFrom(today, 1)[0]!;
      rrule = `FREQ=YEARLY;BYMONTH=3,6,9,12;BYMONTHDAY=-${REVIEW_REMINDER_DAYS + 1}`;
    } else {
      date = firstDate(r.days, today);
      rrule = weeklyRule(r.days);
    }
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

type Draft = { kind: Kind; label: string; days: number; time: string; email: boolean; programme: string };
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
  const mail = await emailState(c, account);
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
        ) : d.kind === "programme" ? (
          <>
            <p>
              <label for="programme">{t("reminders.programme")}</label>
              <select id="programme" name="programme">
                {PROGRAMMES.map((p) => (
                  <option value={p.id} selected={p.id === d.programme}>
                    {t(p.name)}
                  </option>
                ))}
              </select>
            </p>
            <p>{t("reminders.programmeHow")}</p>
          </>
        ) : d.kind === "quarter_review" ? (
          <p>{fill(t("reminders.quarterHow"), { n: String(REVIEW_REMINDER_DAYS) })}</p>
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
        {mail.state === "verified" ? (
          <>
            <p class="check">
              <input type="checkbox" id="by-email" name="email" value="1" checked={d.email} aria-describedby="by-email-note" />
              <label for="by-email">{t("reminders.alsoEmail")}</label>
            </p>
            <p class="note" id="by-email-note">
              {fill(t("reminders.emailTo"), { email: mail.email })}
            </p>
          </>
        ) : (
          // No confirmed address: an offer instead of a disabled checkbox, which looked like a broken one.
          <div class="today-task">
            <p>
              <strong>{t("reminders.emailOffer")}</strong>
            </p>
            <p>
              {mail.state === "pending"
                ? fill(t("reminders.emailPendingOffer"), { email: mail.email })
                : mail.state === "expired"
                  ? fill(t("reminders.emailExpiredOffer"), { email: mail.email })
                  : t("reminders.emailOfferBody")}
            </p>
            <p>
              <a class="button secondary small" href="/reminders#email">
                {mail.state === "pending" || mail.state === "expired" ? t("email.title") : t("reminders.emailAdd")}
              </a>
            </p>
          </div>
        )}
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

const defaults = (kind: Kind, programme = START.id): Draft => ({ kind, label: "", days: META[kind].days, time: META[kind].time, email: false, programme });

reminders.get("/new", async (c) => {
  const kind = c.req.query("kind");
  if (!isKind(kind)) return c.redirect("/reminders", 303);
  // A programme's page links here with its address, so the form starts on that programme.
  return formPage(c, null, defaults(kind, programmeBySlug(c.req.query("programme") ?? "")?.id), null);
});

reminders.get("/:id", async (c) => {
  const account = c.get("account") as Account;
  const r = await one(c, account, c.req.param("id"));
  if (!r) return c.notFound();
  const unreadable = r.label === "unreadable";
  const draft: Draft = { kind: r.kind, label: unreadable ? "" : (r.label ?? ""), days: r.days, time: r.time, email: r.email, programme: r.programme ?? START.id };
  return formPage(c, r.id, draft, c.req.query("saved") === "1" ? "saved" : null, undefined, unreadable);
});

function readForm(form: FormData, kind: Kind): { draft: Draft; problem: FormNotice | null } {
  let days = 0;
  for (const v of form.getAll("day")) if (typeof v === "string" && /^[0-6]$/.test(v)) days |= 1 << Number(v);
  const label = field(form, "label");
  const time = field(form, "time");
  const fixed = FIXED_DAYS.includes(kind);
  const draft: Draft = {
    kind,
    label: label.slice(0, MAX_LABEL),
    days: fixed ? ALL_DAYS : days,
    time: TIME.test(time) ? time : META[kind].time,
    email: form.get("email") === "1",
    programme: programmeById(field(form, "programme"))?.id ?? START.id,
  };
  let problem: FormNotice | null = null;
  if (kind === "custom" && (!label || label.length > MAX_LABEL)) problem = "label";
  else if (!fixed && days === 0) problem = "days";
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
  const programme = kind === "programme" ? draft.programme : null;
  // The checkbox is not shown (so not sent) while no readable address is confirmed, e.g. a new one waiting for its link:
  // the reminder keeps what it had then, rather than losing "by email".
  // Same test as the form: a confirmed address that can't be opened also shows no checkbox.
  const mail = await emailState(c, account);
  const email = mail.state === "verified" ? (draft.email ? 1 : 0) : existing?.email ? 1 : 0;
  if (existing) {
    const res = await c.env.DB.prepare("UPDATE reminders SET label = ?, days = ?, every_months = ?, time_local = ?, email = ?, programme = ? WHERE id = ? AND account_id = ?")
      .bind(label, draft.days, months, draft.time, email, programme, existing.id, account.account_id)
      .run();
    // Deleted in another tab between reading and saving: offered as a new reminder, as above.
    if (res.meta.changes === 0) return formPage(c, null, draft, "gone", randomToken(16));
    await recomputeAccount(c.env.DB, account.account_id);
    return c.redirect(`/reminders/${existing.id}?saved=1`, 303);
  }
  const newId = await newRowId(c, account, rid);
  // The same form sent again (double click, Back and Save, a lost response) is the same reminder: its latest days,
  // time and text win, so what the user last saved is what the calendar file has. A new reminder needs room under
  // MAX_REMINDERS, checked in the same statement as the insert.
  const update = c.env.DB.prepare(
    "UPDATE reminders SET label = ?, days = ?, every_months = ?, time_local = ?, email = ?, programme = ? WHERE id = ? AND account_id = ? AND kind = ?",
  ).bind(label, draft.days, months, draft.time, email, programme, newId, account.account_id, kind);
  const insert = c.env.DB.prepare(
    `INSERT INTO reminders (id, account_id, kind, label, days, every_months, time_local, email, enabled, programme)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, 1, ?
     WHERE (SELECT COUNT(*) FROM reminders WHERE account_id = ?) < ?
     ON CONFLICT (id) DO NOTHING`,
  ).bind(newId, account.account_id, kind, label, draft.days, months, draft.time, email, programme, account.account_id, MAX_REMINDERS);
  const [updated, inserted] = await c.env.DB.batch([update, insert]);
  if (updated!.meta.changes === 0 && inserted!.meta.changes === 0) {
    // Not there before and not inserted: full, unless a parallel send of this same form inserted it meanwhile.
    const exists = await c.env.DB.prepare("SELECT 1 AS x FROM reminders WHERE id = ? AND account_id = ?").bind(newId, account.account_id).first();
    if (!exists) return formPage(c, null, draft, "full", rid);
    await update.run();
  }
  await recomputeAccount(c.env.DB, account.account_id);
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
