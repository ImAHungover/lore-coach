// C13: quarterly goals (plan §6.2): quarters in the account's time zone, 1–3 goals a quarter, the weekly progress
// check, the end-of-quarter review with carry-over, the quarter review reminder, and how goals show on Today, the
// week page, history, the export and the delete.
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { mondayOf } from "../src/activity";
import { decryptJson, encryptJson } from "../src/crypt";
import { decryptWith, exportData, remainingRows } from "../src/data";
import {
  carryTarget,
  quarterEnd,
  quarterOf,
  quarterStart,
  reviewDatesFrom,
  reviewOpen,
  reviewOpens,
  reviewReminderDate,
  shiftQuarter,
} from "../src/goals-data";
import { todayIn } from "../src/journal";
import { nextSendAt, zonedToUtc } from "../src/schedule";
import { ALICE, BOB, Browser, csrfOf, firstSignIn, loc, ORIGIN } from "./helpers";

const db = env.DB;
const KEY = env.COACH_DATA_KEY;
const TZ = "Europe/Vienna"; // firstSignIn's zone
const OTHER_KEY = "b3RoZXIta2V5LW90aGVyLWtleS1vdGhlci1rZXktb3RoZXItMDE=";
const today = () => todayIn(TZ);
const thisQ = () => quarterOf(today());

beforeEach(async () => {
  await db.prepare("DELETE FROM accounts").run();
});

const signedIn = async (sub: string = ALICE.sub) => {
  const b = new Browser();
  await firstSignIn(b, sub);
  return b;
};
const rid = (n: number) => `rid${String(n).padStart(19, "0")}`;
const addGoal = async (b: Browser, fields: Record<string, string> = {}, n = Math.floor(Math.random() * 1e9)) => {
  const q = fields.q ?? thisQ();
  const token = await csrfOf(await b.fetch(`/goals/new?q=${q}`));
  return b.post("/goals/new", { _csrf: token, q, rid: rid(n), what: "Walk outside", value: "", why: "", when: "", then: "", ...fields });
};
const goalRows = async (sub: string = ALICE.sub) =>
  (
    await db
      .prepare("SELECT id, quarter, value_slot, body_enc, outcome, next_step, review_enc, carried_from FROM goals WHERE account_id = ? ORDER BY created_at, id")
      .bind(sub)
      .all<{ id: string; quarter: string; value_slot: string | null; body_enc: string; outcome: string | null; next_step: string | null; review_enc: string | null; carried_from: string | null }>()
  ).results;
