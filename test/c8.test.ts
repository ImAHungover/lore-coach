import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { encryptJson } from "../src/crypt";
import { calendar, escapeText, foldLine, offsetMinutes, ruleDay, vtimezone, type YearlyRule } from "../src/ics";
import { todayIn } from "../src/journal";
import { addMonths, firstDate, MAX_REMINDERS, retakeDate, weeklyRule } from "../src/reminders";
import { ALICE, BOB, Browser, csrfOf, firstSignIn, loc } from "./helpers";

const db = env.DB;
const KEY = env.COACH_DATA_KEY;
const TZ = "Europe/Vienna"; // the test account's zone (firstSignIn)

beforeEach(async () => {
  await db.prepare("DELETE FROM accounts").run();
});

const rows = (sub: string = ALICE.sub) =>
  db.prepare("SELECT * FROM reminders WHERE account_id = ? ORDER BY rowid").bind(sub).all<Record<string, unknown>>().then((r) => r.results);

async function newForm(b: Browser, kind: string) {
  const page = await b.fetch(`/reminders/new?kind=${kind}`);
  expect(page.status).toBe(200);
  const html = await page.text();
  return { csrf: /name="_csrf" value="([^"]+)"/.exec(html)![1]!, rid: /name="rid" value="([^"]+)"/.exec(html)![1]!, html };
}

/** RFC 5545 unfolding, then the lines. */
const unfold = (ics: string) => ics.replace(/\r\n /g, "").split("\r\n");

