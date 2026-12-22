import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { band, ITEMS, ITEM_SET, pageItems, PAGES, PER_PAGE, realChange, score, TRAITS } from "../src/big5";
import { decryptWith, exportData } from "../src/data";
import { ALICE, BOB, Browser, csrfOf, firstSignIn, loc, signInAt } from "./helpers";

const db = env.DB;
/** How JSX writes text into the page. */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

beforeEach(async () => {
  await db.prepare("DELETE FROM accounts").run();
});

/** Answers that give `trait` the score `high ? 100 : 0` and 3s for everything else. */
function answersFor(trait: string, high: boolean): number[] {
  return ITEMS.map((i) => (i.trait !== trait ? 3 : (i.key === 1) === high ? 5 : 1));
}

describe("item set (plan §4)", () => {
  it("is the IPIP 50-item set: 10 items per trait, keyed as published, in administration order", () => {
    expect(ITEMS).toHaveLength(50);
    expect(ITEMS.map((i) => i.n)).toEqual([...Array(50)].map((_, i) => i + 1));
    expect(ITEMS.slice(0, 5).map((i) => i.trait)).toEqual(["E", "A", "C", "ES", "I"]);
    const positive = { E: 5, A: 6, C: 6, ES: 2, I: 7 };
    for (const t of TRAITS) {
      const mine = ITEMS.filter((i) => i.trait === t);
      expect([t, mine.length, mine.filter((i) => i.key === 1).length]).toEqual([t, 10, positive[t]]);
    }
    for (const i of ITEMS) for (const l of ["en", "hu", "de"] as const) expect(i.text[l].trim()).toBeTruthy();
    expect(ITEM_SET).toBe("ipip-bfm-50@1");
  });
});

describe("scoring", () => {
  it("maps each trait's 10..50 to 0..100 with reverse keys", () => {
    expect(score(Array(50).fill(3))).toEqual({ E: 50, A: 50, C: 50, ES: 50, I: 50 });
    for (const t of TRAITS) {
      expect(score(answersFor(t, true))[t]).toBe(100);
      expect(score(answersFor(t, false))[t]).toBe(0);
      expect(score(answersFor(t, true))[TRAITS.find((x) => x !== t)!]).toBe(50);
    }
    // all 5s: positive items 5, negative 1 → E has 5+5: 25 + 5 = 30 → 50
    expect(score(Array(50).fill(5)).E).toBe(50);
    expect(score(Array(50).fill(5)).ES).toBe(Math.round(((2 * 5 + 8 * 1 - 10) / 40) * 100));
  });

  it("refuses anything but 50 integers 1..5", () => {
    expect(() => score(Array(49).fill(3))).toThrow();
    expect(() => score([...Array(49).fill(3), 6])).toThrow();
    expect(() => score([...Array(49).fill(3), 2.5])).toThrow();
  });

  it("bands: low 0–39, middle 40–60, high 61–100", () => {
    expect([0, 39, 40, 60, 61, 100].map(band)).toEqual(["low", "low", "middle", "middle", "high", "high"]);
  });
});

/** The intro's hidden fields (csrf, page 0, item_lang, tid), optionally with another item language. */
async function startFields(b: Browser, itemLang?: string): Promise<Record<string, string>> {
  const html = await (await b.fetch("/test")).text();
  const f: Record<string, string> = {};
  for (const m of html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)) f[m[1]!] = m[2]!;
  if (itemLang) f.item_lang = itemLang;
  return f;
}

/** Walks the test in the browser; `pick` gives the answer for item n (1-based). Returns the last response. */
async function takeTest(b: Browser, pick: (n: number) => number, stopAfterPage = PAGES) {
  let res = await b.post("/test", await startFields(b));
  let html = await res.text();
  for (let p = 1; p <= stopAfterPage; p++) {
    const fields: Record<string, string> = {};
    for (const m of html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)) fields[m[1]!] = m[2]!;
    for (const item of pageItems(p)) fields[`a${item.n}`] = String(pick(item.n));
    res = await b.post("/test", fields);
    if (p < PAGES) html = await res.text();
  }
  return { res, html };
}


