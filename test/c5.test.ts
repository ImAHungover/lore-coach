import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { decryptJson, decryptText, encryptJson, encryptText } from "../src/crypt";
import { decryptWith, exportData } from "../src/data";
import { LIST_LIMIT, MAX_ITEM, MAX_NOTE, todayIn } from "../src/journal";
import { MisconfiguredError } from "../src/errors";
import { encryptJson as enc } from "../src/crypt";
import { ALICE, BOB, Browser, csrfOf, firstSignIn, loc, signInAt } from "./helpers";

const db = env.DB;
const KEY = env.COACH_DATA_KEY;
const OTHER_KEY = "b3RoZXIta2V5LW90aGVyLWtleS1vdGhlci1rZXktb3RoZXItMDE=";

beforeEach(async () => {
  await db.prepare("DELETE FROM accounts").run();
});

describe("encryption (plan §2, C5)", () => {
  it("round-trips text and JSON, with a v1: prefix and a fresh nonce every time", async () => {
    const a = await encryptText(KEY, ALICE.sub, "gratitude", "Thank you, árvíztűrő tükörfúrógép ✓");
    const b = await encryptText(KEY, ALICE.sub, "gratitude", "Thank you, árvíztűrő tükörfúrógép ✓");
    expect(a).toMatch(/^v1:[A-Za-z0-9_-]+$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain("Thank");
    expect(await decryptText(KEY, ALICE.sub, "gratitude", a)).toBe("Thank you, árvíztűrő tükörfúrógép ✓");
    const j = await encryptJson(KEY, ALICE.sub, "thought", { x: [1, "two"] });
    expect(await decryptJson(KEY, ALICE.sub, "thought", j)).toEqual({ x: [1, "two"] });
  });

  it("opens only for the same account, the same purpose and the same key; tampering fails", async () => {
    const c = await encryptText(KEY, ALICE.sub, "gratitude", "secret");
    await expect(decryptText(KEY, BOB.sub, "gratitude", c)).rejects.toThrow();
    await expect(decryptText(KEY, ALICE.sub, "email", c)).rejects.toThrow();
    await expect(decryptText(OTHER_KEY, ALICE.sub, "gratitude", c)).rejects.toThrow();
    const flipped = c.slice(0, -2) + (c.at(-2) === "A" ? "B" : "A") + c.at(-1);
    await expect(decryptText(KEY, ALICE.sub, "gratitude", flipped)).rejects.toThrow();
    await expect(decryptText(KEY, ALICE.sub, "gratitude", "secret")).rejects.toThrow();
    await expect(decryptText(KEY, ALICE.sub, "gratitude", "v1:")).rejects.toThrow();
  });

  it("refuses to work without a proper key", async () => {
    await expect(encryptText(undefined, ALICE.sub, "gratitude", "x")).rejects.toThrow(/COACH_DATA_KEY/);
    await expect(encryptText(undefined, ALICE.sub, "gratitude", "x")).rejects.toBeInstanceOf(MisconfiguredError);
    await expect(encryptText("c2hvcnQ=", ALICE.sub, "gratitude", "x")).rejects.toThrow(/32 random bytes/);
  });
});

async function saveForm(b: Browser, date: string, fields: Record<string, string>, origin?: string) {
  const csrf = await csrfOf(await b.fetch(`/journal/${date}`));
  return b.post(`/journal/${date}`, { _csrf: csrf, ...fields }, origin);
}

describe("gratitude journal (C5)", () => {
  it("saves today's entry encrypted, shows it back, and lists it", async () => {
    const b = new Browser();
    await firstSignIn(b); // account time zone Europe/Vienna
    const today = todayIn("Europe/Vienna");
    const page = await b.fetch("/journal");
    const html = await page.text();
    expect(html).toContain("Gratitude journal");
    expect(html).toContain('class="crisis"');
    expect(html).toContain(`action="/journal/${today}"`);
    const res = await saveForm(b, today, { item1: "  Coffee with a friend  ", item2: "", item3: "Sunshine", note: "A calm day." });
    expect(res.status).toBe(303);
    expect(loc(res)).toBe(`/journal/${today}?saved=1`);
    const row = await db.prepare("SELECT body_enc FROM gratitude_entries WHERE account_id = ?").bind(ALICE.sub).first<{ body_enc: string }>();
    expect(row!.body_enc).toMatch(/^v1:/);
    expect(row!.body_enc).not.toContain("Coffee");
    expect(await decryptJson(KEY, ALICE.sub, "gratitude", row!.body_enc)).toEqual({ items: ["Coffee with a friend", "Sunshine"], note: "A calm day." });
    const after = await (await b.fetch(loc(res))).text();
    expect(after).toContain("Saved.");
    expect(after).toContain('value="Coffee with a friend"');
    expect(after).toContain("A calm day.</textarea>");
    expect(after).toContain(`href="/journal/${today}"`);
    expect(after).toContain("Coffee with a friend</span>");
  });

  it("editing keeps one entry per day; clearing everything removes it; delete removes it", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const d = "2026-11-28";
    await saveForm(b, d, { item1: "First" });
    await saveForm(b, d, { item1: "Changed" });
    const rows = await db.prepare("SELECT body_enc FROM gratitude_entries WHERE account_id = ?").bind(ALICE.sub).all<{ body_enc: string }>();
    expect(rows.results).toHaveLength(1);
    expect(await decryptJson(KEY, ALICE.sub, "gratitude", rows.results[0]!.body_enc)).toEqual({ items: ["Changed"], note: "" });
    await saveForm(b, d, { item1: "", item2: " ", item3: "", note: "" });
    expect((await db.prepare("SELECT COUNT(*) AS n FROM gratitude_entries").first<{ n: number }>())!.n).toBe(0);
    await saveForm(b, d, { item1: "Again" });
    const csrf = await csrfOf(await b.fetch(`/journal/${d}`));
    const del = await b.post(`/journal/${d}/delete`, { _csrf: csrf });
    expect(loc(del)).toBe("/journal?deleted=1");
    expect((await db.prepare("SELECT COUNT(*) AS n FROM gratitude_entries").first<{ n: number }>())!.n).toBe(0);
    expect(await (await b.fetch("/journal?deleted=1")).text()).toContain("The entry was deleted.");
  });

  it("refuses future, impossible and malformed dates, and too-long text", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const csrf = await csrfOf(await b.fetch("/journal"));
    for (const d of ["2999-01-01", "2026-02-30", "1999-12-31", "26-11-30", "today"]) {
      expect([d, (await b.fetch(`/journal/${d}`)).status]).toEqual([d, 404]);
      expect([d, (await b.post(`/journal/${d}`, { _csrf: csrf, item1: "x" })).status]).toEqual([d, 404]);
    }
    const long = await saveForm(b, "2026-11-28", { item1: "x".repeat(MAX_ITEM + 1) });
    expect(long.status).toBe(400);
    expect(await long.text()).toContain("too long");
    expect((await saveForm(b, "2026-11-28", { note: "x".repeat(MAX_NOTE + 1) })).status).toBe(400);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM gratitude_entries").first<{ n: number }>())!.n).toBe(0);
  });

  it("needs sign-in, the form token and the same origin; another account's entries never show", async () => {
    expect((await new Browser().fetch("/journal")).status).toBe(303);
    const a = new Browser();
    await firstSignIn(a);
    expect((await a.post("/journal/2026-11-28", { _csrf: "x", item1: "x" })).status).toBe(400); // text back, nothing saved
    expect((await db.prepare("SELECT COUNT(*) AS n FROM gratitude_entries").first<{ n: number }>())!.n).toBe(0);
    expect((await saveForm(a, "2026-11-28", { item1: "x" }, "https://evil.example")).status).toBe(403);
    await saveForm(a, "2026-11-28", { item1: "Alice's private thing" });
    const b = new Browser();
    await firstSignIn(b, BOB.sub);
    const html = await (await b.fetch("/journal/2026-11-28")).text();
    expect(html).not.toContain("private thing");
    expect(html).toContain("No entries yet.");
  });

  it("text is escaped on the page", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await saveForm(b, "2026-11-28", { item1: '<img src=x onerror="alert(1)">', note: "</textarea><script>x</script>" });
    const html = await (await b.fetch("/journal/2026-11-28")).text();
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<script>x");
    expect(html).toContain("&lt;/textarea&gt;&lt;script&gt;");
  });

  it("the export and the printable page show the journal text decrypted", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await saveForm(b, "2026-11-28", { item1: "Exported thing" });
    const data = await exportData(db, ALICE.sub, decryptWith(KEY));
    expect(data.gratitudeEntries).toMatchObject([{ date: "2026-11-28", entry: { items: ["Exported thing"], note: "" } }]);
    const json = await (await b.fetch("/my-data/export.json")).text();
    expect(json).toContain("Exported thing");
    expect(json).not.toContain('"v1:');
    expect(await (await b.fetch("/my-data/print")).text()).toContain("Exported thing");
  });

  it("the results page links the gratitude exercise to the journal; home links to it", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await db.prepare("INSERT INTO big5_results VALUES (?, ?, ?, 'en', 'ipip-bfm-50@1', '[]', 10, 50, 50, 50, 50)").bind("J".repeat(22), ALICE.sub, Date.now()).run();
    const html = await (await b.fetch(`/results/${"J".repeat(22)}`)).text();
    expect(html).toContain('<a href="/journal">Gratitude journal, note</a>');
    expect(await (await b.fetch("/")).text()).toContain('href="/journal"');
  });

  it("today follows the account's time zone", () => {
    const t = Date.UTC(2026, 11, 3, 23, 30); // 3 Dec 23:30 UTC
    expect(todayIn("UTC", t)).toBe("2026-12-03");
    expect(todayIn("Europe/Budapest", t)).toBe("2026-12-04");
    expect(todayIn("America/New_York", t)).toBe("2026-12-03");
  });
});

