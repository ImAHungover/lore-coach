import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { runCleanup } from "../src/cron";
import { ACCOUNT_TABLES, decryptWith, exportData, remainingRows } from "../src/data";
import { encryptJson, encryptText } from "../src/crypt";
import worker from "../src/index";
import { devSign, devUlid } from "../src/lore/devstub";
import { ISSUER } from "../src/lore/tokens";
import { account, ALICE, BOB, Browser, csrfOf, firstSignIn, loc, ORIGIN, sessionsOf, signInAt } from "./helpers";

const db = env.DB;

/** One row in every account table, for both test accounts (Alice signs in through the real flow). */
async function seed(sub: string) {
  const now = Date.now();
  const tag = sub.slice(-1);
  const key = env.COACH_DATA_KEY;
  const gratitude = await encryptJson(key, sub, "gratitude", { items: [`<script>alert(${tag})</script>`], note: "" });
  const thought = await encryptJson(key, sub, "thought", { situation: "thought" });
  const mail = await encryptText(key, sub, "email", "mail");
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO accounts (account_id, name, consent_version, consent_at, created_at) VALUES (?, 'Seed', 'coach-consent-1', ?, ?)").bind(sub, now, now),
    db.prepare("INSERT INTO big5_results VALUES (?, ?, ?, 'en', 'ipip-bfm-50@1', '[1,2,3]', 10, 20, 30, 40, 50)").bind(`b${tag}`, sub, now),
    db.prepare("INSERT INTO gratitude_entries VALUES (?, ?, '2026-11-30', ?, ?, ?)").bind(`g${tag}`, sub, gratitude, now, now),
    db.prepare("INSERT INTO thought_records VALUES (?, ?, ?, 60, 30, ?, ?)").bind(`t${tag}`, sub, thought, now, now),
    db.prepare("INSERT INTO programmes (account_id, started_on) VALUES (?, '2026-11-30')").bind(sub),
    db.prepare("INSERT INTO reminder_email (account_id, email_enc, unsubscribe_hash) VALUES (?, ?, ?)").bind(sub, mail, `u${tag}`),
    db.prepare("INSERT INTO reminders (id, account_id, kind, time_local) VALUES (?, ?, 'gratitude', '20:00')").bind(`r${tag}`, sub),
  ]);
}

beforeEach(async () => {
  await db.prepare("DELETE FROM accounts").run();
  await db.prepare("DELETE FROM lore_events").run();
});

describe("export (plan §1 My data)", () => {
  it("downloads everything of the signed-in account, nothing of others, no session secrets", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await seed(ALICE.sub);
    await seed(BOB.sub);
    const res = await b.fetch("/my-data/export.json");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="lore-dungeon-coach-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = await res.text();
    const data = JSON.parse(text);
    expect(data).toMatchObject({
      format: "lore-dungeon-coach-export",
      version: 2,
      account: { accountId: ALICE.sub, name: ALICE.name, consentVersion: "coach-consent-2", timeZone: "Europe/Vienna" },
      big5Results: [{ id: "bA", answers: [1, 2, 3], scores: { extraversion: 10, intellect: 50 } }],
      gratitudeEntries: [{ id: "gA", date: "2026-11-30" }],
      thoughtRecords: [{ id: "tA", moodBefore: 60, moodAfter: 30 }],
      programmes: [{ startedOn: "2026-11-30" }],
      reminderEmail: { email: "mail" },
      reminders: [{ id: "rA", kind: "gratitude", time: "20:00", byEmail: false }],
    });
    expect(data.sessions).toHaveLength(1);
    expect(text).not.toContain(BOB.sub);
    expect(text).not.toContain("bB");
    const hash = (await db.prepare("SELECT id_hash FROM sessions").first<{ id_hash: string }>())!.id_hash;
    expect(text).not.toContain(hash);
    expect(text).not.toContain("unsubscribe");
  });

  it("the printable page shows the same, escaped", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await seed(ALICE.sub);
    const html = await (await b.fetch("/my-data/print")).text();
    expect(html).toContain("Personality tests");
    expect(html).toContain("<strong>2026-11-30</strong>");
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;");
  });

  it("needs sign-in", async () => {
    for (const path of ["/my-data", "/my-data/export.json", "/my-data/print"]) {
      expect((await new Browser().fetch(path)).status).toBe(303);
    }
  });
});

