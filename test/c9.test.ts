import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { shiftDay, todayIn } from "../src/journal";
import { sendMail, setSenderForTests, type Mail } from "../src/mail";
import { LATE_MS, runReminders, unsubscribeHeaders } from "../src/mail-cron";
import { START } from "../src/programme-data";
import { runCleanup } from "../src/cron";
import { CONFIRM_VALID_MS, DAY_MS, validEmail } from "../src/reminder-email";
import { addMonths, nextSendAt, recomputeAccount, zonedToUtc } from "../src/schedule";
import { ALICE, BOB, Browser, csrfOf, firstSignIn, loc } from "./helpers";

const db = env.DB;
const TZ = "Europe/Vienna"; // the test account's zone (firstSignIn)
const ADDR = "alice@example.com";

let outbox: Mail[] = [];
let failSends = false;
beforeEach(async () => {
  await db.prepare("DELETE FROM accounts").run();
  outbox = [];
  failSends = false;
  setSenderForTests(async (_env, m) => {
    if (failSends) throw Object.assign(new Error("nope"), { code: "E_DELIVERY_FAILED" });
    outbox.push(m);
  });
});
afterEach(() => setSenderForTests(null));

const rows = () => db.prepare("SELECT * FROM reminders WHERE account_id = ? ORDER BY rowid").bind(ALICE.sub).all<Record<string, unknown>>().then((r) => r.results);
const mailRow = (sub: string = ALICE.sub) => db.prepare("SELECT * FROM reminder_email WHERE account_id = ?").bind(sub).first<Record<string, unknown>>();
const linkIn = (m: Mail, path: string) => new RegExp(`http://localhost:8789${path.replace("?", "\\?")}([A-Za-z0-9_-]+)`).exec(m.text)?.[1] ?? "";

/** Moves every confirmation send back by `min` minutes. */
const ageSends = (min: number) => db.prepare("UPDATE confirm_sends SET sent_at = sent_at - ?").bind(min * 60_000).run();

async function addAddress(b: Browser, email = ADDR) {
  const csrf = await csrfOf(await b.fetch("/reminders"));
  return b.post("/reminders/email", { _csrf: csrf, email });
}

/** Signs Alice in with a confirmed address. */
async function confirmed(b: Browser) {
  await firstSignIn(b);
  await addAddress(b);
  const token = linkIn(outbox.at(-1)!, "/email/confirm?t=");
  const r = await b.post("/email/confirm", { t: token });
  expect(r.status).toBe(200);
  outbox = [];
}

async function addReminder(b: Browser, fields: Record<string, string>) {
  const page = await (await b.fetch(`/reminders/new?kind=${fields.kind}`)).text();
  const csrf = /name="_csrf" value="([^"]+)"/.exec(page)![1]!;
  const rid = /name="rid" value="([^"]+)"/.exec(page)![1]!;
  const r = await b.post("/reminders", { _csrf: csrf, rid, ...fields });
  expect(r.status).toBe(303);
  return (await rows()).at(-1)!;
}

