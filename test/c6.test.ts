import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { decryptJson, encryptJson } from "../src/crypt";
import { decryptWith, exportData } from "../src/data";
import { LIST_LIMIT, MAX_MOOD_NAME, MAX_TEXT, type ThoughtBody } from "../src/thoughts";
import { ALICE, BOB, Browser, csrfOf, firstSignIn, loc, signInAt } from "./helpers";

const db = env.DB;
const KEY = env.COACH_DATA_KEY;
const count = async () => (await db.prepare("SELECT COUNT(*) AS n FROM thought_records").first<{ n: number }>())!.n;

beforeEach(async () => {
  await db.prepare("DELETE FROM accounts").run();
});

const FULL = {
  situation: "Meeting ran late, boss frowned",
  beforeName1: "anxious",
  beforeRate1: "80",
  beforeName2: "sad",
  beforeRate2: "40",
  thoughts: "I'm going to be fired",
  evidenceFor: "He frowned",
  evidenceAgainst: "He praised my report last week",
  balanced: "He may just be tired",
  afterName1: "anxious",
  afterRate1: "35",
};

async function create(b: Browser, fields: Record<string, string>, origin?: string) {
  const csrf = await csrfOf(await b.fetch("/thoughts/new"));
  return b.post("/thoughts", { _csrf: csrf, ...fields }, origin);
}