/** A goal written straight into the database, e.g. in a past quarter. */
const insertGoal = async (quarter: string, what: string, id = crypto.randomUUID().replace(/-/g, "").slice(0, 22), sub: string = ALICE.sub, key = KEY) => {
  const body = await encryptJson(key, sub, "goal", { what, why: "", when: "", then: "" });
  await db
    .prepare("INSERT INTO goals (id, account_id, quarter, body_enc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, sub, quarter, body, Date.now(), Date.now())
    .run();
  return id;
};
const check = async (b: Browser, fields: Record<string, string>, back = "goals") => {
  const token = await csrfOf(await b.fetch(back === "week" ? "/week" : "/goals"));
  return b.post("/goals/check", { _csrf: token, back, ...fields });
};

describe("quarters", () => {
  it("are calendar quarters, with their first and last days", () => {
    expect(quarterOf("2027-01-01")).toBe("2027-Q1");
    expect(quarterOf("2027-03-31")).toBe("2027-Q1");
    expect(quarterOf("2027-04-01")).toBe("2027-Q2");
    expect(quarterOf("2027-12-31")).toBe("2027-Q4");
    expect(quarterStart("2027-Q3")).toBe("2027-07-01");
    expect(quarterEnd("2027-Q1")).toBe("2027-03-31");
    expect(quarterEnd("2027-Q2")).toBe("2027-06-30");
    expect(quarterEnd("2028-Q1")).toBe("2028-03-31");
    expect(shiftQuarter("2027-Q4", 1)).toBe("2028-Q1");
    expect(shiftQuarter("2027-Q1", -1)).toBe("2026-Q4");
  });

  it("follow the account's time zone: 31 March 23:30 in Vienna is still Q1, 00:30 is Q2", () => {
    expect(quarterOf(todayIn(TZ, Date.parse("2027-03-31T21:30:00Z")))).toBe("2027-Q1");
    expect(quarterOf(todayIn(TZ, Date.parse("2027-03-31T22:30:00Z")))).toBe("2027-Q2");
    // The same instant is still Q1 in New York.
    expect(quarterOf(todayIn("America/New_York", Date.parse("2027-03-31T22:30:00Z")))).toBe("2027-Q1");
  });

  it("open the review 14 days before the end, remind 7 days before, and carry into the next quarter or today's", () => {
    expect(reviewOpens("2027-Q1")).toBe("2027-03-17");
    expect(reviewOpen("2027-Q1", "2027-03-16")).toBe(false);
    expect(reviewOpen("2027-Q1", "2027-03-17")).toBe(true);
    expect(reviewOpen("2027-Q1", "2027-09-01")).toBe(true);
    expect(reviewReminderDate("2027-Q2")).toBe("2027-06-23");
    expect(reviewDatesFrom("2027-03-25", 2)).toEqual(["2027-06-23", "2027-09-23"]);
    expect(carryTarget("2027-Q1", "2027-03-20")).toBe("2027-Q2");
    expect(carryTarget("2027-Q1", "2027-08-01")).toBe("2027-Q3");
  });
});

describe("goals", () => {
  it("need a sign-in; the page has the crisis box, the intro and an add button", async () => {
    expect(loc(await new Browser().fetch("/goals"))).toContain("/auth/sign-in");
    const b = await signedIn();
    const page = await (await b.fetch("/goals")).text();
    expect(page).toContain('class="crisis"');
    expect(page).toContain(`href="/goals/new?q=${thisQ()}"`);
    expect(await (await b.fetch("/goals/new")).text()).toContain('class="crisis"');
  });

  it("are saved encrypted, at most 3 a quarter, and the same form sent twice is one goal", async () => {
    const b = await signedIn();
    expect((await addGoal(b, { what: "Walk outside", when: "it's Monday after work", then: "walk 20 minutes" }, 1)).status).toBe(303);
    expect((await addGoal(b, { what: "Walk outside again" }, 1)).status).toBe(303);
    let r = await goalRows();
    expect(r).toHaveLength(1);
    expect(r[0]!.body_enc).not.toContain("Walk");
    expect(await decryptJson(KEY, ALICE.sub, "goal", r[0]!.body_enc)).toEqual({ what: "Walk outside again", why: "", when: "", then: "" });
    await addGoal(b, { what: "Two" }, 2);
    await addGoal(b, { what: "Three" }, 3);
    const fourth = await addGoal(b, { what: "Four" }, 4);
    expect(fourth.status).toBe(400);
    expect(await fourth.text()).toContain('value="Four"');
    r = await goalRows();
    expect(r).toHaveLength(3);
    const page = await (await b.fetch("/goals")).text();
    expect(page).toContain("Walk outside again");
    expect(page).not.toContain(`href="/goals/new?q=`);
  });

  it("refuses an empty or too long goal, and a stale form token, keeping what was typed", async () => {
    const b = await signedIn();
    expect((await addGoal(b, { what: "" })).status).toBe(400);
    const long = await addGoal(b, { what: "x".repeat(121) });
    expect(long.status).toBe(400);
    const stale = await b.post("/goals/new", { _csrf: "nope", q: thisQ(), rid: rid(9), what: "Kept text" });
    expect(stale.status).toBe(400);
    expect(await stale.text()).toContain('value="Kept text"');
    expect(await goalRows()).toHaveLength(0);
  });

  it("can be tied only to one of the person's own values", async () => {
    const b = await signedIn();
    const now = Date.now();
    const body = await encryptJson(KEY, ALICE.sub, "value", { note: "", name: "" });
    await db.prepare("INSERT INTO value_choices VALUES (?, 'health', 1, ?, ?, ?)").bind(ALICE.sub, body, now, now).run();
    await addGoal(b, { what: "A", value: "health" }, 1);
    await addGoal(b, { what: "B", value: "family" }, 2);
    const r = await goalRows();
    expect(r.map((g) => g.value_slot)).toEqual(["health", null]);
    expect(await (await b.fetch("/goals")).text()).toContain("For: Health");
  });

  it("serves up to three values, kept in the values page's order; a fourth is refused with the picks kept (owner, 2026-12-13)", async () => {
    const b = await signedIn();
    const now = Date.now();
    const body = await encryptJson(KEY, ALICE.sub, "value", { note: "", name: "" });
    for (const [slot, rank] of [["health", 1], ["family", 2], ["honesty", 3], ["courage", 4]] as const)
      await db.prepare("INSERT INTO value_choices VALUES (?, ?, ?, ?, ?, ?)").bind(ALICE.sub, slot, rank, body, now, now).run();
    const post = async (values: string[], n: number) => {
      const q = thisQ();
      const f = new URLSearchParams({ _csrf: await csrfOf(await b.fetch(`/goals/new?q=${q}`)), q, rid: rid(n), what: `Goal ${n}`, why: "", when: "", then: "" });
      for (const v of values) f.append("value", v);
      return b.fetch("/goals/new", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: ORIGIN }, body: f.toString() });
    };
    expect((await post(["honesty", "health", "spirituality"], 1)).status).toBe(303);
    const many = await post(["health", "family", "honesty", "courage"], 2);
    expect(many.status).toBe(400);
    const html = await many.text();
    expect(html).toContain("A goal can serve up to 3 values.");
    expect(html.match(/name="value" value="[a-z]+" checked=""/g)).toHaveLength(4);
    // A value no longer chosen (here "spirituality") doesn't count toward the limit.
    expect((await post(["health", "family", "honesty", "spirituality"], 3)).status).toBe(303);
    expect((await goalRows()).map((g) => g.value_slot)).toEqual(["health honesty", "health family honesty"]);
    expect(await (await b.fetch("/goals")).text()).toContain("For: Health, Honesty");
    const [g] = await goalRows();
    expect(await (await b.fetch(`/goals/${g!.id}`)).text()).toMatch(/value="health" checked=""[\s\S]*value="family"\/>[\s\S]*value="honesty" checked=""/);
    expect((await exportData(db, ALICE.sub, decryptWith(KEY))).goals).toEqual([
      expect.objectContaining({ values: ["health", "honesty"] }),
      expect.objectContaining({ values: ["health", "family", "honesty"] }),
    ]);
    expect(await (await b.fetch("/my-data/print")).text()).toContain("health, honesty");
  });

  it("can be changed and deleted this quarter; a past quarter's goal can't be changed", async () => {
    const b = await signedIn();
    await addGoal(b, { what: "Old words" }, 1);
    const [g] = await goalRows();
    const form = await b.fetch(`/goals/${g!.id}`);
    expect(await form.clone().text()).toContain("Old words");
    const saved = await b.post(`/goals/${g!.id}`, { _csrf: await csrfOf(form), what: "New words", why: "Because", when: "", then: "", value: "" });
    expect(loc(saved)).toBe(`/goals?q=${thisQ()}&notice=saved`);
    expect(await decryptJson(KEY, ALICE.sub, "goal", (await goalRows())[0]!.body_enc)).toMatchObject({ what: "New words", why: "Because" });

    const past = await insertGoal(shiftQuarter(thisQ(), -1), "Past goal");
    expect(loc(await b.fetch(`/goals/${past}`))).toBe(`/goals?q=${shiftQuarter(thisQ(), -1)}`);
    const closed = await b.post(`/goals/${past}`, { _csrf: await csrfOf(await b.fetch("/goals")), what: "Changed" });
    expect(closed.status).toBe(400);
    expect(await decryptJson(KEY, ALICE.sub, "goal", (await goalRows()).find((x) => x.id === past)!.body_enc)).toMatchObject({ what: "Past goal" });

    const del = await b.post(`/goals/${g!.id}/delete`, { _csrf: await csrfOf(await b.fetch("/goals")) });
    expect(loc(del)).toContain("notice=deleted");
    expect((await goalRows()).map((x) => x.id)).toEqual([past]);
  });

  it("another account never sees, changes or deletes them", async () => {
    const a = await signedIn();
    await addGoal(a, { what: "Alice's goal" }, 1);
    const [g] = await goalRows();
    const b = await signedIn(BOB.sub);
    expect(await (await b.fetch("/goals")).text()).not.toContain("Alice's goal");
    expect((await b.fetch(`/goals/${g!.id}`)).status).toBe(404);
    expect(loc(await b.post(`/goals/${g!.id}`, { _csrf: await csrfOf(await b.fetch("/goals")), what: "Bob was here" }))).toContain("notice=gone");
    expect(loc(await b.post(`/goals/${g!.id}/delete`, { _csrf: await csrfOf(await b.fetch("/goals")) }))).toContain("notice=gone");
    expect(await goalRows()).toHaveLength(1);
    expect(await decryptJson(KEY, ALICE.sub, "goal", (await goalRows())[0]!.body_enc)).toMatchObject({ what: "Alice's goal" });
  });

  it("the next quarter can be planned; nothing further ahead", async () => {
    const b = await signedIn();
    const next = shiftQuarter(thisQ(), 1);
    expect((await addGoal(b, { q: next, what: "Next one" }, 1)).status).toBe(303);
    expect((await goalRows())[0]!.quarter).toBe(next);
    await addGoal(b, { q: shiftQuarter(thisQ(), 2), what: "Too far" }, 2);
    expect((await goalRows())[1]!.quarter).toBe(thisQ());
    expect(await (await b.fetch(`/goals?q=${shiftQuarter(thisQ(), 2)}`)).text()).not.toContain("Next one");
  });
});

