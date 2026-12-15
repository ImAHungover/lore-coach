// Weekly catch-ups in programmes (plan §6.5, slice R2b, choice Q13): three optional short answers per run and week
// ("How did this week's practice go?", "What helped?", "What will you try next week?"), up to 500 characters each,
// encrypted (purpose "catchup"). No score. A run is its start date, so a programme started again keeps old catch-ups.
// Mounted inside src/programme.tsx, which checks the sign-in for every /programme page.
import { Hono, type Context } from "hono";
import { encryptJson } from "./crypt";
import { field, openBody } from "./forms";
import type { AppEnv } from "./http";
import { fill, translator, type MsgKey } from "./i18n";
import { todayIn } from "./journal";
import { Layout } from "./layout";
import { dayOf, DAYS_PER_WEEK, programmeBySlug, type Programme } from "./programme-data";
import { stripControl } from "./shield-data";
import { checkFormToken, formToken, sameOrigin, type Account } from "./session";

export const catchups = new Hono<AppEnv>();

export const MAX_ANSWER = 500;
export const ANSWERS = ["how", "helped", "next"] as const;
export type CatchupBody = Record<(typeof ANSWERS)[number], string>;
const QUESTION: Record<(typeof ANSWERS)[number], MsgKey> = { how: "catchup.q1", helped: "catchup.q2", next: "catchup.q3" };

/** A catch-up's page address. */
export const catchupPath = (p: Programme, run: string, week: number) => `/programme/${p.slug}/catchup/${run}/${week}`;

type Notice = "saved" | "empty" | "tooLong" | "stale" | "interrupted";
type Where = { p: Programme; run: string; week: number };

/** The programme, run and week from the address, or null (bad address). */
function where(c: Context<AppEnv>): Where | null {
  const p = programmeBySlug(c.req.param("slug") ?? "");
  const run = c.req.param("run") ?? "";
  const w = c.req.param("week") ?? "";
  const week = /^\d{1,2}$/.test(w) ? Number(w) : 0;
  if (!p || !p.catchups || !/^\d{4}-\d{2}-\d{2}$/.test(run) || week < 1 || week > p.weeks) return null;
  return { p, run, week };
}

const stored = (c: Context<AppEnv>, a: Account, x: Where) =>
  c.env.DB.prepare("SELECT body_enc FROM programme_catchups WHERE account_id = ? AND programme = ? AND run_started_on = ? AND week = ?")
    .bind(a.account_id, x.p.id, x.run, x.week)
    .first<{ body_enc: string }>();

/**
 * A new catch-up only for the programme's current run, and for weeks it has reached. Stopping and starting again on
 * the same day keeps the same run (its start date), so that run's catch-ups stay with it.
 */
async function mayWrite(c: Context<AppEnv>, a: Account, x: Where): Promise<boolean> {
  const row = await c.env.DB.prepare("SELECT started_on, stopped_at FROM programmes WHERE account_id = ? AND programme = ?")
    .bind(a.account_id, x.p.id)
    .first<{ started_on: string; stopped_at: number | null }>();
  if (!row || row.started_on !== x.run) return false;
  // A stopped run counts weeks up to the day it was stopped.
  const last = todayIn(a.time_zone, row.stopped_at ?? undefined);
  const reached = Math.min(x.p.weeks, Math.ceil(dayOf(row.started_on, last) / DAYS_PER_WEEK));
  return x.week <= reached;
}

