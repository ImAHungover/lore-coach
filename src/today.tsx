// "Today", the signed-in home (plan §6.1, slice C10a): what is due today and done, this week, recent entries,
// what is coming up and the latest Big Five. Read only.
import type { Context } from "hono";
import {
  activities,
  dayLong,
  dayShort,
  fmtDay,
  mondayOf,
  planned,
  programmeRow,
  programmeTask,
  timeOf,
  whenLabel,
} from "./activity";
import { TRAIT_COLUMNS, TRAIT_NAMES, TRAITS } from "./big5";
import type { AppEnv } from "./http";
import { fill, translator, type MsgKey } from "./i18n";
import { shiftDay, todayIn } from "./journal";
import { Layout } from "./layout";
import { dayOf } from "./programme";
import { DAYS, PROGRAMME_ID } from "./programme-data";
import { quarterOf, quarterStart, REVIEW_LATE_DAYS, reviewOpen, shiftQuarter } from "./goals-data";
import { retakeDate } from "./schedule";
import { formToken, type Account } from "./session";
import { dayWords, Dots, Legend, Rows } from "./ui";

/** How far ahead "Coming up" looks, and how near a retake must be to show in Today's list. */
const AHEAD_DAYS = 14;
const RETAKE_SOON_DAYS = 7;
const RECENT = 5;
/** How far back Recent looks (5 rows are shown; a short window keeps the read small). */
const RECENT_DAYS = 30;

type Todo = { done: boolean; title: string; meta: string; href: string; action: MsgKey | null };

