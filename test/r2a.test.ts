// R2a: the programmes engine (plan §6.5): several programmes at once, 6 weeks (42 days), reminders per programme.
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encryptText } from "../src/crypt";
import { shiftDay, todayIn } from "../src/journal";
import { setSenderForTests, type Mail } from "../src/mail";
import { runReminders } from "../src/mail-cron";
import { countDone, isDone, MAX_DAYS, programmeBySlug, PROGRAMMES, START } from "../src/programme-data";
import { readingOf } from "../src/readings-data";
import { LANGS, translator, type MsgKey } from "../src/i18n";
import { parseProgramme } from "../tools/programme-parser.mjs";
import enMind from "../content/en/programmes/mindful-6w.md?raw";
import { ALICE, Browser, csrfOf, firstSignIn, loc } from "./helpers";

const db = env.DB;
const TZ = "Europe/Vienna"; // the test account's zone (firstSignIn)
const MIND = programmeBySlug("mindful-6w")!;

let outbox: Mail[] = [];
beforeEach(async () => {
  await db.prepare("DELETE FROM accounts").run();
  outbox = [];
  setSenderForTests(async (_env, m) => {
    outbox.push(m);
  });
});
afterEach(() => setSenderForTests(null));

const row = (id: string) =>
  db.prepare("SELECT * FROM programmes WHERE account_id = ? AND programme = ?").bind(ALICE.sub, id).first<{ started_on: string; done_days: number; stopped_at: number | null }>();
const startedDaysAgo = (id: string, n: number) =>
  db.prepare("UPDATE programmes SET started_on = ? WHERE account_id = ? AND programme = ?").bind(shiftDay(todayIn(TZ), -n), ALICE.sub, id).run();

async function post(b: Browser, path: string, fields: Record<string, string> = {}) {
  const csrf = await csrfOf(await b.fetch("/programme"));
  return b.post(path, { _csrf: csrf, ...fields });
}

