// C10a: navigation, Today, Calendar, History and the entry views (plan §6.1). Read-only pages over existing tables.
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { retakeDate } from "../src/schedule";
import { dayShort, mondayOf, READ_LIMIT, shiftMonth, weekdayOf } from "../src/activity";
import { encryptJson } from "../src/crypt";
import { shiftDay, todayIn } from "../src/journal";
import { MENU_SCRIPT_PATH, STYLESHEET, STYLESHEET_PATH } from "../src/static";
import { ALICE, BOB, Browser, csrfOf, firstSignIn, loc } from "./helpers";

const db = env.DB;
const KEY = env.COACH_DATA_KEY;
const TZ = "Europe/Vienna"; // firstSignIn's zone
const today = () => todayIn(TZ);
let n = 0;
const rid = () => `r${String(++n).padStart(21, "0")}`;

beforeEach(async () => {
  await db.prepare("DELETE FROM accounts").run();
});

const gratitude = async (sub: string, date: string, items: string[], note = "", createdAt = Date.parse(`${date}T19:00:00Z`)) =>
  db.prepare("INSERT INTO gratitude_entries (id, account_id, entry_date, body_enc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(rid(), sub, date, await encryptJson(KEY, sub, "gratitude", { items, note }), createdAt, createdAt)
    .run();

const thought = async (sub: string, ms: number, situation: string, id = rid(), before = 80, after = 30) => {
  const body = { situation, moodsBefore: [{ name: "anxious", rate: before }], thoughts: "t", evidenceFor: "f", evidenceAgainst: "a", balanced: "b", moodsAfter: [{ name: "anxious", rate: after }] };
  await db.prepare("INSERT INTO thought_records (id, account_id, body_enc, mood_before, mood_after, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(id, sub, await encryptJson(KEY, sub, "thought", body), before, after, ms, ms)
    .run();
  return id;
};

const big5 = (sub: string, ms: number, id = rid()) =>
  db.prepare("INSERT INTO big5_results VALUES (?, ?, ?, 'en', 'ipip-bfm-50@1', '[]', 60, 50, 40, 30, 70)").bind(id, sub, ms).run().then(() => id);

const reminder = (sub: string, kind: string, days: number, time: string, o: { email?: number; enabled?: number; label?: string | null } = {}) =>
  db.prepare("INSERT INTO reminders (id, account_id, kind, label, days, time_local, email, enabled, programme) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(rid(), sub, kind, o.label ?? null, days, time, o.email ?? 0, o.enabled ?? 1, kind === "programme" ? "start-4w@1" : null)
    .run();

/** The day panel of the calendar page (what is listed for the chosen day). */
const panel = (html: string) => html.split('class="card day-panel"')[1] ?? "";
const signedIn = async () => {
  const b = new Browser();
  await firstSignIn(b);
  return b;
};
const page = async (b: Browser, path: string) => {
  const r = await b.fetch(path);
  expect(r.status, path).toBe(200);
  return r.text();
};

describe("navigation and the new pages", () => {
  it("signed out: the new pages go to sign-in, / is the start page without the app's menus", async () => {
    const b = new Browser();
    for (const p of ["/calendar", "/history", "/new", "/more"]) {
      const r = await b.fetch(p);
      expect(r.status, p).toBe(303);
      expect(loc(r)).toMatch(/^\/auth\/sign-in\?next=/);
    }
    const home = await page(b, "/");
    expect(home).toContain("Sign in with your Lore Dungeon account");
    expect(home).not.toContain('class="tabs"');
    expect(home).not.toContain(MENU_SCRIPT_PATH);
  });

  it("signed in: the top menus, the phone tab bar and the menu script; the current section is marked", async () => {
    const b = await signedIn();
    const html = await page(b, "/calendar");
    for (const href of ["/", "/calendar", "/history", "/new", "/more", "/journal", "/thoughts/new", "/settings", "/my-data"]) {
      expect(html, href).toContain(`href="${href}"`);
    }
    expect(html).toContain('<a href="/calendar" aria-current="page">Calendar</a>');
    // Readings sits in the top bar and the phone tab bar; My results sits in Tools, under the test (owner, 2026-12-17).
    const bar = html.split('class="primary"')[1]!.split("</nav>")[0]!;
    expect(bar).toContain('<a href="/readings">Readings</a>');
    expect(bar.match(/href="\/results"/g)).toHaveLength(1);
    expect(bar).not.toContain('<a href="/results">My results</a>'); // not as a top-bar link
    expect(html.split('class="tabs"')[1]).toContain('href="/readings"');
    expect(html.split('class="tabs"')[1]).not.toContain('href="/history"');
    // Programmes has its own top-bar menu, one line per programme, then the overview (owner, 2026-12-17).
    expect(bar).toContain('<summary>Programmes</summary><ul class="menu-list"><li><a href="/programme/start-4w"><span class="tool"><span>Starter programme</span></span></a></li><li><a href="/programme/mindful-6w">');
    expect(bar).toContain('<li class="all"><a href="/programme">All programmes</a></li>');
    expect(bar).toContain('<a href="/programme/boundaries-6w"><span class="tool"><span>Boundaries</span></span></a>');
    expect(bar).toContain('<a href="/programme/bigfive-6w"><span class="tool"><span>Know your Big Five</span></span></a>');
    expect(bar).toContain('<a href="/programme/stress-6w"><span class="tool"><span>Everyday stress</span></span></a>');
    expect(bar).toContain('<a href="/programme/emotions-6w"><span class="tool"><span>Emotions</span></span></a>');
    expect(bar).toContain('<a href="/programme/focus-6w"><span class="tool"><span>Focus</span></span></a>');
    expect(bar.split("<summary>Tools</summary>")[1]).not.toContain('href="/programme'); // not in Tools any more
    // History is Calendar's third view: not in the bar or on More; its page marks Calendar.
    expect(bar).not.toContain('href="/history"');
    const hist = await page(b, "/history");
    expect(hist).toContain('<a href="/calendar" aria-current="page">Calendar</a>');
    expect(hist.split('class="tabs"')[1]).toContain('<a href="/calendar" aria-current="page">');
    expect(await page(b, "/programme/mindful-6w")).toContain('<summary class="current">Programmes</summary>');
    const more = await page(b, "/more");
    expect(more).toContain('href="/results"');
    expect(more).not.toContain('<a href="/history">History</a>');
    expect(more).toContain('<span>Mindfulness</span> <span class="hint">6 weeks</span>');
    // The desktop Tools menu has names only; the More page keeps the hints.
    expect(bar).not.toContain('class="hint"');
    expect(more).toContain('class="hint"');
    // Reminders is in Tools, not again in the account menu.
    expect(more.split(`id="more-tools-g1"`)[1]!.match(/href="\/reminders"/g)).toHaveLength(1);
    // Tools is grouped: Write, Grow, Know yourself (each a list named by its heading), then Reminders.
    expect(html).toContain('<span class="group-h" id="tools-g1">Write</span><ul aria-labelledby="tools-g1">');
    expect(html).toContain('aria-labelledby="tools-g3"><li><a href="/test"><span class="tool"><span>Personality test</span>');
    expect(html).toContain('<li class="sub"><a href="/results"><span class="tool"><span>My results</span>');
    expect(more).toContain('<span class="group-h" id="more-tools-g3">Know yourself</span>');
    expect(more.match(/id="tools-g1"/g)).toHaveLength(1);
    const rid1 = await big5(ALICE.sub, Date.now() - 60_000);
    // Results pages belong to Tools; the test page links to them once a test is taken.
    expect(await page(b, `/results/${rid1}`)).toContain('<summary class="current">Tools</summary>');
    expect(await page(b, "/test")).toContain('<a href="/results">My results →</a>');
    expect(await page(b, "/readings")).toContain('<a href="/readings" aria-current="page">Readings</a>');
    expect(html).toContain('action="/auth/sign-out"');
    expect(html).toContain(`<script src="${MENU_SCRIPT_PATH}" defer=""></script>`);
    const js = await b.fetch(MENU_SCRIPT_PATH);
    expect(js.headers.get("content-type")).toContain("text/javascript");
    expect(await page(b, "/more")).toContain('hreflang="de"'); // the language switch on phones
    expect(await page(b, "/new")).toContain('href="/thoughts/new"');
  });

  it("every new page has the crisis box and no inline styles (CSP style-src 'self')", async () => {
    const b = await signedIn();
    const id = await thought(ALICE.sub, Date.now() - 60_000, "Something happened");
    for (const p of ["/", "/calendar", "/history", `/thoughts/${id}`]) {
      const html = await page(b, p);
      expect(html, p).toContain('class="crisis"');
      expect(html, p).not.toMatch(/\sstyle=/);
    }
    expect(STYLESHEET).toContain(".w85{width:85%}");
    expect(STYLESHEET_PATH).toBe("/static/app.v46.css");
    // Phones and narrow windows get the tab bar below 1000px, and one "+ New" (review 2026-12-17).
    expect(STYLESHEET).toContain("@media (max-width:1000px){\n.primary,.top .new-menu,");
    expect(STYLESHEET).toContain("@media (max-width:1000px){.grid-2,"); // one column at the same width
    // The entry pages' Older/Newer bar keeps its one rule; the readings use their own (review 2026-12-17).
    expect(STYLESHEET).not.toMatch(/\.prev-next\{display:grid/);
    expect(STYLESHEET).toContain(".read-nav{display:grid");
    // The reminder email box looks like the text boxes: full width, page font (an iPhone zooms in under 16px).
    expect(STYLESHEET).toContain("input[type=text],input[type=email],input[type=search],textarea{font:inherit;width:100%;");
    // Buttons in a row share its height; plain links in it stay centred (review 2026-12-13).
    expect(STYLESHEET).toContain(".buttons{display:flex;flex-wrap:wrap;gap:12px;align-items:stretch}");
    expect(STYLESHEET).toContain(".buttons>:not(.button):not(form){align-self:center}");
    expect(STYLESHEET).toContain(".top .menu{display:grid;grid-template-rows:auto 0;margin:0}");
  });

  it("Month · Week · History is on all three views, with the current one marked, so each can switch back", async () => {
    const b = await signedIn();
    for (const [p, current] of [["/calendar", "/calendar"], ["/week", "/week"], ["/history", "/history"]] as const) {
      const html = await page(b, p);
      const nav = html.match(/<nav class="switch"[^>]*>([\s\S]*?)<\/nav>/)?.[1] ?? "";
      expect(nav, p).toContain('href="/calendar"');
      expect(nav, p).toContain('href="/week"');
      expect(nav, p).toContain('href="/history"');
      expect(nav.match(/aria-current="true"/g)?.length, p).toBe(1);
      expect(nav, p).toContain(`<a href="${current}" aria-current="true">`);
      expect(nav, p).toContain(">History</a>"); // the list view is History (owner, 2026-12-17)
    }
  });

  it("each tool says what it is for: in the Tools menu, on the phone's More page and under its page heading", async () => {
    const b = await signedIn();
    const more = await page(b, "/more");
    for (const hint of ["Three good things a day", "Nudges at times you pick", "Five big traits, 50 questions", "Your results over time"]) {
      expect(more).toContain(`<span class="hint">${hint}</span>`);
    }
    const pages: [string, string][] = [
      ["/journal", "Three good things a day"],
      ["/thoughts", "Look again at a hard moment"],
      ["/programme", "One small step a day"],
      ["/week", "Look back on your week"],
      ["/test", "Five big traits, 50 questions"],
      ["/results", "Your results over time"],
      ["/reminders", "Nudges at times you pick"],
    ];
    for (const [p, hint] of pages) expect(await page(b, p), p).toContain(`<p class="purpose">${hint}</p>`);
    // Only the start pages: the test's question pages don't repeat it.
    const html = await (await b.fetch("/test")).text();
    const start: Record<string, string> = {};
    for (const m of html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)) start[m[1]!] = m[2]!;
    const q = await b.post("/test", start);
    expect(q.status).toBe(200);
    const qHtml = await q.text();
    expect(qHtml).toContain('name="a1"');
    expect(qHtml).not.toContain('class="purpose"');
  });

  it("works in Hungarian and German", async () => {
    const b = await signedIn();
    await db.prepare("UPDATE accounts SET lang = 'de' WHERE account_id = ?").bind(ALICE.sub).run();
    const de = await page(b, "/");
    expect(de).toContain("Diese Woche");
    expect(de).toContain('<a href="/calendar">Kalender</a>');
    await db.prepare("UPDATE accounts SET lang = 'hu' WHERE account_id = ?").bind(ALICE.sub).run();
    expect(await page(b, "/history")).toContain("Előzmények");
  });
});

describe("Today", () => {
  it("lists today's step, gratitude and today's thought record, with a done count, recent and coming up", async () => {
    const b = await signedIn();
    const d = today();
    // Programme started 2 days ago; today (day 3) not ticked yet; days 1–2 ticked.
    await db.prepare("INSERT INTO programmes (account_id, started_on, done_days) VALUES (?, ?, 3)").bind(ALICE.sub, shiftDay(d, -2)).run();
    await thought(ALICE.sub, Date.now() - 60_000, "Big talk tomorrow");
    await gratitude(ALICE.sub, shiftDay(d, -1), ["<b>Sun</b>", "Tea"]);
    await reminder(ALICE.sub, "checkin", 64, "18:00");
    const html = await page(b, "/");
    expect(html).toContain("Starter programme · day 3"); // short name and day, no task (owner, 2026-12-17)
    expect(html).not.toContain("start programme, day 3:");
    expect(html).toContain("Three good things from today"); // gratitude not written today
    expect(html).toContain("Thought record: Big talk tomorrow");
    expect(html).toContain("1 of 4 done"); // programme, gratitude, the thought record (done), the Big Five test
    expect(html).toContain("Take the Big Five test"); // never taken
    expect(html).toContain("&lt;b&gt;Sun&lt;/b&gt;"); // escaped
    expect(html).not.toContain("<b>Sun</b>");
    expect(html).toContain("and 1 more");
    expect(html).toContain("Weekly check-in");
    expect(html).toContain("in your calendar app");
  });

  it("the Big Five retake shows only when due within a week", async () => {
    const b = await signedIn();
    const d = today();
    await big5(ALICE.sub, Date.parse(`${shiftDay(d, -10)}T12:00:00Z`));
    expect(await page(b, "/")).not.toContain("Big Five test again");
    await db.prepare("DELETE FROM big5_results").run();
    const last = shiftDay(d, -95);
    await big5(ALICE.sub, Date.parse(`${last}T12:00:00Z`));
    const due = retakeDate(last, d);
    expect(due <= shiftDay(d, 7)).toBe(true);
    const html = await page(b, "/");
    expect(html).toContain("Big Five test again");
    expect(html).toContain(`Due ${dayShort(due, "en")}`);
  });

  it("a planned Big Five retake shows on its day in the calendar", async () => {
    const b = await signedIn();
    const taken = shiftDay(today(), -10);
    await big5(ALICE.sub, Date.parse(`${taken}T12:00:00Z`));
    await reminder(ALICE.sub, "big5_retake", 127, "10:00");
    const due = retakeDate(taken, today());
    expect(panel(await page(b, `/calendar?day=${due}`))).toContain("Big Five test again");
    expect(panel(await page(b, `/calendar?day=${shiftDay(due, -1)}`))).not.toContain("Big Five test again");
  });
});

describe("activity data", () => {
  it("dates entries by the account's time zone", async () => {
    const b = await signedIn();
    await db.prepare("UPDATE accounts SET time_zone = 'Pacific/Auckland' WHERE account_id = ?").bind(ALICE.sub).run();
    // 20:00 UTC on 10 June is 08:00 on 11 June in Auckland (UTC+12 in June).
    await thought(ALICE.sub, Date.parse("2026-06-10T20:00:00Z"), "Auckland morning");
    expect(panel(await page(b, "/calendar?day=2026-06-11"))).toContain("Auckland morning");
    expect(panel(await page(b, "/calendar?day=2026-06-10"))).not.toContain("Auckland morning");
    expect(await page(b, "/history?month=2026-06")).toContain(`>${dayShort("2026-06-11", "en")}</h3>`);
  });

  it("never shows another account's entries", async () => {
    const bob = new Browser();
    await firstSignIn(bob, BOB.sub);
    await gratitude(BOB.sub, today(), ["Bob's secret"]);
    const bobThought = await thought(BOB.sub, Date.now() - 60_000, "Bob's thought");
    const b = await signedIn();
    for (const p of ["/", "/calendar", "/history", "/history?type=journal"]) {
      const html = await page(b, p);
      expect(html, p).not.toContain("Bob&#39;s");
    }
    expect((await b.fetch(`/thoughts/${bobThought}`)).status).toBe(404);
    expect((await b.fetch(`/thoughts/${bobThought}/edit`)).status).toBe(404);
  });

  it("an entry that can't be decrypted is listed as such and doesn't break the pages", async () => {
    const b = await signedIn();
    await db.prepare("INSERT INTO thought_records VALUES ('bad-bad-bad-bad-bad-ba', ?, 'v1:broken', 90, 10, ?, ?)").bind(ALICE.sub, Date.now() - 1000, Date.now() - 1000).run();
    for (const p of ["/", "/history", "/calendar"]) expect(await page(b, p), p).toContain("This entry can&#39;t be opened");
    expect(await page(b, "/thoughts/bad-bad-bad-bad-bad-ba")).toContain("can&#39;t be opened right now");
  });

  it("programme: ticked days only; after a stop, no programme reminders are planned", async () => {
    const b = await signedIn();
    const d = today();
    await db.prepare("INSERT INTO programmes (account_id, started_on, done_days, stopped_at) VALUES (?, ?, 5, ?)").bind(ALICE.sub, shiftDay(d, -3), Date.now()).run();
    await reminder(ALICE.sub, "programme", 127, "08:00");
    const html = await page(b, "/history?type=programme");
    expect(html).toContain("4-week start programme, day 1 ticked");
    expect(html).toContain("4-week start programme, day 3 ticked");
    expect(html).not.toContain("4-week start programme, day 2 ticked");
    expect(panel(await page(b, `/calendar?day=${shiftDay(d, 1)}`))).not.toContain("4-week start programme");
    await db.prepare("UPDATE programmes SET stopped_at = NULL").run();
    expect(panel(await page(b, `/calendar?day=${shiftDay(d, 1)}`))).toContain("4-week start programme");
  });

  it("reminders on the days they fall on: weekly days, own labels, not disabled ones, not in the past", async () => {
    const b = await signedIn();
    await reminder(ALICE.sub, "checkin", 64, "18:00", { email: 1 }); // Sundays
    await reminder(ALICE.sub, "gratitude", 127, "20:00", { enabled: 0 });
    await reminder(ALICE.sub, "custom", 1, "09:15", { label: await encryptJson(KEY, ALICE.sub, "reminder", "Call <mum>") }); // Mondays
    const next = shiftMonth(today().slice(0, 7), 1);
    const sunday = shiftDay(`${next}-01`, (6 - weekdayOf(`${next}-01`) + 7) % 7);
    const monday = shiftDay(sunday, 1);
    const sun = panel(await page(b, `/calendar?day=${sunday}`));
    expect(sun).toContain("Weekly check-in");
    expect(sun).toContain("18:00 · by email");
    expect(sun).not.toContain("Gratitude journal");
    const mon = panel(await page(b, `/calendar?day=${monday}`));
    expect(mon).toContain("Call &lt;mum&gt;");
    expect(mon).not.toContain("Weekly check-in");
    // A Sunday in the past has no planned check-in.
    const pastSunday = shiftDay(mondayOf(today()), -1);
    expect(panel(await page(b, `/calendar?day=${pastSunday}`))).not.toContain("Weekly check-in");
  });
});

describe("History", () => {
  it("last 90 days by default, a month on request, older entries behind a link; filters and bad values", async () => {
    const b = await signedIn();
    await gratitude(ALICE.sub, today(), ["Recent thing"]);
    await gratitude(ALICE.sub, "2024-06-15", ["Long ago thing"]);
    const html = await page(b, "/history");
    expect(html).toContain("Recent thing");
    expect(html).not.toContain("Long ago thing");
    expect(html).toContain("Show older entries");
    expect(await page(b, "/history?month=2024-06")).toContain("Long ago thing");
    const bad = await page(b, "/history?type=bogus&month=2024-13&to=nonsense");
    expect(bad).toContain('aria-current="page">All');
    expect(bad).toContain("Recent thing");
    const onlyThoughts = await page(b, "/history?type=thought");
    expect(onlyThoughts).not.toContain("Recent thing");
    expect(onlyThoughts).toContain("Nothing here for this choice.");
    expect(html).toMatch(/Gratitude <span class="count">2<\/span>/);
    // The language switch keeps the filter.
    expect(onlyThoughts).toContain(`href="/lang/hu?next=${encodeURIComponent("/history?type=thought")}"`);
  });

  it("older entries: the link follows the chosen type, and a programme with nothing ticked doesn't count", async () => {
    const b = await signedIn();
    await gratitude(ALICE.sub, "2024-06-15", ["Long ago thing"]);
    await db.prepare("INSERT INTO programmes (account_id, started_on, done_days) VALUES (?, '2024-01-01', 0)").bind(ALICE.sub).run();
    expect(await page(b, "/history?type=journal")).toContain("Show older entries");
    expect(await page(b, "/history?type=thought")).not.toContain("Show older entries");
    expect(await page(b, "/history?type=programme")).not.toContain("Show older entries");
  });

  it("more than the read limit: the page stops at a whole day and the older link carries on from there", async () => {
    const b = await signedIn();
    const now = Date.now();
    const rows = Array.from({ length: READ_LIMIT + 4 }, (_, i) =>
      db.prepare("INSERT INTO thought_records VALUES (?, ?, 'v1:broken', 50, 40, ?, ?)").bind(rid(), ALICE.sub, now - i * 4 * 3_600_000, now - i * 4 * 3_600_000),
    );
    await db.batch(rows);
    const cut = todayIn(TZ, now - (READ_LIMIT - 1) * 4 * 3_600_000);
    const first = await page(b, "/history?type=thought");
    expect(first).not.toContain(`<h3 class="day-h">${dayShort(cut, "en")}</h3>`);
    expect(first).toContain(`<h3 class="day-h">${dayShort(shiftDay(cut, 1), "en")}</h3>`);
    expect(first).toContain(`href="/history?type=thought&amp;to=${cut}"`);
    expect(await page(b, `/history?type=thought&to=${cut}`)).toContain(`<h3 class="day-h">${dayShort(cut, "en")}</h3>`);
  });

  it("behind UTC: a full read that ends in the day before the range doesn't skip that day", async () => {
    const b = await signedIn();
    await db.prepare("UPDATE accounts SET time_zone = 'America/Los_Angeles' WHERE account_id = ?").bind(ALICE.sub).run();
    const t0 = todayIn("America/Los_Angeles");
    const from = shiftDay(t0, -89);
    // One record on local from-1 and the oldest on local from-2 (both inside the query's UTC buffer), the rest in range.
    const rows = [
      db.prepare("INSERT INTO thought_records VALUES (?, ?, 'v1:broken', 50, 40, ?, ?)").bind(rid(), ALICE.sub, Date.parse(`${shiftDay(from, -1)}T20:00:00Z`), 0),
      db.prepare("INSERT INTO thought_records VALUES (?, ?, 'v1:broken', 50, 40, ?, ?)").bind(rid(), ALICE.sub, Date.parse(`${shiftDay(from, -1)}T03:00:00Z`), 0),
      ...Array.from({ length: READ_LIMIT - 2 }, (_, i) => {
        const ms = Date.parse(`${shiftDay(from, 1 + (i % 80))}T20:00:00Z`) + i;
        return db.prepare("INSERT INTO thought_records VALUES (?, ?, 'v1:broken', 50, 40, ?, ?)").bind(rid(), ALICE.sub, ms, ms);
      }),
    ];
    await db.batch(rows);
    const html = await page(b, "/history?type=thought");
    expect(html).toContain(`href="/history?type=thought&amp;to=${shiftDay(from, -1)}"`);
  });
});

describe("entry views", () => {
  it("a thought record opens read only; Older / Newer reach two records saved in the same millisecond", async () => {
    const b = await signedIn();
    const ms = Date.now() - 60_000;
    const a = await thought(ALICE.sub, ms, "First", "AAAAAAAAAAAAAAAAAAAAAA", 90, 20);
    const z = await thought(ALICE.sub, ms, "Second", "BBBBBBBBBBBBBBBBBBBBBB", 50, 40);
    const first = await page(b, `/thoughts/${a}`);
    expect(first).toContain(`href="/thoughts/${z}" rel="next"`);
    expect(first).not.toContain('rel="prev"');
    expect(first).toContain("2 of 2");
    expect(first).toContain('<span class="bar before w90"></span><span class="bar after w20"></span>');
    expect(first).toContain('href="/history?type=thought"');
    expect(first).not.toContain("<textarea");
    const second = await page(b, `/thoughts/${z}`);
    expect(second).toContain(`href="/thoughts/${a}" rel="prev"`);
    expect(second).toContain("1 of 2");
    expect(second).toContain("On average the strongest feeling went down by 40 points.");
    // The entry's text stays out of the tab title (browser history, sync).
    expect(first.match(/<title>[^<]*<\/title>/)?.[0]).not.toContain("First");
  });

  it("Delete on the view goes to the form's delete button, which deletes", async () => {
    const b = await signedIn();
    const id = await thought(ALICE.sub, Date.now() - 60_000, "Delete me");
    expect(await page(b, `/thoughts/${id}`)).toContain(`href="/thoughts/${id}/edit#delete"`);
    const form = await b.fetch(`/thoughts/${id}/edit`);
    const html = await form.clone().text();
    expect(html).toContain(`action="/thoughts/${id}/delete" id="delete"`);
    const gone = await b.post(`/thoughts/${id}/delete`, { _csrf: await csrfOf(form) });
    expect(loc(gone)).toBe("/thoughts?deleted=1");
    expect((await b.fetch(`/thoughts/${id}`)).status).toBe(404);
  });

  it("editing is on /edit; a save comes back to the view; an interrupted edit comes back to the form", async () => {
    const b = await signedIn();
    const id = await thought(ALICE.sub, Date.now() - 60_000, "Edit me");
    const form = await b.fetch(`/thoughts/${id}/edit`);
    const csrf = await csrfOf(form.clone());
    expect(await form.text()).toContain("Edit me</textarea>");
    const fields = { _csrf: csrf, situation: "Edited", beforeName1: "sad", beforeRate1: "50" };
    const saved = await b.post(`/thoughts/${id}`, fields);
    expect(loc(saved)).toBe(`/thoughts/${id}?saved=1`);
    expect(await page(b, loc(saved))).toContain("<h1>Edited</h1>");
    await db.prepare("UPDATE sessions SET created_at = created_at - 86400001").run();
    const late = await b.post(`/thoughts/${id}`, fields);
    expect(loc(late)).toBe(`/auth/sign-in?next=${encodeURIComponent(`/thoughts/${id}/edit?interrupted=1`)}&silent=1`);
  });

  it("gratitude days and Big Five results have the breadcrumb and Older / Newer entries", async () => {
    const b = await signedIn();
    const d = today();
    for (const x of [-9, -5, -1]) await gratitude(ALICE.sub, shiftDay(d, x), [`day ${x}`]);
    const mid = await page(b, `/journal/${shiftDay(d, -5)}`);
    expect(mid).toContain(`href="/journal/${shiftDay(d, -9)}" rel="prev"`);
    expect(mid).toContain(`href="/journal/${shiftDay(d, -1)}" rel="next"`);
    expect(mid).toContain('href="/history?type=journal"');
    const r1 = await big5(ALICE.sub, Date.now() - 86_400_000 * 100);
    const r2 = await big5(ALICE.sub, Date.now() - 86_400_000);
    const res = await page(b, `/results/${r1}`);
    expect(res).toContain(`href="/results/${r2}" rel="next"`);
    expect(res).toContain('href="/history?type=test"');
  });

  it("Older / Newer on gratitude days and results skip another account's entries", async () => {
    const bob = new Browser();
    await firstSignIn(bob, BOB.sub);
    const b = await signedIn();
    const d = today();
    await gratitude(ALICE.sub, shiftDay(d, -6), ["a"]);
    await gratitude(BOB.sub, shiftDay(d, -4), ["b"]);
    await gratitude(ALICE.sub, shiftDay(d, -2), ["c"]);
    await gratitude(BOB.sub, shiftDay(d, -1), ["d"]);
    const day = await page(b, `/journal/${shiftDay(d, -2)}`);
    expect(day).toContain(`href="/journal/${shiftDay(d, -6)}" rel="prev"`);
    expect(day).not.toContain('rel="next"');
    const now = Date.now();
    const a1 = await big5(ALICE.sub, now - 86_400_000 * 30);
    await big5(BOB.sub, now - 86_400_000 * 20);
    const a2 = await big5(ALICE.sub, now - 86_400_000 * 10);
    await big5(BOB.sub, now - 86_400_000 * 5);
    const res = await page(b, `/results/${a2}`);
    expect(res).toContain(`href="/results/${a1}" rel="prev"`);
    expect(res).not.toContain('rel="next"');
  });
});
