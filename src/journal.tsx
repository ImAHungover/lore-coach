// Gratitude journal (plan §1, slice C5): one entry per day (today or an earlier day): up to three good things and an
// optional note. The text is encrypted (src/crypt.ts) before it reaches D1 and decrypted only to show it to its owner.
// One entry that can't be decrypted never takes the rest down: it shows as "can't be opened" and can be deleted.
// Journal addresses carry the date (/journal/2026-12-03), never any text (plan §2 note).
import { Hono, type Context } from "hono";
import { randomToken } from "./crypto";
import { encryptJson } from "./crypt";
import { field, openBody, requireAccountForWriting } from "./forms";
import type { AppEnv } from "./http";
import { fill, translator, type Lang } from "./i18n";
import { Layout } from "./layout";
import { dayShort } from "./activity";
import { Crumbs, PrevNext, Purpose } from "./ui";
import { checkFormToken, formToken, sameOrigin, type Account } from "./session";

export const journal = new Hono<AppEnv>();

// A save sent after the session ended goes to sign-in; afterwards the page says the text was not saved (as for the
// Big Five test in C3). Only a save loses typed text; an interrupted delete just comes back to the page.
journal.use(
  "*",
  requireAccountForWriting((path) => {
    const save = /^\/journal\/(\d{4}-\d{2}-\d{2})$/.exec(path)?.[1];
    const del = /^\/journal\/(\d{4}-\d{2}-\d{2})\/delete$/.exec(path)?.[1];
    return save ? `/journal/${save}?interrupted=1` : del ? `/journal/${del}` : "/journal";
  }),
);

export const MAX_ITEM = 300;
export const MAX_NOTE = 2000;
export const LIST_LIMIT = 60;