describe("calendar file pieces", () => {
  it("escapes text values", () => {
    expect(escapeText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });

  it("folds long lines at 75 octets without splitting a character, and unfolding gives the line back", () => {
    const line = `SUMMARY:${"Hálanapló ő ü ✓ ".repeat(12)}`;
    const folded = foldLine(line);
    for (const part of folded.split("\r\n")) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe(line);
    expect(foldLine("SHORT")).toBe("SHORT");
  });

  it("knows zone offsets", () => {
    expect(offsetMinutes("Europe/Vienna", Date.UTC(2026, 0, 15))).toBe(60);
    expect(offsetMinutes("Europe/Vienna", Date.UTC(2026, 6, 15))).toBe(120);
    expect(offsetMinutes("Asia/Kolkata", Date.UTC(2026, 6, 15))).toBe(330);
    expect(offsetMinutes("America/New_York", Date.UTC(2026, 0, 15))).toBe(-300);
  });

  it("writes yearly daylight-saving rules for zones that have them", () => {
    const now = Date.UTC(2026, 11, 3);
    const vie = vtimezone("Europe/Vienna", now).join("\n");
    expect(vie).toContain("BEGIN:DAYLIGHT\nDTSTART:20250330T020000\nTZOFFSETFROM:+0100\nTZOFFSETTO:+0200\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU");
    expect(vie).toContain("BEGIN:STANDARD\nDTSTART:20251026T030000\nTZOFFSETFROM:+0200\nTZOFFSETTO:+0100\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU");
    const ny = vtimezone("America/New_York", now).join("\n");
    expect(ny).toContain("TZOFFSETFROM:-0500\nTZOFFSETTO:-0400\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU");
    expect(ny).toContain("TZOFFSETFROM:-0400\nTZOFFSETTO:-0500\nRRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU");
    const syd = vtimezone("Australia/Sydney", now).join("\n");
    expect(syd).toContain("TZOFFSETFROM:+1100\nTZOFFSETTO:+1000\nRRULE:FREQ=YEARLY;BYMONTH=4;BYDAY=1SU");
    expect(syd).toContain("TZOFFSETFROM:+1000\nTZOFFSETTO:+1100\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=1SU");
  });

  it("writes rules of the form \"weekday on or after a day\" where nth/last don't fit every year", () => {
    const now = Date.UTC(2026, 11, 3);
    const days = (from: number) => Array.from({ length: 7 }, (_, i) => from + i).join(",");
    expect(vtimezone("Asia/Jerusalem", now)).toContain(`RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=FR;BYMONTHDAY=${days(23)}`);
    expect(vtimezone("America/Santiago", now)).toContain(`RRULE:FREQ=YEARLY;BYMONTH=9;BYDAY=SU;BYMONTHDAY=${days(2)}`);
  });

  it("the VTIMEZONE gives the zone's real offset at every hour through the next six years", () => {
    const now = Date.UTC(2026, 11, 3);
    const CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
    const off = (x: string) => (x[0] === "-" ? -1 : 1) * (Number(x.slice(1, 3)) * 60 + Number(x.slice(3, 5)));
    for (const tz of ["Europe/Vienna", "America/New_York", "Australia/Sydney", "Asia/Jerusalem", "America/Santiago", "Africa/Casablanca", "Asia/Kolkata", "Pacific/Auckland", "America/Havana"]) {
      const onsets: { at: number; to: number }[] = [];
      let first: number | undefined;
      let cur: Record<string, string> = {};
      for (const l of vtimezone(tz, now)) {
        const [k, v = ""] = l.split(/:(.*)/s);
        if (l === "BEGIN:STANDARD" || l === "BEGIN:DAYLIGHT") cur = {};
        else if (k === "DTSTART" || k === "TZOFFSETFROM" || k === "TZOFFSETTO" || k === "RRULE") cur[k] = v;
        else if (l === "END:STANDARD" || l === "END:DAYLIGHT") {
          const s = cur.DTSTART!;
          const from = off(cur.TZOFFSETFROM!);
          first ??= from;
          const at = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d, +s.slice(9, 11), +s.slice(11, 13)) - from * 60_000;
          const [Y, M, D] = [+s.slice(0, 4), +s.slice(4, 6), +s.slice(6, 8)];
          if (!cur.RRULE) onsets.push({ at: at(Y, M, D), to: off(cur.TZOFFSETTO!) });
          else {
            const m = /BYMONTH=(\d+);BYDAY=(-?\d)?(\w\w)(?:;BYMONTHDAY=(\d+))?/.exec(cur.RRULE)!;
            const weekday = CODES.indexOf(m[3]!);
            const rule: YearlyRule = m[4]
              ? { month: +m[1]!, weekday, kind: "from", day: +m[4] }
              : m[2] === "-1"
                ? { month: +m[1]!, weekday, kind: "last" }
                : { month: +m[1]!, weekday, kind: "nth", n: +m[2]! };
            for (let y = Y; y <= 2032; y++) onsets.push({ at: at(y, rule.month, ruleDay(y, rule)), to: off(cur.TZOFFSETTO!) });
          }
        }
      }
      onsets.sort((a, b) => a.at - b.at);
      let wrong = 0;
      for (let t = now; t < Date.UTC(2033, 0, 1); t += 3_600_000) {
        let o = first;
        for (const x of onsets) if (x.at <= t) o = x.to;
        if (o !== offsetMinutes(tz, t)) wrong++;
      }
      expect([tz, wrong]).toEqual([tz, 0]);
    }
  });

  it("writes one standard time for zones without changes", () => {
    for (const [tz, off] of [["Asia/Kolkata", "+0530"], ["UTC", "+0000"]] as const) {
      const v = vtimezone(tz, Date.UTC(2026, 11, 3));
      expect(v).toEqual(["BEGIN:VTIMEZONE", `TZID:${tz}`, "BEGIN:STANDARD", "DTSTART:19700101T000000", `TZOFFSETFROM:${off}`, `TZOFFSETTO:${off}`, "END:STANDARD", "END:VTIMEZONE"]);
    }
  });

  it("builds a whole calendar with CRLF lines, a time zone, a repeating event and an alarm", () => {
    const ics = calendar("Europe/Vienna", [
      { uid: "x@h", date: "2026-12-03", time: "20:00", rrule: "FREQ=DAILY", summary: "Coach: A, B", description: "Line 1\nhttp://h/journal", url: "http://h/journal" },
    ], Date.UTC(2026, 11, 3, 10));
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "")).not.toMatch(/\n/);
    const lines = unfold(ics);
    for (const l of [
      "TZID:Europe/Vienna",
      "UID:x@h",
      "DTSTAMP:20261203T100000Z",
      "DTSTART;TZID=Europe/Vienna:20261203T200000",
      "RRULE:FREQ=DAILY",
      "SUMMARY:Coach: A\\, B",
      "DESCRIPTION:Line 1\\nhttp://h/journal",
      "BEGIN:VALARM",
      "TRIGGER:PT0M",
    ])
      expect(lines).toContain(l);
  });
});