describe("delete Coach data (plan §1, Art. 17)", () => {
  async function deleteForm(b: Browser) {
    return csrfOf(await b.fetch("/my-data"));
  }

  it("needs the tick box, the form token and the same origin", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await seed(ALICE.sub);
    const csrf = await deleteForm(b);
    expect((await b.post("/my-data/delete", { _csrf: csrf })).status).toBe(400);
    expect((await b.post("/my-data/delete", { _csrf: "x", confirm: "yes" })).status).toBe(403);
    expect((await b.post("/my-data/delete", { _csrf: csrf, confirm: "yes" }, "https://evil.example")).status).toBe(403);
    expect(await remainingRows(db, ALICE.sub)).toBe(8);
  });

  it("deletes every row of the account, keeps others, signs out of Coach; a new sign-in asks consent again", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await seed(ALICE.sub);
    await seed(BOB.sub);
    const res = await b.post("/my-data/delete", { _csrf: await deleteForm(b), confirm: "yes" });
    expect(res.status).toBe(303);
    expect(loc(res)).toBe("/?notice=deleted");
    expect(await remainingRows(db, ALICE.sub)).toBe(0);
    expect(await remainingRows(db, BOB.sub)).toBe(7);
    expect(b.jar.has("coach")).toBe(false);
    expect(await (await b.fetch("/?notice=deleted")).text()).toContain("Your Coach data has been deleted.");
    expect(loc(await b.fetch("/settings"))).toBe("/auth/sign-in?next=%2Fsettings");
    expect(loc(await signInAt(b, ALICE.sub))).toBe("/consent");
  });
});

describe("Lore Online events (contract §13.5, plan §5.7)", () => {
  const post = (body: string, type = "application/jwt") =>
    exports.default.fetch(`${ORIGIN}/api/lore-events`, { method: "POST", headers: { "Content-Type": type }, body });
  const event = (event: string, extra: Record<string, unknown> = {}) => {
    const iat = Math.floor(Date.now() / 1000);
    return { iss: ISSUER, aud: "coach", sub: ALICE.sub, iat, exp: iat + 600, jti: devUlid(), eid: devUlid(), event, ...extra };
  };
  const sign = (claims: Record<string, unknown>) => devSign(claims, "lore-event+jwt");

  it("app.data_delete deletes everything and answers 2xx; account.deleted too", async () => {
    for (const name of ["app.data_delete", "account.deleted"]) {
      await seed(ALICE.sub);
      await seed(BOB.sub);
      const res = await post(await sign(event(name)));
      expect([name, res.status]).toEqual([name, 200]);
      expect(await remainingRows(db, ALICE.sub)).toBe(0);
      expect(await remainingRows(db, BOB.sub)).toBe(7);
      await db.prepare("DELETE FROM accounts").run();
    }
  });

  it("is idempotent by eid, refuses a replayed jti, and is fine for an unknown account", async () => {
    const claims = event("app.data_delete");
    const token = await sign(claims);
    expect((await post(token)).status).toBe(200); // no account: nothing to delete is still "done"
    expect((await post(token)).status).toBe(409); // the same signed attempt again
    await seed(ALICE.sub);
    const retry = await sign({ ...claims, jti: devUlid() }); // Lore Online's retry: new jti, same eid
    expect((await post(retry)).status).toBe(200);
    expect(await remainingRows(db, ALICE.sub)).toBe(7); // already done once: not run again
  });

  it("account.signed_out ends sessions started before sva and raises sva", async () => {
    const b = new Browser();
    await firstSignIn(b);
    expect((await b.fetch("/settings")).status).toBe(200);
    const sva = Math.floor(Date.now() / 1000) + 1;
    expect((await post(await sign(event("account.signed_out", { sva })))).status).toBe(200);
    expect(await sessionsOf(ALICE.sub)).toBe(0);
    expect(await account(ALICE.sub)).toMatchObject({ sva_s: sva });
    expect((await b.fetch("/settings")).status).toBe(303);
    // a lower sva never lowers it
    await post(await sign(event("account.signed_out", { sva: 5 })));
    expect(await account(ALICE.sub)).toMatchObject({ sva_s: sva });
  });

  it("refuses wrong content type, junk, ID tokens, other audiences, wrong issuers, big bodies", async () => {
    const iat = Math.floor(Date.now() / 1000);
    const idToken = await devSign({ iss: ISSUER, aud: "coach", sub: ALICE.sub, name: "Ember Mage", lang: "en", idp: "google", auth_time: iat, iat, exp: iat + 600, jti: devUlid(), sva: 0 });
    expect((await post(await sign(event("app.data_delete")), "application/json")).status).toBe(415);
    expect((await post("junk")).status).toBe(401);
    expect((await post(idToken)).status).toBe(401);
    expect((await post(await sign(event("app.data_delete", { aud: "website" })))).status).toBe(401);
    expect((await post(await sign(event("app.data_delete", { iss: "https://evil.example" })))).status).toBe(401);
    expect((await post(await sign(event("app.data_delete", { eid: "not-a-ulid" })))).status).toBe(401);
    expect((await post("x".repeat(9000))).status).toBe(413);
    await seed(ALICE.sub);
    expect(await remainingRows(db, ALICE.sub)).toBe(7);
  });

  it("the dev stub's test event form uses the same handler (localhost only)", async () => {
    await seed(ALICE.sub);
    const b = new Browser();
    const res = await b.post("/dev/events", { sub: ALICE.sub, event: "app.data_delete" });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("app.data_delete for Dev Alice: 200");
    expect(await remainingRows(db, ALICE.sub)).toBe(0);
    const prod = await exports.default.fetch("https://coach.loredungeon.com/dev/events", { method: "POST" });
    expect(prod.status).toBe(404);
  });
});

