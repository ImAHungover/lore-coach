// The 4-week start programme (plan §1, slice C7): one theme per week, one small task a day. Only progress is stored
// (programmes: start date, a 28-bit mask of ticked days, finished/stopped times); the texts come from content/.
// Missing days is fine: the programme just goes on. It can be stopped and started again.
import { Hono, type Context } from "hono";
import type { AppEnv } from "./http";
import { fill, translator, type MsgKey } from "./i18n";
import { todayIn } from "./journal";
import { Layout } from "./layout";
import { Purpose } from "./ui";
import { DAYS, DAYS_PER_WEEK, PROGRAMME_ID, programmeText, WEEKS } from "./programme-data";
import { checkFormToken, formToken, requireAccount, sameOrigin, type Account } from "./session";

export const programme = new Hono<AppEnv>();
programme.use("*", requireAccount);

type Row = { programme: string; started_on: string; done_days: number; finished_at: number | null; stopped_at: number | null };

/** Days from a to b (YYYY-MM-DD), both as calendar dates. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/** Today's day number (1 = the start day). A start date in the future (time zone moved west) counts as day 1. */
export function dayOf(startedOn: string, today: string): number {
  return Math.max(1, daysBetween(startedOn, today) + 1);
}

const isDone = (mask: number, day: number) => ((mask >>> (day - 1)) & 1) === 1;
const countDone = (mask: number) => {
  let n = 0;
  for (let d = 1; d <= DAYS; d++) if (isDone(mask, d)) n++;
  return n;
};

/** Each day's Coach tool (days 1–28): where the task is done, so no task is left without a place to do it. */
const T = {
  test: { href: "/test", label: "programme.tool0" },
  results: { href: "/results", label: "programme.tool1" },
  journal: { href: "/journal", label: "programme.tool2" },
  thought: { href: "/thoughts/new", label: "programme.tool3" },
  week: { href: "/week", label: "programme.toolWeek" },
  values: { href: "/values/choose", label: "programme.toolValues" },
  check: { href: "/values", label: "programme.toolCheck" },
  reminder: { href: "/reminders", label: "programme.toolReminder" },
  goal: { href: "/goals/new", label: "programme.toolGoal" },
  shield: { href: "/shield", label: "programme.toolShield" },
} satisfies Record<string, { href: string; label: MsgKey }>;
export const DAY_TOOLS: { href: string; label: MsgKey }[] = [
  ...[T.test, T.results, T.journal, T.results, T.values, T.journal, T.week],
  ...[T.journal, T.journal, T.journal, T.journal, T.journal, T.journal, T.week],
  ...[T.thought, T.thought, T.thought, T.thought, T.thought, T.thought, T.week],
  ...[T.results, T.journal, T.reminder, T.goal, T.check, T.journal, T.shield],
];

async function load(c: Context<AppEnv>, account: Account): Promise<Row | null> {
  return c.env.DB.prepare("SELECT programme, started_on, done_days, finished_at, stopped_at FROM programmes WHERE account_id = ?")
    .bind(account.account_id)
    .first<Row>();
}

