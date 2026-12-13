// C12: values (plan §6.2): choosing 3–5 (up to 2 of one's own), notes and order, the weekly check, and how they
// show on Today, the week page, history, the export and the delete.
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { mondayOf } from "../src/activity";
import { decryptJson, encryptJson } from "../src/crypt";
import { decryptWith, exportData, remainingRows } from "../src/data";
import { shiftDay, todayIn } from "../src/journal";
import { VALUES_SOURCE_SHA256, valuesText } from "../src/values-data";
import { parseValues } from "../tools/values-parser.mjs";
import enMd from "../content/en/values.md?raw";
import huMd from "../content/hu/values.md?raw";
import deMd from "../content/de/values.md?raw";
import { ALICE, BOB, Browser, csrfOf, firstSignIn, loc } from "./helpers";

const db = env.DB;
const KEY = env.COACH_DATA_KEY;
const TZ = "Europe/Vienna"; // firstSignIn's zone
const OTHER_KEY = "b3RoZXIta2V5LW90aGVyLWtleS1vdGhlci1rZXktb3RoZXItMDE=";
/** Makes a row that can't be opened with today's key (as after a restore with the wrong COACH_DATA_KEY). */
const breakRow = async (slot: string, body = { note: "old note", name: slot.startsWith("own") ? "Old name" : "" }) => {
  const enc = await encryptJson(OTHER_KEY, ALICE.sub, "value", body);
  await db.prepare("UPDATE value_choices SET body_enc = ? WHERE account_id = ? AND slot = ?").bind(enc, ALICE.sub, slot).run();
  return enc;
};
const bodyOf = async (slot: string) =>
  (await db.prepare("SELECT body_enc FROM value_choices WHERE account_id = ? AND slot = ?").bind(ALICE.sub, slot).first<{ body_enc: string }>())?.body_enc;

beforeEach(async () => {
  await db.prepare("DELETE FROM accounts").run();
});

const signedIn = async (sub: string = ALICE.sub) => {
  const b = new Browser();
  await firstSignIn(b, sub);
  return b;
};
const csrf = async (b: Browser, path = "/values") => csrfOf(await b.fetch(path));
const choose = async (b: Browser, values: string[], own: [string, string] = ["", ""]) => {
  const token = await csrf(b, "/values/choose");
  const body = new URLSearchParams({ _csrf: token, own1: own[0], own2: own[1] });
  for (const v of values) body.append("value", v);
  return b.fetch("/values/choose", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "http://localhost:8789" },
    body: body.toString(),
  });
};
const rows = async (sub: string = ALICE.sub) =>
  (await db.prepare("SELECT slot, rank, body_enc FROM value_choices WHERE account_id = ? ORDER BY rank").bind(sub).all<{ slot: string; rank: number; body_enc: string }>())
    .results;
const checks = async (sub: string = ALICE.sub) =>
  (await db.prepare("SELECT week, slot, score FROM value_checks WHERE account_id = ? ORDER BY slot").bind(sub).all<{ week: string; slot: string; score: number }>()).results;

