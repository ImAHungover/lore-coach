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
import { DAYS, PROGRAMME_ID } from "./programme-data";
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

  const [mine, scores, myGoals, goalChecks, pastGoals, gRows, tRows, bRows, prog] = await Promise.all([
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
    db.prepare("SELECT programme, started_on, done_days, stopped_at FROM programmes WHERE account_id = ?")
      .bind(id)
      .first<{ programme: string; started_on: string; done_days: number; stopped_at: number | null }>(),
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
  // Programme days whose date falls in this week, and how many of them were ticked.
  let progDays = 0;
  let progDone = 0;
  if (prog && prog.programme === PROGRAMME_ID) {
    // Days after a stop are not "missed": they don't count.
    const stoppedOn = prog.stopped_at ? local(prog.stopped_at) : null;
    for (let d = 1; d <= DAYS; d++) {
      const date = shiftDay(prog.started_on, d - 1);
      if (!inWeek(date) || date > today || (stoppedOn && date > stoppedOn)) continue;
      progDays++;
      if (((prog.done_days >>> (d - 1)) & 1) === 1) progDone++;
    }
  }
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
          <p>
            {fill(t("week.programme"), { done: String(progDone), days: String(progDays) })} <a href="/programme">{t("week.toProgramme")}</a>
          </p>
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