programme.get("/", async (c) => {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const text = programmeText(lang);
  const today = todayIn(account.time_zone);
  const row = await load(c, account);
  const active = row && !row.stopped_at && row.programme === PROGRAMME_ID ? row : null;
  const day = active ? dayOf(active.started_on, today) : 0;
  const finished = !!active && day > DAYS;
  if (active && finished && !active.finished_at) {
    // The first visit after the 28 days marks it finished (one write).
    await c.env.DB.prepare("UPDATE programmes SET finished_at = ? WHERE account_id = ? AND finished_at IS NULL")
      .bind(Date.now(), account.account_id)
      .run();
  }
  const notice = c.req.query("stopped") === "1" ? t("programme.stopped") : null;

  const startForm = (label: MsgKey) => (
    <form method="post" action="/programme/start">
      <input type="hidden" name="_csrf" value={csrf} />
      <button class="button" type="submit">
        {t(label)}
      </button>
    </form>
  );

  const tickForm = (d: number, done: boolean) => (
    <form method="post" action="/programme/tick" class="inline">
      <input type="hidden" name="_csrf" value={csrf} />
      <input type="hidden" name="day" value={String(d)} />
      {/* The state wanted, not a toggle: a double click or a second tab can't flip it back. */}
      <input type="hidden" name="done" value={done ? "0" : "1"} />
      <button class={done ? "link" : "button small"} type="submit">
        {done ? t("programme.undo") : t("programme.markDone")}
        <span class="sr-only"> ({fill(t("programme.day"), { n: String(d) })})</span>
      </button>
    </form>
  );

  /** One week's tasks: done ones ticked, today's highlighted, later ones shown without a button. */
  const weekList = (w: number) => (
    <ol class="tasks">
      {text.weeks[w]!.tasks.map((task, i) => {
        const d = w * DAYS_PER_WEEK + i + 1;
        const done = isDone(active!.done_days, d);
        const state = d === day ? "today" : d < day ? "past" : "later";
        return (
          <li class={`task ${state}${done ? " done" : ""}`}>
            <span class="day">{fill(t("programme.day"), { n: String(d) })}</span>{" "}
            {done ? (
              <>
                <span aria-hidden="true">✓ </span>
                <span class="sr-only">{t("programme.doneLabel")}: </span>
              </>
            ) : null}
            <span>{task}</span> {state !== "later" ? tickForm(d, done) : null}
          </li>
        );
      })}
    </ol>
  );

  let main;
  if (!active) {
    main = (
      <>
        <p class="lead">{text.welcome}</p>
        <p class="note">{t("programme.howItWorks")}</p>
        {startForm(row ? "programme.startAgain" : "programme.start")}
      </>
    );
  } else if (finished) {
    main = (
      <>
        <p class="ok">{text.finished}</p>
        <p>{fill(t("programme.summary"), { done: String(countDone(active.done_days)), total: String(DAYS) })}</p>
        {startForm("programme.startAgain")}
      </>
    );
  } else {
    const w = Math.floor((day - 1) / DAYS_PER_WEEK);
    const week = text.weeks[w]!;
    const tool = DAY_TOOLS[day - 1]!;
    const todayTask = week.tasks[(day - 1) % DAYS_PER_WEEK]!;
    const todayDone = isDone(active.done_days, day);
    main = (
      <>
        <p class="note">
          {fill(t("programme.progress"), { day: String(day), total: String(DAYS), done: String(countDone(active.done_days)) })}
        </p>
        <h2>{fill(t("programme.week"), { n: String(w + 1), title: week.title })}</h2>
        <p>{week.intro}</p>
        <div class="today-task">
          <h3>{t("programme.today")}</h3>
          <p>{todayTask}</p>
          <div class="buttons">
            {tickForm(day, todayDone)}
            <a class="button secondary small" href={tool.href}>
              {t(tool.label)}
            </a>
          </div>
        </div>
        <h3>{t("programme.thisWeek")}</h3>
        {weekList(w)}
        {Array.from({ length: w }, (_, i) => w - 1 - i).map((pw) => (
          <details>
            <summary>{fill(t("programme.week"), { n: String(pw + 1), title: text.weeks[pw]!.title })}</summary>
            {weekList(pw)}
          </details>
        ))}
        <p>
          <a href="/week">{t("nav.week")}</a>
        </p>
        <form method="post" action="/programme/stop">
          <input type="hidden" name="_csrf" value={csrf} />
          <button class="link" type="submit">
            {t("programme.stop")}
          </button>
        </form>
      </>
    );
  }

  return c.html(
    <Layout lang={lang} t={t} title={t("programme.title")} path="/programme" account={account} csrf={csrf} crisis>
      <h1>{t("programme.title")}</h1>
      <Purpose t={t} hint="programme" />
      {notice ? (
        <p class="ok" role="status">
          {notice}
        </p>
      ) : null}
      {main}
    </Layout>,
  );
});

async function checked(c: Context<AppEnv>): Promise<FormData | null> {
  if (!sameOrigin(c)) return null;
  const form = await c.req.formData();
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return null;
  return form;
}

// Start (or start again after stopping or finishing): from today, nothing ticked. While a programme runs, a second
// start changes nothing (a double click doesn't reset progress).
programme.post("/start", async (c) => {
  if (!(await checked(c))) return c.text("Forbidden", 403);
  const account = c.get("account") as Account;
  const today = todayIn(account.time_zone);
  const row = await load(c, account);
  const running = row && !row.stopped_at && row.programme === PROGRAMME_ID && daysBetween(row.started_on, today) < DAYS;
  if (!running) {
    await c.env.DB.prepare(
      `INSERT INTO programmes (account_id, programme, started_on, done_days, finished_at, stopped_at) VALUES (?, ?, ?, 0, NULL, NULL)
       ON CONFLICT (account_id) DO UPDATE SET programme = excluded.programme, started_on = excluded.started_on,
         done_days = 0, finished_at = NULL, stopped_at = NULL`,
    )
      .bind(account.account_id, PROGRAMME_ID, today)
      .run();
  }
  return c.redirect("/programme", 303);
});

// Tick or untick a day: only today or an earlier day of a running programme.
programme.post("/tick", async (c) => {
  const form = await checked(c);
  if (!form) return c.text("Forbidden", 403);
  const account = c.get("account") as Account;
  const raw = form.get("day");
  const d = typeof raw === "string" && /^\d{1,2}$/.test(raw) ? Number(raw) : 0;
  const want = form.get("done");
  if (want !== "1" && want !== "0") return c.text("Bad request", 400);
  const row = await load(c, account);
  if (!row || row.stopped_at || row.programme !== PROGRAMME_ID) return c.redirect("/programme", 303);
  const day = dayOf(row.started_on, todayIn(account.time_zone));
  if (d < 1 || d > DAYS || d > day) return c.text("Bad request", 400);
  // Set or clear the day's bit: the same result however often it is sent.
  const bit = 2 ** (d - 1);
  const sql = want === "1" ? "done_days = done_days | ?" : "done_days = done_days & ~?";
  await c.env.DB.prepare(`UPDATE programmes SET ${sql} WHERE account_id = ?`).bind(bit, account.account_id).run();
  return c.redirect("/programme", 303);
});

programme.post("/stop", async (c) => {
  if (!(await checked(c))) return c.text("Forbidden", 403);
  const account = c.get("account") as Account;
  await c.env.DB.prepare("UPDATE programmes SET stopped_at = ? WHERE account_id = ? AND stopped_at IS NULL")
    .bind(Date.now(), account.account_id)
    .run();
  return c.redirect("/programme?stopped=1", 303);
});