describe("the weekly check", () => {
  it("saves progress for this week's Monday with an encrypted line, and updates on a second save", async () => {
    const b = await signedIn();
    await addGoal(b, { what: "Walk" }, 1);
    const [g] = await goalRows();
    expect(loc(await check(b, { [`progress_${g!.id}`]: "30", [`note_${g!.id}`]: "Two walks" }))).toBe("/goals?notice=checked");
    await check(b, { [`progress_${g!.id}`]: "40", [`note_${g!.id}`]: "Three walks" });
    const rows = (await db.prepare("SELECT week, progress, note_enc FROM goal_checks WHERE account_id = ?").bind(ALICE.sub).all<{ week: string; progress: number; note_enc: string }>()).results;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.week).toBe(mondayOf(today()));
    expect(rows[0]!.progress).toBe(40);
    expect(rows[0]!.note_enc).not.toContain("walks");
    expect(await decryptJson(KEY, ALICE.sub, "goal", rows[0]!.note_enc)).toBe("Three walks");
    const page = await (await b.fetch("/goals")).text();
    expect(page).toContain('value="40" selected');
    expect(page).toContain("40 %");
  });

  it("ignores a progress that isn't a step of 10 and goals of other quarters or accounts", async () => {
    const b = await signedIn();
    await addGoal(b, { what: "Walk" }, 1);
    const [g] = await goalRows();
    const past = await insertGoal(shiftQuarter(thisQ(), -1), "Past");
    const bobs = await insertGoal(thisQ(), "Bob's", undefined, BOB.sub).catch(() => null); // Bob has no account yet
    await check(b, { [`progress_${g!.id}`]: "35", [`progress_${past}`]: "50", ...(bobs ? { [`progress_${bobs}`]: "50" } : {}) });
    expect((await db.prepare("SELECT COUNT(*) AS n FROM goal_checks").first<{ n: number }>())!.n).toBe(0);
  });

  it("Today lists it, open then done; the week page holds the form and returns to itself", async () => {
    const b = await signedIn();
    await addGoal(b, { what: "Walk" }, 1);
    const [g] = await goalRows();
    let home = await (await b.fetch("/")).text();
    expect(home).toContain("Weekly goals check");
    expect(home).toContain("Once a week, a minute");
    const week = await (await b.fetch("/week")).text();
    expect(week).toContain('action="/goals/check"');
    expect(week).toContain(`name="progress_${g!.id}"`);
    expect(loc(await check(b, { [`progress_${g!.id}`]: "20" }, "week"))).toBe("/week?notice=goalsChecked");
    home = await (await b.fetch("/")).text();
    expect(home).toMatch(/Weekly goals check[\s\S]*Done this week/);
    expect(await (await b.fetch("/history?type=goals")).text()).toContain("Goals check");
  });

  it("a past week on the week page lists that week's progress", async () => {
    const b = await signedIn();
    const id = await insertGoal(shiftQuarter(thisQ(), -1), "Old goal");
    const monday = mondayOf(quarterEnd(shiftQuarter(thisQ(), -1)));
    await db.prepare("INSERT INTO goal_checks VALUES (?, ?, ?, 70, NULL, ?)").bind(ALICE.sub, id, monday, Date.parse(`${monday}T10:00:00Z`)).run();
    const page = await (await b.fetch(`/week?start=${monday}`)).text();
    expect(page).toContain("Old goal: 70 %");
  });

  it("a line that can't be opened stays unless something new is typed", async () => {
    const b = await signedIn();
    await addGoal(b, { what: "Walk" }, 1);
    const [g] = await goalRows();
    const broken = await encryptJson(OTHER_KEY, ALICE.sub, "goal", "old line");
    await db.prepare("INSERT INTO goal_checks VALUES (?, ?, ?, 10, ?, ?)").bind(ALICE.sub, g!.id, mondayOf(today()), broken, Date.now()).run();
    expect(await (await b.fetch("/goals")).text()).toContain("This week&#39;s line can&#39;t be opened");
    await check(b, { [`progress_${g!.id}`]: "20", [`note_${g!.id}`]: "" });
    const row = await db.prepare("SELECT progress, note_enc FROM goal_checks WHERE goal_id = ?").bind(g!.id).first<{ progress: number; note_enc: string }>();
    expect(row).toEqual({ progress: 20, note_enc: broken });
  });
});

