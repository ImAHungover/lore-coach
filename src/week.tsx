// "Your week" (plan §1, slice C7; Q3: the weekly check-in is a reminder that opens this page). Monday to Sunday in
// the account's time zone: that week's gratitude entries, thought records, Big Five tests and programme days, read
// only. Nothing new is stored. ?start=YYYY-MM-DD (a Monday) shows another week.
import { Hono } from "hono";
import { openBody } from "./forms";
import type { AppEnv } from "./http";
import { fill, translator } from "./i18n";
import { dateLabel, shiftDay, todayIn, validDate, type GratitudeBody } from "./journal";
import { Layout } from "./layout";
import { Purpose, ViewSwitch } from "./ui";
import { daysBetween } from "./programme";
import { isDone, programmeById } from "./programme-data";
import { catchupPath } from "./catchups";
import { programmeRows } from "./activity";
import { formToken, requireAccount, type Account } from "./session";
import { CheckForm, loadValues, weekScores } from "./values";
import { GoalCheckForm, goalTitle, loadGoals, weekGoalChecks, type GoalBody } from "./goals";
import { quarterOf } from "./goals-data";
import { valuesText } from "./values-data";
import type { ThoughtBody } from "./thoughts";

export const week = new Hono<AppEnv>();
week.use("*", requireAccount);

/** The Monday of the week that contains date d (YYYY-MM-DD). */
export function mondayOf(d: string): string {
  const dow = new Date(`${d}T12:00:00Z`).getUTCDay(); // 0 Sunday … 6 Saturday
  return shiftDay(d, -((dow + 6) % 7));
}