describe("C5 review fixes", () => {
  const put = async (sub: string, date: string, body: unknown) =>
    db
      .prepare("INSERT INTO gratitude_entries VALUES (?, ?, ?, ?, 1, 1)")
      .bind(`${sub}-${date}`, sub, date, typeof body === "string" ? body : await enc(KEY, sub, "gratitude", body))
      .run();

  it("one entry that can't be decrypted doesn't take the journal or the export down; it can be deleted", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await put(ALICE.sub, "2026-11-27", "v1:not-a-real-ciphertext-at-all-xxxxxxxxxxxxxxxx");
    await put(ALICE.sub, "2026-11-28", { items: ["Fine one"], note: "" });
    const today = await b.fetch("/journal");
    expect(today.status).toBe(200);
    const list = await today.text();
    expect(list).toContain("Fine one");
    expect(list).toContain("can&#39;t be opened");
    const bad = await b.fetch("/journal/2026-11-27");
    expect(bad.status).toBe(200);
    const badHtml = await bad.text();
    expect(badHtml).toContain("This entry can&#39;t be opened right now.");
    expect(badHtml).not.toContain("write over");
    expect(badHtml).toContain('action="/journal/2026-11-27/delete"');
    expect((await b.fetch("/my-data/export.json")).status).toBe(200);
    expect(await (await b.fetch("/my-data/print")).text()).toContain("This entry can&#39;t be opened.");
    const badCsrf = /name="_csrf" value="([^"]+)"/.exec(badHtml)![1]!;
    const del = await b.post("/journal/2026-11-27/delete", { _csrf: badCsrf });
    expect(loc(del)).toBe("/journal?deleted=1");
    expect((await db.prepare("SELECT COUNT(*) AS n FROM gratitude_entries").first<{ n: number }>())!.n).toBe(1);
  });

  it("a note at the browser's limit with line breaks (sent as CRLF) is accepted", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const note = Array(20).fill("x".repeat(99)).join("\r\n"); // 1980 chars + 19 line breaks = 1999 for the browser
    const res = await saveForm(b, "2026-11-28", { item1: "a", note });
    expect(res.status).toBe(303);
    const row = await db.prepare("SELECT body_enc FROM gratitude_entries").first<{ body_enc: string }>();
    const body = await decryptJson<{ note: string }>(KEY, ALICE.sub, "gratitude", row!.body_enc);
    expect(body.note).toBe(Array(20).fill("x".repeat(99)).join("\n"));
  });

  it("past days: a date picker, previous and next day, and older entries page by page", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const html = await (await b.fetch("/journal/2026-11-28")).text();
    expect(html).toContain('href="/journal/2026-11-27"');
    expect(html).toContain('href="/journal/2026-11-29"');
    expect(html).toContain('<input type="date" id="go-date" name="date" value="2026-11-28" min="2000-01-01" max=');
    expect(loc(await b.fetch("/journal/go?date=2026-11-01"))).toBe("/journal/2026-11-01");
    expect(loc(await b.fetch("/journal/go?date=2999-01-01"))).toBe("/journal");
    expect(loc(await b.fetch("/journal/go?date=nonsense"))).toBe("/journal");
    const today = todayIn("Europe/Vienna");
    expect(await (await b.fetch("/journal")).text()).not.toContain("Next day");
    // 62 entries: the first page lists 60 and links to the older ones
    const stmts = [];
    for (let i = 0; i < LIST_LIMIT + 2; i++) {
      const d = new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10);
      stmts.push(db.prepare("INSERT INTO gratitude_entries VALUES (?, ?, ?, ?, 1, 1)").bind(`p${i}`, ALICE.sub, d, await enc(KEY, ALICE.sub, "gratitude", { items: [`day ${d}`], note: "" })));
    }
    await db.batch(stmts);
    const first = await (await b.fetch(`/journal/${today}`)).text();
    expect(first).toContain("day 2026-03-03");
    expect(first).not.toContain("day 2026-01-01");
    const older = /href="(\/journal\/[^"]+\?before=[^"]+)">Older entries/.exec(first)![1]!;
    const page2 = await (await b.fetch(older)).text();
    expect(page2).toContain("day 2026-01-01");
    expect(page2).toContain("day 2026-01-02");
    expect(page2).not.toContain("day 2026-03-03");
  });

  it("a save after the session ended goes to sign-in, and the page then says the text was not saved", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const csrf = await csrfOf(await b.fetch("/journal/2026-11-28"));
    await db.prepare("UPDATE sessions SET created_at = created_at - 86400001").run();
    const res = await b.post("/journal/2026-11-28", { _csrf: csrf, item1: "lost" });
    expect(loc(res)).toBe("/auth/sign-in?next=%2Fjournal%2F2026-11-28%3Finterrupted%3D1&silent=1");
    const back = await signInAt(b, ALICE.sub, "/journal/2026-11-28?interrupted=1");
    expect(loc(back)).toBe("/journal/2026-11-28?interrupted=1");
    expect(await (await b.fetch(loc(back))).text()).toContain("your text was not saved");
  });

  it("an interrupted delete comes back to the day without the 'not saved' note", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const csrf = await csrfOf(await b.fetch("/journal/2026-11-28"));
    await db.prepare("UPDATE sessions SET created_at = created_at - 86400001").run();
    const res = await b.post("/journal/2026-11-28/delete", { _csrf: csrf });
    expect(loc(res)).toBe("/auth/sign-in?next=%2Fjournal%2F2026-11-28&silent=1");
  });

  it("a value that does not decrypt is logged with a fixed line, without ids or text", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await put(ALICE.sub, "2026-11-27", "v1:not-a-real-ciphertext-at-all-xxxxxxxxxxxxxxxx");
    const logged: unknown[][] = [];
    const orig = console.error;
    console.error = (...args: unknown[]) => void logged.push(args);
    try {
      await b.fetch("/journal/2026-11-27");
      await b.fetch("/my-data/export.json");
    } finally {
      console.error = orig;
    }
    expect(logged.length).toBeGreaterThan(0);
    for (const l of logged) expect(l).toEqual(["decrypt failed", "gratitude"]);
  });

  it("a form token from an earlier session gives the text back with a note, and saves nothing", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const res = await b.post("/journal/2026-11-28", { _csrf: "old-token", item1: "Keep me", note: "and me" });
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain("signed in again in another tab");
    expect(html).toContain('value="Keep me"');
    expect(html).toContain("and me</textarea>");
    expect((await db.prepare("SELECT COUNT(*) AS n FROM gratitude_entries").first<{ n: number }>())!.n).toBe(0);
  });

  it("the printable page shows journal entries as entries", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await put(ALICE.sub, "2026-11-28", { items: ["One", "Two"], note: "A note" });
    const html = await (await b.fetch("/my-data/print")).text();
    expect(html).toContain('<div class="journal-entry"><strong>2026-11-28</strong><ul><li>One</li><li>Two</li></ul><p>A note</p></div>');
  });
});
