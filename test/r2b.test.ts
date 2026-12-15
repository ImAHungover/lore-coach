// R2b: weekly catch-ups in programmes (plan §6.5, choice Q13): three optional answers, encrypted, edit and delete,
// in history, the calendar, Your week, the export and the delete.
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_ANSWER } from "../src/catchups";
import { shiftDay, todayIn } from "../src/journal";
import { programmeBySlug } from "../src/programme-data";
import { ALICE, BOB, Browser, csrfOf, firstSignIn, loc } from "./helpers";

const db = env.DB;
const TZ = "Europe/Vienna"; // the test account's zone (firstSignIn)
const MIND = programmeBySlug("mindful-6w")!;

beforeEach(async () => {
  await db.prepare("DELETE FROM accounts").run();
});

const catchupRows = () => db.prepare("SELECT * FROM programme_catchups WHERE account_id = ?").bind(ALICE.sub).all<Record<string, unknown>>().then((r) => r.results);

/** Alice runs the mindfulness programme, started `daysAgo` days ago; returns the run's start date. */
async function running(b: Browser, daysAgo: number) {
  await firstSignIn(b);
  const csrf = await csrfOf(await b.fetch("/programme"));
  await b.post("/programme/mindful-6w/start", { _csrf: csrf });
  const run = shiftDay(todayIn(TZ), -daysAgo);
  await db.prepare("UPDATE programmes SET started_on = ? WHERE account_id = ?").bind(run, ALICE.sub).run();
  return run;
}

async function save(b: Browser, path: string, fields: Record<string, string>) {
  const csrf = await csrfOf(await b.fetch(path));
  return b.post(path, { _csrf: csrf, ...fields });
}