describe("values list (built from content/)", () => {
  it("the built data comes from exactly the Markdown in content/", async () => {
    const sha = async (t: string) =>
      [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    expect(VALUES_SOURCE_SHA256).toEqual({ en: await sha(enMd), hu: await sha(huMd), de: await sha(deMd) });
  });

  it("each language has an intro, the weekly question and the same 30 keys in the same order", () => {
    const keys = valuesText("en").values.map((v) => v.key);
    expect(keys).toHaveLength(30);
    for (const l of ["en", "hu", "de"] as const) {
      const v = valuesText(l);
      expect(v.intro.length).toBeGreaterThan(20);
      expect(v.question).toMatch(/\?$/);
      expect(v.values.map((x) => x.key)).toEqual(keys);
    }
  });

  it("the parser refuses a malformed line, a doubled key and a missing section", () => {
    const ok = "## Intro\nHi there.\n## Weekly check\nHow?\n## Values\n" + Array.from({ length: 10 }, (_, i) => `- k${"abcdefghij"[i]} | W | Line`).join("\n");
    expect(parseValues(ok, "x").values).toHaveLength(10);
    expect(() => parseValues(ok.replace("- ka | W | Line", "- ka | W"), "x")).toThrow(/key \| word \| line/);
    expect(() => parseValues(ok.replace("- kb |", "- ka |"), "x")).toThrow(/twice/);
    expect(() => parseValues(ok.replace("## Weekly check\nHow?\n", ""), "x")).toThrow(/Weekly check/);
  });
});

describe("choosing values", () => {
  it("needs a sign-in, and shows the list with the crisis box", async () => {
    const out = await new Browser().fetch("/values");
    expect(loc(out)).toContain("/auth/sign-in");
    const b = await signedIn();
    const page = await (await b.fetch("/values")).text();
    expect(page).toContain('class="crisis"');
    expect(page).toContain('href="/values/choose"');
    const pick = await (await b.fetch("/values/choose")).text();
    expect(pick.match(/name="value"/g)).toHaveLength(30);
    expect(pick).toContain('class="crisis"');
  });

  it("refuses fewer than 3 or more than 5, keeping what was ticked", async () => {
    const b = await signedIn();
    const two = await choose(b, ["family", "honesty"]);
    expect(two.status).toBe(400);
    const html = await two.text();
    expect(html).toContain("Right now there are 2");
    expect(html).toMatch(/value="family" checked/);
    expect((await choose(b, ["family", "honesty", "courage", "health", "growth"], ["Music", ""])).status).toBe(400);
    expect(await rows()).toHaveLength(0);
  });

  it("saves 3–5 in order, own values encrypted, and refuses an own name that is too long", async () => {
    const b = await signedIn();
    expect((await choose(b, ["honesty", "family"], ["Music", ""])).status).toBe(303);
    const r = await rows();
    expect(r.map((x) => x.slot)).toEqual(["honesty", "family", "own1"]);
    expect(r[2]!.body_enc).not.toContain("Music");
    expect(await decryptJson(KEY, ALICE.sub, "value", r[2]!.body_enc)).toEqual({ note: "", name: "Music" });
    const page = await (await b.fetch("/values")).text();
    expect(page).toContain("Music");
    expect(page).toContain("Honesty");
    const long = await choose(b, ["honesty", "family"], ["x".repeat(41), ""]);
    expect(long.status).toBe(400);
  });

  it("keeps the order of values that stay, adds new ones after, and a stale form token saves nothing", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty", "courage"]);
    await choose(b, ["courage", "health", "family"]);
    expect((await rows()).map((x) => x.slot)).toEqual(["family", "courage", "health"]);
    const stale = await b.fetch("/values/choose", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "http://localhost:8789" },
      body: "_csrf=nope&value=love&value=kindness&value=calm",
    });
    expect(stale.status).toBe(400);
    expect(await stale.text()).toMatch(/value="love" checked/);
    expect((await rows()).map((x) => x.slot)).toEqual(["family", "courage", "health"]);
  });

  it("a form from another site is refused", async () => {
    const b = await signedIn();
    const token = await csrf(b, "/values/choose");
    const res = await b.post("/values/choose", { _csrf: token, value: "family" }, "https://evil.example");
    expect(res.status).toBe(403);
  });
});

describe("notes and order", () => {
  it("saves each note encrypted and the new order", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty", "courage"]);
    const token = await csrf(b);
    const res = await b.post("/values/notes", {
      _csrf: token,
      note_family: "Sunday lunch, every week",
      rank_family: "3",
      note_honesty: "",
      rank_honesty: "1",
      note_courage: "Speak up at work",
      rank_courage: "2",
    });
    expect(res.status).toBe(303);
    expect(loc(res)).toBe("/values?notice=saved");
    const r = await rows();
    expect(r.map((x) => x.slot)).toEqual(["honesty", "courage", "family"]);
    expect(r.every((x) => !x.body_enc.includes("Sunday") && !x.body_enc.includes("Speak"))).toBe(true);
    expect(await decryptJson(KEY, ALICE.sub, "value", r[2]!.body_enc)).toEqual({ note: "Sunday lunch, every week", name: "" });
    expect(await (await b.fetch("/values")).text()).toContain("Sunday lunch, every week");
  });

  it("a note that is too long saves nothing and comes back typed", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty", "courage"]);
    const res = await b.post("/values/notes", { _csrf: await csrf(b), note_family: "y".repeat(201), note_honesty: "kept text" });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("kept text");
    expect(await decryptJson(KEY, ALICE.sub, "value", (await rows())[1]!.body_enc)).toEqual({ note: "", name: "" });
  });
});