describe("the quarter review", () => {
  const lastQ = () => shiftQuarter(thisQ(), -1);

  it("is not offered before 14 days ahead of the quarter's end", async () => {
    const b = await signedIn();
    await addGoal(b, { what: "Walk" }, 1);
    const page = await (await b.fetch(`/goals/review?q=${thisQ()}`)).text();
    if (reviewOpen(thisQ(), today())) expect(page).toContain('action="/goals/review"');
    else expect(page).not.toContain('action="/goals/review"');
  });

  it("asks for both how it went and what next, then saves the review encrypted", async () => {
    const b = await signedIn();
    const id = await insertGoal(lastQ(), "Read more");
    const form = await b.fetch(`/goals/review?q=${lastQ()}`);
    const token = await csrfOf(form.clone());
    expect(await form.text()).toContain('class="crisis"');
    const half = await b.post("/goals/review", { _csrf: token, q: lastQ(), [`outcome_${id}`]: "partly", [`helped_${id}`]: "Mornings" });
    expect(half.status).toBe(400);
    expect(await half.text()).toContain("Mornings");
    const ok = await b.post("/goals/review", { _csrf: token, q: lastQ(), [`outcome_${id}`]: "partly", [`next_${id}`]: "let_go", [`helped_${id}`]: "Mornings" });
    expect(loc(ok)).toBe(`/goals?q=${lastQ()}&notice=reviewed`);
    const [g] = await goalRows();
    expect(g).toMatchObject({ outcome: "partly", next_step: "let_go" });
    expect(g!.review_enc).not.toContain("Mornings");
    expect(await decryptJson(KEY, ALICE.sub, "goal", g!.review_enc!)).toEqual({ helped: "Mornings" });
    expect(await (await b.fetch("/history?type=goals")).text()).toContain("Quarter review");
  });

  it("copies kept and changed goals once into the quarter after (or today's), never let-go ones", async () => {
    const b = await signedIn();
    const keep = await insertGoal(lastQ(), "Keep me");
    const change = await insertGoal(lastQ(), "Change me");
    const go = await insertGoal(lastQ(), "Let me go");
    const fields = {
      q: lastQ(),
      [`outcome_${keep}`]: "done",
      [`next_${keep}`]: "keep",
      [`outcome_${change}`]: "partly",
      [`next_${change}`]: "change",
      [`outcome_${go}`]: "not_yet",
      [`next_${go}`]: "let_go",
    };
    const token = await csrfOf(await b.fetch(`/goals/review?q=${lastQ()}`));
    const target = carryTarget(lastQ(), today());
    expect(loc(await b.post("/goals/review", { _csrf: token, ...fields }))).toBe(`/goals?q=${target}&notice=reviewed`);
    await b.post("/goals/review", { _csrf: token, ...fields }); // again: no second copies
    const copies = (await goalRows()).filter((g) => g.quarter === target);
    expect(copies.map((g) => g.carried_from).sort()).toEqual([keep, change].sort());
    const texts = await Promise.all(copies.map(async (g) => ((await decryptJson(KEY, ALICE.sub, "goal", g.body_enc)) as { what: string }).what));
    expect(texts.sort()).toEqual(["Change me", "Keep me"]);
    expect(await (await b.fetch(`/goals?q=${target}`)).text()).toContain("Carried over from an earlier quarter");
  });

  it("says so when the quarter it copies into is full", async () => {
    const b = await signedIn();
    const target = carryTarget(lastQ(), today());
    for (const w of ["A", "B", "C"]) await insertGoal(target, w);
    const keep = await insertGoal(lastQ(), "Keep me");
    const token = await csrfOf(await b.fetch(`/goals/review?q=${lastQ()}`));
    const res = await b.post("/goals/review", { _csrf: token, q: lastQ(), [`outcome_${keep}`]: "done", [`next_${keep}`]: "keep" });
    expect(loc(res)).toBe(`/goals?q=${target}&notice=carriedFull`);
    expect((await goalRows()).filter((g) => g.quarter === target)).toHaveLength(3);
  });
});