const count = async () => (await db.prepare("SELECT COUNT(*) AS n FROM big5_results").first<{ n: number }>())!.n;

describe("the test (C3)", () => {
  it("5 pages of 10; nothing stored until the end; then one row with the right scores, and the results page", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const pick = (n: number) => ((n * 7) % 5) + 1;
    const partial = await takeTest(b, pick, 4);
    expect(partial.html).toContain("Page 5 of 5");
    expect(await count()).toBe(0);
    const { res } = await takeTest(b, pick);
    expect(res.status).toBe(303);
    const id = /^\/results\/([A-Za-z0-9_-]{22})$/.exec(loc(res))![1]!;
    const answers = ITEMS.map((i) => pick(i.n));
    const s = score(answers);
    const row = await db.prepare("SELECT * FROM big5_results WHERE id = ?").bind(id).first<Record<string, unknown>>();
    expect(row).toMatchObject({
      account_id: ALICE.sub, lang: "en", item_set: "ipip-bfm-50@1", answers: JSON.stringify(answers),
      extraversion: s.E, agreeableness: s.A, conscientiousness: s.C, emotional_stability: s.ES, intellect: s.I,
    });
    const page = await (await b.fetch(loc(res))).text();
    expect(page).toContain("Your Big Five results");
    expect(page).toContain(`cx="${s.E}%"`);
    expect(page).toContain('class="crisis"');
    expect(page).not.toContain("not scientifically validated");
    expect((await exportData(db, ALICE.sub, decryptWith(env.COACH_DATA_KEY))).big5Results).toHaveLength(1);
  });

  it("each page shows 10 statements with 5 choices and carries the earlier answers", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const { html } = await takeTest(b, () => 4, 1);
    expect(html).toContain("Page 2 of 5");
    for (let n = 1; n <= PER_PAGE; n++) expect(html).toContain(`<input type="hidden" name="a${n}" value="4"`);
    for (const item of pageItems(2)) {
      expect(html).toContain(esc(item.text.en));
      expect(html.match(new RegExp(`name="a${item.n}"`, "g"))).toHaveLength(5);
    }
  });

  it("a missing or invalid answer re-shows the page with a message, keeping the given answers", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const start = await startFields(b);
    const page1 = await b.post("/test", start);
    const csrf = await csrfOf(page1);
    const fields: Record<string, string> = { _csrf: csrf, page: "1", item_lang: "en", tid: start.tid! };
    for (let n = 1; n <= 9; n++) fields[`a${n}`] = "2";
    fields.a10 = "6";
    const res = await b.post("/test", fields);
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain("Please answer every statement on this page.");
    expect(html).toContain("Page 1 of 5");
    expect(html).toMatch(/name="a1" value="2" checked/);
    expect(html).toContain('<fieldset class="item missing" aria-describedby="missing-10">');
    expect(html).toContain('id="missing-10">Not answered yet.');
    expect(html).not.toContain('aria-describedby="missing-1"');
    expect(await count()).toBe(0);
  });

  it("a lost earlier answer restarts the test; a bad page or language too", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const start = await startFields(b);
    const csrf = start._csrf!;
    const fields: Record<string, string> = { _csrf: csrf, page: "2", item_lang: "en", tid: start.tid! };
    for (let n = 2; n <= 20; n++) fields[`a${n}`] = "3"; // a1 is missing
    const res = await b.post("/test", fields);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("The test was interrupted");
    expect((await b.post("/test", { ...start, page: "9" })).status).toBe(400);
    expect((await b.post("/test", { ...start, item_lang: "fr" })).status).toBe(400);
    expect((await b.post("/test", { ...start, tid: "short" })).status).toBe(400);
  });

  it("needs the form token and same origin", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const csrf = await csrfOf(await b.fetch("/test"));
    expect((await b.post("/test", { _csrf: "x", page: "0", item_lang: "en" })).status).toBe(403);
    expect((await b.post("/test", { _csrf: csrf, page: "0", item_lang: "en" }, "https://evil.example")).status).toBe(403);
    expect((await new Browser().fetch("/test")).status).toBe(303);
  });

  it("Hungarian and German: the items are in that language and the pages say they are not validated", async () => {
    for (const lang of ["hu", "de"] as const) {
      await db.prepare("DELETE FROM accounts").run();
      const b = new Browser();
      await firstSignIn(b);
      await b.fetch(`/lang/${lang}?next=/test`);
      const intro = await (await b.fetch("/test")).text();
      expect(intro).toContain(lang === "hu" ? "tudományosan nem validált" : "wissenschaftlich nicht validiert");
      const page1 = await (await b.post("/test", await startFields(b, lang))).text();
      expect(page1).toContain(esc(ITEMS[0]!.text[lang]));
      const { res } = await takeTest(b, () => 3);
      const results = await (await b.fetch(loc(res))).text();
      expect(results).toContain(lang === "hu" ? "tudományosan nem validált" : "wissenschaftlich nicht validiert");
      const row = await db.prepare("SELECT lang FROM big5_results").first<{ lang: string }>();
      expect(row?.lang).toBe(lang);
    }
  });

  it("the items stay in the language the test started in, even if the page language changes", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const start = await startFields(b, "hu");
    const page1 = await b.post("/test", start);
    const fields: Record<string, string> = { _csrf: await csrfOf(page1), page: "1", item_lang: "hu", tid: start.tid! };
    for (let n = 1; n <= 10; n++) fields[`a${n}`] = "3";
    const page2 = await (await b.post("/test", fields)).text();
    expect(page2).toContain('<html lang="en">');
    expect(page2).toContain(esc(ITEMS[10]!.text.hu));
    expect(page2).toContain("Changing the language starts the test again.");
  });

  it("finishing the same test twice (double click, resubmit after Back) stores one result", async () => {
    const b = new Browser();
    await firstSignIn(b);
    // Up to page 5's form, then send it twice.
    const start = await startFields(b);
    let html = await (await b.post("/test", start)).text();
    let fields: Record<string, string> = {};
    for (let p = 1; p <= PAGES; p++) {
      fields = {};
      for (const m of html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)) fields[m[1]!] = m[2]!;
      for (const item of pageItems(p)) fields[`a${item.n}`] = "4";
      if (p < PAGES) html = await (await b.post("/test", fields)).text();
    }
    const first = await b.post("/test", fields);
    const second = await b.post("/test", fields);
    expect(loc(second)).toBe(loc(first));
    expect(await count()).toBe(1);
    // A new test (new tid) is a new result.
    await takeTest(b, () => 4);
    expect(await count()).toBe(2);
  });

  it("a test page sent after the session ended goes to sign-in and the intro says the answers were lost", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const start = await startFields(b);
    await db.prepare("UPDATE sessions SET created_at = created_at - 86400001").run();
    const res = await b.post("/test", start);
    expect(res.status).toBe(303);
    expect(loc(res)).toBe("/auth/sign-in?next=%2Ftest%3Finterrupted%3D1&silent=1");
    const intro = await b.fetch("/test?interrupted=1");
    expect(intro.status).toBe(303); // still signed out here; after sign-in the intro shows the message:
    await signInAt(b, ALICE.sub, "/test?interrupted=1").then((r) => b.fetch(loc(r)));
    const html = await (await b.fetch("/test?interrupted=1")).text();
    expect(html).toContain("The test was interrupted");
  });
});