week.get("/", async (c) => {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const tz = account.time_zone;
  const today = todayIn(tz);
  const thisMonday = mondayOf(today);
  const asked = c.req.query("start");
  const start =
    asked && validDate(asked, today) && asked >= "2000-01-03" && asked <= thisMonday && mondayOf(asked) === asked
      ? asked
      : thisMonday;
  const end = shiftDay(start, 6);
  const db = c.env.DB;
  const id = account.account_id;

  // Times are stored in UTC ms: fetch a day either side, then keep what falls in the week in the account's zone.
  const from = Date.parse(`${shiftDay(start, -1)}T00:00:00Z`);
  const to = Date.parse(`${shiftDay(end, 2)}T00:00:00Z`);
  const local = (ms: number) => todayIn(tz, ms);
  const inWeek = (d: string) => d >= start && d <= end;

  const [mine, scores, myGoals, goalChecks, pastGoals, gRows, tRows, bRows, prog, cuRows] = await Promise.all([
    loadValues(c, account, lang),
    weekScores(c, account, start),
    // Goals (C13): this quarter's goals for the check; for a past week, the goals it checked.
    loadGoals(c, account, quarterOf(today)),
    weekGoalChecks(c, account, start),
    db.prepare("SELECT g.id, g.body_enc, k.progress FROM goal_checks k JOIN goals g ON g.id = k.goal_id WHERE k.account_id = ? AND k.week = ? ORDER BY g.created_at")
      .bind(id, start)
      .all<{ id: string; body_enc: string; progress: number }>(),
    db.prepare("SELECT entry_date, body_enc FROM gratitude_entries WHERE account_id = ? AND entry_date BETWEEN ? AND ? ORDER BY entry_date")
      .bind(id, start, end)
      .all<{ entry_date: string; body_enc: string }>(),
    db.prepare("SELECT id, body_enc, mood_before, mood_after, created_at FROM thought_records WHERE account_id = ? AND created_at BETWEEN ? AND ? ORDER BY created_at LIMIT 100")
      .bind(id, from, to)
      .all<{ id: string; body_enc: string; mood_before: number | null; mood_after: number | null; created_at: number }>(),
    db.prepare("SELECT id, taken_at FROM big5_results WHERE account_id = ? AND taken_at BETWEEN ? AND ? ORDER BY taken_at")
      .bind(id, from, to)
      .all<{ id: string; taken_at: number }>(),
    programmeRows(c, account),
    db.prepare("SELECT programme, run_started_on, week, created_at FROM programme_catchups WHERE account_id = ? AND created_at BETWEEN ? AND ? ORDER BY created_at")
      .bind(id, from, to)
      .all<{ programme: string; run_started_on: string; week: number; created_at: number }>(),
  ]);

  const gratitude = await Promise.all(
    gRows.results.map(async (r) => ({ date: r.entry_date, body: await openBody<GratitudeBody>(c, account, "gratitude", r.body_enc) })),
  );
  const thoughtList = await Promise.all(
    tRows.results
      .filter((r) => inWeek(local(r.created_at)))
      .map(async (r) => ({ ...r, body: await openBody<ThoughtBody>(c, account, "thought", r.body_enc) })),
  );
  const tests = bRows.results.filter((r) => inWeek(local(r.taken_at)));
  // Per programme: its days whose date falls in this week, and how many of them were ticked.
  const progWeeks = prog.flatMap((r) => {
    // Days after a stop are not "missed": they don't count.
    const stoppedOn = r.stopped_at ? local(r.stopped_at) : null;
    let days = 0;
    let done = 0;
    for (let d = 1; d <= r.p.days; d++) {
      const date = shiftDay(r.started_on, d - 1);
      if (!inWeek(date) || date > today || (stoppedOn && date > stoppedOn)) continue;
      days++;
      if (isDone(r.done_days, d)) done++;
    }
    return days ? [{ p: r.p, days, done }] : [];
  });
  // Catch-ups written this week (R2b): a link each, the text stays on its page.
  const catchupsThisWeek = cuRows.results.flatMap((r) => {
    const p = programmeById(r.programme);
    return p && inWeek(local(r.created_at)) ? [{ p, href: catchupPath(p, r.run_started_on, r.week), week: r.week }] : [];
  });
  const progDays = progWeeks.length + catchupsThisWeek.length;
  const notice = c.req.query("notice");
  const pastGoalList = await Promise.all(
    pastGoals.results.map(async (r) => ({ id: r.id, progress: r.progress, body: await openBody<GoalBody>(c, account, "goal", r.body_enc) })),
  );
  const empty = scores.size === 0 && goalChecks.size === 0 && gratitude.length === 0 && thoughtList.length === 0 && tests.length === 0 && progDays === 0;

  return c.html(
    <Layout lang={lang} t={t} title={t("nav.week")} path="/week" account={account} csrf={csrf} crisis>
      <div class="page-head">
        <h1>{t("nav.week")}</h1>
        <ViewSwitch t={t} current="week" />
      </div>
      <Purpose t={t} hint="week" />
      <p class="lead">{fill(t("week.range"), { from: dateLabel(start, lang), to: dateLabel(end, lang) })}</p>
      <nav class="days" aria-label={t("week.nav")}>
        {start > "2000-01-03" ? <a href={`/week?start=${shiftDay(start, -7)}`}>← {t("week.prev")}</a> : null}
        {start < thisMonday ? <a href={`/week?start=${shiftDay(start, 7)}`}>{t("week.next")} →</a> : null}
      </nav>
      <p>{t("week.intro")}</p>
      {empty ? <p class="note">{t("week.empty")}</p> : null}

      <h2>{t("nav.journal")}</h2>
      {gratitude.length === 0 ? (
        <p class="note">{t("week.none")}</p>
      ) : (
        gratitude.map((g) => (
          <div class="journal-entry">
            <a href={`/journal/${g.date}`}>
              <strong>{dateLabel(g.date, lang)}</strong>
            </a>
            {g.body === "unreadable" ? (
              <p class="note">{t("journal.unreadableShort")}</p>
            ) : (
              <>
                {g.body.items.length ? (
                  <ul>
                    {g.body.items.map((x) => (
                      <li>{x}</li>
                    ))}
                  </ul>
                ) : null}
                {g.body.note ? <p>{g.body.note}</p> : null}
              </>
            )}
          </div>
        ))
      )}

      <h2>{t("nav.thoughts")}</h2>
      {thoughtList.length === 0 ? (
        <p class="note">{t("week.none")}</p>
      ) : (
        <ul class="entries">
          {thoughtList.map((r) => (
            <li>
              <a href={`/thoughts/${r.id}`}>{dateLabel(local(r.created_at), lang)}</a>
              {r.mood_before !== null && r.mood_after !== null ? (
                <span class="note"> · {fill(t("thoughts.moodChange"), { before: String(r.mood_before), after: String(r.mood_after) })}</span>
              ) : null}
              <br />
              <span class="note">
                {r.body === "unreadable" ? t("thoughts.unreadableShort") : r.body.situation.length > 100 ? `${r.body.situation.slice(0, 100)}…` : r.body.situation}
              </span>
            </li>
          ))}
        </ul>
      )}

      {tests.length ? (
        <>
          <h2>{t("nav.test")}</h2>
          <ul class="entries">
            {tests.map((r) => (
              <li>
                <a href={`/results/${r.id}`}>{dateLabel(local(r.taken_at), lang)}</a>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {progDays ? (
        <>
          <h2>{t("programme.title")}</h2>
          {progWeeks.map((w) => (
            <p>
              {fill(t("week.programme"), { name: t(w.p.name), done: String(w.done), days: String(w.days) })}{" "}
              <a href={`/programme/${w.p.slug}`}>{t("week.toProgramme")}</a>
            </p>
          ))}
          {catchupsThisWeek.length ? (
            <ul>
              {catchupsThisWeek.map((x) => (
                <li>
                  <a href={x.href}>{fill(t("act.catchup"), { name: t(x.p.name), n: String(x.week) })}</a>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}

      <h2>{t("nav.values")}</h2>
      {notice === "checked" ? (
        <p class="ok" role="status">
          {t("values.checkSaved")}
        </p>
      ) : notice === "noScore" ? (
        <p class="error" role="alert">
          {t("values.noScore")}
        </p>
      ) : null}
      {mine.length === 0 ? (
        <p class="note">
          <a href="/values">{t("values.weekSet")}</a>
        </p>
      ) : start === thisMonday ? (
        <CheckForm t={t} lang={lang} csrf={csrf} mine={mine} scores={scores} back="week" />
      ) : scores.size === 0 ? (
        <p class="note">{t("values.weekNone")}</p>
      ) : (
        <ul class="entries">
          {[...scores].map(([slot, score]) => {
            // Every score of that week, also for a value no longer chosen (its word from the list when it has one).
            const v = mine.find((m) => m.slot === slot);
            const word = v?.word || valuesText(lang).values.find((x) => x.key === slot)?.word || t("values.formerValue");
            return (
              <li>
                {word}: {String(score)} / 5
              </li>
            );
          })}
        </ul>
      )}

      <h2>{t("nav.goals")}</h2>
      {notice === "goalsChecked" ? (
        <p class="ok" role="status">
          {t("goals.checkSaved")}
        </p>
      ) : null}
      {start === thisMonday && myGoals.length ? (
        <>
          <GoalCheckForm t={t} csrf={csrf} list={myGoals} checks={goalChecks} back="week" />
          {/* A week that spans two quarters: checks of last quarter's goals made earlier this week. */}
          {pastGoalList.some((g) => !myGoals.some((m) => m.id === g.id)) ? (
            <ul class="entries">
              {pastGoalList
                .filter((g) => !myGoals.some((m) => m.id === g.id))
                .map((g) => (
                  <li>
                    {goalTitle(g, t)}: {String(g.progress)} %
                  </li>
                ))}
            </ul>
          ) : null}
        </>
      ) : pastGoalList.length ? (
        <ul class="entries">
          {pastGoalList.map((g) => (
            <li>
              {goalTitle(g, t)}: {String(g.progress)} %
            </li>
          ))}
        </ul>
      ) : start === thisMonday ? (
        <p class="note">
          <a href="/goals">{t("goals.weekSet")}</a>
        </p>
      ) : (
        <p class="note">{t("goals.weekNone")}</p>
      )}

      <h2>{t("week.questions")}</h2>
      <ul>
        <li>{t("week.q1")}</li>
        <li>{t("week.q2")}</li>
        <li>{t("week.q3")}</li>
      </ul>
    </Layout>,
  );
});