describe("the weekly check", () => {
  it("saves 1–5 for this week's Monday (the account's time zone), updates on a second save, ignores other values", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty", "courage"]);
    const monday = mondayOf(todayIn(TZ));
    let res = await b.post("/values/check", { _csrf: await csrf(b), score_family: "4", score_honesty: "9", score_love: "5" });
    expect(res.status).toBe(303);
    expect(loc(res)).toBe("/values?notice=checked");
    expect(await checks()).toEqual([{ week: monday, slot: "family", score: 4 }]);
    res = await b.post("/values/check", { _csrf: await csrf(b), score_family: "2", score_courage: "5", back: "week" });
    expect(loc(res)).toBe("/week?notice=checked");
    expect(await checks()).toEqual([
      { week: monday, slot: "courage", score: 5 },
      { week: monday, slot: "family", score: 2 },
    ]);
    const page = await (await b.fetch("/values")).text();
    expect(page).toMatch(/name="score_family" value="2" checked/);
  });

  it("asks for at least one number", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty", "courage"]);
    const res = await b.post("/values/check", { _csrf: await csrf(b) });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("at least one value");
    const fromWeek = await b.post("/values/check", { _csrf: await csrf(b), back: "week" });
    expect(loc(fromWeek)).toBe("/week?notice=noScore");
  });

  it("dropping an own value drops its scores; a list value's scores stay for later", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty"], ["Music", ""]);
    await b.post("/values/check", { _csrf: await csrf(b), score_family: "3", score_own1: "4" });
    await choose(b, ["honesty", "courage", "health"]);
    expect((await checks()).map((c) => c.slot)).toEqual(["family"]);
  });

  it("renaming an own value starts its scores again", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty"], ["Music", ""]);
    await b.post("/values/check", { _csrf: await csrf(b), score_own1: "4" });
    await choose(b, ["family", "honesty"], ["Music", ""]);
    expect(await checks()).toHaveLength(1);
    await choose(b, ["family", "honesty"], ["Running", ""]);
    expect(await checks()).toHaveLength(0);
  });

  it("the list is shown as tags: each keeps its checkbox and its line for screen readers, and all lines can be opened", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty", "courage"]);
    const html = await (await b.fetch("/values/choose")).text();
    expect(html).toMatch(/<label title="[^"]+"><input type="checkbox" name="value" value="family" checked=""\/><span class="value-word">Family<\/span><span class="sr-only"> · [^<]+<\/span><\/label>/);
    expect(html).toContain('<details class="value-meanings"><summary>What each value means</summary>');
    expect(html.match(/<dt>/g)).toHaveLength(html.match(/name="value"/g)!.length);
  });

  it("removing or renaming an own value unlinks the goals that served it; a list value's goals stay linked", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty"], ["Faith", "Music"]);
    const goal = (id: string, slot: string) =>
      db.prepare("INSERT INTO goals (id, account_id, quarter, value_slot, body_enc, created_at, updated_at) VALUES (?, ?, '2026-Q4', ?, 'v1:x', 1, 1)").bind(id, ALICE.sub, slot).run();
    await goal("g1", "own1");
    await goal("g2", "own2");
    await goal("g3", "family");
    await goal("g4", "own1 family own2");
    const slots = async () =>
      Object.fromEntries((await db.prepare("SELECT id, value_slot FROM goals WHERE account_id = ? ORDER BY id").bind(ALICE.sub).all<{ id: string; value_slot: string | null }>()).results.map((r) => [r.id, r.value_slot]));
    await choose(b, ["family", "honesty"], ["Faith", "Music"]);
    expect(await slots()).toEqual({ g1: "own1", g2: "own2", g3: "family", g4: "own1 family own2" });
    await choose(b, ["family", "honesty"], ["Fitness", ""]);
    expect(await slots()).toEqual({ g1: null, g2: null, g3: "family", g4: "family" });
  });

  it("shows a trend of the last 12 weeks", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty", "courage"]);
    const monday = mondayOf(todayIn(TZ));
    await db.prepare("INSERT INTO value_checks (account_id, week, slot, score, checked_at) VALUES (?, ?, 'family', 5, ?)")
      .bind(ALICE.sub, shiftDay(monday, -14), Date.now() - 14 * 86_400_000)
      .run();
    const page = await (await b.fetch("/values")).text();
    expect(page.match(/<ol class="trend"/g)).toHaveLength(3);
    expect(page.match(/<li class="s5">/g)).toHaveLength(1);
    expect(page).toContain("no check");
  });
});