describe("hourly clean-up", () => {
  it("removes expired sessions and old event IDs, keeps fresh ones", async () => {
    const now = Date.now();
    await seed(ALICE.sub);
    await db.batch([
      db.prepare("INSERT INTO sessions VALUES ('old', ?, ?, ?)").bind(ALICE.sub, now - 86_400_001, now - 86_400_001),
      db.prepare("INSERT INTO sessions VALUES ('new', ?, ?, ?)").bind(ALICE.sub, now - 1000, now - 1000),
      db.prepare("INSERT INTO lore_events VALUES ('jti:old', ?), ('jti:new', ?), ('eid:old', ?), ('eid:new', ?)").bind(
        now - 900_001, now - 1000, now - 30 * 86_400_000 - 1, now - 86_400_000,
      ),
    ]);
    await runCleanup(db, now);
    const ids = (sql: string) => db.prepare(sql).all<{ id: string }>().then((r) => r.results.map((x) => x.id).sort());
    expect(await ids("SELECT id_hash AS id FROM sessions")).toEqual(["new"]);
    expect(await ids("SELECT id FROM lore_events")).toEqual(["eid:new", "jti:new"]);
  });
});

describe("C2 review fixes", () => {
  it("every table with an account_id column is in ACCOUNT_TABLES (export, delete and the leftover check)", async () => {
    const tables = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'").all<{ name: string }>();
    const withAccount: string[] = [];
    for (const { name } of tables.results) {
      const cols = await db.prepare("SELECT name FROM pragma_table_info(?)").bind(name).all<{ name: string }>();
      if (cols.results.some((c) => c.name === "account_id")) withAccount.push(name);
    }
    expect(withAccount.sort()).toEqual([...ACCOUNT_TABLES].sort());
  });

  it("an export marks a value that does not decrypt as unreadable, never hands out ciphertext, and goes on", async () => {
    await seed(ALICE.sub);
    await db.prepare("UPDATE gratitude_entries SET body_enc = 'v1:abc' WHERE account_id = ?").bind(ALICE.sub).run();
    const data = await exportData(db, ALICE.sub, decryptWith(env.COACH_DATA_KEY));
    expect(data.gratitudeEntries).toMatchObject([{ entry: { unreadable: true } }]);
    expect(JSON.stringify(data)).not.toContain("v1:");
    expect(data.big5Results).toHaveLength(1);
    expect(data.reminderEmail).toMatchObject({ email: "mail" });
  });

  it("when rows are left after a delete: the web delete and the event answer 500, the eid stays unseen, a retry works", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await seed(ALICE.sub);
    // Make reminders undeletable for a moment (a stand-in for any delete that silently does nothing).
    await db.prepare("CREATE TRIGGER keep_reminders BEFORE DELETE ON reminders BEGIN SELECT RAISE(IGNORE); END").run();
    try {
      const csrf = await csrfOf(await b.fetch("/my-data"));
      expect((await b.post("/my-data/delete", { _csrf: csrf, confirm: "yes" })).status).toBe(500);
      const iat = Math.floor(Date.now() / 1000);
      const claims = { iss: ISSUER, aud: "coach", sub: ALICE.sub, iat, exp: iat + 600, jti: devUlid(), eid: devUlid(), event: "app.data_delete" };
      const post = async (c: Record<string, unknown>) =>
        exports.default.fetch(`${ORIGIN}/api/lore-events`, { method: "POST", headers: { "Content-Type": "application/jwt" }, body: await devSign(c, "lore-event+jwt") });
      expect((await post(claims)).status).toBe(500);
      expect(await db.prepare("SELECT id FROM lore_events WHERE id = ?").bind(`eid:${claims.eid}`).first()).toBeNull();
      await db.prepare("DROP TRIGGER keep_reminders").run();
      expect((await post({ ...claims, jti: devUlid() })).status).toBe(200);
      expect(await remainingRows(db, ALICE.sub)).toBe(0);
    } finally {
      await db.prepare("DROP TRIGGER IF EXISTS keep_reminders").run();
    }
  });

  it("account.signed_out without sva uses the event's iat", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const iat = Math.floor(Date.now() / 1000) + 1;
    const claims = { iss: ISSUER, aud: "coach", sub: ALICE.sub, iat, exp: iat + 600, jti: devUlid(), eid: devUlid(), event: "account.signed_out" };
    const res = await exports.default.fetch(`${ORIGIN}/api/lore-events`, { method: "POST", headers: { "Content-Type": "application/jwt" }, body: await devSign(claims, "lore-event+jwt") });
    expect(res.status).toBe(200);
    expect(await account(ALICE.sub)).toMatchObject({ sva_s: iat });
    expect(await sessionsOf(ALICE.sub)).toBe(0);
  });

  it("a body without a length (chunked) or with a bad one is refused before reading", async () => {
    const token = await devSign({ iss: ISSUER, aud: "coach", sub: ALICE.sub, event: "app.data_delete" }, "lore-event+jwt");
    const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(token)); c.close(); } });
    const res = await exports.default.fetch(`${ORIGIN}/api/lore-events`, { method: "POST", headers: { "Content-Type": "application/jwt" }, body: stream });
    expect(res.status).toBe(411);
  });

  it("the 15-minute cron runs the clean-up once an hour", async () => {
    await seed(ALICE.sub);
    // Times from the clock, not fixed dates: the next full hour and the half hour after it.
    const hour = Math.ceil(Date.now() / 3_600_000) * 3_600_000;
    const old = hour - 86_400_001; // older than a day at that hour
    await db.prepare("INSERT INTO sessions VALUES ('old2', ?, ?, ?)").bind(ALICE.sub, old, old).run();
    const at = (ms: number) => ({ scheduledTime: ms, cron: "*/15 * * * *", noRetry() {} }) as ScheduledController;
    await worker.scheduled!(at(hour + 30 * 60_000), env); // minute 30: no clean-up
    expect(await db.prepare("SELECT 1 FROM sessions WHERE id_hash = 'old2'").first()).not.toBeNull();
    await worker.scheduled!(at(hour), env); // minute 0: clean-up
    expect(await db.prepare("SELECT 1 FROM sessions WHERE id_hash = 'old2'").first()).toBeNull();
  });

  it("the dev events form: 404 on 127.0.0.1, 403 without Origin", async () => {
    const ip = await exports.default.fetch("http://127.0.0.1:8789/dev/events", { method: "POST" });
    expect(ip.status).toBe(404);
    const noOrigin = await exports.default.fetch(`${ORIGIN}/dev/events`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ sub: ALICE.sub, event: "app.data_delete" }).toString(),
    });
    expect(noOrigin.status).toBe(403);
  });
});