describe("programme texts (R2a)", () => {
  it.each([
    ["mindful-6w", ["mindful-breath", "mindful-body", "mindful-thoughts", "mindful-pause", "mindful-everyday", "mindful-kindness"]],
    ["boundaries-6w", ["bound-what", "bound-needs", "bound-styles", "bound-no", "bound-ask", "bound-close"]],
    ["bigfive-6w", ["big5-extraversion", "big5-agreeableness", "big5-conscientiousness", "big5-stability", "big5-intellect", "big5-together"]],
    ["stress-6w", ["stress-what", "stress-body", "stress-worry", "stress-control", "stress-rest", "stress-plan"]],
    ["emotions-6w", ["emo-name", "emo-urge", "emo-anger", "emo-sad", "emo-good", "emo-share"]],
    ["focus-6w", ["focus-where", "focus-one", "focus-phone", "focus-block", "focus-start", "focus-keep"]],
  ])("%s: 6 weeks of 7 practices, each week opening with a reading that exists, in every language", (slug, want) => {
    const p = programmeBySlug(slug)!;
    expect(p.days).toBe(42);
    expect(p.catchups).toBe(true);
    expect(MAX_DAYS).toBe(42);
    for (const l of ["en", "hu", "de"] as const) {
      const text = p.text(l);
      expect(text.weeks.map((w) => w.tasks.length)).toEqual([7, 7, 7, 7, 7, 7]);
      expect([l, text.weeks.map((w) => w.reading)]).toEqual([l, want]);
      // Day 1 of each week names its reading by the reading's own title.
      for (const w of text.weeks) expect([l, w.tasks[0]!.includes(readingOf(l, w.reading!)!.title)]).toEqual([l, true]);
      // ... and its reading time, as built from the reading's length.
      for (const w of text.weeks) expect([l, w.reading, w.tasks[0]!.includes(` ${readingOf(l, w.reading!)!.minutes} `)]).toEqual([l, w.reading, true]);
    }
  });

  it("every programme has its name, short name and line in every language", () => {
    for (const l of LANGS)
      for (const p of PROGRAMMES)
        for (const k of ["name", "short", "line"])
          expect([l, p.slug, k, !!translator(l)(`programme.${k}.${p.slug}` as MsgKey)]).toEqual([l, p.slug, k, true]);
  });

  it("Know your Big Five: day 2 of weeks 1–5 opens the results, every other day the week's reading", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await post(b, "/programme/bigfive-6w/start");
    const today = async (day: number) => {
      await startedDaysAgo("bigfive-6w@1", day - 1);
      return (await (await b.fetch("/programme/bigfive-6w")).text()).split('class="today-task"')[1]!.split("</div>")[0]!;
    };
    for (const d of [2, 9, 16, 23, 30]) expect([d, await today(d)]).toEqual([d, expect.stringContaining('href="/results"')]);
    expect(await today(1)).toContain('href="/readings/big5-extraversion"');
    expect(await today(37)).toContain('href="/readings/big5-together"'); // week 6 looks at the whole, not one trait
  });

  it("Stress in everyday life: the thought record and the reminder open on the day whose task asks for them", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await post(b, "/programme/stress-6w/start");
    const today = async (day: number) => {
      await startedDaysAgo("stress-6w@1", day - 1);
      return (await (await b.fetch("/programme/stress-6w")).text()).split('class="today-task"')[1]!.split("</div>")[0]!;
    };
    const thought = await today(18);
    expect(thought).toContain('href="/thoughts/new"');
    expect(thought).toContain("in a thought record");
    const reminder = await today(40);
    expect(reminder).toContain('href="/reminders"');
    expect(reminder).toContain("set a reminder");
    for (const [d, slug] of [[1, "stress-what"], [17, "stress-worry"], [19, "stress-worry"], [41, "stress-plan"]] as const)
      expect([d, await today(d)]).toEqual([d, expect.stringContaining(`href="/readings/${slug}"`)]);
  });

  it("Emotions: the thought record, the gratitude journal and the reminder open on the day whose task asks for them", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await post(b, "/programme/emotions-6w/start");
    const today = async (day: number) => {
      await startedDaysAgo("emotions-6w@1", day - 1);
      return (await (await b.fetch("/programme/emotions-6w")).text()).split('class="today-task"')[1]!.split("</div>")[0]!;
    };
    for (const [d, href, words] of [[18, "/thoughts/new", "in a thought record"], [32, "/journal", "in your gratitude journal"], [40, "/reminders", "set a reminder"]] as const) {
      const task = await today(d);
      expect([d, task]).toEqual([d, expect.stringContaining(`href="${href}`)]);
      expect([d, task]).toEqual([d, expect.stringContaining(words)]);
    }
    // The other languages keep these tasks on the same days.
    for (const [l, thought, journal, reminder] of [["hu", "Gondolatnapló", "Hálanapló", "emlékeztető"], ["de", "Gedankenprotokoll", "Dankbarkeitstagebuch", "Erinnerung"]] as const) {
      const w = programmeBySlug("emotions-6w")!.text(l).weeks;
      expect([w[2]!.tasks[3], w[4]!.tasks[3], w[5]!.tasks[4]]).toEqual([expect.stringContaining(thought), expect.stringContaining(journal), expect.stringContaining(reminder)]);
    }
    for (const [d, slug] of [[1, "emo-name"], [17, "emo-anger"], [31, "emo-good"], [33, "emo-good"], [41, "emo-share"]] as const)
      expect([d, await today(d)]).toEqual([d, expect.stringContaining(`href="/readings/${slug}"`)]);
  });

  it("Focus: the reminder and the thought record open on the day whose task asks for them, in every language", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await post(b, "/programme/focus-6w/start");
    const today = async (day: number) => {
      await startedDaysAgo("focus-6w@1", day - 1);
      return (await (await b.fetch("/programme/focus-6w")).text()).split('class="today-task"')[1]!.split("</div>")[0]!;
    };
    expect(await today(25)).toContain('href="/reminders"');
    expect(await today(32)).toContain('href="/thoughts/new"');
    for (const [l, reminder, thought] of [["en", "set a reminder", "in a thought record"], ["hu", "emlékeztető", "Gondolatnapló"], ["de", "Erinnerung", "Gedankenprotokoll"]] as const) {
      const w = programmeBySlug("focus-6w")!.text(l).weeks;
      expect([w[3]!.tasks[3], w[4]!.tasks[3]]).toEqual([expect.stringContaining(reminder), expect.stringContaining(thought)]);
    }
    for (const [d, slug] of [[1, "focus-where"], [24, "focus-block"], [26, "focus-block"], [31, "focus-start"], [40, "focus-keep"]] as const)
      expect([d, await today(d)]).toEqual([d, expect.stringContaining(`href="/readings/${slug}"`)]);
  });

  it("Mindfulness: the thought record and the reminder open on the day whose task asks for them", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await post(b, "/programme/mindful-6w/start");
    for (const [day, href, words] of [[20, "/thoughts/new", "in a thought record"], [41, "/reminders", "set a reminder"], [19, "/readings/mindful-thoughts", "8 minutes"]] as const) {
      await startedDaysAgo(MIND.id, day - 1);
      const task = (await (await b.fetch("/programme/mindful-6w")).text()).split('class="today-task"')[1]!.split("</div>")[0]!;
      expect([day, task]).toEqual([day, expect.stringContaining(`href="${href}`)]);
      expect([day, task]).toEqual([day, expect.stringContaining(words)]);
    }
  });

  it("tool days ask for the same tool in Hungarian and German", () => {
    const words = { hu: { thought: /gondolatnapló/i, reminder: /emlékeztető/, results: /Big Five eredményeid/ }, de: { thought: /Gedankenprotokoll/, reminder: /Erinnerung/, results: /Big-Five-Ergebnissen/ } };
    for (const l of ["hu", "de"] as const)
      for (const [slug, day, tool] of [["mindful-6w", 20, "thought"], ["mindful-6w", 41, "reminder"], ["stress-6w", 18, "thought"], ["stress-6w", 40, "reminder"], ...[2, 9, 16, 23, 30].map((d) => ["bigfive-6w", d, "results"] as const)] as const) {
        const task = programmeBySlug(slug)!.text(l).weeks[Math.floor((day - 1) / 7)]!.tasks[(day - 1) % 7]!;
        expect([l, slug, day, task]).toEqual([l, slug, day, expect.stringMatching(words[l][tool])]);
      }
  });

  it("the welcomes of the newer programmes name the emergency number and the helpline list, in every language", () => {
    for (const slug of ["bigfive-6w", "stress-6w", "emotions-6w", "focus-6w"])
      for (const l of ["en", "hu", "de"] as const) {
        const { welcome } = programmeBySlug(slug)!.text(l);
        expect([slug, l, JSON.stringify(welcome)]).toEqual([slug, l, expect.stringMatching(/112.*findahelpline\.com/s)]);
      }
  });

  it("the parser takes one reading per week, never two", () => {
    expect(() => parseProgramme(enMind, "en", 6, "m.md")).not.toThrow();
    const two = enMind.replace("- reading: mindful-breath", "- reading: mindful-breath\n- reading: mindful-body");
    expect(() => parseProgramme(two, "en", 6, "m.md")).toThrow(/a second reading/);
    expect(() => parseProgramme(enMind, "en", 4, "m.md")).toThrow(/unexpected heading|expected "## Finished"/);
  });

  it("day bits past 32 days are read by arithmetic", () => {
    const mask = 2 ** 32 + 2 ** 41 + 1;
    expect([1, 2, 33, 42].map((d) => isDone(mask, d))).toEqual([true, false, true, true]);
    expect(countDone(mask, 42)).toBe(3);
  });
});