export type GratitudeBody = { items: string[]; note: string };
type Stored = GratitudeBody | "unreadable" | null;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Today in the account's time zone, as YYYY-MM-DD (from formatToParts, so no locale's date format matters). */
export function todayIn(tz: string, now = Date.now()): string {
  try {
    const parts = new Intl.DateTimeFormat("en", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const d = `${get("year")}-${get("month")}-${get("day")}`;
    if (DATE.test(d)) return d;
  } catch {
    // an unknown time zone: fall back to UTC below
  }
  return new Date(now).toISOString().slice(0, 10);
}

/** A real calendar date from 2000-01-01 up to today (no future entries). */
export function validDate(d: string, today: string): boolean {
  if (!DATE.test(d) || d < "2000-01-01" || d > today) return false;
  const t = new Date(`${d}T12:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}

export function shiftDay(d: string, days: number): string {
  return new Date(Date.parse(`${d}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function dateLabel(d: string, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { dateStyle: "full", timeZone: "UTC" }).format(
    new Date(`${d}T12:00:00Z`),
  );
}

async function load(c: Context<AppEnv>, account: Account, date: string): Promise<Stored> {
  const row = await c.env.DB.prepare("SELECT body_enc FROM gratitude_entries WHERE account_id = ? AND entry_date = ?")
    .bind(account.account_id, date)
    .first<{ body_enc: string }>();
  return row ? openBody<GratitudeBody>(c, account, "gratitude", row.body_enc) : null;
}

type Notice = "saved" | "deleted" | "invalid" | "interrupted" | "stale";

async function page(c: Context<AppEnv>, date: string, form: GratitudeBody | null, notice: Notice | null) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const today = todayIn(account.time_zone);
  const stored = await load(c, account, date);
  const unreadable = stored === "unreadable";
  const body = form ?? (stored && stored !== "unreadable" ? stored : { items: [], note: "" });

  // Earlier entries, newest first, LIST_LIMIT at a time ("older entries" pages back with ?before=).
  const beforeRaw = c.req.query("before");
  const before = beforeRaw && DATE.test(beforeRaw) ? beforeRaw : "9999-12-31";
  const rows = (
    await c.env.DB.prepare(
      "SELECT entry_date, body_enc FROM gratitude_entries WHERE account_id = ? AND entry_date < ? ORDER BY entry_date DESC LIMIT ?",
    )
      .bind(account.account_id, before, LIST_LIMIT + 1)
      .all<{ entry_date: string; body_enc: string }>()
  ).results;
  const more = rows.length > LIST_LIMIT;
  const earlier = await Promise.all(
    rows.slice(0, LIST_LIMIT).map(async (r) => {
      const b = await openBody<GratitudeBody>(c, account, "gratitude", r.body_enc);
      return { date: r.entry_date, first: b === "unreadable" ? null : (b.items[0] ?? b.note) };
    }),
  );
  const last = earlier.at(-1)?.date;
  // The nearest entries before and after this day (C10a: entry navigation), whatever the paging above shows.
  const [olderEntry, newerEntry] = await Promise.all([
    c.env.DB.prepare("SELECT entry_date FROM gratitude_entries WHERE account_id = ? AND entry_date < ? ORDER BY entry_date DESC LIMIT 1")
      .bind(account.account_id, date)
      .first<{ entry_date: string }>(),
    c.env.DB.prepare("SELECT entry_date FROM gratitude_entries WHERE account_id = ? AND entry_date > ? ORDER BY entry_date ASC LIMIT 1")
      .bind(account.account_id, date)
      .first<{ entry_date: string }>(),
  ]);
  const entryRef = (r: { entry_date: string } | null) => (r ? { href: `/journal/${r.entry_date}`, label: dayShort(r.entry_date, lang) } : null);

  const messages: Record<Notice, { cls: "ok" | "error"; text: string }> = {
    saved: { cls: "ok", text: t("journal.saved") },
    deleted: { cls: "ok", text: t("journal.deleted") },
    invalid: { cls: "error", text: fill(t("journal.toolong"), { item: String(MAX_ITEM), note: String(MAX_NOTE) }) },
    interrupted: { cls: "error", text: t("journal.interrupted") },
    stale: { cls: "error", text: fill(t("journal.stale"), { name: account.name }) },
  };
  const n = notice ? messages[notice] : null;
  return c.html(
    <Layout lang={lang} t={t} title={t("journal.title")} path={`/journal/${date}`} account={account} csrf={csrf} crisis>
      <div class="entry-nav">
        <Crumbs t={t} kind="journal" typeKey="journal" label={dayShort(date, lang)} />
        <PrevNext t={t} older={entryRef(olderEntry)} newer={entryRef(newerEntry)} />
      </div>
      <h1>{t("journal.title")}</h1>
      <Purpose t={t} hint="journal" />
      <p class="lead">{t("journal.intro")}</p>
      {n ? (
        <p class={n.cls} role={n.cls === "ok" ? "status" : "alert"}>
          {n.text}
        </p>
      ) : null}
      <h2>{date === today ? `${t("journal.today")}: ${dateLabel(date, lang)}` : dateLabel(date, lang)}</h2>
      <nav class="days" aria-label={t("journal.days")}>
        {date > "2000-01-01" ? <a href={`/journal/${shiftDay(date, -1)}`}>← {t("journal.prev")}</a> : null}
        {date < today ? <a href={`/journal/${shiftDay(date, 1)}`}>{t("journal.next")} →</a> : null}
        <form method="get" action="/journal/go" class="inline">
          <label for="go-date" class="sr-only">
            {t("journal.pick")}
          </label>
          <input type="date" id="go-date" name="date" value={date} min="2000-01-01" max={today} required />{" "}
          <button type="submit" class="button secondary small">
            {t("journal.open")}
          </button>
        </form>
      </nav>
      {unreadable ? (
        <p class="notice" role="alert">
          {t("journal.unreadable")}
        </p>
      ) : null}
      <form method="post" action={`/journal/${date}`} class="stack journal">
        <input type="hidden" name="_csrf" value={csrf} />
        {[0, 1, 2].map((i) => (
          <p>
            <label for={`item${i + 1}`}>{fill(t("journal.item"), { n: String(i + 1) })}</label>
            <br />
            <input
              type="text"
              id={`item${i + 1}`}
              name={`item${i + 1}`}
              value={body.items[i] ?? ""}
              maxlength={MAX_ITEM}
              autocomplete="off"
            />
          </p>
        ))}
        <p>
          <label for="note">{t("journal.note")}</label>
          <br />
          <textarea id="note" name="note" rows={4} maxlength={MAX_NOTE}>
            {body.note}
          </textarea>
        </p>
        <p class="buttons">
          <button class="button" type="submit">
            {t("journal.save")}
          </button>
        </p>
      </form>
      {stored ? (
        <form method="post" action={`/journal/${date}/delete`}>
          <input type="hidden" name="_csrf" value={csrf} />
          <button class="link" type="submit">
            {t("journal.delete")}
          </button>
        </form>
      ) : null}
      {date !== today ? (
        <p>
          <a href="/journal">{t("journal.backToday")}</a>
        </p>
      ) : null}
      <h2>{t("journal.earlier")}</h2>
      {earlier.length === 0 ? (
        <p class="note">{t("journal.none")}</p>
      ) : (
        <ul class="entries">
          {earlier.map((e) => (
            <li>
              <a href={`/journal/${e.date}`}>{dateLabel(e.date, lang)}</a>
              {e.first === null ? (
                <span class="note"> · {t("journal.unreadableShort")}</span>
              ) : e.first ? (
                <span class="note"> · {e.first.length > 80 ? `${e.first.slice(0, 80)}…` : e.first}</span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {more && last ? (
        <p>
          <a href={`/journal/${date}?before=${last}`}>{t("journal.older")}</a>
        </p>
      ) : null}
    </Layout>,
    notice === "invalid" || notice === "stale" ? 400 : 200,
  );
}

function noticeFrom(c: Context<AppEnv>): Notice | null {
  if (c.req.query("saved") === "1") return "saved";
  if (c.req.query("deleted") === "1") return "deleted";
  if (c.req.query("interrupted") === "1") return "interrupted";
  return null;
}

journal.get("/", (c) => {
  const account = c.get("account") as Account;
  return page(c, todayIn(account.time_zone), null, noticeFrom(c));
});

// The date picker (a GET form): only a date, so a GET is fine.
journal.get("/go", (c) => {
  const account = c.get("account") as Account;
  const d = c.req.query("date") ?? "";
  return c.redirect(validDate(d, todayIn(account.time_zone)) ? `/journal/${d}` : "/journal", 303);
});

journal.get("/:date", (c) => {
  const account = c.get("account") as Account;
  const date = c.req.param("date");
  if (!validDate(date, todayIn(account.time_zone))) return c.notFound();
  return page(c, date, null, noticeFrom(c));
});

/** The form's fields; null when something is too long (the page shows the limits). */
function readBody(form: FormData): GratitudeBody | null {
  const items: string[] = [];
  for (const k of ["item1", "item2", "item3"]) {
    const s = field(form, k);
    if (s.length > MAX_ITEM) return null;
    if (s) items.push(s);
  }
  const note = field(form, "note");
  if (note.length > MAX_NOTE) return null;
  return { items, note };
}

/** What the user typed, for showing the form again (never saved from here). */
function typed(form: FormData): GratitudeBody {
  return {
    items: ["item1", "item2", "item3"].map((k) => field(form, k).slice(0, MAX_ITEM)),
    note: field(form, "note").slice(0, MAX_NOTE),
  };
}

journal.post("/:date", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const account = c.get("account") as Account;
  const date = c.req.param("date");
  if (!validDate(date, todayIn(account.time_zone))) return c.notFound();
  // Same origin but a form token of an earlier session (signed in again in another tab): nothing is saved, the text
  // comes back so the user can check it and save again with the new token.
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return page(c, date, typed(form), "stale");
  const body = readBody(form);
  if (!body) return page(c, date, typed(form), "invalid");
  const db = c.env.DB;
  if (body.items.length === 0 && !body.note) {
    // Nothing written: an empty entry is no entry.
    await db.prepare("DELETE FROM gratitude_entries WHERE account_id = ? AND entry_date = ?").bind(account.account_id, date).run();
    return c.redirect(`/journal/${date}`, 303);
  }
  const now = Date.now();
  const bodyEnc = await encryptJson(c.env.COACH_DATA_KEY, account.account_id, "gratitude", body);
  await db
    .prepare(
      `INSERT INTO gratitude_entries (id, account_id, entry_date, body_enc, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (account_id, entry_date) DO UPDATE SET body_enc = excluded.body_enc, updated_at = excluded.updated_at`,
    )
    .bind(randomToken(16), account.account_id, date, bodyEnc, now, now)
    .run();
  return c.redirect(`/journal/${date}?saved=1`, 303);
});

journal.post("/:date/delete", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return c.text("Forbidden", 403);
  const account = c.get("account") as Account;
  const date = c.req.param("date");
  if (!DATE.test(date)) return c.notFound();
  await c.env.DB.prepare("DELETE FROM gratitude_entries WHERE account_id = ? AND entry_date = ?").bind(account.account_id, date).run();
  return c.redirect("/journal?deleted=1", 303);
});
