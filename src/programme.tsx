// Programmes (plan §1 slice C7, §6.5 slice R2a): guided weeks, one theme a week and one small task a day. Several can
// run at once. Only progress is stored (programmes: one row per programme with its start date, a mask of ticked days,
// finished/stopped times); the texts come from content/. Missing days is fine: a programme just goes on. Each can be
// stopped and started again.
import { Hono, type Context } from "hono";
import type { AppEnv } from "./http";
import { fill, translator, type Lang, type MsgKey } from "./i18n";
import { todayIn } from "./journal";
import { Layout } from "./layout";
import { Purpose } from "./ui";
import { countDone, dayBit, dayOf, daysBetween, DAYS_PER_WEEK, isDone, programmeBySlug, PROGRAMMES, type Programme } from "./programme-data";
import { catchupPath, catchups } from "./catchups";
import { requireAccountForWriting } from "./forms";
import { checkFormToken, formToken, sameOrigin, type Account } from "./session";

export const programme = new Hono<AppEnv>();
// A catch-up sent after the session ended comes back to its form with "interrupted"; anything else to its programme.
programme.use(
  "*",
  requireAccountForWriting((path) => (path.includes("/catchup/") ? (path.endsWith("/delete") ? path.slice(0, -"/delete".length) : `${path}?interrupted=1`) : path.replace(/\/(start|tick|stop)$/, ""))),
);
programme.route("/", catchups);

type Row = { programme: string; started_on: string; done_days: number; finished_at: number | null; stopped_at: number | null };

export { dayOf, daysBetween } from "./programme-data";

/** The start programme's tool per day (days 1–28): where the task is done, so no task is left without a place to do it. */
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

/** Days of a topic programme whose task is done in a tool, not in the week's reading. */
const TOOL_DAYS: Record<string, Record<number, { href: string; label: MsgKey }>> = {
  "mindful-6w": { 20: T.thought, 41: T.reminder },
  "stress-6w": { 18: T.thought, 40: T.reminder },
  "emotions-6w": { 18: T.thought, 32: T.journal, 40: T.reminder },
  "focus-6w": { 25: T.reminder, 32: T.thought },
};

/** Day d's place in Coach: the start programme's tool, the results on Know your Big Five's "look at this trait" days, a tool day (TOOL_DAYS), or the week's reading. */
function toolOf(p: Programme, lang: Lang, d: number): { href: string; label: MsgKey } | null {
  if (p.slug === "start-4w") return DAY_TOOLS[d - 1] ?? null;
  if (p.slug === "bigfive-6w" && d % DAYS_PER_WEEK === 2 && d <= 5 * DAYS_PER_WEEK) return T.results;
  const tool = TOOL_DAYS[p.slug]?.[d];
  if (tool) return tool;
  const reading = p.text(lang).weeks[Math.floor((d - 1) / DAYS_PER_WEEK)]?.reading;
  return reading ? { href: `/readings/${reading}`, label: "programme.toolReading" } : null;
}

async function load(c: Context<AppEnv>, account: Account, p: Programme): Promise<Row | null> {
  return c.env.DB.prepare("SELECT programme, started_on, done_days, finished_at, stopped_at FROM programmes WHERE account_id = ? AND programme = ?")
    .bind(account.account_id, p.id)
    .first<Row>();
}

// The list: every programme with where it stands.
programme.get("/", async (c) => {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const today = todayIn(account.time_zone);
  const rows = (
    await c.env.DB.prepare("SELECT programme, started_on, done_days, finished_at, stopped_at FROM programmes WHERE account_id = ?")
      .bind(account.account_id)
      .all<Row>()
  ).results;
  const status = (p: Programme): string => {
    const row = rows.find((r) => r.programme === p.id);
    if (!row || row.stopped_at) return t(`programme.line.${p.slug}` as MsgKey);
    const day = dayOf(row.started_on, today);
    const done = String(countDone(row.done_days, p.days));
    if (day > p.days) return fill(t("programme.summary"), { done, total: String(p.days) });
    return fill(t("programme.progress"), { day: String(day), total: String(p.days), done });
  };
  const runs = (p: Programme) => {
    const row = rows.find((r) => r.programme === p.id);
    return !!row && !row.stopped_at && dayOf(row.started_on, today) <= p.days;
  };
  return c.html(
    <Layout lang={lang} t={t} title={t("programme.title")} path="/programme" account={account} csrf={csrf} crisis>
      <h1>{t("programme.title")}</h1>
      <Purpose t={t} hint="programme" />
      <p class="lead">{t("programme.intro")}</p>
      <ul class="programmes">
        {PROGRAMMES.map((p) => (
          <li class="card k-programme">
            <div class="card-head">
              <h2>
                <a href={`/programme/${p.slug}`}>{t(p.name)}</a>
              </h2>
              {runs(p) ? <span class="tag">{t("programme.running")}</span> : null}
            </div>
            <p class="note">{status(p)}</p>
          </li>
        ))}
      </ul>
    </Layout>,
  );
});

