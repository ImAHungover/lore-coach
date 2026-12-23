import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { encryptJson } from "../src/crypt";
import { shiftDay, todayIn } from "../src/journal";
import { PROGRAMME_SOURCE_SHA256, START } from "../src/programme-data";
import { DAY_TOOLS } from "../src/programme";
import { mondayOf } from "../src/week";
import { parseProgramme } from "../tools/programme-parser.mjs";
import enMd from "../content/en/programmes/start-4w.md?raw";
import huMd from "../content/hu/programmes/start-4w.md?raw";
import deMd from "../content/de/programmes/start-4w.md?raw";
import enMind from "../content/en/programmes/mindful-6w.md?raw";
import huMind from "../content/hu/programmes/mindful-6w.md?raw";
import deMind from "../content/de/programmes/mindful-6w.md?raw";
import enBound from "../content/en/programmes/boundaries-6w.md?raw";
import huBound from "../content/hu/programmes/boundaries-6w.md?raw";
import deBound from "../content/de/programmes/boundaries-6w.md?raw";
import enBig from "../content/en/programmes/bigfive-6w.md?raw";
import huBig from "../content/hu/programmes/bigfive-6w.md?raw";
import deBig from "../content/de/programmes/bigfive-6w.md?raw";
import enStress from "../content/en/programmes/stress-6w.md?raw";
import enEmo from "../content/en/programmes/emotions-6w.md?raw";
import enFocus from "../content/en/programmes/focus-6w.md?raw";
import huStress from "../content/hu/programmes/stress-6w.md?raw";
import huEmo from "../content/hu/programmes/emotions-6w.md?raw";
import huFocus from "../content/hu/programmes/focus-6w.md?raw";
import deStress from "../content/de/programmes/stress-6w.md?raw";
import deEmo from "../content/de/programmes/emotions-6w.md?raw";
import deFocus from "../content/de/programmes/focus-6w.md?raw";
import { ALICE, Browser, csrfOf, firstSignIn, loc } from "./helpers";

const db = env.DB;
const KEY = env.COACH_DATA_KEY;
const TZ = "Europe/Vienna"; // the test account's zone (firstSignIn)
const DAYS = START.days;
const programmeText = START.text;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

beforeEach(async () => {
  await db.prepare("DELETE FROM accounts").run();
});