async function page(c: Context<AppEnv>, x: Where, draft: CatchupBody | null, notice: Notice | null) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const row = await stored(c, account, x);
  if (!row && !(await mayWrite(c, account, x))) return c.notFound();
  const body = row ? await openBody<CatchupBody>(c, account, "catchup", row.body_enc) : null;
  const unreadable = body === "unreadable";
  const d: CatchupBody = draft ?? (Object.fromEntries(ANSWERS.map((k) => [k, body && body !== "unreadable" && typeof body[k] === "string" ? body[k] : ""])) as CatchupBody);
  const path = catchupPath(x.p, x.run, x.week);
  const messages: Record<Notice, { cls: "ok" | "error"; text: string }> = {
    saved: { cls: "ok", text: t("catchup.saved") },
    empty: { cls: "error", text: t("catchup.empty") },
    tooLong: { cls: "error", text: fill(t("catchup.tooLong"), { n: String(MAX_ANSWER) }) },
    stale: { cls: "error", text: fill(t("journal.stale"), { name: account.name }) },
    interrupted: { cls: "error", text: t("journal.interrupted") },
  };
  const n = notice ? messages[notice] : null;
  const weekTitle = x.p.text(lang).weeks[x.week - 1]?.title ?? "";
  return c.html(
    <Layout lang={lang} t={t} title={t("catchup.title")} path={path} account={account} csrf={csrf} crisis>
      <p class="note">
        <a href={`/programme/${x.p.slug}`}>{t(x.p.name)}</a>
      </p>
      <h1>{fill(t("catchup.heading"), { n: String(x.week) })}</h1>
      <p class="note">{fill(t("programme.week"), { n: String(x.week), title: weekTitle })}</p>
      <p class="lead">{t("catchup.lead")}</p>
      {n ? (
        <p class={n.cls} role={n.cls === "ok" ? "status" : "alert"}>
          {n.text}
        </p>
      ) : null}
      {unreadable && !draft ? (
        <p class="notice" role="alert">
          {t("catchup.unreadable")}
        </p>
      ) : null}
      <form method="post" action={path} class="stack">
        <input type="hidden" name="_csrf" value={csrf} />
        {ANSWERS.map((k) => (
          <p>
            <label for={`c-${k}`}>{t(QUESTION[k])}</label>
            <textarea id={`c-${k}`} name={k} rows={3} maxlength={MAX_ANSWER} aria-invalid={notice === "tooLong" && d[k].length > MAX_ANSWER ? "true" : undefined}>
              {d[k]}
            </textarea>
          </p>
        ))}
        <p class="buttons">
          <button class="button" type="submit">
            {t("catchup.save")}
          </button>
          <a class="button secondary" href={`/programme/${x.p.slug}`}>
            {t("catchup.back")}
          </a>
        </p>
      </form>
      {row ? (
        <form method="post" action={`${path}/delete`}>
          <input type="hidden" name="_csrf" value={csrf} />
          <button class="link" type="submit">
            {t("catchup.delete")}
          </button>
        </form>
      ) : null}
    </Layout>,
    n?.cls === "error" && notice !== "interrupted" ? 400 : 200,
  );
}

catchups.get("/:slug/catchup/:run/:week", (c) => {
  const x = where(c);
  if (!x) return c.notFound();
  const q = c.req.query();
  return page(c, x, null, q.saved === "1" ? "saved" : q.interrupted === "1" ? "interrupted" : null);
});

catchups.post("/:slug/catchup/:run/:week", async (c) => {
  const x = where(c);
  if (!x) return c.notFound();
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const account = c.get("account") as Account;
  const draft = Object.fromEntries(ANSWERS.map((k) => [k, stripControl(field(form, k))])) as CatchupBody;
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return page(c, x, draft, "stale");
  if (ANSWERS.some((k) => draft[k].length > MAX_ANSWER)) return page(c, x, draft, "tooLong");
  if (ANSWERS.every((k) => !draft[k])) return page(c, x, draft, "empty");
  const exists = !!(await stored(c, account, x));
  if (!exists && !(await mayWrite(c, account, x))) return c.notFound();
  const now = Date.now();
  const enc = await encryptJson(c.env.COACH_DATA_KEY, account.account_id, "catchup", draft);
  await c.env.DB.prepare(
    `INSERT INTO programme_catchups (account_id, programme, run_started_on, week, body_enc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (account_id, programme, run_started_on, week) DO UPDATE SET body_enc = excluded.body_enc, updated_at = excluded.updated_at`,
  )
    .bind(account.account_id, x.p.id, x.run, x.week, enc, now, now)
    .run();
  return c.redirect(`${catchupPath(x.p, x.run, x.week)}?saved=1`, 303);
});

catchups.post("/:slug/catchup/:run/:week/delete", async (c) => {
  const x = where(c);
  if (!x) return c.notFound();
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return c.text("Forbidden", 403);
  const account = c.get("account") as Account;
  await c.env.DB.prepare("DELETE FROM programme_catchups WHERE account_id = ? AND programme = ? AND run_started_on = ? AND week = ?")
    .bind(account.account_id, x.p.id, x.run, x.week)
    .run();
  return c.redirect(`/programme/${x.p.slug}?catchup=deleted`, 303);
});