describe("reminder rules", () => {
  it("the first matching day from today, and the weekly rule", () => {
    // 2026-12-03 is a Thursday
    expect(firstDate(127, "2026-12-03")).toBe("2026-12-03");
    expect(firstDate(64, "2026-12-03")).toBe("2026-12-06"); // Sunday
    expect(firstDate(1, "2026-12-03")).toBe("2026-12-07"); // Monday
    expect(firstDate(8, "2026-12-03")).toBe("2026-12-03"); // Thursday itself
    expect(weeklyRule(127)).toBe("FREQ=DAILY");
    expect(weeklyRule(1 | 4 | 16)).toBe("FREQ=WEEKLY;BYDAY=MO,WE,FR");
    expect(weeklyRule(64)).toBe("FREQ=WEEKLY;BYDAY=SU");
  });

  it("months are added on day 28 at most, across years", () => {
    expect(addMonths("2026-11-30", 3)).toBe("2027-02-28");
    expect(addMonths("2026-01-15", 3)).toBe("2026-04-15");
    expect(addMonths("2026-10-01", 3)).toBe("2027-01-01");
  });

  it("the retake comes 3 months after the last test, or from today when that has passed or there was none", () => {
    expect(retakeDate("2026-11-10", "2026-12-03")).toBe("2027-02-10");
    expect(retakeDate("2026-01-10", "2026-12-03")).toBe("2026-12-03");
    expect(retakeDate("2026-01-10", "2026-12-30")).toBe("2027-01-01");
    expect(retakeDate(null, "2026-12-03")).toBe("2026-12-03");
    expect(retakeDate(null, "2026-12-30")).toBe("2027-01-01");
  });
});