describe("programme texts (built from content/)", () => {
  it("the built data comes from exactly the Markdown in content/", async () => {
    const sha = async (t: string) =>
      [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const files = async (start: string, mind: string, bound: string, big: string, stress: string, emo: string, focus: string) =>
      sha(`start-4w\n${start}\nmindful-6w\n${mind}\nboundaries-6w\n${bound}\nbigfive-6w\n${big}\nstress-6w\n${stress}\nemotions-6w\n${emo}\nfocus-6w\n${focus}\n`);
    expect(PROGRAMME_SOURCE_SHA256).toEqual({
      en: await files(enMd, enMind, enBound, enBig, enStress, enEmo, enFocus),
      hu: await files(huMd, huMind, huBound, huBig, huStress, huEmo, huFocus),
      de: await files(deMd, deMind, deBound, deBig, deStress, deEmo, deFocus),
    });
  });

  it("each language has a welcome, 4 weeks of 7 tasks with a title and intro, and a finished text", () => {
    for (const l of ["en", "hu", "de"] as const) {
      const p = programmeText(l);
      expect(p.welcome).toBeTruthy();
      expect(p.finished).toBeTruthy();
      expect(p.weeks.map((w) => w.tasks.length)).toEqual([7, 7, 7, 7]);
      for (const w of p.weeks) expect([l, !!w.title, !!w.intro]).toEqual([l, true, true]);
    }
  });

  it("the parser fails loudly on broken files", () => {
    const err = (text: string) => {
      try {
        parseProgramme(text, "en", 4, "start-4w.md");
        return "no error";
      } catch (e) {
        return (e as Error).message;
      }
    };
    const edit = (from: string, to: string) => {
      expect(enMd).toContain(from);
      return enMd.replace(from, to);
    };
    const cases: [string, string, RegExp][] = [
      ["missing task", edit("7. Look back: which thought came up most often this week?\n", ""), /3 has 6 of 7 tasks|6 of 7/],
      ["eighth task", edit("7. Look back: which thought came up most often this week?", "7. Look back: which thought came up most often this week?\n8. Extra."), /expected task 8|found 8/],
      ["tasks out of order", edit("2. Read your results.", "3. Read your results."), /expected task 2/],
      ["renamed week heading", edit("## Week 2: Gratitude", "## Week Two: Gratitude"), /expected "## Week 2: <title>"/],
      ["stray line after tasks", edit("## Week 3: Thoughts", "TODO\n\n## Week 3: Thoughts"), /belongs nowhere/],
      ["list in the welcome", edit("## Week 1: Know yourself", "- a bullet\n\n## Week 1: Know yourself").replace(/## Welcome\n\n/, "## Welcome\n\n- a bullet\n"), /list item outside a week/],
      ["missing finished", enMd.slice(0, enMd.indexOf("## Finished")), /missing "## Finished"/],
      ["quote inside", edit("## Week 2: Gratitude", "> note\n## Week 2: Gratitude"), /unexpected/],
    ];
    for (const [name, text, want] of cases) expect([name, err(text)]).toEqual([name, expect.stringMatching(want)]);
    expect(err(enMd)).toBe("no error");
  });
});

const row = () =>
  db.prepare("SELECT * FROM programmes WHERE account_id = ?").bind(ALICE.sub).first<{ started_on: string; done_days: number; finished_at: number | null; stopped_at: number | null }>();
const startedDaysAgo = (n: number) =>
  db.prepare("UPDATE programmes SET started_on = ? WHERE account_id = ?").bind(shiftDay(todayIn(TZ), -n), ALICE.sub).run();

async function post(b: Browser, path: string, fields: Record<string, string> = {}, origin?: string) {
  const csrf = await csrfOf(await b.fetch("/programme"));
  return b.post(path, { _csrf: csrf, ...fields }, origin);
}

describe("4-week programme (C7)", () => {
  it("not started: the welcome and a start button; nothing stored until you start", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const html = await (await b.fetch("/programme/start-4w")).text();
    expect(html).toContain(esc(programmeText("en").welcome));
    expect(html).toContain("Start the programme today");
    expect(html).toContain('class="crisis"');
    expect(await row()).toBeNull();
  });

  it("start: day 1 shows week 1, today's task and the week's tool; tick and untick today", async () => {
    const b = new Browser();
    await firstSignIn(b);
    expect(loc(await post(b, "/programme/start-4w/start"))).toBe("/programme/start-4w");
    expect(await row()).toMatchObject({ started_on: todayIn(TZ), done_days: 0 });
    const html = await (await b.fetch("/programme/start-4w")).text();
    expect(html).toContain("Day 1 of 28 · 0 done");
    expect(html).toContain(`Week 1: ${programmeText("en").weeks[0]!.title}`);
    expect(html).toContain(esc(programmeText("en").weeks[0]!.tasks[0]!));
    expect(html).toContain('href="/test">Take the test'); // day 1's task is the test
    expect(html).toContain('<span class="sr-only"> (Day 1)</span>');
    await post(b, "/programme/start-4w/tick", { day: "1", done: "1" });
    expect((await row())!.done_days).toBe(1);
    expect(await (await b.fetch("/programme/start-4w")).text()).toContain("Day 1 of 28 · 1 done");
    await post(b, "/programme/start-4w/tick", { day: "1", done: "0" });
    expect((await row())!.done_days).toBe(0);
  });

  it("every day links to a page that opens; week 4 leads to a reminder, a goal, the values check and the shield", async () => {
    const b = new Browser();
    await firstSignIn(b);
    expect(DAY_TOOLS).toHaveLength(DAYS);
    for (const href of new Set(DAY_TOOLS.map((t) => t.href))) expect([href, (await b.fetch(href)).status]).toEqual([href, 200]);
    await post(b, "/programme/start-4w/start");
    const want: [number, string][] = [[5, 'href="/values/choose">Choose your values'], [24, 'href="/reminders">Set a reminder'],
      [25, 'href="/goals/new">Set a goal'], [26, 'href="/values">Open your values'], [28, 'href="/shield">Open your shield']];
    for (const [day, link] of want) {
      await startedDaysAgo(day - 1);
      expect([day, (await (await b.fetch("/programme/start-4w")).text()).includes(link)]).toEqual([day, true]);
    }
  });

  it("only today and earlier days can be ticked; bad days are refused", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await post(b, "/programme/start-4w/start");
    for (const d of ["2", "0", "29", "x", "-1"]) expect([d, (await post(b, "/programme/start-4w/tick", { day: d, done: "1" })).status]).toEqual([d, 400]);
    await startedDaysAgo(9); // today is day 10: week 2
    const html = await (await b.fetch("/programme/start-4w")).text();
    expect(html).toContain(`Week 2: ${programmeText("en").weeks[1]!.title}`);
    expect(html).toContain("<details><summary>Week 1:");
    expect(html).toContain('href="/journal">Open the gratitude journal');
    await post(b, "/programme/start-4w/tick", { day: "3", done: "1" });
    await post(b, "/programme/start-4w/tick", { day: "10", done: "1" });
    expect((await row())!.done_days).toBe(4 + 512);
    expect((await post(b, "/programme/start-4w/tick", { day: "11", done: "1" })).status).toBe(400);
  });

  it("a second start while running changes nothing; stop, then start again from today", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await post(b, "/programme/start-4w/start");
    await startedDaysAgo(3);
    await post(b, "/programme/start-4w/tick", { day: "2", done: "1" });
    await post(b, "/programme/start-4w/start");
    expect(await row()).toMatchObject({ started_on: shiftDay(todayIn(TZ), -3), done_days: 2 });
    expect(loc(await post(b, "/programme/start-4w/stop"))).toBe("/programme/start-4w?stopped=1");
    expect((await row())!.stopped_at).toBeGreaterThan(0);
    const stopped = await (await b.fetch("/programme/start-4w?stopped=1")).text();
    expect(stopped).toContain("The programme is stopped.");
    expect(stopped).toContain("Start again from today");
    expect((await post(b, "/programme/start-4w/tick", { day: "1", done: "1" })).status).toBe(303);
    expect((await row())!.done_days).toBe(2); // no ticking while stopped
    await post(b, "/programme/start-4w/start");
    expect(await row()).toMatchObject({ started_on: todayIn(TZ), done_days: 0, stopped_at: null, finished_at: null });
  });

  it("after 28 days: the finished text, finished once, and start again", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await post(b, "/programme/start-4w/start");
    await post(b, "/programme/start-4w/tick", { day: "1", done: "1" });
    await startedDaysAgo(DAYS);
    const html = await (await b.fetch("/programme/start-4w")).text();
    expect(html).toContain(esc(programmeText("en").finished));
    expect(html).toContain("You ticked off 1 of 28 days.");
    const first = (await row())!.finished_at;
    expect(first).toBeGreaterThan(0);
    await b.fetch("/programme/start-4w");
    expect((await row())!.finished_at).toBe(first);
    await post(b, "/programme/start-4w/start");
    expect(await row()).toMatchObject({ started_on: todayIn(TZ), finished_at: null });
  });

  it("needs sign-in, same origin and the form token", async () => {
    expect((await new Browser().fetch("/programme")).status).toBe(303);
    const b = new Browser();
    await firstSignIn(b);
    expect((await b.post("/programme/start-4w/start", { _csrf: "x" })).status).toBe(403);
    expect((await post(b, "/programme/start-4w/start", {}, "https://evil.example")).status).toBe(403);
    expect(await row()).toBeNull();
  });

  it("in Hungarian the tasks are the Hungarian texts", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await b.fetch("/lang/hu?next=/");
    await post(b, "/programme/start-4w/start");
    const html = await (await b.fetch("/programme/start-4w")).text();
    expect(html).toContain(esc(programmeText("hu").weeks[0]!.tasks[0]!));
    expect(html).toContain("1. nap / 28");
  });
});