describe("review fixes", () => {
  const lastQ = () => shiftQuarter(thisQ(), -1);

  it("text typed for a goal without both answers is not dropped: the form comes back", async () => {
    const b = await signedIn();
    const a = await insertGoal(lastQ(), "A");
    const c = await insertGoal(lastQ(), "B");
    const token = await csrfOf(await b.fetch(`/goals/review?q=${lastQ()}`));
    const res = await b.post("/goals/review", { _csrf: token, q: lastQ(), [`outcome_${a}`]: "done", [`next_${a}`]: "let_go", [`helped_${c}`]: "Only text" });
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain("Only text");
    expect(html.match(/aria-invalid="true"/g)).toHaveLength(2);
    expect((await goalRows()).every((g) => g.outcome === null)).toBe(true);
  });

  it("a copy is made only on the first keep: a deleted copy doesn't come back, a later let-go leaves it", async () => {
    const b = await signedIn();
    const keep = await insertGoal(lastQ(), "Keep me");
    const target = carryTarget(lastQ(), today());
    const token = await csrfOf(await b.fetch(`/goals/review?q=${lastQ()}`));
    const send = (next: string) => b.post("/goals/review", { _csrf: token, q: lastQ(), [`outcome_${keep}`]: "done", [`next_${keep}`]: next });
    await send("keep");
    const copy = (await goalRows()).find((g) => g.carried_from === keep)!;
    expect(copy.quarter).toBe(target);
    await send("let_go");
    expect((await goalRows()).some((g) => g.carried_from === keep)).toBe(true);
    await db.prepare("DELETE FROM goals WHERE id = ?").bind(copy.id).run();
    await send("keep");
    // It was "let go" in between, so "keep" again is a new decision: one copy, never two.
    expect((await goalRows()).filter((g) => g.carried_from === keep)).toHaveLength(1);
    await db.prepare("DELETE FROM goals WHERE carried_from = ?").bind(keep).run();
    await send("keep");
    expect((await goalRows()).some((g) => g.carried_from === keep)).toBe(false);
  });

  it("a new-goal form sent again after its quarter is over doesn't change that quarter's goal", async () => {
    const b = await signedIn();
    expect((await addGoal(b, { what: "First" }, 7)).status).toBe(303);
    const [g] = await goalRows();
    await db.prepare("UPDATE goals SET quarter = ? WHERE id = ?").bind(lastQ(), g!.id).run();
    expect((await addGoal(b, { what: "Sent again" }, 7)).status).toBe(400);
    expect(await decryptJson(KEY, ALICE.sub, "goal", (await goalRows())[0]!.body_enc)).toMatchObject({ what: "First" });
  });

  it("a check with no goal of this quarter saves nothing and says so; the week page still lists last quarter's checks", async () => {
    const b = await signedIn();
    const past = await insertGoal(lastQ(), "Last quarter's goal");
    const res = await check(b, { [`progress_${past}`]: "50" });
    expect(res.status).toBe(400);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM goal_checks").first<{ n: number }>())!.n).toBe(0);
    await addGoal(b, { what: "This quarter's goal" }, 8);
    await db.prepare("INSERT INTO goal_checks VALUES (?, ?, ?, 60, NULL, ?)").bind(ALICE.sub, past, mondayOf(today()), Date.now()).run();
    const week = await (await b.fetch("/week")).text();
    expect(week).toContain('action="/goals/check"');
    expect(week).toContain("Last quarter&#39;s goal: 60 %");
  });
});