describe("thought record (C6)", () => {
  it("the new form has the 7 columns with hints, the crisis box, and mood rows", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const html = await (await b.fetch("/thoughts/new")).text();
    for (const label of ["Situation", "Feelings", "Automatic thoughts", "Evidence for", "Evidence against", "Balanced thought", "Feelings now"]) {
      expect(html).toContain(label);
    }
    expect(html).toContain('class="crisis"');
    expect(html).toContain('name="beforeRate3"');
    expect(html).toContain('name="afterName1"');
    expect(html).toContain('min="0" max="100"');
  });

  it("saves encrypted with the strongest mood before/after plain, shows it back, lists it with the trend", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const res = await create(b, FULL);
    expect(res.status).toBe(303);
    const id = /^\/thoughts\/([A-Za-z0-9_-]{22})\?saved=1$/.exec(loc(res))![1]!;
    const row = await db.prepare("SELECT * FROM thought_records WHERE id = ?").bind(id).first<Record<string, unknown>>();
    expect(row).toMatchObject({ account_id: ALICE.sub, mood_before: 80, mood_after: 35 });
    expect(String(row!.body_enc)).toMatch(/^v1:/);
    expect(String(row!.body_enc)).not.toContain("fired");
    const body = await decryptJson<ThoughtBody>(KEY, ALICE.sub, "thought", String(row!.body_enc));
    expect(body).toEqual({
      situation: "Meeting ran late, boss frowned",
      moodsBefore: [{ name: "anxious", rate: 80 }, { name: "sad", rate: 40 }],
      thoughts: "I'm going to be fired",
      evidenceFor: "He frowned",
      evidenceAgainst: "He praised my report last week",
      balanced: "He may just be tired",
      moodsAfter: [{ name: "anxious", rate: 35 }],
    });
    const page = await (await b.fetch(loc(res))).text();
    expect(page).toContain("Saved.");
    // C10a: the record opens read only; the form is on /edit.
    expect(page).toContain('<p class="pre">He may just be tired</p>');
    expect(page).toContain(`href="/thoughts/${id}/edit"`);
    const form = await (await b.fetch(`/thoughts/${id}/edit`)).text();
    expect(form).toContain("He may just be tired</textarea>");
    expect(form).toContain('value="anxious"');
    expect(form).toContain('value="80"');
    const list = await (await b.fetch("/thoughts")).text();
    expect(list).toContain(`href="/thoughts/${id}"`);
    expect(list).toContain("strongest feeling 80 → 35");
    expect(list).not.toContain("On average"); // one record: no average yet
    await create(b, { ...FULL, beforeRate1: "60", afterRate1: "45" }); // 80→35 and 60→45: average −30
    expect(await (await b.fetch("/thoughts")).text()).toContain("eased by 30 points by the end (over 2 records");
    expect(list).toContain("Meeting ran late");
  });

  it("edits in place and deletes", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const id = /\/thoughts\/([^?]+)/.exec(loc(await create(b, FULL)))![1]!;
    const csrf = await csrfOf(await b.fetch(`/thoughts/${id}`));
    const res = await b.post(`/thoughts/${id}`, { _csrf: csrf, ...FULL, afterRate1: "20" });
    expect(loc(res)).toBe(`/thoughts/${id}?saved=1`);
    expect(await count()).toBe(1);
    expect(await db.prepare("SELECT mood_after FROM thought_records").first()).toEqual({ mood_after: 20 });
    const del = await b.post(`/thoughts/${id}/delete`, { _csrf: csrf });
    expect(loc(del)).toBe("/thoughts?deleted=1");
    expect(await count()).toBe(0);
    expect(await (await b.fetch("/thoughts?deleted=1")).text()).toContain("was deleted");
  });

  it("refuses a missing situation, a bad rating, a mood without a name, and too-long text; keeps what was typed", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const cases: [Record<string, string>, string][] = [
      [{ ...FULL, situation: "  " }, "Please describe the situation"],
      [{ ...FULL, beforeRate1: "101" }, "a number from 0 to 100"],
      [{ ...FULL, beforeRate1: "abc" }, "a number from 0 to 100"],
      [{ ...FULL, beforeName2: "", beforeRate2: "40" }, "a number from 0 to 100"],
      [{ ...FULL, thoughts: "x".repeat(MAX_TEXT + 1) }, "too long"],
      [{ ...FULL, beforeName1: "x".repeat(MAX_MOOD_NAME + 1) }, "too long"],
    ];
    for (const [fields, msg] of cases) {
      const res = await create(b, fields);
      expect([msg, res.status]).toEqual([msg, 400]);
      const html = await res.text();
      expect(html).toContain(msg);
      expect(html).toContain("He praised my report last week</textarea>");
    }
    expect(await count()).toBe(0);
  });

  it("a record with only a situation is fine (no trend for it); empty mood rows are ignored", async () => {
    const b = new Browser();
    await firstSignIn(b);
    expect((await create(b, { situation: "Just this" })).status).toBe(303);
    expect(await db.prepare("SELECT mood_before, mood_after FROM thought_records").first()).toEqual({ mood_before: null, mood_after: null });
    expect(await (await b.fetch("/thoughts")).text()).not.toContain("On average");
  });

  it("needs sign-in, same origin and the form token; another account's records are not found", async () => {
    expect((await new Browser().fetch("/thoughts")).status).toBe(303);
    const a = new Browser();
    await firstSignIn(a);
    expect((await create(a, FULL, "https://evil.example")).status).toBe(403);
    const stale = await a.post("/thoughts", { _csrf: "old", ...FULL });
    expect(stale.status).toBe(400);
    expect(await stale.text()).toContain("signed in again in another tab");
    expect(await count()).toBe(0);
    const id = /\/thoughts\/([^?]+)/.exec(loc(await create(a, FULL)))![1]!;
    const b = new Browser();
    await firstSignIn(b, BOB.sub);
    expect((await b.fetch(`/thoughts/${id}`)).status).toBe(404);
    const bCsrf = await csrfOf(await b.fetch("/thoughts/new"));
    const hijack = await b.post(`/thoughts/${id}`, { _csrf: bCsrf, ...FULL, situation: "hijack" });
    expect(hijack.status).toBe(400); // to Bob it doesn't exist: his own text comes back, nothing of Alice's
    const hijackHtml = await hijack.text();
    expect(hijackHtml).toContain("no longer exists");
    expect(hijackHtml).not.toContain("Meeting ran late");
    const aliceBody = await decryptJson<ThoughtBody>(KEY, ALICE.sub, "thought", (await db.prepare("SELECT body_enc FROM thought_records WHERE id = ?").bind(id).first<{ body_enc: string }>())!.body_enc);
    expect(aliceBody.situation).toBe("Meeting ran late, boss frowned");
    await b.post(`/thoughts/${id}/delete`, { _csrf: bCsrf });
    expect(await count()).toBe(1);
    expect((await a.fetch("/thoughts/not-an-id")).status).toBe(404);
  });

  it("a save after the session ended goes to sign-in and then says the text was not saved", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const csrf = await csrfOf(await b.fetch("/thoughts/new"));
    await db.prepare("UPDATE sessions SET created_at = created_at - 86400001").run();
    const res = await b.post("/thoughts", { _csrf: csrf, ...FULL });
    expect(loc(res)).toBe("/auth/sign-in?next=%2Fthoughts%2Fnew%3Finterrupted%3D1&silent=1");
    const back = await signInAt(b, ALICE.sub, "/thoughts/new?interrupted=1");
    expect(await (await b.fetch(loc(back))).text()).toContain("your text was not saved");
  });

  it("text is escaped; one record that can't be decrypted doesn't break the list or the export", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const id = /\/thoughts\/([^?]+)/.exec(loc(await create(b, { ...FULL, situation: "<script>alert(1)</script>" })))![1]!;
    expect(await (await b.fetch(`/thoughts/${id}`)).text()).not.toContain("<script>alert");
    await db.prepare("INSERT INTO thought_records VALUES ('bad-bad-bad-bad-bad-ba', ?, 'v1:broken-broken-broken-broken-broken', 90, 10, 1, 1)").bind(ALICE.sub).run();
    const list = await b.fetch("/thoughts");
    expect(list.status).toBe(200);
    expect(await list.text()).toContain("can&#39;t be opened");
    const bad = await b.fetch("/thoughts/bad-bad-bad-bad-bad-ba");
    expect(bad.status).toBe(200);
    expect(await bad.text()).toContain("can&#39;t be opened right now");
    const data = await exportData(db, ALICE.sub, decryptWith(KEY));
    expect(data.thoughtRecords).toHaveLength(2);
    expect(JSON.stringify(data)).not.toContain("v1:");
  });

  it("older records page by page", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const stmts = [];
    for (let i = 0; i < LIST_LIMIT + 2; i++) {
      const body = await encryptJson(KEY, ALICE.sub, "thought", { situation: `record ${i}` });
      stmts.push(db.prepare("INSERT INTO thought_records VALUES (?, ?, ?, NULL, NULL, ?, ?)").bind(`r${String(i).padStart(21, "0")}`, ALICE.sub, body, 1000 + i, 1000 + i));
    }
    await db.batch(stmts);
    const first = await (await b.fetch("/thoughts")).text();
    expect(first).toContain("record 31");
    expect(first).not.toContain("record 0<");
    const older = /href="(\/thoughts\?before=\d+\.[A-Za-z0-9_-]{22})"/.exec(first)![1]!;
    const page2 = await (await b.fetch(older)).text();
    expect(page2).toContain("record 0");
    expect(page2).toContain("record 1");
    expect(page2).not.toContain("record 31");
  });

  it("links: home, the results page's thought-record exercise, and the printable page shows the columns", async () => {
    const b = new Browser();
    await firstSignIn(b);
    expect(await (await b.fetch("/")).text()).toContain('href="/thoughts"');
    await db.prepare("INSERT INTO big5_results VALUES (?, ?, ?, 'en', 'ipip-bfm-50@1', '[]', 50, 50, 50, 10, 50)").bind("T".repeat(22), ALICE.sub, Date.now()).run();
    expect(await (await b.fetch(`/results/${"T".repeat(22)}`)).text()).toContain('<a href="/thoughts/new">Thought record</a>');
    await create(b, FULL);
    const print = await (await b.fetch("/my-data/print")).text();
    expect(print).toContain("<dt>Balanced thought</dt><dd>He may just be tired</dd>");
    expect(print).toContain("<dt>Feelings</dt><dd>anxious 80, sad 40</dd>");
  });
});