describe("C7 review fixes", () => {
  it("ticking says the state wanted: a double click or a second tab never unticks", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await post(b, "/programme/start-4w/start");
    const csrf = await csrfOf(await b.fetch("/programme"));
    const tick = () => b.post("/programme/start-4w/tick", { _csrf: csrf, day: "1", done: "1" });
    await Promise.all([tick(), tick()]);
    expect((await row())!.done_days).toBe(1);
    await tick();
    expect((await row())!.done_days).toBe(1);
    await b.post("/programme/start-4w/tick", { _csrf: csrf, day: "1", done: "0" });
    await b.post("/programme/start-4w/tick", { _csrf: csrf, day: "1", done: "0" });
    expect((await row())!.done_days).toBe(0);
    expect((await b.post("/programme/start-4w/tick", { _csrf: csrf, day: "1" })).status).toBe(400);
    expect((await b.post("/programme/start-4w/tick", { _csrf: csrf, day: "1", done: "toggle" })).status).toBe(400);
  });

  it("the last day (bit 28) sets and clears", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await post(b, "/programme/start-4w/start");
    await startedDaysAgo(DAYS - 1);
    await post(b, "/programme/start-4w/tick", { day: "28", done: "1" });
    expect((await row())!.done_days).toBe(2 ** 27);
    await post(b, "/programme/start-4w/tick", { day: "28", done: "0" });
    expect((await row())!.done_days).toBe(0);
  });

  it("a start date in the future (time zone moved west) is day 1 and day 1 can be ticked", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await post(b, "/programme/start-4w/start");
    await startedDaysAgo(-1);
    expect(await (await b.fetch("/programme/start-4w")).text()).toContain("Day 1 of 28");
    expect((await post(b, "/programme/start-4w/tick", { day: "1", done: "1" })).status).toBe(303);
    expect((await row())!.done_days).toBe(1);
  });

  it("the programme page's markup: no toggle state, a hidden 'done' word, the buttons in a div", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await post(b, "/programme/start-4w/start");
    await post(b, "/programme/start-4w/tick", { day: "1", done: "1" });
    const html = await (await b.fetch("/programme/start-4w")).text();
    expect(html).not.toContain("aria-pressed");
    expect(html).toContain('<span aria-hidden="true">✓ </span><span class="sr-only">done: </span>');
    expect(html).toContain('<div class="buttons"><form method="post" action="/programme/start-4w/tick"');
  });

  it("week 4 asks for a reminder only on the day that links to the reminders page", () => {
    for (const l of ["en", "hu", "de"] as const) {
      const days = programmeText(l).weeks[3]!.tasks.map((task, i) => (/remind|emlékeztet|erinner/i.test(task) ? 22 + i : 0)).filter(Boolean);
      expect([l, days]).toEqual([l, [24]]);
    }
    expect(DAY_TOOLS[23]!.href).toBe("/reminders");
  });
});