describe("the quarter review reminder", () => {
  it("comes 7 days before each quarter ends, in the account's time zone", () => {
    const rule = { kind: "quarter_review" as const, days: 127, time: "18:00" };
    expect(nextSendAt(rule, TZ, Date.parse("2027-03-20T12:00:00Z"))).toBe(zonedToUtc("2027-03-24", "18:00", TZ));
    expect(nextSendAt(rule, TZ, zonedToUtc("2027-03-24", "18:00", TZ))).toBe(zonedToUtc("2027-06-23", "18:00", TZ));
    expect(nextSendAt(rule, TZ, Date.parse("2027-11-01T12:00:00Z"))).toBe(zonedToUtc("2027-12-24", "18:00", TZ));
  });

  it("can be added, says when it comes, and goes into the calendar file", async () => {
    const b = await signedIn();
    const form = await b.fetch("/reminders/new?kind=quarter_review");
    const html = await form.clone().text();
    expect(html).toContain("7 days before the end of March, June, September and December.");
    expect(html).not.toContain('name="day"');
    const saved = await b.post("/reminders", { _csrf: await csrfOf(form), kind: "quarter_review", rid: rid(1), time: "18:00" });
    expect(loc(saved)).toBe("/reminders?added=1");
    expect(await (await b.fetch("/reminders")).text()).toContain("7 days before each quarter ends, at 18:00");
    const ics = await (await b.fetch("/reminders/calendar.ics")).text();
    expect(ics).toContain("RRULE:FREQ=YEARLY;BYMONTH=3,6,9,12;BYMONTHDAY=-8");
    expect(ics).toContain(`DTSTART;TZID=${TZ}:${reviewDatesFrom(today(), 1)[0]!.replace(/-/g, "")}T180000`);
    expect(ics).toContain("/goals/review");
  });
});