describe("weekly catch-ups (R2b)", () => {
  it("offered on the week's last day; saved encrypted; edited; deleted", async () => {
    const b = new Browser();
    const run = await running(b, 6); // day 7: week 1 ends today
    const page = await (await b.fetch("/programme/mindful-6w")).text();
    const path = `/programme/mindful-6w/catchup/${run}/1`;
    expect(page).toContain("This week ends today");
    expect(page).toContain(`href="${path}"`);

    const form = await (await b.fetch(path)).text();
    expect(form).toContain("How did this week&#39;s practice go?");
    expect(form).toContain('class="crisis"');
    expect(loc(await save(b, path, { how: "Calmer than I thought", helped: "", next: "Body scan" }))).toBe(`${path}?saved=1`);
    const [row] = await catchupRows();
    expect(row).toMatchObject({ programme: MIND.id, run_started_on: run, week: 1 });
    expect(String(row!.body_enc)).not.toContain("Calmer");
    expect(await (await b.fetch(path)).text()).toContain("Calmer than I thought</textarea>");

    await save(b, path, { how: "Changed", helped: "", next: "" });
    expect(await catchupRows()).toHaveLength(1);
    expect(await (await b.fetch(path)).text()).toContain("Changed</textarea>");
    expect(await (await b.fetch("/programme/mindful-6w")).text()).toContain("Your catch-up for week 1");

    const csrf = await csrfOf(await b.fetch(path));
    expect(loc(await b.post(`${path}/delete`, { _csrf: csrf }))).toBe("/programme/mindful-6w?catchup=deleted");
    expect(await catchupRows()).toHaveLength(0);
  });

  it("refuses empty and too long answers, weeks not reached, other runs, bad addresses", async () => {
    const b = new Browser();
    const run = await running(b, 3); // day 4: week 1
    const path = `/programme/mindful-6w/catchup/${run}/1`;
    expect((await save(b, path, { how: "", helped: " ", next: "" })).status).toBe(400);
    expect((await save(b, path, { how: "x".repeat(MAX_ANSWER + 1) })).status).toBe(400);
    expect((await b.fetch(`/programme/mindful-6w/catchup/${run}/2`)).status).toBe(404); // week 2 not reached
    expect((await save(b, `/programme/mindful-6w/catchup/${run}/1`, { how: "ok" })).status).toBe(303);
    for (const bad of [`${shiftDay(run, -1)}/1`, `${run}/0`, `${run}/7`, `${run}/x`, "2026-1-1/1"]) {
      expect([bad, (await b.fetch(`/programme/mindful-6w/catchup/${bad}`)).status]).toEqual([bad, 404]);
    }
    expect((await b.fetch(`/programme/nope/catchup/${run}/1`)).status).toBe(404);
    expect(await catchupRows()).toHaveLength(1);
  });

  it("only the owner sees it; a stale form token keeps the text", async () => {
    const b = new Browser();
    const run = await running(b, 6);
    const path = `/programme/mindful-6w/catchup/${run}/1`;
    await save(b, path, { how: "Mine" });
    const bob = new Browser();
    await firstSignIn(bob, BOB.sub);
    expect((await bob.fetch(path)).status).toBe(404);
    const stale = await b.post(path, { _csrf: "x", how: "Typed text" });
    expect(stale.status).toBe(400);
    expect(await stale.text()).toContain("Typed text</textarea>");
  });

  it("starting again keeps old catch-ups with their run; history, Your week, export and delete include them", async () => {
    const b = new Browser();
    const run = await running(b, 6);
    await save(b, `/programme/mindful-6w/catchup/${run}/1`, { how: "First run" });
    await db.prepare("UPDATE programmes SET stopped_at = 1 WHERE account_id = ?").bind(ALICE.sub).run();
    const csrf = await csrfOf(await b.fetch("/programme"));
    await b.post("/programme/mindful-6w/start", { _csrf: csrf });
    expect(await catchupRows()).toHaveLength(1);
    // The old run's catch-up still opens and can be edited.
    expect(await (await b.fetch(`/programme/mindful-6w/catchup/${run}/1`)).text()).toContain("First run</textarea>");

    const history = await (await b.fetch("/history?type=programme")).text();
    expect(history).toContain("Mindfulness in practice, 6 weeks, week 1: catch-up");
    expect(history).toContain("First run");
    expect(await (await b.fetch("/week")).text()).toContain("Mindfulness in practice, 6 weeks, week 1: catch-up");

    const data = (await (await b.fetch("/my-data/export.json")).json()) as { programmeCatchups: { week: number; answers: { how: string } }[] };
    expect(data.programmeCatchups).toEqual([expect.objectContaining({ week: 1, answers: { how: "First run", helped: "", next: "" } })]);
    expect(await (await b.fetch("/my-data/print")).text()).toContain("First run");

    await db.prepare("DELETE FROM accounts WHERE account_id = ?").bind(ALICE.sub).run();
    expect(await catchupRows()).toHaveLength(0);
  });

  it("after the session ended: a save comes back to its form, a delete without 'not saved', start/tick/stop to the programme", async () => {
    const b = new Browser();
    const run = await running(b, 6);
    const path = `/programme/mindful-6w/catchup/${run}/1`;
    const csrf = await csrfOf(await b.fetch(path));
    await db.prepare("UPDATE sessions SET created_at = created_at - 86400001").run();
    const next = async (to: string) => new URL(loc(await b.post(to, { _csrf: csrf, how: "lost" })), "http://x").searchParams.get("next");
    expect(await next(path)).toBe(`${path}?interrupted=1`);
    expect(await next(`${path}/delete`)).toBe(path);
    expect(await next("/programme/mindful-6w/tick")).toBe("/programme/mindful-6w");
    expect(await catchupRows()).toHaveLength(0);
  });

  it("an unreadable catch-up keeps every page working", async () => {
    const b = new Browser();
    const run = await running(b, 6);
    await db.prepare("INSERT INTO programme_catchups VALUES (?, ?, ?, 1, 'broken', ?, ?)").bind(ALICE.sub, MIND.id, run, Date.now(), Date.now()).run();
    const page = await b.fetch(`/programme/mindful-6w/catchup/${run}/1`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("can&#39;t be opened right now");
    for (const u of ["/history?type=programme", "/calendar", "/week", "/my-data/print", "/programme/mindful-6w"]) expect([u, (await b.fetch(u)).status]).toEqual([u, 200]);
    const data = (await (await b.fetch("/my-data/export.json")).json()) as { programmeCatchups: { answers: unknown }[] };
    expect(data.programmeCatchups[0]!.answers).toEqual({ unreadable: true });
  });

  it("no new week for an old run or past the stop day; none in the start programme", async () => {
    const b = new Browser();
    const run = await running(b, 20); // day 21: week 3
    await save(b, `/programme/mindful-6w/catchup/${run}/1`, { how: "old run" });
    // Stopped on day 9 (week 2): week 2 still opens, week 3 doesn't.
    const stopDay = Date.parse(`${shiftDay(run, 8)}T12:00:00Z`);
    await db.prepare("UPDATE programmes SET stopped_at = ? WHERE account_id = ?").bind(stopDay, ALICE.sub).run();
    expect((await b.fetch(`/programme/mindful-6w/catchup/${run}/2`)).status).toBe(200);
    expect((await b.fetch(`/programme/mindful-6w/catchup/${run}/3`)).status).toBe(404);
    // Started again: the old run's existing week 1 opens, its week 2 is new and refused.
    const csrf = await csrfOf(await b.fetch("/programme"));
    await b.post("/programme/mindful-6w/start", { _csrf: csrf });
    expect((await b.fetch(`/programme/mindful-6w/catchup/${run}/1`)).status).toBe(200);
    expect((await save(b, `/programme/mindful-6w/catchup/${run}/1`, { how: "edited" })).status).toBe(303);
    expect((await b.fetch(`/programme/mindful-6w/catchup/${run}/2`)).status).toBe(404);
    // The start programme has no catch-ups.
    await b.post("/programme/start-4w/start", { _csrf: csrf });
    await db.prepare("UPDATE programmes SET started_on = ? WHERE account_id = ? AND programme = 'start-4w@1'").bind(shiftDay(todayIn(TZ), -6), ALICE.sub).run();
    expect(await (await b.fetch("/programme/start-4w")).text()).not.toContain("catch-up");
    expect((await b.fetch(`/programme/start-4w/catchup/${shiftDay(todayIn(TZ), -6)}/1`)).status).toBe(404);
  });
});