describe("your week (C7)", () => {
  it("mondayOf", () => {
    expect(mondayOf("2026-12-03")).toBe("2026-11-30"); // Thursday
    expect(mondayOf("2026-11-30")).toBe("2026-11-30"); // Monday
    expect(mondayOf("2026-12-06")).toBe("2026-11-30"); // Sunday
  });

  it("shows only this week's entries, records, tests and programme days, in the account's time zone; stores nothing", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const monday = mondayOf(todayIn(TZ));
    const g = async (date: string, item: string) =>
      db.prepare("INSERT INTO gratitude_entries VALUES (?, ?, ?, ?, 1, 1)").bind(`g-${date}`, ALICE.sub, date, await encryptJson(KEY, ALICE.sub, "gratitude", { items: [item], note: "" })).run();
    await g(monday, "In this week");
    await g(shiftDay(monday, -1), "Last Sunday");
    // A thought record at 23:30 UTC on last Sunday is already Monday 00:30 in Vienna: it belongs to this week.
    const sundayLate = Date.parse(`${shiftDay(monday, -1)}T23:30:00Z`);
    await db.prepare("INSERT INTO thought_records VALUES ('tw-tw-tw-tw-tw-tw-tw-t', ?, ?, 70, 30, ?, ?)").bind(ALICE.sub, await encryptJson(KEY, ALICE.sub, "thought", { situation: "Late Sunday in UTC" }), sundayLate, sundayLate).run();
    const before = await db.prepare("SELECT (SELECT COUNT(*) FROM gratitude_entries) + (SELECT COUNT(*) FROM thought_records) + (SELECT COUNT(*) FROM programmes) AS n").first<{ n: number }>();
    const html = await (await b.fetch("/week")).text();
    expect(html).toContain("In this week");
    expect(html).not.toContain("Last Sunday");
    expect(html).toContain("Late Sunday in UTC");
    expect(html).toContain("strongest feeling 70 → 30");
    expect(html).toContain('class="crisis"');
    expect(html).toContain("What went well this week");
    const after = await db.prepare("SELECT (SELECT COUNT(*) FROM gratitude_entries) + (SELECT COUNT(*) FROM thought_records) + (SELECT COUNT(*) FROM programmes) AS n").first<{ n: number }>();
    expect(after).toEqual(before);
    const last = await (await b.fetch(`/week?start=${shiftDay(monday, -7)}`)).text();
    expect(last).toContain("Last Sunday");
    expect(last).not.toContain("In this week");
    expect(last).toContain(`href="/week?start=${monday}"`);
  });

  it("a bad, future or non-Monday start shows this week; no 'next week' past this one", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const monday = mondayOf(todayIn(TZ));
    for (const s of ["nonsense", shiftDay(monday, 7), shiftDay(monday, 1), "1999-01-04", "2026-11-00", "2026-13-01", "2026-00-10"]) {
      expect([s, (await b.fetch(`/week?start=${s}`)).status]).toEqual([s, 200]);
      const html = await (await b.fetch(`/week?start=${s}`)).text();
      expect([s, html.includes(`href="/week?start=${shiftDay(monday, -7)}"`)]).toEqual([s, true]);
      expect([s, html.includes("Next week")]).toEqual([s, false]);
    }
  });

  it("counts this week's programme days", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const today = todayIn(TZ);
    await db.prepare("INSERT INTO programmes (account_id, started_on, done_days) VALUES (?, ?, 1)").bind(ALICE.sub, today).run();
    expect(await (await b.fetch("/week")).text()).toContain("4-week start programme: 1 of 1 days ticked off this week.");
  });

  it("days after a stop don't count as missed", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const today = todayIn(TZ);
    const monday = mondayOf(today);
    // started this Monday, Monday ticked, stopped on Monday (local): only Monday counts this week.
    const stop = Date.parse(`${monday}T10:00:00Z`);
    await db.prepare("INSERT INTO programmes (account_id, started_on, done_days, stopped_at) VALUES (?, ?, 1, ?)").bind(ALICE.sub, monday, stop).run();
    expect(await (await b.fetch("/week")).text()).toContain("4-week start programme: 1 of 1 days ticked off this week.");
  });

  it("home links to the programme and the week", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const html = await (await b.fetch("/")).text();
    expect(html).toContain('href="/programme"');
    expect(html).toContain('href="/week"');
  });
});