describe("values elsewhere", () => {
  it("Today lists the weekly check, open then done; the week page holds the form; history has the kind", async () => {
    const b = await signedIn();
    expect(await (await b.fetch("/")).text()).not.toContain("Weekly values check");
    await choose(b, ["family", "honesty", "courage"]);
    let today = await (await b.fetch("/")).text();
    expect(today).toContain("Weekly values check");
    expect(today).toContain("Once a week, a few seconds");
    const week = await (await b.fetch("/week")).text();
    expect(week).toContain('action="/values/check"');
    expect(week).toContain('name="back" value="week"');
    await b.post("/values/check", { _csrf: await csrf(b), score_family: "4" });
    today = await (await b.fetch("/")).text();
    expect(today).toContain("Done this week");
    const hist = await (await b.fetch("/history?type=values")).text();
    expect(hist).toContain("Values check");
    expect(hist).toContain("1 values rated");
    const menu = await (await b.fetch("/more")).text();
    expect(menu).toContain('href="/values"');
    expect(menu).toContain("What matters most to you");
  });

  it("another account never sees them", async () => {
    const a = await signedIn();
    await choose(a, ["family", "honesty"], ["Secret own value", ""]);
    const b = await signedIn(BOB.sub);
    const page = await (await b.fetch("/values")).text();
    expect(page).not.toContain("Secret own value");
    expect(page).toContain('href="/values/choose"');
    expect(await rows(BOB.sub)).toHaveLength(0);
  });

  it("the export holds the values and checks in plain words; the delete removes them", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty"], ["Music", ""]);
    await b.post("/values/notes", { _csrf: await csrf(b), note_family: "Sunday lunch" });
    await b.post("/values/check", { _csrf: await csrf(b), score_family: "4" });
    const data = await exportData(db, ALICE.sub, decryptWith(KEY));
    expect(data.values).toEqual([
      expect.objectContaining({ value: "family", place: 1, note: "Sunday lunch", ownName: null }),
      expect.objectContaining({ value: "honesty", place: 2, note: "" }),
      expect.objectContaining({ value: "own1", place: 3, ownName: "Music" }),
    ]);
    expect(data.valueChecks).toEqual([expect.objectContaining({ value: "family", score: 4 })]);
    const print = await (await b.fetch("/my-data/print")).text();
    expect(print).toContain("Sunday lunch");
    expect(print).toContain("Weekly values checks");
    const page = await b.fetch("/my-data");
    const del = await b.post("/my-data/delete", { _csrf: await csrfOf(page), confirm: "yes" });
    expect(del.status).toBe(303);
    expect(await remainingRows(db, ALICE.sub)).toBe(0);
  });
});