describe("goals elsewhere", () => {
  it("the Tools menu and the consent text name goals", async () => {
    const b = await signedIn();
    expect(await (await b.fetch("/goals")).text()).toContain('href="/goals"');
    const { translator } = await import("../src/i18n");
    for (const l of ["en", "hu", "de"] as const) expect(translator(l)("consent.what")).toMatch(/goals|célja|ziele/i);
  });

  it("the export holds goals, reviews and checks in plain words; the delete removes them", async () => {
    const b = await signedIn();
    await addGoal(b, { what: "Walk", why: "Health", when: "Monday", then: "walk" }, 1);
    const [g] = await goalRows();
    await check(b, { [`progress_${g!.id}`]: "50", [`note_${g!.id}`]: "Half way" });
    const broken = await insertGoal(thisQ(), "Hidden", undefined, ALICE.sub, OTHER_KEY);
    const data = await exportData(db, ALICE.sub, decryptWith(KEY));
    expect(data.goals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: g!.id, quarter: thisQ(), what: "Walk", why: "Health", if: "Monday", then: "walk", outcome: null, whatHelped: null }),
        expect.objectContaining({ id: broken, entry: { unreadable: true } }),
      ]),
    );
    expect(data.goalChecks).toEqual([expect.objectContaining({ goal: g!.id, week: mondayOf(today()), progress: 50, note: "Half way" })]);
    const print = await (await b.fetch("/my-data/print")).text();
    expect(print).toContain("Quarterly goals");
    expect(print).toContain("Half way");
    const del = await b.post("/my-data/delete", { _csrf: await csrfOf(await b.fetch("/my-data")), confirm: "yes" });
    expect(del.status).toBeLessThan(400);
    expect(await remainingRows(db, ALICE.sub)).toBe(0);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM goal_checks").first<{ n: number }>())!.n).toBe(0);
  });
});
