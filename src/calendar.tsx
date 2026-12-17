// Calendar, History, and the phone's New and More pages (plan §6.1, slice C10a). Read only.
import { Hono, type Context } from "hono";
import {
  activities,
  counts,
  dayLong,
  dayShort,
  firstEntryDate,
  type ReadInfo,
  isDay,
  isMonth,
  KIND_LABEL,
  monthEnd,
  monthName,
  planned,
  shiftMonth,
  timeOf,
  weekdayNames,
  weekdayOf,
  type Item,
  type Kind,
} from "./activity";
import type { AppEnv } from "./http";
import { fill, translator } from "./i18n";
import { shiftDay, todayIn } from "./journal";
import { AccountList, LangLinks, Layout, NewList, ToolList } from "./layout";
import { formToken, requireAccount, type Account } from "./session";
import { dayWords, Dots, Legend, Rows, ViewSwitch } from "./ui";

export const views = new Hono<AppEnv>();
for (const p of ["/calendar", "/history", "/new", "/more"]) views.use(p, requireAccount);

async function frame(c: Context<AppEnv>) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  return {
    account,
    lang,
    t: translator(lang),
    csrf: await formToken(c, c.get("sessionHash") as string),
    tz: account.time_zone,
    today: todayIn(account.time_zone),
  };
}

const timeIfKnown = (tz: string) => (it: Item) => (it.ms !== null ? timeOf(it.ms, tz) : "");

// ---- Calendar ----