describe("review fixes (rows that can't be opened, older forms, past weeks)", () => {
  it("an own value that can't be opened survives an unchanged save, with its scores, and its name is never blanked", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty"], ["Music", ""]);
    await b.post("/values/check", { _csrf: await csrf(b), score_own1: "4" });
    const enc = await breakRow("own1");
    const pick = await (await b.fetch("/values/choose")).text();
    expect(pick).toMatch(/name="keep_own1" value="1" checked/);
    // The browser sends the ticked keep box and an empty name.
    const token = await csrf(b, "/values/choose");
    const res = await b.fetch("/values/choose", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "http://localhost:8789" },
      body: `_csrf=${token}&value=family&value=honesty&own1=&own2=&keep_own1=1`,
    });
    expect(res.status).toBe(303);
    expect(await bodyOf("own1")).toBe(enc);
    expect(await checks()).toHaveLength(1);
    // The main page offers no note box for it, and a notes save leaves its text alone.
    const main = await (await b.fetch("/values")).text();
    expect(main).not.toContain('name="note_own1"');
    await b.post("/values/notes", { _csrf: await csrf(b), note_family: "x", note_own1: "typed anyway" });
    expect(await bodyOf("own1")).toBe(enc);
  });

  it("unticking keep removes it; typing a new name over it is a new value without the old scores", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty"], ["Music", ""]);
    await b.post("/values/check", { _csrf: await csrf(b), score_own1: "4" });
    await breakRow("own1");
    await choose(b, ["family", "honesty"], ["Running", ""]);
    expect(await decryptJson(KEY, ALICE.sub, "value", (await bodyOf("own1"))!)).toEqual({ note: "", name: "Running" });
    expect(await checks()).toHaveLength(0);
    await breakRow("own1");
    expect((await choose(b, ["family", "honesty", "courage"])).status).toBe(303);
    expect((await rows()).map((r) => r.slot)).toEqual(["family", "honesty", "courage"]);
  });

  it("a listed value whose note can't be opened keeps it unless a new note is typed", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty", "courage"]);
    const enc = await breakRow("family");
    await b.post("/values/notes", { _csrf: await csrf(b), note_family: "", rank_family: "3", rank_honesty: "1", rank_courage: "2" });
    expect(await bodyOf("family")).toBe(enc);
    expect((await rows()).map((r) => r.slot)).toEqual(["honesty", "courage", "family"]);
    await b.post("/values/notes", { _csrf: await csrf(b), note_family: "new note" });
    expect(await decryptJson(KEY, ALICE.sub, "value", (await bodyOf("family"))!)).toEqual({ note: "new note", name: "" });
  });

  it("a notes form from an older tab leaves notes it didn't show alone", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty", "courage"]);
    const old = await csrf(b);
    await choose(b, ["family", "honesty", "courage", "health"]);
    await b.post("/values/notes", { _csrf: await csrf(b), note_health: "Walk daily" });
    await b.post("/values/notes", { _csrf: old, note_family: "Sunday lunch", note_honesty: "", note_courage: "" });
    expect(await decryptJson(KEY, ALICE.sub, "value", (await bodyOf("health"))!)).toEqual({ note: "Walk daily", name: "" });
  });

  it("a past week lists its scores, also for values no longer chosen", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty", "courage"]);
    const last = shiftDay(mondayOf(todayIn(TZ)), -7);
    await db.prepare("INSERT INTO value_checks (account_id, week, slot, score, checked_at) VALUES (?, ?, 'love', 3, ?)")
      .bind(ALICE.sub, last, Date.now() - 7 * 86_400_000)
      .run();
    const page = await (await b.fetch(`/week?start=${last}`)).text();
    expect(page).toContain("Love: 3 / 5");
    expect(page).not.toContain('action="/values/check"');
  });

  it("each note and place label names its value, and the scale's meaning is tied to each group", async () => {
    const b = await signedIn();
    await choose(b, ["family", "honesty", "courage"]);
    const page = await (await b.fetch("/values")).text();
    expect(page).toMatch(/What it means to me<span class="sr-only"> · Family<\/span>/);
    expect(page).toMatch(/Place<span class="sr-only"> · Honesty<\/span>/);
    expect(page.match(/aria-describedby="scale-help-values"/g)).toHaveLength(3);
    expect(page).toContain('id="scale-help-values"');
  });

  it("new accounts consent to a text that names values (consent version 2)", async () => {
    await signedIn();
    expect((await db.prepare("SELECT consent_version FROM accounts WHERE account_id = ?").bind(ALICE.sub).first<{ consent_version: string }>())?.consent_version).toBe(
      "coach-consent-2",
    );
  });
});