describe("several programmes at once (R2a)", () => {
  it("the list shows every programme; each starts, ticks and stops on its own", async () => {
    const b = new Browser();
    await firstSignIn(b);
    let list = await (await b.fetch("/programme")).text();
    for (const p of PROGRAMMES) expect(list).toContain(`href="/programme/${p.slug}"`);
    expect(list).not.toContain('class="tag">Running');

    expect(loc(await post(b, "/programme/mindful-6w/start"))).toBe("/programme/mindful-6w");
    await post(b, "/programme/start-4w/start");
    await post(b, "/programme/mindful-6w/tick", { day: "1", done: "1" });
    expect((await row(MIND.id))!.done_days).toBe(1);
    expect((await row(START.id))!.done_days).toBe(0);
    list = await (await b.fetch("/programme")).text();
    expect(list.split('class="tag">Running').length - 1).toBe(2);

    // Today: one row per running programme, with its name and day.
    const today = await (await b.fetch("/")).text();
    expect(today).toContain("Starter programme · day 1");
    expect(today).toContain("Mindfulness · day 1");

    await post(b, "/programme/start-4w/stop");
    expect((await row(START.id))!.stopped_at).toBeGreaterThan(0);
    expect((await row(MIND.id))!.stopped_at).toBeNull();
    const page = await (await b.fetch("/programme/mindful-6w")).text();
    expect(page).toContain("Day 1 of 42 · 1 done");
    expect(page).toContain('href="/readings/mindful-breath">Read this week&#39;s reading');
    expect(page).toContain('href="/reminders/new?kind=programme&amp;programme=mindful-6w"');
    expect(page).toContain('class="crisis"');
  });

  it("days 33 and 42 tick and untick (bits past 32)", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await post(b, "/programme/mindful-6w/start");
    await startedDaysAgo(MIND.id, 41);
    await post(b, "/programme/mindful-6w/tick", { day: "33", done: "1" });
    await post(b, "/programme/mindful-6w/tick", { day: "42", done: "1" });
    expect((await row(MIND.id))!.done_days).toBe(2 ** 32 + 2 ** 41);
    expect(await (await b.fetch("/programme/mindful-6w")).text()).toContain("Day 42 of 42 · 2 done");
    await post(b, "/programme/mindful-6w/tick", { day: "33", done: "0" });
    expect((await row(MIND.id))!.done_days).toBe(2 ** 41);
    expect((await post(b, "/programme/mindful-6w/tick", { day: "43", done: "1" })).status).toBe(400);
    const history = await (await b.fetch("/history?type=programme")).text();
    expect(history).toContain("Mindfulness in practice, 6 weeks, day 42 ticked");
  });

  it("an unknown programme is not found, and nothing is stored", async () => {
    const b = new Browser();
    await firstSignIn(b);
    expect((await b.fetch("/programme/nope")).status).toBe(404);
    expect((await post(b, "/programme/nope/start")).status).toBe(404);
    expect(await db.prepare("SELECT COUNT(*) AS n FROM programmes").first<{ n: number }>()).toEqual({ n: 0 });
  });

  it("the export lists every programme", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await post(b, "/programme/start-4w/start");
    await post(b, "/programme/mindful-6w/start");
    const data = (await (await b.fetch("/my-data/export.json")).json()) as { version: number; programmes: { programme: string }[] };
    expect(data.version).toBe(2);
    expect(data.programmes.map((p) => p.programme).sort()).toEqual([MIND.id, START.id].sort());
  });
});