// One programme: today's task, this week, earlier weeks; or how to start, or the end.
programme.get("/:slug", async (c) => {
  const p = programmeBySlug(c.req.param("slug"));
  if (!p) return c.notFound();
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const text = p.text(lang);
  const today = todayIn(account.time_zone);
  const row = await load(c, account, p);
  const active = row && !row.stopped_at ? row : null;
  const day = active ? dayOf(active.started_on, today) : 0;
  const finished = !!active && day > p.days;
  if (active && finished && !active.finished_at) {
    // The first visit after the last day marks it finished (one write).
    await c.env.DB.prepare("UPDATE programmes SET finished_at = ? WHERE account_id = ? AND programme = ? AND finished_at IS NULL")
      .bind(Date.now(), account.account_id, p.id)
      .run();
  }
  const notice = c.req.query("stopped") === "1" ? t("programme.stopped") : c.req.query("catchup") === "deleted" ? t("catchup.deleted") : null;
  const base = `/programme/${p.slug}`;
  // This run's catch-ups (R2b): which weeks have one.
  const written = new Set(
    row && p.catchups
      ? (
          await c.env.DB.prepare("SELECT week FROM programme_catchups WHERE account_id = ? AND programme = ? AND run_started_on = ?")
            .bind(account.account_id, p.id, row.started_on)
            .all<{ week: number }>()
        ).results.map((r) => r.week)
      : [],
  );
  const catchupLink = (week: number) =>
    row && p.catchups ? (
      <p class="note">
        <a href={catchupPath(p, row.started_on, week)}>{fill(t(written.has(week) ? "catchup.open" : "catchup.writeFor"), { n: String(week) })}</a>
      </p>
    ) : null;

  const startForm = (label: MsgKey) => (
    <form method="post" action={`${base}/start`}>
      <input type="hidden" name="_csrf" value={csrf} />
      <button class="button" type="submit">
        {t(label)}
      </button>
    </form>
  );

  const tickForm = (d: number, done: boolean) => (
    <form method="post" action={`${base}/tick`} class="inline">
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
        <p>{fill(t("programme.summary"), { done: String(countDone(active.done_days, p.days)), total: String(p.days) })}</p>
        {Array.from({ length: p.weeks }, (_, i) => catchupLink(i + 1))}
        {startForm("programme.startAgain")}
      </>
    );
  } else {
    const w = Math.floor((day - 1) / DAYS_PER_WEEK);
    const week = text.weeks[w]!;
    const tool = toolOf(p, lang, day);
    const todayTask = week.tasks[(day - 1) % DAYS_PER_WEEK]!;
    const todayDone = isDone(active.done_days, day);
    main = (
      <>
        <p class="note">
          {fill(t("programme.progress"), { day: String(day), total: String(p.days), done: String(countDone(active.done_days, p.days)) })}
        </p>
        {/* The welcome holds the programme's care text: it stays one click away while the programme runs. */}
        <details>
          <summary>{t("programme.about")}</summary>
          <p>{text.welcome}</p>
        </details>
        <h2>{fill(t("programme.week"), { n: String(w + 1), title: week.title })}</h2>
        <p>{week.intro}</p>
        <div class="today-task">
          <h3>{t("programme.today")}</h3>
          <p>{todayTask}</p>
          <div class="buttons">
            {tickForm(day, todayDone)}
            {tool ? (
              <a class="button secondary small" href={tool.href}>
                {t(tool.label)}
              </a>
            ) : null}
          </div>
        </div>
        <h3>{t("programme.thisWeek")}</h3>
        {weekList(w)}
        {/* The weekly catch-up: offered as a card on the week's last day, as a link on the other days. */}
        {p.catchups && day % DAYS_PER_WEEK === 0 && !written.has(w + 1) ? (
          <div class="today-task">
            <h3>{t("catchup.title")}</h3>
            <p>{t("catchup.due")}</p>
            <a class="button small" href={catchupPath(p, active.started_on, w + 1)}>
              {fill(t("catchup.writeFor"), { n: String(w + 1) })}
            </a>
          </div>
        ) : (
          catchupLink(w + 1)
        )}
        {Array.from({ length: w }, (_, i) => w - 1 - i).map((pw) => (
          <details>
            <summary>{fill(t("programme.week"), { n: String(pw + 1), title: text.weeks[pw]!.title })}</summary>
            {weekList(pw)}
            {catchupLink(pw + 1)}
          </details>
        ))}
        <p>
          <a href="/week">{t("nav.week")}</a> · <a href={`/reminders/new?kind=programme&programme=${p.slug}`}>{t("programme.remind")}</a>
        </p>
        <form method="post" action={`${base}/stop`}>
          <input type="hidden" name="_csrf" value={csrf} />
          <button class="link" type="submit">
            {t("programme.stop")}
          </button>
        </form>
      </>
    );
  }

  return c.html(
    <Layout lang={lang} t={t} title={t(p.name)} path={base} account={account} csrf={csrf} crisis>
      <p class="note">
        <a href="/programme">{t("programme.all")}</a>
      </p>
      <h1>{t(p.name)}</h1>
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

// Start (or start again after stopping or finishing): from today, nothing ticked. While it runs, a second start
// changes nothing (a double click doesn't reset progress). Other programmes are not touched.
programme.post("/:slug/start", async (c) => {
  const p = programmeBySlug(c.req.param("slug"));
  if (!p) return c.notFound();
  if (!(await checked(c))) return c.text("Forbidden", 403);
  const account = c.get("account") as Account;
  const today = todayIn(account.time_zone);
  const row = await load(c, account, p);
  const running = row && !row.stopped_at && daysBetween(row.started_on, today) < p.days;
  if (!running) {
    await c.env.DB.prepare(
      `INSERT INTO programmes (account_id, programme, started_on, done_days, finished_at, stopped_at) VALUES (?, ?, ?, 0, NULL, NULL)
       ON CONFLICT (account_id, programme) DO UPDATE SET started_on = excluded.started_on,
         done_days = 0, finished_at = NULL, stopped_at = NULL`,
    )
      .bind(account.account_id, p.id, today)
      .run();
  }
  return c.redirect(`/programme/${p.slug}`, 303);
});

// Tick or untick a day: only today or an earlier day of a running programme.
programme.post("/:slug/tick", async (c) => {
  const p = programmeBySlug(c.req.param("slug"));
  if (!p) return c.notFound();
  const form = await checked(c);
  if (!form) return c.text("Forbidden", 403);
  const account = c.get("account") as Account;
  const raw = form.get("day");
  const d = typeof raw === "string" && /^\d{1,2}$/.test(raw) ? Number(raw) : 0;
  const want = form.get("done");
  if (want !== "1" && want !== "0") return c.text("Bad request", 400);
  const row = await load(c, account, p);
  if (!row || row.stopped_at) return c.redirect(`/programme/${p.slug}`, 303);
  const day = dayOf(row.started_on, todayIn(account.time_zone));
  if (d < 1 || d > p.days || d > day) return c.text("Bad request", 400);
  // Set or clear the day's bit: the same result however often it is sent. SQLite's | and & are 64-bit.
  const sql = want === "1" ? "done_days = done_days | ?" : "done_days = done_days & ~?";
  await c.env.DB.prepare(`UPDATE programmes SET ${sql} WHERE account_id = ? AND programme = ?`).bind(dayBit(d), account.account_id, p.id).run();
  return c.redirect(`/programme/${p.slug}`, 303);
});

programme.post("/:slug/stop", async (c) => {
  const p = programmeBySlug(c.req.param("slug"));
  if (!p) return c.notFound();
  if (!(await checked(c))) return c.text("Forbidden", 403);
  const account = c.get("account") as Account;
  await c.env.DB.prepare("UPDATE programmes SET stopped_at = ? WHERE account_id = ? AND programme = ? AND stopped_at IS NULL")
    .bind(Date.now(), account.account_id, p.id)
    .run();
  return c.redirect(`/programme/${p.slug}?stopped=1`, 303);
});