describe("C6 review fixes", () => {
  it("the same new form saved twice is one record; saved again after changes, it updates that record", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const html = await (await b.fetch("/thoughts/new")).text();
    const csrf = /name="_csrf" value="([^"]+)"/.exec(html)![1]!;
    const rid = /name="rid" value="([^"]+)"/.exec(html)![1]!;
    const first = await b.post("/thoughts", { _csrf: csrf, rid, ...FULL });
    const second = await b.post("/thoughts", { _csrf: csrf, rid, ...FULL });
    expect(loc(second)).toBe(loc(first));
    expect(await count()).toBe(1);
    await b.post("/thoughts", { _csrf: csrf, rid, ...FULL, afterRate1: "10" });
    expect(await count()).toBe(1);
    expect(await db.prepare("SELECT mood_after FROM thought_records").first()).toEqual({ mood_after: 10 });
    // a fresh form is a fresh record
    await create(b, FULL);
    expect(await count()).toBe(2);
  });

  it("an old new-record form saved again after the record was edited does not overwrite the edit", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const html = await (await b.fetch("/thoughts/new")).text();
    const csrf = /name="_csrf" value="([^"]+)"/.exec(html)![1]!;
    const rid = /name="rid" value="([^"]+)"/.exec(html)![1]!;
    const id = /\/thoughts\/([^?]+)/.exec(loc(await b.post("/thoughts", { _csrf: csrf, rid, ...FULL })))![1]!;
    await new Promise((r) => setTimeout(r, 5)); // the edit gets a later updated_at
    await b.post(`/thoughts/${id}`, { _csrf: csrf, ...FULL, balanced: "Edited on its page" });
    const again = await b.post("/thoughts", { _csrf: csrf, rid, ...FULL, situation: "Second record" });
    expect(loc(again)).not.toContain(id);
    expect(await count()).toBe(2);
    const edited = await decryptJson<ThoughtBody>(KEY, ALICE.sub, "thought", (await db.prepare("SELECT body_enc FROM thought_records WHERE id = ?").bind(id).first<{ body_enc: string }>())!.body_enc);
    expect(edited.balanced).toBe("Edited on its page");
  });

  it("an average that rounds to zero reads 'about the same', never 'eased by 0'", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await create(b, { ...FULL, beforeRate1: "50", afterRate1: "60" });
    await create(b, { ...FULL, beforeRate1: "60", afterRate1: "50" });
    const html = await (await b.fetch("/thoughts")).text();
    expect(html).toContain("stayed about the same");
    expect(html).not.toContain("by 0 points");
  });

  it("editing a record deleted in another tab gives the text back to save as a new record", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const id = /\/thoughts\/([^?]+)/.exec(loc(await create(b, FULL)))![1]!;
    const csrf = await csrfOf(await b.fetch(`/thoughts/${id}`));
    await b.post(`/thoughts/${id}/delete`, { _csrf: csrf });
    const res = await b.post(`/thoughts/${id}`, { _csrf: csrf, ...FULL, balanced: "My new careful wording" });
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain("no longer exists");
    expect(html).toContain("My new careful wording</textarea>");
    expect(html).toContain('action="/thoughts"');
    expect(html).toMatch(/name="rid" value="[A-Za-z0-9_-]{22}"/);
  });

  it("each rating is labelled with its feeling's number, and the feelings' hint is tied to the name inputs", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const html = await (await b.fetch("/thoughts/new")).text();
    expect(html).toContain('<label for="beforeRate2">How strong is feeling 2 (0–100)</label>');
    expect(html).toContain('id="afterName3" name="afterName3" value="" maxlength="40" autocomplete="off" aria-describedby="hint-moodsAfter"');
  });

  it("paging never skips records that share a millisecond", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const stmts = [];
    for (let i = 0; i < LIST_LIMIT + 2; i++) {
      const body = await encryptJson(KEY, ALICE.sub, "thought", { situation: `same-ms ${i}.` });
      stmts.push(db.prepare("INSERT INTO thought_records VALUES (?, ?, ?, NULL, NULL, 5000, 5000)").bind(`s${String(i).padStart(21, "0")}`, ALICE.sub, body));
    }
    await db.batch(stmts);
    const first = await (await b.fetch("/thoughts")).text();
    const older = /href="(\/thoughts\?before=5000\.[A-Za-z0-9_-]{22})"/.exec(first)![1]!;
    const second = await (await b.fetch(older)).text();
    const seen = (h: string) => [...h.matchAll(/same-ms (\d+)\./g)].map((m) => Number(m[1]));
    const all = [...seen(first), ...seen(second)].sort((x, y) => x - y);
    expect(all).toEqual([...Array(LIST_LIMIT + 2).keys()]);
  });

  it("the printable page shows thought-record times in the account's time zone", async () => {
    const b = new Browser();
    await firstSignIn(b); // Europe/Vienna
    const body = await encryptJson(KEY, ALICE.sub, "thought", { situation: "late" });
    const at = Date.UTC(2026, 10, 27, 23, 30); // 28 Nov 00:30 in Vienna
    await db.prepare("INSERT INTO thought_records VALUES ('late-late-late-late-la', ?, ?, NULL, NULL, ?, ?)").bind(ALICE.sub, body, at, at).run();
    const html = await (await b.fetch("/my-data/print")).text();
    expect(html).toContain("<strong>28 Nov 2026, 00:30</strong>");
  });

  it("the stale-token note says which account is signed in now", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const res = await b.post("/thoughts", { _csrf: "old", ...FULL });
    expect(await res.text()).toContain(`You are now signed in as ${ALICE.name}`);
    const j = await b.post("/journal/2026-11-28", { _csrf: "old", item1: "x" });
    expect(await j.text()).toContain(`You are now signed in as ${ALICE.name}`);
  });
});