describe("send times", () => {
  it("turns a local time into UTC, across daylight saving", () => {
    expect(zonedToUtc("2026-12-03", "20:00", TZ)).toBe(Date.UTC(2026, 11, 3, 19));
    expect(zonedToUtc("2026-07-03", "20:00", TZ)).toBe(Date.UTC(2026, 6, 3, 18));
    // 02:30 doesn't exist on 2027-03-28 in Vienna: it comes out as 03:30 local.
    expect(zonedToUtc("2027-03-28", "02:30", TZ)).toBe(Date.UTC(2027, 2, 28, 1, 30));
    // 02:30 happens twice on 2026-10-25: the first one.
    expect(zonedToUtc("2026-10-25", "02:30", TZ)).toBe(Date.UTC(2026, 9, 25, 0, 30));
    expect(zonedToUtc("2026-12-03", "09:15", "Asia/Kolkata")).toBe(Date.UTC(2026, 11, 3, 3, 45));
    // West of UTC (C9 review): New York skips 02:00–03:00 on 2027-03-14, repeats 01:00–02:00 on 2026-11-01.
    expect(zonedToUtc("2027-03-14", "02:30", "America/New_York")).toBe(Date.UTC(2027, 2, 14, 7, 30)); // 03:30 EDT
    expect(zonedToUtc("2026-11-01", "01:30", "America/New_York")).toBe(Date.UTC(2026, 10, 1, 5, 30)); // the EDT one
    // Santiago skips midnight: 00:30 on 2026-09-06 comes out as 01:30 (-03).
    expect(zonedToUtc("2026-09-06", "00:30", "America/Santiago")).toBe(Date.UTC(2026, 8, 6, 4, 30));
    expect(zonedToUtc("2026-09-06", "08:00", "America/Santiago")).toBe(Date.UTC(2026, 8, 6, 11));
  });

  it("finds the next day in the mask after a moment", () => {
    const thu1900 = Date.UTC(2026, 11, 3, 18); // Thursday 19:00 in Vienna
    expect(nextSendAt({ kind: "gratitude", days: 127, time: "20:00" }, TZ, thu1900)).toBe(Date.UTC(2026, 11, 3, 19));
    expect(nextSendAt({ kind: "gratitude", days: 127, time: "18:00" }, TZ, thu1900)).toBe(Date.UTC(2026, 11, 4, 17));
    expect(nextSendAt({ kind: "checkin", days: 64, time: "18:00" }, TZ, thu1900)).toBe(Date.UTC(2026, 11, 6, 17));
    expect(nextSendAt({ kind: "custom", days: 8, time: "19:00" }, TZ, thu1900)).toBe(Date.UTC(2026, 11, 10, 18)); // a week on
  });

  it("the retake: 3 months after the anchor; when overdue, the next time still ahead (tomorrow, not 3 months on)", () => {
    const now = Date.UTC(2026, 11, 3, 12);
    expect(nextSendAt({ kind: "big5_retake", days: 127, time: "18:00" }, TZ, now, "2026-11-20")).toBe(zonedToUtc("2027-02-20", "18:00", TZ));
    expect(nextSendAt({ kind: "big5_retake", days: 127, time: "18:00" }, TZ, now, null)).toBe(zonedToUtc("2026-12-03", "18:00", TZ));
    expect(nextSendAt({ kind: "big5_retake", days: 127, time: "10:00" }, TZ, now, null)).toBe(zonedToUtc("2026-12-04", "10:00", TZ));
    expect(nextSendAt({ kind: "big5_retake", days: 127, time: "10:00" }, TZ, now, "2026-09-03")).toBe(zonedToUtc("2026-12-04", "10:00", TZ));
    // Just sent (the anchor is the date sent): 3 months on.
    expect(nextSendAt({ kind: "big5_retake", days: 127, time: "10:00" }, TZ, now, "2026-12-03")).toBe(zonedToUtc("2027-03-03", "10:00", TZ));
  });
});