views.get("/calendar", async (c) => {
  const { account, lang, t, csrf, tz, today } = await frame(c);
  const q = c.req.query();
  // ?day= picks a day (and its month); ?month= alone shows that month with today (or its 1st) chosen.
  const month = isMonth(q.month) ? q.month : isDay(q.day) ? q.day.slice(0, 7) : today.slice(0, 7);
  const sel = isDay(q.day) && q.day.slice(0, 7) === month ? q.day : month === today.slice(0, 7) ? today : `${month}-01`;
  const first = `${month}-01`;
  const last = monthEnd(month);
  const gridStart = shiftDay(first, -weekdayOf(first));
  const gridEnd = shiftDay(last, 6 - weekdayOf(last));
  const read: ReadInfo = {};
  const [items, plans] = await Promise.all([activities(c, account, t, gridStart, gridEnd, undefined, read), planned(c, account, t, gridStart, gridEnd)]);
  // Past the read limit the grid's earliest days were left out: the chosen day is then read on its own.
  const selItems = read.cutAt && sel <= read.cutAt ? await activities(c, account, t, sel, sel) : items.filter((i) => i.date === sel);
  const selPlans = plans.filter((p) => p.date === sel);
  const weeks: string[][] = [];
  for (let d = gridStart; d <= gridEnd; d = shiftDay(d, 7)) weeks.push(Array.from({ length: 7 }, (_, i) => shiftDay(d, i)));
  const names = weekdayNames(lang);
  const prev = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);

  return c.html(
    <Layout lang={lang} t={t} title={t("nav.calendar")} path={`/calendar${new URL(c.req.url).search}`} account={account} csrf={csrf} wide crisis>
      <div class="page-head">
        <div class="month-nav">
          <h1>{monthName(month, lang)}</h1>
          {prev >= "2000-01" ? (
            <a class="icon-btn" href={`/calendar?month=${prev}`} aria-label={fill(t("cal.prev"), { month: monthName(prev, lang) })}>
              ‹
            </a>
          ) : null}
          {next <= "2100-12" ? (
            <a class="icon-btn" href={`/calendar?month=${next}`} aria-label={fill(t("cal.next"), { month: monthName(next, lang) })}>
              ›
            </a>
          ) : null}
          {month !== today.slice(0, 7) ? <a href="/calendar">{t("nav.today")}</a> : null}
        </div>
        <ViewSwitch t={t} current="month" />
      </div>
      <Legend t={t} />
      <div class="cal-layout">
        <table class="month">
          <caption class="sr-only">{monthName(month, lang)}</caption>
          <thead>
            <tr>
              {names.map((n) => (
                <th scope="col">{n}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((w) => (
              <tr>
                {w.map((d) => {
                  const its = items.filter((i) => i.date === d);
                  const ps = plans.filter((p) => p.date === d && !p.daily);
                  const kinds = [...new Set(its.map((i) => i.kind))];
                  const cls = [d.slice(0, 7) !== month ? "out" : "", d === today ? "today" : "", d === sel ? "sel" : "", d > today ? "future" : ""]
                    .filter(Boolean)
                    .join(" ");
                  return (
                    <td class={cls || undefined}>
                      <a
                        href={`/calendar?month=${d.slice(0, 7)}&day=${d}`}
                        aria-label={`${dayLong(d, lang)}: ${dayWords(its, ps, t)}${d === sel ? ` (${t("cal.selected")})` : ""}`}
                        aria-current={d === today ? "date" : undefined}
                      >
                        <span class="num">{Number(d.slice(8))}</span>
                        <span class="pills" aria-hidden="true">
                          {kinds.slice(0, 3).map((k) => (
                            <span class={`pill k-${k}`}>
                              <span class={`dot k-${k}`}></span>
                              {t(KIND_LABEL[k])}
                            </span>
                          ))}
                          {ps.slice(0, 2).map((p) => (
                            <span class={`pill plan k-${p.kind}`}>
                              <span class={`dot ring k-${p.kind}`}></span>
                              {p.title}
                            </span>
                          ))}
                        </span>
                        <Dots items={its} plans={ps} />
                      </a>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <section class="card day-panel" aria-labelledby="day-h">
          <h2 id="day-h">{dayLong(sel, lang)}</h2>
          {sel === today ? <p class="accent">{t("nav.today")}</p> : null}
          <h3>{t("cal.done")}</h3>
          {selItems.length ? (
            <Rows items={selItems} when={timeIfKnown(tz)} t={t} />
          ) : (
            <p class="note">{t(sel > today ? "cal.notYet" : "cal.nothing")}</p>
          )}
          {selPlans.length ? (
            <>
              <h3>{t("cal.planned")}</h3>
              <ul class="plan-list">
                {selPlans.map((p) => (
                  <li>
                    <span class={`dot ring k-${p.kind}`} aria-hidden="true"></span>
                    <span class="row-text">
                      <a class="row-title" href={p.href}>
                        {p.title}
                      </a>
                      <span class="row-meta">
                        {p.time} · {p.how}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {sel <= today && sel >= "2000-01-01" ? (
            <div class="stack-buttons">
              {selItems.some((i) => i.kind === "journal") ? null : (
                <a class="button" href={`/journal/${sel}`}>
                  {t("cal.writeGratitude")}
                </a>
              )}
              <a class="button secondary" href="/thoughts/new">
                {t("thoughts.new")}
              </a>
            </div>
          ) : null}
          <p class="note">{t("cal.dailyNote")}</p>
        </section>
      </div>
    </Layout>,
  );
});

// ---- History ----

/** The filter keys allowed in ?type= (anything else means All). */
export const HISTORY_TYPES: Record<string, Exclude<Kind, "reminder">> = {
  journal: "journal",
  thought: "thought",
  programme: "programme",
  test: "test",
  values: "values",
  goals: "goals",
};
export const HISTORY_DAYS = 90;
const MONTHS_LISTED = 12;

views.get("/history", async (c) => {
  const { account, lang, t, csrf, tz, today } = await frame(c);
  const q = c.req.query();
  const typeKey = q.type && Object.hasOwn(HISTORY_TYPES, q.type) ? q.type : "";
  const kind = typeKey ? HISTORY_TYPES[typeKey]! : null;
  const month = isMonth(q.month) ? q.month : null;
  const to = month ? monthEnd(month) : isDay(q.to) && q.to < today ? q.to : today;
  const from = month ? `${month}-01` : shiftDay(to, -(HISTORY_DAYS - 1));
  const kinds = kind ? [kind] : undefined;
  const read: ReadInfo = {};
  const [items, n, firstDate] = await Promise.all([
    activities(c, account, t, from, to, kinds, read),
    counts(c, account),
    firstEntryDate(c, account, kind ?? undefined),
  ]);
  const total = n.journal + n.thought + n.test + n.programme + n.values + n.goals;
  // The month list: from this month back to the earliest entry's, at most 12.
  const months: string[] = [];
  if (firstDate) for (let m = today.slice(0, 7); m >= firstDate.slice(0, 7) && months.length < MONTHS_LISTED; m = shiftMonth(m, -1)) months.push(m);
  const href = (o: { type?: string; month?: string | null; to?: string }) => {
    const p = new URLSearchParams();
    if (o.type) p.set("type", o.type);
    if (o.month) p.set("month", o.month);
    if (o.to) p.set("to", o.to);
    const s = p.toString();
    return s ? `/history?${s}` : "/history";
  };
  const byMonth = new Map<string, Map<string, Item[]>>();
  for (const it of items) {
    const m = byMonth.get(it.date.slice(0, 7)) ?? new Map<string, Item[]>();
    m.set(it.date, [...(m.get(it.date) ?? []), it]);
    byMonth.set(it.date.slice(0, 7), m);
  }
  // "Show older" goes on from where this page stopped: the day before its start, or the day the read was cut at.
  const olderTo = read.cutAt ? (read.cutAt === to ? shiftDay(to, -1) : read.cutAt) : shiftDay(from, -1);
  // A month past the read limit also gets the link (it carries on without the month filter).
  const older = !!firstDate && ((!month && firstDate < from) || (!!read.cutAt && firstDate <= olderTo));
  const typeLinks: [string, string, number][] = [
    ["", t("hist.all"), total],
    ["journal", t("kind.journal"), n.journal],
    ["thought", t("kind.thought"), n.thought],
    ["programme", t("kind.programme"), n.programme],
    ["test", t("kind.test"), n.test],
    ["values", t("kind.values"), n.values],
    ["goals", t("kind.goals"), n.goals],
  ];

  return c.html(
    <Layout lang={lang} t={t} title={t("nav.history")} path={`/history${new URL(c.req.url).search}`} account={account} csrf={csrf} wide crisis>
      <div class="page-head">
        <div>
          <h1>{t("nav.history")}</h1>
          <p class="note">{t("hist.intro")}</p>
        </div>
        <div class="head-actions">
          <ViewSwitch t={t} current="list" />
          <a class="button secondary" href="/my-data">
            {t("hist.download")}
          </a>
        </div>
      </div>
      <div class="hist-layout">
        <nav class="filters" aria-label={t("hist.filter")}>
          <h2 class="filter-h">{t("hist.type")}</h2>
          <ul>
            {typeLinks.map(([key, label, count]) => (
              <li>
                <a href={href({ type: key, month })} aria-current={typeKey === key ? "page" : undefined}>
                  {label} <span class="count">{count}</span>
                </a>
              </li>
            ))}
          </ul>
          <h2 class="filter-h">{t("cal.month")}</h2>
          <ul>
            <li>
              <a href={href({ type: typeKey })} aria-current={!month ? "page" : undefined}>
                {t("hist.last90")}
              </a>
            </li>
            {months.map((m) => (
              <li>
                <a href={href({ type: typeKey, month: m })} aria-current={month === m ? "page" : undefined}>
                  {monthName(m, lang)}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div class="timeline">
          {items.length === 0 ? <p class="note">{t("hist.none")}</p> : null}
          {[...byMonth].map(([m, days]) => (
            <section aria-labelledby={`m-${m}`}>
              <h2 id={`m-${m}`}>{monthName(m, lang)}</h2>
              <div class="card flush">
                {[...days].map(([d, its]) => (
                  <>
                    <h3 class="day-h">{dayShort(d, lang)}</h3>
                    <Rows items={its} when={timeIfKnown(tz)} t={t} />
                  </>
                ))}
              </div>
            </section>
          ))}
          {older ? (
            <p class="center">
              <a class="button secondary" href={href({ type: typeKey, to: olderTo })}>
                {t("hist.older")}
              </a>
            </p>
          ) : null}
        </div>
      </div>
    </Layout>,
  );
});

// ---- The phone's New and More pages (the tab bar links here; on wide screens the header menus do the same) ----

views.get("/new", async (c) => {
  const { account, lang, t, csrf } = await frame(c);
  return c.html(
    <Layout lang={lang} t={t} title={t("new.title")} path="/new" account={account} csrf={csrf}>
      <h1>{t("new.title")}</h1>
      <div class="sheet">
        <NewList t={t} />
      </div>
    </Layout>,
  );
});

views.get("/more", async (c) => {
  const { account, lang, t, csrf } = await frame(c);
  return c.html(
    <Layout lang={lang} t={t} title={t("nav.more")} path="/more" account={account} csrf={csrf}>
      <h1>{t("nav.more")}</h1>
      <div class="sheet">
        <ul class="menu-list">
          <li>
            <a href="/history">{t("nav.history")}</a>
          </li>
        </ul>
      </div>
      <h2>{t("nav.tools")}</h2>
      <div class="sheet">
        <ToolList t={t} id="more-tools" />
      </div>
      <h2>{t("more.account")}</h2>
      <div class="sheet">
        <AccountList t={t} csrf={csrf} name={account.name} />
      </div>
      <h2>{t("nav.language")}</h2>
      <nav class="sheet more-langs" aria-label={t("nav.language")}>
        <LangLinks lang={lang} next="%2Fmore" />
      </nav>
      <p>
        <a href="/help">{t("nav.help")}</a>
      </p>
    </Layout>,
  );
});