describe("programme reminders name their programme (R2a)", () => {
  async function addProgrammeReminder(b: Browser, slug: string, fields: Record<string, string> = {}) {
    const page = await (await b.fetch(`/reminders/new?kind=programme&programme=${slug}`)).text();
    const p = programmeBySlug(slug)!;
    expect(page).toContain(`<option value="${p.id}" selected="">`);
    const csrf = /name="_csrf" value="([^"]+)"/.exec(page)![1]!;
    const rid = /name="rid" value="([^"]+)"/.exec(page)![1]!;
    expect((await b.post("/reminders", { _csrf: csrf, rid, kind: "programme", time: "08:00", programme: p.id, ...fields })).status).toBe(303);
    return db.prepare("SELECT id, programme FROM reminders WHERE account_id = ? ORDER BY rowid DESC").bind(ALICE.sub).first<{ id: string; programme: string }>();
  }

  it("stored with its programme; the calendar file only while that programme runs, and links to it", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const r = (await addProgrammeReminder(b, "mindful-6w"))!;
    expect(r.programme).toBe(MIND.id);
    expect(await (await b.fetch("/reminders")).text()).toContain("Mindfulness in practice, 6 weeks");
    // The start programme runs, mindfulness doesn't: nothing in the file.
    await post(b, "/programme/start-4w/start");
    expect(await (await b.fetch(`/reminders/${r.id}/calendar.ics`)).text()).not.toContain("BEGIN:VEVENT");
    await post(b, "/programme/mindful-6w/start");
    await startedDaysAgo(MIND.id, 40);
    const ics = await (await b.fetch(`/reminders/${r.id}/calendar.ics`)).text();
    expect(ics).toContain("RRULE:FREQ=DAILY;COUNT=2");
    expect(ics).toContain("/programme/mindful-6w");
  });

  it("a programme reminder without a programme (written by code from before R2a) works as the start programme", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await post(b, "/programme/start-4w/start");
    await db.prepare("INSERT INTO reminders (id, account_id, kind, days, time_local) VALUES ('nnnnnnnnnnnnnnnnnnnnnn', ?, 'programme', 127, '08:00')").bind(ALICE.sub).run();
    expect(await (await b.fetch("/reminders/nnnnnnnnnnnnnnnnnnnnnn/calendar.ics")).text()).toContain("/programme/start-4w");
    expect(await (await b.fetch(`/calendar?day=${shiftDay(todayIn(TZ), 1)}`)).text()).toContain("4-week start programme");
    const enc = await encryptText(env.COACH_DATA_KEY, ALICE.sub, "email", "alice@example.com");
    await db.prepare("INSERT INTO reminder_email (account_id, email_enc, verified_at, unsubscribe_hash) VALUES (?, ?, ?, 'h')").bind(ALICE.sub, enc, Date.now()).run();
    await db.prepare("UPDATE reminders SET email = 1, next_at = ?").bind(Date.now() - 1000).run();
    await runReminders(env);
    expect(outbox.map((m) => m.subject)).toEqual(["Coach: today's step"]);
    expect(outbox[0]!.text).toContain("/programme/start-4w");
  });

  it("an unknown programme in the form becomes the start programme", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const page = await (await b.fetch("/reminders/new?kind=programme")).text();
    const csrf = /name="_csrf" value="([^"]+)"/.exec(page)![1]!;
    const rid = /name="rid" value="([^"]+)"/.exec(page)![1]!;
    await b.post("/reminders", { _csrf: csrf, rid, kind: "programme", time: "08:00", programme: "made-up@1" });
    const r = await db.prepare("SELECT programme FROM reminders WHERE account_id = ?").bind(ALICE.sub).first<{ programme: string }>();
    expect(r!.programme).toBe(START.id);
  });

  it("the email gives that programme's task and names it in the text, never in the subject (it shows in the inbox)", async () => {
    const b = new Browser();
    await firstSignIn(b);
    // A confirmed address, set directly (the confirmation flow has its own tests in c9).
    const enc = await encryptText(env.COACH_DATA_KEY, ALICE.sub, "email", "alice@example.com");
    await db.prepare("INSERT INTO reminder_email (account_id, email_enc, verified_at, unsubscribe_hash) VALUES (?, ?, ?, 'h')").bind(ALICE.sub, enc, Date.now()).run();
    await db.prepare("INSERT INTO programmes (account_id, programme, started_on) VALUES (?, ?, ?)").bind(ALICE.sub, MIND.id, shiftDay(todayIn(TZ), -35)).run();
    await db.prepare("INSERT INTO programmes (account_id, programme, started_on) VALUES (?, ?, ?)").bind(ALICE.sub, START.id, shiftDay(todayIn(TZ), -1)).run();
    await db
      .prepare("INSERT INTO reminders (id, account_id, kind, days, time_local, email, enabled, next_at, programme) VALUES ('rrrrrrrrrrrrrrrrrrrrrr', ?, 'programme', 127, '08:00', 1, 1, ?, ?)")
      .bind(ALICE.sub, Date.now() - 1000, MIND.id)
      .run();
    await runReminders(env);
    const mail = outbox.find((m) => m.text.includes("Mindfulness in practice, 6 weeks"));
    expect(mail?.subject).toBe("Coach: today's step");
    expect(mail!.text.split("\n")[0]).toBe(`Day 36: ${MIND.text("en").weeks[5]!.tasks[0]}`);
    expect(mail!.text).toContain("/programme/mindful-6w");
    // Inbox previews show the first lines: the name and the link come after the "why" line, which stands there once.
    const [above, below, ...more] = mail!.text.split("You get this email because");
    expect(above).not.toMatch(/Mindfulness in practice|mindful-6w/);
    expect(below).toContain("Mindfulness in practice, 6 weeks");
    expect(more).toEqual([]);
    for (const [lang, subject] of [["hu", "Coach: a mai lépés"], ["de", "Coach: der heutige Schritt"]] as const) {
      await db.prepare("UPDATE accounts SET lang = ?").bind(lang).run();
      await db.prepare("UPDATE reminders SET next_at = ?").bind(Date.now() - 1000).run();
      await runReminders(env);
      expect(outbox.at(-1)!.subject).toBe(subject);
    }
  });
});