describe("the reminder email address", () => {
  it("checks addresses", () => {
    for (const ok of ["a@b.co", "first.last+tag@sub.example.org"]) expect(validEmail(ok)).toBe(true);
    for (const bad of ["", "a", "a@b", "a@@b.co", "a b@c.co", "<a@b.co>", "a@b.co\nBcc: x@y.z", `${"x".repeat(250)}@b.co`]) expect(validEmail(bad)).toBe(false);
  });

  it("sends a confirmation link, stores the address encrypted and unconfirmed", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const r = await addAddress(b);
    expect(loc(r)).toBe("/reminders?email=sent#email");
    expect(outbox).toHaveLength(1);
    expect(outbox[0]!.to).toBe(ADDR);
    expect(outbox[0]!.subject).toBe("Confirm your email for Coach reminders");
    const token = linkIn(outbox[0]!, "/email/confirm?t=");
    expect(token.length).toBeGreaterThan(20);
    const row = await mailRow();
    expect(String(row!.email_enc)).toMatch(/^v1:/);
    expect(JSON.stringify(row)).not.toContain("alice@");
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row!.verified_at).toBeNull();
    const page = await (await b.fetch("/reminders?email=sent")).text();
    expect(page).toContain("We sent a link to alice@example.com");
    // Not confirmed yet: no "by email" checkbox, but a note that the link is on its way.
    const form = await (await b.fetch("/reminders/new?kind=gratitude")).text();
    expect(form).not.toContain('id="by-email"');
    expect(form).toContain("We sent a confirmation link to alice@example.com");
  });

  it("refuses a bad address and a second link within 10 minutes; a failed send stores nothing but counts", async () => {
    const b = new Browser();
    await firstSignIn(b);
    expect(loc(await addAddress(b, "not an address"))).toBe("/reminders?email=invalid#email");
    failSends = true;
    expect(loc(await addAddress(b))).toBe("/reminders?email=failed#email");
    expect(await mailRow()).toBeNull();
    failSends = false;
    expect(loc(await addAddress(b))).toBe("/reminders?email=wait#email");
    await ageSends(11);
    await addAddress(b);
    expect(loc(await addAddress(b, "other@example.com"))).toBe("/reminders?email=wait#email");
    expect(outbox).toHaveLength(1);
    // After 10 minutes another link can go out.
    await ageSends(11);
    expect(loc(await addAddress(b, "other@example.com"))).toBe("/reminders?email=sent#email");
    expect(outbox.at(-1)!.to).toBe("other@example.com");
  });

  it("the limit holds when the address is removed, for parallel requests, and at 5 a day (C9 review)", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await addAddress(b);
    const csrf = await csrfOf(await b.fetch("/reminders"));
    await b.post("/reminders/email/delete", { _csrf: csrf });
    expect(await mailRow()).toBeNull();
    expect(loc(await addAddress(b, "other@example.com"))).toBe("/reminders?email=wait#email");
    await ageSends(11);
    const csrf2 = await csrfOf(await b.fetch("/reminders"));
    const parallel = await Promise.all([0, 1, 2, 3].map((i) => b.post("/reminders/email", { _csrf: csrf2, email: `p${i}@example.com` })));
    expect(parallel.filter((r) => loc(r) === "/reminders?email=sent#email")).toHaveLength(1);
    expect(outbox).toHaveLength(2);
    for (let i = 0; i < 3; i++) {
      await ageSends(11);
      expect(loc(await addAddress(b, `n${i}@example.com`))).toBe("/reminders?email=sent#email");
    }
    await ageSends(11);
    expect(loc(await addAddress(b, "sixth@example.com"))).toBe("/reminders?email=wait#email");
    expect(outbox).toHaveLength(5);
    // The rows show in the export and go a day later.
    const sends = await db.prepare("SELECT COUNT(*) AS n FROM confirm_sends WHERE account_id = ?").bind(ALICE.sub).first<{ n: number }>();
    expect(sends!.n).toBe(5);
    await runCleanup(db, Date.now() + DAY_MS);
    expect(await db.prepare("SELECT COUNT(*) AS n FROM confirm_sends").first<{ n: number }>()).toEqual({ n: 0 });
  });

  it("an unconfirmed address shows as expired after 24 hours and is deleted a day later", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await addAddress(b);
    await db.prepare("UPDATE reminder_email SET verify_expires_at = ?").bind(Date.now() - 1000).run();
    const page = await (await b.fetch("/reminders")).text();
    expect(page).toContain("The link sent to alice@example.com has expired");
    const form = await (await b.fetch("/reminders/new?kind=gratitude")).text();
    expect(form).toContain("The link sent to alice@example.com has expired. Send it again under Reminders by email");
    expect(form).not.toContain("Add an email address");
    expect(page).toContain("Send the link again");
    await runCleanup(db, Date.now());
    expect(await mailRow()).not.toBeNull();
    await runCleanup(db, Date.now() + DAY_MS);
    expect(await mailRow()).toBeNull();
  });

  it("the link opens a page with a button; only the button confirms, once, within 24 hours", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await addAddress(b);
    const token = linkIn(outbox[0]!, "/email/confirm?t=");
    const anon = new Browser();
    const page = await anon.fetch(`/email/confirm?t=${token}`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('action="/email/confirm"');
    expect((await mailRow())!.verified_at).toBeNull();
    expect((await anon.post("/email/confirm", { t: token }, "https://evil.example")).status).toBe(403);
    const ok = await anon.post("/email/confirm", { t: token });
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain("your address is confirmed");
    expect((await mailRow())!.verified_at).toBeTypeOf("number");
    expect((await anon.post("/email/confirm", { t: token })).status).toBe(400); // used
    expect(await (await b.fetch("/reminders")).text()).toContain("Reminders by email go to alice@example.com");
  });

  it("an expired link confirms nothing", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await addAddress(b);
    const token = linkIn(outbox[0]!, "/email/confirm?t=");
    await db.prepare("UPDATE reminder_email SET verify_expires_at = ?").bind(Date.now() - 1).run();
    expect((await b.post("/email/confirm", { t: token })).status).toBe(400);
    expect((await mailRow())!.verified_at).toBeNull();
    expect(CONFIRM_VALID_MS).toBe(24 * 3_600_000);
  });

  it("removing the address turns email off for every reminder", async () => {
    const b = new Browser();
    await confirmed(b);
    await addReminder(b, { kind: "gratitude", day: "0", time: "20:00", email: "1" });
    const csrf = await csrfOf(await b.fetch("/reminders"));
    expect(loc(await b.post("/reminders/email/delete", { _csrf: csrf }))).toBe("/reminders?email=removed#email");
    expect(await mailRow()).toBeNull();
    expect((await rows())[0]).toMatchObject({ email: 0, next_at: null });
  });
});