export async function todayPage(c: Context<AppEnv>) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const tz = account.time_zone;
  const now = Date.now();
  const today = todayIn(tz, now);
  const monday = mondayOf(today);
  const sunday = shiftDay(monday, 6);
  const db = c.env.DB;
  const quarter = quarterOf(today);
  const lastQuarter = shiftQuarter(quarter, -1);
  const [recent, week, weekPlans, ahead, prog, big5, gToday, vals, gl] = await Promise.all([
    activities(c, account, t, shiftDay(today, -(RECENT_DAYS - 1)), today),
    activities(c, account, t, monday, sunday),
    planned(c, account, t, monday, sunday),
    planned(c, account, t, today, shiftDay(today, AHEAD_DAYS - 1)),
    programmeRow(c, account),
    db.prepare("SELECT * FROM big5_results WHERE account_id = ? ORDER BY taken_at DESC LIMIT 1").bind(account.account_id).first<Record<string, unknown>>(),
    db.prepare("SELECT 1 AS x FROM gratitude_entries WHERE account_id = ? AND entry_date = ?").bind(account.account_id, today).first(),
    // Values (C12): whether any are chosen, and whether this week's check is done.
    db.prepare(
      "SELECT (SELECT COUNT(*) FROM value_choices WHERE account_id = ?1) AS chosen, (SELECT COUNT(*) FROM value_checks WHERE account_id = ?1 AND week = ?2) AS checked",
    )
      .bind(account.account_id, monday)
      .first<{ chosen: number; checked: number }>(),
    // Goals (C13): this quarter's goals and this week's checks of them; goals not yet reviewed, this quarter and last.
    db.prepare(
      `SELECT (SELECT COUNT(*) FROM goals WHERE account_id = ?1 AND quarter = ?2) AS goals,
              (SELECT COUNT(*) FROM goal_checks k JOIN goals g ON g.id = k.goal_id WHERE k.account_id = ?1 AND g.quarter = ?2 AND k.week = ?3) AS checked,
              (SELECT COUNT(*) FROM goals WHERE account_id = ?1 AND quarter = ?2 AND reviewed_at IS NULL) AS open,
              (SELECT COUNT(*) FROM goals WHERE account_id = ?1 AND quarter = ?4 AND reviewed_at IS NULL) AS openBefore`,
    )
      .bind(account.account_id, quarter, monday, lastQuarter)
      .first<{ goals: number; checked: number; open: number; openBefore: number }>(),
  ]);

  const hour = Number(timeOf(now, tz).slice(0, 2));
  const greet: MsgKey = hour < 12 ? "dash.morning" : hour < 18 ? "dash.afternoon" : "dash.evening";

  // Today's list.
  const progRuns = prog && prog.programme === PROGRAMME_ID && !prog.stopped_at && !prog.finished_at;
  const progDay = progRuns ? dayOf(prog.started_on, today) : null;
  const inProgramme = progDay !== null && progDay <= DAYS;
  const todos: Todo[] = [];
  if (inProgramme) {
    const done = ((prog!.done_days >>> (progDay - 1)) & 1) === 1;
    todos.push({
      done,
      title: fill(t("dash.todo.programme"), { n: String(progDay), task: programmeTask(lang, progDay) }),
      meta: t(done ? "dash.todo.programmeDone" : "dash.todo.programmeOpen"),
      href: "/programme",
      action: "dash.action.open",
    });
  }
  todos.push({
    done: !!gToday,
    title: t("nav.journal"),
    meta: t(gToday ? "dash.todo.gratitudeDone" : "dash.todo.gratitudeOpen"),
    href: `/journal/${today}`,
    action: "dash.action.write",
  });
  if (vals && vals.chosen > 0) {
    const done = vals.checked > 0;
    todos.push({
      done,
      title: t("dash.todo.values"),
      meta: t(done ? "dash.todo.valuesDone" : "dash.todo.valuesOpen"),
      href: "/values",
      action: "dash.action.open",
    });
  }
  if (gl && gl.goals > 0) {
    const done = gl.checked > 0;
    todos.push({
      done,
      title: t("dash.todo.goals"),
      meta: t(done ? "dash.todo.goalsDone" : "dash.todo.goalsOpen"),
      href: "/goals",
      action: "dash.action.open",
    });
  }
  // The quarter review: this quarter's from 14 days before its end; last quarter's for 30 days into this one.
  const reviewQ =
    gl && gl.open > 0 && reviewOpen(quarter, today)
      ? quarter
      : gl && gl.openBefore > 0 && today < shiftDay(quarterStart(quarter), REVIEW_LATE_DAYS)
        ? lastQuarter
        : null;
  if (reviewQ) {
    todos.push({
      done: false,
      title: t("dash.todo.review"),
      meta: fill(t("dash.todo.reviewMeta"), { quarter: fill(t("goals.quarterName"), { n: reviewQ.slice(6), year: reviewQ.slice(0, 4) }) }),
      href: `/goals/review?q=${reviewQ}`,
      action: "dash.action.open",
    });
  }
  for (const it of recent.filter((i) => i.kind === "thought" && i.date === today)) {
    todos.push({ done: true, title: fill(t("dash.todo.thought"), { title: it.title }), meta: it.meta, href: it.href, action: null });
  }
  if (!big5) {
    todos.push({ done: false, title: t("dash.todo.test"), meta: t("dash.todo.testMeta"), href: "/test", action: "dash.action.start" });
  } else {
    const due = retakeDate(todayIn(tz, big5.taken_at as number), today);
    if (due <= shiftDay(today, RETAKE_SOON_DAYS)) {
      todos.push({
        done: false,
        title: t("reminders.kind.big5_retake"),
        meta: fill(t("dash.todo.retakeMeta"), { date: dayShort(due, lang) }),
        href: "/test",
        action: "dash.action.start",
      });
    }
  }
  const doneCount = todos.filter((x) => x.done).length;

  // Coming up: each reminder's next time (one line per reminder), skipping today's times that have passed.
  const nowTime = timeOf(now, tz);
  const seen = new Set<string>();
  const next = ahead.filter((p) => {
    const key = `${p.href}|${p.title}|${p.time}`;
    if (seen.has(key) || (p.date === today && p.time <= nowTime)) return false;
    seen.add(key);
    return true;
  });
  const dayWord = (d: string) => (d === today ? t("when.today") : d === shiftDay(today, 1) ? t("when.tomorrow") : dayShort(d, lang));

  return c.html(
    <Layout lang={lang} t={t} title={t("nav.today")} path="/" account={account} csrf={csrf} wide crisis>
      <div class="page-head">
        <div>
          <h1>{fill(t(greet), { name: account.name })}</h1>
          <p class="note">
            {dayLong(today, lang)}
            {inProgramme ? ` · ${fill(t("dash.progDay"), { n: String(progDay) })}` : ""}
          </p>
        </div>
        <a class="button secondary" href="/week">
          {t("dash.lookBack")}
        </a>
      </div>

      <div class="grid-2">
        <section class="card" aria-labelledby="today-h">
          <div class="card-head">
            <h2 id="today-h">{t("nav.today")}</h2>
            <span class="note">{fill(t("dash.doneCount"), { done: String(doneCount), all: String(todos.length) })}</span>
          </div>
          <ul class="todo">
            {todos.map((x) => (
              <li class={x.done ? "done" : undefined}>
                <span class="tick" aria-hidden="true">
                  {x.done ? "✓" : ""}
                </span>
                <span class="row-text">
                  <a class="row-title" href={x.href}>
                    <span class="sr-only">{t(x.done ? "dash.todo.isDone" : "dash.todo.isOpen")} </span>
                    {x.title}
                  </a>
                  <span class="row-meta">{x.meta}</span>
                </span>
                {!x.done && x.action ? (
                  // The same link as the title, for the eye only: keyboard and screen readers use the title.
                  <a class="button small" href={x.href} aria-hidden="true" tabindex={-1}>
                    {t(x.action)}
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
        <section class="card start" aria-labelledby="start-h">
          <h2 id="start-h">{t("dash.start")}</h2>
          <a class="button" href={`/journal/${today}`}>
            {t("dash.start.gratitude")}
          </a>
          <a class="button secondary" href="/thoughts/new">
            {t("thoughts.new")}
          </a>
          {inProgramme ? (
            <a class="button secondary" href="/programme">
              {t("new.programme")}
            </a>
          ) : (
            <a class="button secondary" href="/programme">
              {t("nav.programme")}
            </a>
          )}
          <p class="note">{t("dash.start.note")}</p>
        </section>
      </div>

      <section class="card" aria-labelledby="week-h">
        <div class="card-head">
          <h2 id="week-h">{t("dash.week")}</h2>
          <a href="/calendar">{t("dash.openCalendar")}</a>
        </div>
        <ol class="week-strip">
          {Array.from({ length: 7 }, (_, i) => {
            const d = shiftDay(monday, i);
            const its = week.filter((x) => x.date === d);
            const ps = weekPlans.filter((p) => p.date === d);
            return (
              <li class={d === today ? "today" : d > today ? "future" : undefined}>
                <a href={`/calendar?day=${d}`} aria-label={`${dayLong(d, lang)}: ${dayWords(its, ps, t)}`} aria-current={d === today ? "date" : undefined}>
                  <span class="wd">{fmtDay(d, lang, { weekday: "short" })}</span>
                  <span class="num">{Number(d.slice(8))}</span>
                  <Dots items={its} plans={ps} />
                </a>
              </li>
            );
          })}
        </ol>
        <Legend t={t} />
      </section>

      <div class="grid-2">
        <section class="card" aria-labelledby="recent-h">
          <div class="card-head">
            <h2 id="recent-h">{t("dash.recent")}</h2>
            <a href="/history">{t("dash.allHistory")}</a>
          </div>
          {recent.length ? (
            <Rows items={recent.slice(0, RECENT)} when={(it) => whenLabel(it, today, tz, t, lang)} t={t} />
          ) : (
            <p class="note">{t("dash.recentNone")}</p>
          )}
        </section>
        <div class="side">
          <section class="card" aria-labelledby="next-h">
            <div class="card-head">
              <h2 id="next-h">{t("dash.next")}</h2>
              <a href="/reminders">{t("nav.reminders")}</a>
            </div>
            {next.length ? (
              <ul class="plan-list">
                {next.slice(0, 4).map((p) => (
                  <li>
                    <span class={`dot ring k-${p.kind}`} aria-hidden="true"></span>
                    <span class="row-text">
                      <a class="row-title" href={p.href}>
                        {p.title}
                      </a>
                      <span class="row-meta">
                        {dayWord(p.date)}, {p.time} · {p.how}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p class="note">
                {t("dash.nextNone")} <a href="/reminders">{t("dash.addReminder")}</a>
              </p>
            )}
          </section>
          {big5 ? (
            <section class="card" aria-labelledby="b5-h">
              <div class="card-head">
                <h2 id="b5-h">{t("dash.big5")}</h2>
                <a href={`/results/${big5.id as string}`}>{t("nav.results")}</a>
              </div>
              <dl class="bars">
                {TRAITS.map((tr) => {
                  const v = Number(big5[TRAIT_COLUMNS[tr]]);
                  return (
                    <>
                      <dt>{TRAIT_NAMES[tr][lang]}</dt>
                      <dd>
                        <meter min={0} max={100} value={v}>
                          {v}
                        </meter>
                      </dd>
                    </>
                  );
                })}
              </dl>
              <p class="note">{fill(t("dash.big5Note"), { date: dayShort(todayIn(tz, big5.taken_at as number), lang) })}</p>
            </section>
          ) : null}
        </div>
      </div>
    </Layout>,
  );
}