describe("reminders page", () => {
  it("needs sign-in", async () => {
    const b = new Browser();
    const r = await b.fetch("/reminders");
    expect(r.status).toBe(303);
    expect(loc(r)).toContain("/auth/sign-in");
    expect((await b.fetch("/reminders/calendar.ics")).status).toBe(303);
  });

  it("is linked from the home page and lists nothing at first", async () => {
    const b = new Browser();
    await firstSignIn(b);
    expect(await (await b.fetch("/")).text()).toContain('href="/reminders"');
    const page = await (await b.fetch("/reminders")).text();
    expect(page).toContain("No reminders yet.");
    expect(page).toContain('href="/reminders/new?kind=gratitude"');
    expect(page).not.toContain("/reminders/calendar.ics");
  });

  it("adds a daily gratitude reminder and gives a calendar file for it", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const f = await newForm(b, "gratitude");
    expect(f.html).toContain('<option value="20:00" selected="">');
    const days = ["0", "1", "2", "3", "4", "5", "6"];
    const body = new URLSearchParams({ _csrf: f.csrf, rid: f.rid, kind: "gratitude", time: "20:00" });
    for (const d of days) body.append("day", d);
    const res = await b.fetch("/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "http://localhost:8789" },
      body: body.toString(),
    });
    expect(res.status).toBe(303);
    expect(loc(res)).toBe("/reminders?added=1");
    const [r] = await rows();
    expect(r).toMatchObject({ kind: "gratitude", days: 127, time_local: "20:00", email: 0, enabled: 1, label: null, next_at: null });
    const page = await (await b.fetch("/reminders?added=1")).text();
    expect(page).toContain("Reminder added.");
    expect(page).toContain("Gratitude journal");
    expect(page).toContain("Every day at 20:00");
    expect(page).not.toMatch(/<a [^>]*\sdownload[\s>=]/); // iPhone: let Safari offer "Add to Calendar"

    const ics = await b.fetch(`/reminders/${r!.id}/calendar.ics`);
    expect(ics.status).toBe(200);
    expect(ics.headers.get("Content-Type")).toBe("text/calendar; charset=utf-8");
    expect(ics.headers.get("Content-Disposition")).toBe('attachment; filename="coach-gratitude.ics"');
    expect(ics.headers.get("Cache-Control")).toBe("no-store");
    const lines = unfold(await ics.text());
    const today = todayIn(TZ).replace(/-/g, "");
    expect(lines).toContain(`DTSTART;TZID=${TZ}:${today}T200000`);
    expect(lines).toContain("RRULE:FREQ=DAILY");
    expect(lines).toContain("SUMMARY:Coach: Gratitude journal");
    expect(lines).toContain("URL:http://localhost:8789/journal");
    expect(lines).toContain(`UID:${r!.id}@localhost`);
  });

  it("a new form starts with the kind's days ticked (every day; the check-in on Sunday)", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const ticked = (html: string) => [...html.matchAll(/name="day" value="(\d)"( checked="")?/g)].filter((m) => m[2]).map((m) => m[1]);
    expect(ticked((await newForm(b, "gratitude")).html)).toEqual(["0", "1", "2", "3", "4", "5", "6"]);
    expect(ticked((await newForm(b, "checkin")).html)).toEqual(["6"]);
  });

  it("without an email address the form offers to add one instead of a disabled checkbox; with one it shows the checkbox", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const html = (await newForm(b, "gratitude")).html;
    expect(html).not.toContain('id="by-email"');
    expect(html).toContain("Want this reminder by email too?");
    expect(html).toMatch(/<a class="button secondary small" href="\/reminders#email">Add an email address<\/a>/);
  });

  it("the same form saved twice is one reminder", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const f = await newForm(b, "checkin");
    const send = () => b.post("/reminders", { _csrf: f.csrf, rid: f.rid, kind: "checkin", day: "6", time: "18:00" });
    const all = await Promise.all([send(), send(), send()]);
    for (const r of all) expect(r.status).toBe(303);
    expect(await rows()).toHaveLength(1);
    // Sent again with a later change (a lost response, Back and Save): the latest days and time win.
    expect((await b.post("/reminders", { _csrf: f.csrf, rid: f.rid, kind: "checkin", day: "5", time: "19:45" })).status).toBe(303);
    expect(await rows()).toHaveLength(1);
    expect((await rows())[0]).toMatchObject({ days: 32, time_local: "19:45" });
    await b.post("/reminders", { _csrf: f.csrf, rid: f.rid, kind: "checkin", day: "6", time: "18:00" });
    const ics = unfold(await (await b.fetch("/reminders/calendar.ics")).text());
    expect(ics).toContain("RRULE:FREQ=WEEKLY;BYDAY=SU");
  });

  it("a custom reminder's text is encrypted, shown to its owner and in the export", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const f = await newForm(b, "custom");
    const r = await b.post("/reminders", { _csrf: f.csrf, rid: f.rid, kind: "custom", label: "Walk, then <stretch>", day: "0", time: "07:15" });
    expect(r.status).toBe(303);
    const [row] = await rows();
    expect(String(row!.label)).toMatch(/^v1:/);
    expect(String(row!.label)).not.toContain("Walk");
    const page = await (await b.fetch("/reminders")).text();
    expect(page).toContain("Walk, then &lt;stretch&gt;");
    const lines = unfold(await (await b.fetch(`/reminders/${row!.id}/calendar.ics`)).text());
    expect(lines).toContain("SUMMARY:Coach: Walk\\, then <stretch>");
    expect(lines).toContain("RRULE:FREQ=WEEKLY;BYDAY=MO");
    const exp = JSON.parse(await (await b.fetch("/my-data/export.json")).text());
    expect(exp.reminders[0]).toMatchObject({ kind: "custom", label: "Walk, then <stretch>", daysMask: 1, time: "07:15" });
    const print = await (await b.fetch("/my-data/print")).text();
    expect(print).toContain("<strong>Walk, then &lt;stretch&gt;</strong>");
    expect(print).toContain("Mon at 07:15");
  });

  it("refuses a form without days, label or a valid time, and stores nothing", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const f = await newForm(b, "custom");
    expect(f.html).toContain(`next=${encodeURIComponent("/reminders/new?kind=custom")}`);
    const noDays = await b.post("/reminders", { _csrf: f.csrf, rid: f.rid, kind: "custom", label: "x", time: "09:00" });
    expect(noDays.status).toBe(400);
    expect(await noDays.text()).toContain("Choose at least one day.");
    const noLabel = await b.post("/reminders", { _csrf: f.csrf, rid: f.rid, kind: "custom", label: "", day: "1", time: "09:00" });
    expect(noLabel.status).toBe(400);
    const tooLong = await b.post("/reminders", { _csrf: f.csrf, rid: f.rid, kind: "custom", label: "x".repeat(61), day: "1", time: "09:00" });
    expect(tooLong.status).toBe(400);
    const badTime = await b.post("/reminders", { _csrf: f.csrf, rid: f.rid, kind: "custom", label: "x", day: "1", time: "09:10" });
    expect(badTime.status).toBe(400);
    expect(await badTime.text()).toContain("Choose a time from the list.");
    expect(await rows()).toHaveLength(0);
    expect(loc(await b.post("/reminders", { _csrf: f.csrf, kind: "nope", time: "09:00" }))).toBe("/reminders");
    expect(loc(await b.fetch("/reminders/new?kind=nope"))).toBe("/reminders");
    expect(await rows()).toHaveLength(0);
  });

  it("refuses other sites and old form tokens", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const f = await newForm(b, "gratitude");
    expect((await b.post("/reminders", { _csrf: f.csrf, rid: f.rid, kind: "gratitude", day: "1", time: "09:00" }, "https://evil.example")).status).toBe(403);
    const stale = await b.post("/reminders", { _csrf: "nope", rid: f.rid, kind: "gratitude", day: "1", time: "09:00" });
    expect(stale.status).toBe(400);
    expect(await rows()).toHaveLength(0);
  });

  it(`keeps at most ${MAX_REMINDERS} reminders`, async () => {
    const b = new Browser();
    await firstSignIn(b);
    const ins = db.prepare("INSERT INTO reminders (id, account_id, kind, days, time_local) VALUES (?, ?, 'gratitude', 127, '20:00')");
    await db.batch(Array.from({ length: MAX_REMINDERS }, (_, i) => ins.bind(`r${String(i).padStart(21, "0")}`, ALICE.sub)));
    const f = await newForm(b, "gratitude");
    const r = await b.post("/reminders", { _csrf: f.csrf, rid: f.rid, kind: "gratitude", day: "1", time: "09:00" });
    expect(r.status).toBe(400);
    expect(await r.text()).toContain("the most Coach keeps");
    expect(await rows()).toHaveLength(MAX_REMINDERS);
    expect(await (await b.fetch("/reminders")).text()).not.toContain("/reminders/new?kind=");
  });

  it("changes and deletes a reminder", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const f = await newForm(b, "gratitude");
    await b.post("/reminders", { _csrf: f.csrf, rid: f.rid, kind: "gratitude", day: "0", time: "20:00" });
    const [row] = await rows();
    const edit = await b.fetch(`/reminders/${row!.id}`);
    const csrf = await csrfOf(edit);
    const saved = await b.post(`/reminders/${row!.id}`, { _csrf: csrf, kind: "custom", day: "4", time: "21:30" });
    expect(loc(saved)).toBe(`/reminders/${row!.id}?saved=1`);
    expect((await rows())[0]).toMatchObject({ kind: "gratitude", days: 16, time_local: "21:30" }); // kind can't change
    const del = await b.post(`/reminders/${row!.id}/delete`, { _csrf: csrf });
    expect(loc(del)).toBe("/reminders?deleted=1");
    expect(await rows()).toHaveLength(0);
    // Saving a reminder deleted meanwhile offers it as a new one.
    const gone = await b.post(`/reminders/${row!.id}`, { _csrf: csrf, kind: "gratitude", day: "4", time: "21:30" });
    expect(gone.status).toBe(400);
    expect(await gone.text()).toContain("deleted in the meantime");
    expect(await rows()).toHaveLength(0);
  });

  it("another account can't see, download, change or delete it", async () => {
    const a = new Browser();
    await firstSignIn(a);
    const f = await newForm(a, "gratitude");
    await a.post("/reminders", { _csrf: f.csrf, rid: f.rid, kind: "gratitude", day: "0", time: "20:00" });
    const [row] = await rows();
    const b = new Browser();
    await firstSignIn(b, BOB.sub);
    expect((await b.fetch(`/reminders/${row!.id}`)).status).toBe(404);
    expect((await b.fetch(`/reminders/${row!.id}/calendar.ics`)).status).toBe(404);
    const csrf = await csrfOf(await b.fetch("/reminders/new?kind=gratitude"));
    expect((await b.post(`/reminders/${row!.id}`, { _csrf: csrf, day: "3", time: "08:00" })).status).toBe(400); // "gone"
    await b.post(`/reminders/${row!.id}/delete`, { _csrf: csrf });
    expect((await rows())[0]).toMatchObject({ days: 1, time_local: "20:00" });
    expect(await rows(BOB.sub)).toHaveLength(0);
    expect(unfold(await (await b.fetch("/reminders/calendar.ics")).text())).not.toContain(`UID:${row!.id}@localhost`);
  });

  it("the retake follows the last test", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const taken = Date.now() - 10 * 86_400_000;
    await db
      .prepare("INSERT INTO big5_results (id, account_id, taken_at, lang, item_set, answers, extraversion, agreeableness, conscientiousness, emotional_stability, intellect) VALUES ('t1', ?, ?, 'en', 'ipip-bfm-50@1', '[]', 50, 50, 50, 50, 50)")
      .bind(ALICE.sub, taken)
      .run();
    const f = await newForm(b, "big5_retake");
    expect(f.html).not.toContain('name="day"');
    await b.post("/reminders", { _csrf: f.csrf, rid: f.rid, kind: "big5_retake", time: "18:00" });
    const [row] = await rows();
    expect(row).toMatchObject({ kind: "big5_retake", every_months: 3, days: 127 });
    const lines = unfold(await (await b.fetch("/reminders/calendar.ics")).text());
    const due = addMonths(todayIn(TZ, taken), 3).replace(/-/g, "");
    expect(lines).toContain(`DTSTART;TZID=${TZ}:${due}T180000`);
    expect(lines).toContain("RRULE:FREQ=MONTHLY;INTERVAL=3");
    expect(lines).toContain("URL:http://localhost:8789/test");
  });

  it("an unreadable label doesn't take the page down and is left out of the calendar", async () => {
    const b = new Browser();
    await firstSignIn(b);
    const wrong = await encryptJson(KEY, BOB.sub, "reminder", "secret"); // another account's key: can't be opened here
    await db
      .prepare("INSERT INTO reminders (id, account_id, kind, label, days, time_local) VALUES ('u000000000000000000000', ?, 'custom', ?, 127, '09:00')")
      .bind(ALICE.sub, wrong)
      .run();
    const page = await b.fetch("/reminders");
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Reminder (can&#39;t be opened)");
    expect(await (await b.fetch("/reminders/u000000000000000000000")).text()).toContain("can&#39;t be opened. Type it again");
    const ics = await (await b.fetch("/reminders/calendar.ics")).text();
    expect(ics).not.toContain("BEGIN:VEVENT");
    expect(JSON.parse(await (await b.fetch("/my-data/export.json")).text()).reminders[0].label).toEqual({ unreadable: true });
  });

  it("a save after the session ended goes to sign-in and back to the list", async () => {
    const b = new Browser();
    const r = await b.post("/reminders", { kind: "gratitude", day: "1", time: "09:00" });
    expect(r.status).toBe(303);
    expect(decodeURIComponent(loc(r))).toContain("next=/reminders?interrupted=1");
  });

  it("each text exists in all three languages", async () => {
    const b = new Browser();
    await firstSignIn(b);
    for (const l of ["hu", "de"]) {
      await b.fetch(`/lang/${l}?next=/reminders`);
      const html = await (await b.fetch("/reminders")).text();
      expect(html).not.toMatch(/reminders\.[a-z]/);
    }
  });
});