describe("reminders by email", () => {
  it("a reminder set to email gets its next send time; email off clears it", async () => {
    const b = new Browser();
    await confirmed(b);
    const before = Date.now();
    const r = await addReminder(b, { kind: "gratitude", day: "0", time: "20:00", email: "1" });
    expect(r.email).toBe(1);
    expect(r.next_at).toBe(nextSendAt({ kind: "gratitude", days: 1, time: "20:00" }, TZ, before));
    expect(await (await b.fetch("/reminders")).text()).toContain("at 20:00 · by email");
    const csrf = await csrfOf(await b.fetch(`/reminders/${r.id}`));
    await b.post(`/reminders/${r.id}`, { _csrf: csrf, day: "0", time: "20:00" });
    expect((await rows())[0]).toMatchObject({ email: 0, next_at: null });
  });

  it("without a confirmed address nothing is scheduled or sent", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await addAddress(b);
    outbox = [];
    const r = await addReminder(b, { kind: "gratitude", day: "0", time: "20:00", email: "1" });
    expect(r.next_at).toBeNull();
    await db.prepare("UPDATE reminders SET next_at = ?").bind(Date.now() - 1000).run();
    expect(await runReminders(env)).toEqual({ sent: 0, skipped: 0 });
    expect(outbox).toHaveLength(0);
  });

  it("the cron sends what is due once, with an unsubscribe link, and moves it on", async () => {
    const b = new Browser();
    await confirmed(b);
    const r = await addReminder(b, { kind: "gratitude", day: "0", time: "20:00", email: "1" });
    const due = Date.now() - 60_000;
    await db.prepare("UPDATE reminders SET days = 127, next_at = ?").bind(due).run();
    const [one, two] = await Promise.all([runReminders(env), runReminders(env)]);
    expect(one.sent + two.sent).toBe(1);
    expect(outbox).toHaveLength(1);
    const m = outbox[0]!;
    expect(m.to).toBe(ADDR);
    expect(m.subject).toBe("Coach: Gratitude journal");
    expect(m.text).toContain("Write down three good things from your day.");
    expect(m.text).toContain("http://localhost:8789/journal");
    const unsub = linkIn(m, "/email/unsubscribe?t=");
    expect(unsub.length).toBeGreaterThan(20);
    expect(m.headers).toBeUndefined(); // http origin: Cloudflare would reject the headers
    expect(unsubscribeHeaders(`https://coach.loredungeon.com/email/unsubscribe?t=${unsub}`)).toEqual({
      "List-Unsubscribe": `<https://coach.loredungeon.com/email/unsubscribe?t=${unsub}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
    const after = (await rows())[0]!;
    expect(after.last_sent_at).toBeTypeOf("number");
    expect(after.next_at as number).toBeGreaterThan(Date.now());
    expect(todayIn(TZ, after.next_at as number) > todayIn(TZ, due) || (after.next_at as number) - due < 86_400_000 + 3_600_000).toBe(true);
    expect(await runReminders(env)).toEqual({ sent: 0, skipped: 0 });
    expect(r.id).toBe(after.id);
  });

  it("a reminder overdue by more than 3 hours is skipped and moved on, not sent late", async () => {
    const b = new Browser();
    await confirmed(b);
    await addReminder(b, { kind: "checkin", day: "6", time: "18:00", email: "1" });
    await db.prepare("UPDATE reminders SET next_at = ?").bind(Date.now() - LATE_MS - 60_000).run();
    expect(await runReminders(env)).toEqual({ sent: 0, skipped: 1 });
    expect(outbox).toHaveLength(0);
    expect((await rows())[0]!.next_at as number).toBeGreaterThan(Date.now());
  });

  it("a custom reminder's text is in the body, not the subject", async () => {
    const b = new Browser();
    await confirmed(b);
    await addReminder(b, { kind: "custom", label: "Call grandma", day: "0", time: "09:00", email: "1" });
    await db.prepare("UPDATE reminders SET next_at = ?").bind(Date.now() - 1000).run();
    await runReminders(env);
    expect(outbox[0]!.subject).toBe("Coach: Your own reminder");
    expect(outbox[0]!.text.split("\n")[0]).toBe("Call grandma");
  });

  it("programme reminders: today's task while the programme runs, nothing otherwise", async () => {
    const b = new Browser();
    await confirmed(b);
    await addReminder(b, { kind: "programme", time: "08:00", email: "1" });
    expect((await rows())[0]).toMatchObject({ days: 127 });
    const due = () => db.prepare("UPDATE reminders SET next_at = ?").bind(Date.now() - 1000).run();
    await due();
    expect(await runReminders(env)).toEqual({ sent: 0, skipped: 1 }); // no programme
    await db.prepare("INSERT INTO programmes (account_id, started_on) VALUES (?, ?)").bind(ALICE.sub, shiftDay(todayIn(TZ), -8)).run();
    await due();
    expect(await runReminders(env)).toEqual({ sent: 1, skipped: 0 });
    expect(outbox[0]!.subject).toBe("Coach: 4-week start programme");
    expect(outbox[0]!.text.split("\n")[0]).toBe(`Day 9: ${START.text("en").weeks[1]!.tasks[1]}`);
    expect(outbox[0]!.text).toContain("http://localhost:8789/programme/start-4w");
    await db.prepare("UPDATE programmes SET stopped_at = ?").bind(Date.now()).run();
    await due();
    expect(await runReminders(env)).toEqual({ sent: 0, skipped: 1 });
  });

  it("the retake email moves on 3 months", async () => {
    const b = new Browser();
    await confirmed(b);
    await addReminder(b, { kind: "big5_retake", time: "18:00", email: "1" });
    const dueAt = Date.now() - 1000;
    await db.prepare("UPDATE reminders SET next_at = ?").bind(dueAt).run();
    await runReminders(env);
    expect(outbox[0]!.subject).toBe("Coach: Big Five test again");
    expect((await rows())[0]!.next_at).toBe(zonedToUtc(addMonths(todayIn(TZ, dueAt), 3), "18:00", TZ));
  });

  it("a retake reminder sent today isn't scheduled for today again when the account is recomputed (C9 review)", async () => {
    const b = new Browser();
    await confirmed(b);
    // A retake overdue (no test) and due a minute ago today.
    await addReminder(b, { kind: "big5_retake", time: "00:00", email: "1" });
    const dueAt = Date.now() - 60_000;
    await db.prepare("UPDATE reminders SET next_at = ?").bind(dueAt).run();
    await runReminders(env);
    expect(outbox).toHaveLength(1);
    const next = (await rows())[0]!.next_at;
    await recomputeAccount(db, ALICE.sub);
    expect((await rows())[0]!.next_at).toBe(next);
  });

  it("a failed send leaves last_sent_at alone; one broken reminder doesn't stop the others (C9 review)", async () => {
    const b = new Browser();
    await confirmed(b);
    await addReminder(b, { kind: "custom", label: "Broken", day: "0", time: "09:00", email: "1" });
    await addReminder(b, { kind: "gratitude", day: "0", time: "20:00", email: "1" });
    // The custom label decrypts to something that isn't JSON.
    const { encryptText } = await import("../src/crypt");
    await db.prepare("UPDATE reminders SET label = ? WHERE kind = 'custom'").bind(await encryptText(env.COACH_DATA_KEY, ALICE.sub, "reminder", "{not json")).run();
    await db.prepare("UPDATE reminders SET next_at = ?").bind(Date.now() - 1000).run();
    expect(await runReminders(env)).toEqual({ sent: 1, skipped: 1 });
    expect(outbox.map((m) => m.subject)).toEqual(["Coach: Gratitude journal"]);
    failSends = true;
    await db.prepare("UPDATE reminders SET next_at = ?, last_sent_at = NULL").bind(Date.now() - 1000).run();
    expect(await runReminders(env)).toEqual({ sent: 0, skipped: 2 });
    for (const row of await rows()) expect(row.last_sent_at).toBeNull();
  });

  it("a reminder keeps 'by email' when saved while a new address waits for its link (C9 review)", async () => {
    const b = new Browser();
    await confirmed(b);
    const form = await (await b.fetch("/reminders/new?kind=gratitude")).text();
    expect(form).toMatch(/<input type="checkbox" id="by-email" name="email" value="1" aria-describedby="by-email-note"\/>/);
    expect(form).not.toContain("Want this reminder by email too?");
    const r = await addReminder(b, { kind: "gratitude", day: "0", time: "20:00", email: "1" });
    await ageSends(11);
    await addAddress(b, "new@example.com"); // pending: no checkbox, so the form doesn't send it
    const csrf = await csrfOf(await b.fetch(`/reminders/${r.id}`));
    await b.post(`/reminders/${r.id}`, { _csrf: csrf, day: "0", time: "21:00" });
    expect((await rows())[0]).toMatchObject({ email: 1, next_at: null, time_local: "21:00" });
    // A new reminder saved meanwhile starts without email.
    expect((await addReminder(b, { kind: "checkin", day: "6", time: "18:00", email: "1" })).email).toBe(0);
  });

  it("the printable My data page shows the next and last email and the confirmation sends (C9 review)", async () => {
    const b = new Browser();
    await confirmed(b);
    await addReminder(b, { kind: "gratitude", day: "0", time: "20:00", email: "1" });
    const page = await (await b.fetch("/my-data/print")).text();
    expect(page).toContain("Next email:");
    expect(page).toContain("Confirmation emails sent (kept 24 hours)");
  });

  it("sends nothing from a non-https origin outside local development (C9 review)", async () => {
    const prod = { ...env, APP_ORIGIN: "http://localhost:8789", DEV_AUTH: "", LORE_ONLINE_URL: "https://online.loredungeon.com" } as unknown as Env;
    expect(await sendMail(prod, { to: ADDR, subject: "s", text: "t" })).toBe(false);
    expect(await sendMail({ ...prod, APP_ORIGIN: "" } as unknown as Env, { to: ADDR, subject: "s", text: "t" })).toBe(false);
    expect(await sendMail({ ...prod, APP_ORIGIN: "https://coach.loredungeon.com" } as unknown as Env, { to: ADDR, subject: "s", text: "t" })).toBe(true);
    expect(await sendMail({ ...prod, LORE_ONLINE_URL: "http://localhost:8787" } as unknown as Env, { to: ADDR, subject: "s", text: "t" })).toBe(true);
    expect(outbox).toHaveLength(2);
  });

  it("an email in the account's language", async () => {
    const b = new Browser();
    await confirmed(b);
    await addReminder(b, { kind: "gratitude", day: "0", time: "20:00", email: "1" });
    await db.prepare("UPDATE accounts SET lang = 'de'").run();
    await db.prepare("UPDATE reminders SET next_at = ?").bind(Date.now() - 1000).run();
    await runReminders(env);
    expect(outbox[0]!.subject).toBe("Coach: Dankbarkeitstagebuch");
    expect(outbox[0]!.text).toContain("Alle Coach-E-Mails beenden:");
  });

  it("changing the time zone moves the send times", async () => {
    const b = new Browser();
    await confirmed(b);
    await addReminder(b, { kind: "gratitude", day: "0", time: "20:00", email: "1" });
    await db.prepare("UPDATE reminders SET days = 127").run();
    const csrf = await csrfOf(await b.fetch("/settings"));
    await b.post("/settings", { _csrf: csrf, lang: "en", time_zone: "America/New_York" });
    const next = (await rows())[0]!.next_at as number;
    expect(new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" }).format(next)).toBe("20:00");
  });
});

describe("unsubscribe", () => {
  async function withEmail() {
    const b = new Browser();
    await confirmed(b);
    await addReminder(b, { kind: "gratitude", day: "0", time: "20:00", email: "1" });
    await db.prepare("UPDATE reminders SET next_at = ?").bind(Date.now() - 1000).run();
    await runReminders(env);
    return linkIn(outbox[0]!, "/email/unsubscribe?t=");
  }

  it("the link keeps working after COACH_COOKIE_KEY changes: the cron stores the new hash (C9 review)", async () => {
    await withEmail();
    // As if the key had changed since the address was saved: the stored hash no longer matches.
    await db.prepare("UPDATE reminder_email SET unsubscribe_hash = 'old'").run();
    await db.prepare("UPDATE reminders SET next_at = ?").bind(Date.now() - 1000).run();
    await runReminders(env);
    const token = linkIn(outbox.at(-1)!, "/email/unsubscribe?t=");
    await new Browser().fetch(`/email/unsubscribe?t=${token}`, { method: "POST", body: "List-Unsubscribe=One-Click", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
    expect(await mailRow()).toBeNull();
  });

  it("one click (RFC 8058) from the mail provider, with no origin or sign-in", async () => {
    const token = await withEmail();
    const r = await new Browser().fetch(`/email/unsubscribe?t=${token}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "List-Unsubscribe=One-Click",
    });
    expect(r.status).toBe(200);
    expect(await mailRow()).toBeNull();
    expect((await rows())[0]).toMatchObject({ email: 0, next_at: null });
  });

  it("opening the link only asks; the button stops the emails", async () => {
    const token = await withEmail();
    const anon = new Browser();
    const page = await anon.fetch(`/email/unsubscribe?t=${token}`);
    expect(await page.text()).toContain("Stop emails");
    expect(await mailRow()).not.toBeNull();
    await anon.post(`/email/unsubscribe?t=${token}`, { t: token });
    expect(await mailRow()).toBeNull();
  });

  it("an unknown token gets the same page and changes nothing", async () => {
    await withEmail();
    const r = await new Browser().post("/email/unsubscribe?t=" + "x".repeat(43), {});
    expect(r.status).toBe(200);
    expect(await mailRow()).not.toBeNull();
  });

  it("the token of one account doesn't touch another", async () => {
    const token = await withEmail();
    const bob = new Browser();
    await firstSignIn(bob, BOB.sub);
    const csrf = await csrfOf(await bob.fetch("/reminders"));
    await bob.post("/reminders/email", { _csrf: csrf, email: "bob@example.com" });
    await new Browser().post(`/email/unsubscribe?t=${token}`, {});
    expect(await mailRow(BOB.sub)).not.toBeNull();
    expect(await mailRow()).toBeNull();
  });
});

describe("texts", () => {
  it("the reminders page has every text in all three languages", async () => {
    const b = new Browser();
    await confirmed(b);
    for (const l of ["en", "hu", "de"]) {
      await b.fetch(`/lang/${l}?next=/reminders`);
      const html = (await (await b.fetch("/reminders")).text()) + (await (await b.fetch("/reminders/new?kind=programme")).text());
      expect(html).not.toMatch(/>\s*(reminders|email|mail)\.[a-zA-Z.]+\s*</);
    }
  });
});