describe("results", () => {
  async function insert(sub: string, id: string, takenAt: number, lang = "en", scores = [10, 45, 61, 39, 100], itemSet = ITEM_SET) {
    await db
      .prepare("INSERT INTO big5_results VALUES (?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?)")
      .bind(id, sub, takenAt, lang, itemSet, ...scores)
      .run();
  }
  const day = (n: number) => Date.UTC(2026, 0, n, 12);
  const SAME = "About the same as in your previous test";
  const count = (html: string, s: string) => html.split(s).length - 1;

  it("a result of another account, or a bad id, is not found", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await db.prepare("INSERT INTO accounts (account_id, name, consent_version, consent_at, created_at) VALUES (?, 'B', 'c', 1, 1)").bind(BOB.sub).run();
    await insert(BOB.sub, "B".repeat(22), Date.now());
    expect((await b.fetch(`/results/${"B".repeat(22)}`)).status).toBe(404);
    expect((await b.fetch("/results/x'; DROP TABLE accounts")).status).toBe(404);
  });

  it("shows each trait's place between two ends, the note, and the crisis box; never low / middle / high", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await insert(ALICE.sub, "A".repeat(22), Date.UTC(2026, 10, 30, 23, 30));
    const html = await (await b.fetch(`/results/${"A".repeat(22)}`)).text();
    const lines = [...html.matchAll(/<p class="score">([^<]*)<\/p>/g)].map((m) => m[1]);
    expect(lines).toEqual([
      "Nearer to: quiet and reserved", // 10
      "In between", // 45
      "Nearer to: organised and thorough", // 61
      "Nearer to: sensitive, feels things strongly", // 39
      "Nearer to: curious and imaginative", // 100
    ]);
    expect([...html.matchAll(/<circle cx="(\d+)%"/g)].map((m) => m[1])).toEqual(["10", "45", "61", "39", "100"]);
    expect(html).toContain('aria-label="Place on the scale: 10 of 100, from “quiet and reserved” to “outgoing and talkative”"');
    expect(html).not.toContain("<meter"); // a filled bar reads as "more is better"
    expect(html).not.toMatch(/of 100, (low|middle|high)/);
    expect(count(html, "in one study in China with these questions, people on average placed themselves nearer to")).toBe(2); // Agreeableness and Intellect
    expect(html).toContain("not a diagnosis");
    expect(html).toContain('class="crisis"');
    expect(html).toContain("1 December 2026"); // 23:30 UTC is already 1 December in Vienna (the account's zone)
    expect(html).not.toContain("your previous test"); // the first test has nothing to compare with
    // Each trait leads to its reading, and the page ends with the programme built on them (R4b).
    expect([...html.matchAll(/<a href="\/readings\/(big5-[a-z]+)">Read more: /g)].map((m) => m[1])).toEqual([
      "big5-extraversion", "big5-agreeableness", "big5-conscientiousness", "big5-stability", "big5-intellect",
    ]);
    expect(html).toContain('<a href="/programme/bigfive-6w">Know your Big Five, 6 weeks</a>');
    const today = await (await b.fetch("/")).text(); // the Today card shows the same places
    expect([...today.matchAll(/<circle cx="(\d+)%"/g)].map((m) => m[1])).toEqual(["10", "45", "61", "39", "100"]);
    expect(today).toContain("Place on the scale: 39 of 100");
  });

  it("names a change from 20 points on, either way; under that it is about the same", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await insert(ALICE.sub, "1".repeat(22), day(1), "en", [50, 50, 50, 50, 50]);
    await insert(ALICE.sub, "2".repeat(22), day(9), "en", [68, 70, 33, 30, 50]);
    const html = await (await b.fetch(`/results/${"2".repeat(22)}`)).text();
    expect(count(html, SAME)).toBe(3); // 7 answer steps up, 7 down, none
    expect(html).toContain("Moved towards “warm and helpful” since your previous test in the same language (1 Jan 2026).");
    expect(html).toContain("Moved towards “sensitive, feels things strongly” since your previous test");
    expect(await (await b.fetch(`/results/${"1".repeat(22)}`)).text()).not.toContain("your previous test"); // the older one looks back only
  });

  it("counts a change in answer steps: 38 to 57 is 20 points before rounding", async () => {
    expect(realChange(57 - 38)).toBe(true);
    // Every pair of scores the test can give: named exactly when 8 or more answer steps apart.
    const of = (raw: number) => Math.round((raw / 40) * 100);
    for (let x = 0; x <= 40; x++) for (let y = 0; y <= 40; y++) expect([x, y, realChange(of(y) - of(x))]).toEqual([x, y, Math.abs(y - x) >= 8]);
  });

  it("compares only with the last test in the same language and item set", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await insert(ALICE.sub, "1".repeat(22), day(1), "hu", [90, 90, 90, 90, 90]);
    await insert(ALICE.sub, "2".repeat(22), day(2), "en", [90, 90, 90, 90, 90], "other@1");
    await insert(ALICE.sub, "3".repeat(22), day(3), "en", [10, 10, 10, 10, 10]);
    expect(await (await b.fetch(`/results/${"3".repeat(22)}`)).text()).not.toContain("your previous test");
    await insert(ALICE.sub, "0".repeat(22), day(0), "en", [10, 10, 10, 10, 10]);
    expect(count(await (await b.fetch(`/results/${"3".repeat(22)}`)).text(), SAME)).toBe(5);
  });

  it("never compares with another account's test; at the same time, the lower id comes first", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await db.prepare("INSERT INTO accounts (account_id, name, consent_version, consent_at, created_at) VALUES (?, 'B', 'c', 1, 1)").bind(BOB.sub).run();
    await insert(BOB.sub, "0".repeat(22), day(1), "en", [90, 90, 90, 90, 90]);
    await insert(ALICE.sub, "1".repeat(22), day(3), "en", [10, 10, 10, 10, 10]);
    await insert(ALICE.sub, "2".repeat(22), day(3), "en", [50, 50, 50, 50, 50]);
    expect(await (await b.fetch(`/results/${"1".repeat(22)}`)).text()).not.toContain("your previous test");
    expect(count(await (await b.fetch(`/results/${"2".repeat(22)}`)).text(), "since your previous test")).toBe(5);
  });

  it("shows the place in the page's language", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await insert(ALICE.sub, "A".repeat(22), day(1));
    for (const [lang, near, other] of [["hu", "Közelebb ehhez: csendes és visszafogott", "A többi leírás"], ["de", "Näher an: still und zurückhaltend", "Andere Beschreibungen"]] as const) {
      await b.fetch(`/lang/${lang}?next=/`);
      const html = await (await b.fetch(`/results/${"A".repeat(22)}`)).text();
      expect(html).toContain(near);
      expect(html).toContain(other);
    }
  });

  it("the history shows each result's language, marks HU/DE as not validated and says languages don't compare", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await insert(ALICE.sub, "h".repeat(22), Date.UTC(2026, 0, 1), "hu");
    await insert(ALICE.sub, "e".repeat(22), Date.UTC(2026, 5, 1), "en");
    const html = await (await b.fetch("/results")).text();
    expect(html).toContain('<td class="lang">Magyar<span aria-hidden="true">*</span></td>');
    expect(html).toContain('<td class="lang">English</td>');
    expect(html).toContain("tudományosan nem validált");
    expect(html).toContain("not directly comparable");
    expect(html).not.toContain("wissenschaftlich nicht validiert");
  });

  it("the history lists the newest first; empty history offers the test", async () => {
    const b = new Browser();
    await firstSignIn(b);
    expect(await (await b.fetch("/results")).text()).toContain(esc("You haven't taken the test yet."));
    await insert(ALICE.sub, "o".repeat(22), Date.UTC(2026, 0, 1));
    await insert(ALICE.sub, "n".repeat(22), Date.UTC(2026, 5, 1));
    const html = await (await b.fetch("/results")).text();
    expect(html.indexOf("n".repeat(22))).toBeLessThan(html.indexOf("o".repeat(22)));
  });

  it("the home page links to the test and the results", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const html = await (await b.fetch("/")).text();
    expect(html).toContain('href="/test"');
    expect(html).toContain('href="/results"');
  });
});
