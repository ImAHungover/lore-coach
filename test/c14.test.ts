// C14: the personal shield (plan §6.2): the strengths texts, the shield drawn as SVG, the page filled from values,
// the latest test and this quarter's goals, changing symbols, colours, motto and "proud" lines (also picked from the
// journal), keeping a copy per quarter, print, the SVG download, and the export and delete.
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { decryptJson, encryptJson } from "../src/crypt";
import { decryptWith, exportData, remainingRows } from "../src/data";
import { quarterOf, quarterStart, shiftQuarter } from "../src/goals-data";
import { shiftDay, todayIn } from "../src/journal";
import { fitLine } from "../src/shield";
import { cleanParts, cleanView, mottoLines, shieldSvg, STRENGTHS_SOURCE_SHA256, strengthLines, DEFAULT_PARTS } from "../src/shield-data";
import { parseStrengths } from "../tools/strengths-parser.mjs";
import enMd from "../content/en/strengths.md?raw";
import huMd from "../content/hu/strengths.md?raw";
import deMd from "../content/de/strengths.md?raw";
import { ALICE, BOB, Browser, csrfOf, firstSignIn, loc, ORIGIN } from "./helpers";

const db = env.DB;
const KEY = env.COACH_DATA_KEY;
const TZ = "Europe/Vienna"; // firstSignIn's zone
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
/** A form post with repeated fields (the journal picks). */
const postPairs = (b: Browser, path: string, pairs: [string, string][]) =>
  b.fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: ORIGIN },
    body: new URLSearchParams(pairs).toString(),
  });
/** "What I'm proud of", on its own page since 2026-12-13: the three lines and the journal picks. */
const proudForm = async (b: Browser, fields: Record<string, string> = {}, picks: string[] = []) => {
  const token = await csrfOf(await b.fetch("/shield/proud"));
  const base = { _csrf: token, proud0: "", proud1: "", proud2: "", ...fields };
  return postPairs(b, "/shield/proud", [...Object.entries(base), ...picks.map((p): [string, string] => ["pick", p])]);
};
/** The shield change form (symbols, colours, motto); proud lines given here go through proudForm afterwards. */
const editForm = async (b: Browser, fields: Record<string, string> = {}) => {
  const proud = Object.fromEntries(Object.entries(fields).filter(([k]) => k.startsWith("proud")));
  const token = await csrfOf(await b.fetch("/shield/edit"));
  const base: Record<string, string> = {
    _csrf: token,
    sym_values: "heart",
    tint_values: "azure",
    sym_strengths: "tower",
    tint_strengths: "or",
    sym_quarter: "mountain",
    tint_quarter: "vert",
    sym_proud: "star",
    tint_proud: "gules",
    motto: "",
    ...Object.fromEntries(Object.entries(fields).filter(([k]) => !k.startsWith("proud"))),
  };
  const res = await postPairs(b, "/shield/edit", Object.entries(base));
  return res.status === 303 && Object.keys(proud).length ? proudForm(b, proud) : res;
};
/** The journal pick references offered on the proud page, in page order. */
const offeredPicks = async (b: Browser) => [...(await (await b.fetch("/shield/proud")).text()).matchAll(/name="pick" value="([^"]+)"/g)].map((m) => m[1]!);
const keep = async (b: Browser) => b.post("/shield/keep", { _csrf: await csrfOf(await b.fetch("/shield")) });
const shieldRow = (sub: string = ALICE.sub) =>
  db.prepare("SELECT parts, body_enc FROM shield WHERE account_id = ?").bind(sub).first<{ parts: string; body_enc: string }>();
const snapshots = async (sub: string = ALICE.sub) =>
  (await db.prepare("SELECT quarter, data_enc FROM shield_snapshots WHERE account_id = ? ORDER BY quarter").bind(sub).all<{ quarter: string; data_enc: string }>())
    .results;

const insertTest = async (scores: [number, number, number, number, number], takenAt = Date.now(), sub: string = ALICE.sub) => {
  const [e, a, c, es, i] = scores;
  await db
    .prepare(
      `INSERT INTO big5_results (id, account_id, taken_at, lang, item_set, answers, extraversion, agreeableness, conscientiousness, emotional_stability, intellect)
       VALUES (?, ?, ?, 'en', 'ipip-bfm-50@1', '[]', ?, ?, ?, ?, ?)`,
    )
    .bind(crypto.randomUUID(), sub, takenAt, e, a, c, es, i)
    .run();
};
const insertGratitude = async (date: string, items: string[], sub: string = ALICE.sub) => {
  const body = await encryptJson(KEY, sub, "gratitude", { items, note: "" });
  await db
    .prepare("INSERT INTO gratitude_entries (id, account_id, entry_date, body_enc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), sub, date, body, Date.now(), Date.now())
    .run();
};
const insertValue = async (slot: string, rank: number, sub: string = ALICE.sub) => {
  const body = await encryptJson(KEY, sub, "value", { note: "", name: "" });
  await db
    .prepare("INSERT INTO value_choices (account_id, slot, rank, body_enc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(sub, slot, rank, body, Date.now(), Date.now())
    .run();
};
const insertGoal = async (what: string, quarter = thisQ(), sub: string = ALICE.sub) => {
  const id = crypto.randomUUID().replace(/-/g, "").slice(0, 22);
  const body = await encryptJson(KEY, sub, "goal", { what, why: "", when: "", then: "" });
  await db
    .prepare("INSERT INTO goals (id, account_id, quarter, body_enc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, sub, quarter, body, Date.now(), Date.now())
    .run();
  return id;
};

describe("strengths texts", () => {
  it("the built data comes from exactly the Markdown in content/", async () => {
    const sha = async (t: string) =>
      [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    expect(STRENGTHS_SOURCE_SHA256).toEqual({ en: await sha(enMd), hu: await sha(huMd), de: await sha(deMd) });
  });

  it("every language has a line for each trait and band", () => {
    for (const [md, l] of [[enMd, "en"], [huMd, "hu"], [deMd, "de"]] as const) {
      const s = parseStrengths(md, l);
      for (const t of ["E", "A", "C", "ES", "I"]) for (const b of ["low", "middle", "high"]) expect(s[t]![b]!.length).toBeGreaterThan(10);
    }
  });

  it("the parser refuses a missing line, a line twice and an unknown trait", () => {
    expect(() => parseStrengths(enMd.replace(/^- E low .*$/m, ""), "x")).toThrow(/missing "E low"/);
    expect(() => parseStrengths(`${enMd}\n- E low | Again.`, "x")).toThrow(/twice/);
    expect(() => parseStrengths(`${enMd}\n- X low | Who.`, "x")).toThrow(/unknown trait/);
  });

  it("picks the line for each trait's band, in trait order; both ends are worded as strengths", () => {
    const lines = strengthLines("en", { E: 10, A: 50, C: 90, ES: 39, I: 61 });
    expect(lines).toHaveLength(5);
    expect(lines[0]).toMatch(/recharge in quiet/);
    expect(lines[2]).toMatch(/plan ahead/);
    expect(lines[3]).toMatch(/feel things deeply/);
    expect(lines.join(" ")).not.toMatch(/\b(bad|poor|weak|lack)/i);
  });
});

describe("the shield drawing", () => {
  const view = { parts: DEFAULT_PARTS, motto: "", values: ["Family"], strengths: [], goals: [], proud: [] };

  it("escapes the motto and the label, and draws empty parts without a symbol", () => {
    const svg = shieldSvg({ ...view, motto: `<i>"x" & 'q'</i>` }, { id: "t", label: `A "label" <b>` });
    expect(svg).not.toContain("<i>");
    expect(svg).toContain("&lt;i&gt;&quot;x&quot; &amp; &#39;q&#39;&lt;/i&gt;");
    expect(svg).toContain("A &quot;label&quot; &lt;b&gt;");
    expect(svg.match(/viewBox="0 0 24 24"/g)).toHaveLength(1); // only the values part has a symbol
  });

  it("as a file it stands on its own; in a page the outline follows the text colour", () => {
    const file = shieldSvg({ ...view, motto: "Hi" }, { id: "f", label: "L", file: true });
    expect(file).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    expect(file).toContain("<title>L: Hi</title>");
    expect(shieldSvg(view, { id: "p", label: "L" })).toContain('class="shield-svg"');
  });

  it("splits a long motto into two lines near the middle", () => {
    expect(mottoLines("Short one")).toEqual(["Short one"]);
    const two = mottoLines("Steady steps, open eyes, kind heart always");
    expect(two).toHaveLength(2);
    expect(two.join(" ")).toBe("Steady steps, open eyes, kind heart always");
    expect(Math.abs(two[0]!.length - two[1]!.length)).toBeLessThan(10);
  });

  it("unknown symbols and colours fall back to the defaults; a stored copy is cleaned", () => {
    expect(cleanParts([{ sym: "skull", tint: "pink" }, { sym: "sun", tint: "sable" }])).toEqual([DEFAULT_PARTS[0], { sym: "sun", tint: "sable" }, DEFAULT_PARTS[2], DEFAULT_PARTS[3]]);
    const v = cleanView({ motto: 5, values: ["a", 3, "b"], proud: "x" }, "2026-Q4");
    expect(v).toMatchObject({ quarter: "2026-Q4", motto: "", values: ["a", "b"], proud: [] });
  });

  it("cuts a long journal line at a word, with an ellipsis", () => {
    const long = `${"word ".repeat(50)}end`;
    const cut = fitLine(long, 40);
    expect(cut.length).toBeLessThanOrEqual(40);
    expect(cut.endsWith("word…")).toBe(true);
    expect(fitLine("  short   line ")).toBe("short line");
  });
});

describe("the shield page", () => {
  it("needs a sign-in; it has the crisis box and is in the Tools menu", async () => {
    expect(loc(await new Browser().fetch("/shield"))).toContain("/auth/sign-in");
    expect(loc(await new Browser().fetch("/shield/edit"))).toContain("/auth/sign-in");
    const b = await signedIn();
    const page = await (await b.fetch("/shield")).text();
    expect(page).toContain('class="crisis"');
    expect(page).toContain('href="/shield"');
    expect(await (await b.fetch("/shield/edit")).text()).toContain('class="crisis"');
  });

  it("with nothing yet, every part links to where it comes from", async () => {
    const b = await signedIn();
    const page = await (await b.fetch("/shield")).text();
    expect(page).toContain('href="/values"');
    expect(page).toContain('href="/test"');
    expect(page).toContain('href="/goals"');
    expect(page).toContain("Add a motto when you change your shield.");
    expect(page).not.toContain("Shields you kept");
  });

  it("is filled from the top 3 values, the latest test and this quarter's goals", async () => {
    const b = await signedIn();
    await insertValue("family", 1);
    await insertValue("curiosity", 2);
    await insertValue("health", 3);
    await insertValue("calm", 4);
    await insertTest([90, 90, 90, 90, 90], Date.now() - 86_400_000 * 30);
    await insertTest([10, 50, 90, 20, 70]); // the latest counts
    await insertGoal("Run 10 km");
    await insertGoal("Old goal", shiftQuarter(thisQ(), -1));
    const page = await (await b.fetch("/shield")).text();
    expect(page).toContain("Family");
    expect(page).toContain("Health");
    expect(page).not.toContain("Calm");
    expect(page).toContain("You recharge in quiet");
    expect(page).not.toContain("You bring energy to a group");
    expect(page).toContain("Run 10 km");
    expect(page).not.toContain("Old goal");
  });

  it("another account's shield and goals never show", async () => {
    const bob = await signedIn(BOB.sub);
    await editForm(bob, { motto: "Bob's own motto", proud0: "Bob's line" });
    await insertGoal("Bob's goal", thisQ(), BOB.sub);
    const b = await signedIn();
    const page = await (await b.fetch("/shield")).text();
    expect(page).not.toContain("Bob&#39;s");
    expect(page).not.toContain("Bob's");
  });
});

describe("changing the shield", () => {
  it("saves symbols and colours in plain keys, and the motto and lines encrypted", async () => {
    const b = await signedIn();
    const res = await editForm(b, { sym_values: "anchor", tint_values: "purpure", motto: "Steady steps", proud0: "Ran my first 5 km" });
    expect(res.status).toBe(303);
    expect(loc(res)).toBe("/shield?notice=saved");
    const row = await shieldRow();
    expect(JSON.parse(row!.parts)[0]).toEqual({ sym: "anchor", tint: "purpure" });
    expect(row!.body_enc).not.toContain("Steady");
    expect(await decryptJson(KEY, ALICE.sub, "shield", row!.body_enc)).toEqual({ motto: "Steady steps", proud: ["Ran my first 5 km"] });
    const page = await (await b.fetch("/shield?notice=saved")).text();
    expect(page).toContain("Your shield is saved.");
    expect(page).toContain("Steady steps");
    expect(page).toContain("Ran my first 5 km");
  });

  it("an unknown symbol or colour keeps that part as it was", async () => {
    const b = await signedIn();
    await editForm(b, { sym_proud: "sun", tint_proud: "sable" });
    await editForm(b, { sym_proud: "skull", tint_proud: "pink" });
    expect(JSON.parse((await shieldRow())!.parts)[3]).toEqual({ sym: "sun", tint: "sable" });
  });

  it("refuses a too long motto or line, and a stale form token, keeping what was typed", async () => {
    const b = await signedIn();
    const long = await editForm(b, { motto: "m".repeat(61) });
    expect(long.status).toBe(200);
    expect(await long.text()).toContain("The motto is too long: it can be up to 60 characters.");
    const line = await proudForm(b, { proud0: "Kept typed line", proud1: "x".repeat(161) });
    expect(line.status).toBe(200);
    const text = await line.text();
    expect(text).toContain("A line is too long: each line can be up to 160 characters.");
    expect(text).toContain('value="Kept typed line"');
    expect(text).toMatch(/id="proud1"[^>]*aria-invalid="true"/);
    const stale = await postPairs(b, "/shield/edit", [["_csrf", "nope"], ["motto", "Typed motto"]]);
    expect(stale.status).toBe(200);
    expect(await stale.text()).toContain('value="Typed motto"');
    expect(await shieldRow()).toBeNull();
  });

  it("a post from another site is refused", async () => {
    const b = await signedIn();
    const token = await csrfOf(await b.fetch("/shield/edit"));
    expect((await b.post("/shield/edit", { _csrf: token, motto: "x" }, "https://evil.example")).status).toBe(403);
    expect((await b.post("/shield/keep", { _csrf: token }, "https://evil.example")).status).toBe(403);
  });

  it("offers this quarter's gratitude lines to pick; picked ones fill the empty lines", async () => {
    const b = await signedIn();
    const d = today();
    await insertGratitude(d, ["Helped a friend move", "", "Long walk"]);
    await insertGratitude(shiftDay(quarterStart(thisQ()), -1), ["Last quarter's line"]);
    await insertGratitude(d, ["Bob's gratitude"], BOB.sub).catch(() => undefined); // Bob has no account row: ignored
    const page = await (await b.fetch("/shield/proud")).text();
    expect(page).toContain("Helped a friend move");
    expect(page).toMatch(new RegExp(`value="${d}:2:[0-9a-f]{8}"`));
    expect(page).not.toContain("Last quarter&#39;s line");
    expect(page).not.toContain("Last quarter's line");
    const refs = await offeredPicks(b);
    expect(refs).toHaveLength(2);
    const res = await proudForm(b, { proud0: "My own line" }, refs);
    expect(res.status).toBe(303);
    const body = await decryptJson<{ proud: string[] }>(KEY, ALICE.sub, "shield", (await shieldRow())!.body_enc);
    expect(body.proud).toEqual(["My own line", "Helped a friend move", "Long walk"]);
  });

  it("picks are read again on the server: badly formed references are ignored", async () => {
    const b = await signedIn();
    await proudForm(b, {}, ["2020-01-01:0", "<b>:0", "2020-01-01:0:XYZ"]);
    const body = await decryptJson<{ proud: string[] }>(KEY, ALICE.sub, "shield", (await shieldRow())!.body_enc);
    expect(body.proud).toEqual([]);
  });

  it("a ticked line from another quarter, or edited since the form was shown, saves nothing and says so", async () => {
    const b = await signedIn();
    const d = today();
    await insertGratitude(d, ["Before the edit"]);
    const [ref] = await offeredPicks(b);
    await db.prepare("DELETE FROM gratitude_entries WHERE account_id = ?").bind(ALICE.sub).run();
    await insertGratitude(d, ["After the edit"]);
    const res = await proudForm(b, { proud0: "Typed line" }, [ref!]);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("changed or deleted since");
    expect(text).toContain('value="Typed line"');
    expect(await shieldRow()).toBeNull();
    const made = await proudForm(b, {}, [`${shiftDay(quarterStart(thisQ()), -1)}:0:deadbeef`]);
    expect(made.status).toBe(200);
    expect(await shieldRow()).toBeNull();
  });

  it("more than 3 lines in all is refused, and nothing is saved", async () => {
    const b = await signedIn();
    const d = today();
    await insertGratitude(d, ["One", "Two"]);
    const res = await proudForm(b, { proud0: "a", proud1: "b" }, await offeredPicks(b));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("more than 3 lines");
    expect(await shieldRow()).toBeNull();
  });
});

describe("what I'm proud of on its own page (owner, 2026-12-13)", () => {
  it("the change form has no proud lines; it links to their page, as does the shield's proud card", async () => {
    const b = await signedIn();
    const edit = await (await b.fetch("/shield/edit")).text();
    expect(edit).not.toContain('name="proud0"');
    expect(edit).not.toContain('name="pick"');
    // After the form, so following it doesn't drop unsaved choices silently.
    expect(edit).toMatch(/<\/form><p><a href="\/shield\/proud">Change what I&#39;m proud of<\/a><\/p>/);
    expect(await (await b.fetch("/shield")).text()).toContain('<a href="/shield/proud">Write what I&#39;m proud of</a>');
    await proudForm(b, { proud0: "Ran my first 5 km" });
    const page = await (await b.fetch("/shield")).text();
    expect(page).toContain("Ran my first 5 km");
    expect(page).toContain('<a href="/shield/proud">Change what I&#39;m proud of</a>');
    const proud = await (await b.fetch("/shield/proud")).text();
    expect(proud).toContain('value="Ran my first 5 km"');
    expect(proud).toContain('class="crisis"');
  });

  it("saving one page keeps what the other one holds", async () => {
    const b = await signedIn();
    await editForm(b, { sym_values: "anchor", motto: "Steady steps" });
    expect((await proudForm(b, { proud0: "Helped a friend" })).status).toBe(303);
    const body = async () => decryptJson(KEY, ALICE.sub, "shield", (await shieldRow())!.body_enc);
    expect(await body()).toEqual({ motto: "Steady steps", proud: ["Helped a friend"] });
    expect(JSON.parse((await shieldRow())!.parts)[0]).toEqual({ sym: "anchor", tint: "azure" });
    await editForm(b, { sym_values: "sun", motto: "New motto" });
    expect(await body()).toEqual({ motto: "New motto", proud: ["Helped a friend"] });
  });

  it("a proud post from another site or with a stale token is refused; a signed-out visit goes to sign in", async () => {
    const b = await signedIn();
    const token = await csrfOf(await b.fetch("/shield/proud"));
    expect((await b.post("/shield/proud", { _csrf: token, proud0: "x" }, "https://evil.example")).status).toBe(403);
    const stale = await b.post("/shield/proud", { _csrf: "nope", proud0: "Typed" });
    expect(stale.status).toBe(200);
    expect(await stale.text()).toContain('value="Typed"');
    expect(await shieldRow()).toBeNull();
    expect(loc(await new Browser().fetch("/shield/proud"))).toContain("/auth/sign-in");
  });
});

describe("review fixes", () => {
  it("the motto is in the shield's label, so screen readers hear it; thumbnails are hidden from them", async () => {
    const b = await signedIn();
    await editForm(b, { motto: "Steady steps" });
    await keep(b);
    const page = await (await b.fetch("/shield")).text();
    expect(page).toMatch(/role="img" aria-label="My shield, [^"]*: Steady steps"/);
    expect(page).toContain('aria-hidden="true"><defs><clipPath id="shield-thumb-');
  });

  it("control characters are taken out of the motto and lines, so the SVG file stays valid XML", async () => {
    const b = await signedIn();
    await editForm(b, { motto: "Bell\u0007 and\u001b end", proud0: "Line\u0001 one" });
    const body = await decryptJson<{ motto: string; proud: string[] }>(KEY, ALICE.sub, "shield", (await shieldRow())!.body_enc);
    expect(body).toEqual({ motto: "Bell and end", proud: ["Line one"] });
    expect(await (await b.fetch("/shield/shield.svg")).text()).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
  });

  it("while the motto and lines can't be opened, keeping is not offered and doesn't replace a good copy", async () => {
    const b = await signedIn();
    await editForm(b, { motto: "Good motto" });
    await keep(b);
    const wrong = await encryptJson("b3RoZXIta2V5LW90aGVyLWtleS1vdGhlci1rZXktb3RoZXItMDE=", ALICE.sub, "shield", { motto: "x", proud: [] });
    await db.prepare("UPDATE shield SET body_enc = ? WHERE account_id = ?").bind(wrong, ALICE.sub).run();
    const page = await (await b.fetch("/shield")).text();
    expect(page).toContain("can&#39;t be opened");
    expect(page).not.toContain('action="/shield/keep"');
    expect(loc(await b.post("/shield/keep", { _csrf: await csrfOf(await b.fetch("/shield")) }))).toBe("/shield");
    const data = await decryptJson<{ motto: string }>(KEY, ALICE.sub, "shield", (await snapshots())[0]!.data_enc);
    expect(data.motto).toBe("Good motto");
  });

  it("while the motto and lines can't be opened, changing only a colour keeps them as stored", async () => {
    const b = await signedIn();
    const wrong = await encryptJson("b3RoZXIta2V5LW90aGVyLWtleS1vdGhlci1rZXktb3RoZXItMDE=", ALICE.sub, "shield", { motto: "x", proud: [] });
    await editForm(b, { motto: "Good motto" });
    await db.prepare("UPDATE shield SET body_enc = ? WHERE account_id = ?").bind(wrong, ALICE.sub).run();
    expect(loc(await editForm(b, { tint_values: "gules" }))).toBe("/shield?notice=saved");
    const row = (await shieldRow())!;
    expect(row.body_enc).toBe(wrong);
    expect(JSON.parse(row.parts)[0]).toMatchObject({ tint: "gules" });
    // A new motto typed over it is saved.
    await editForm(b, { motto: "Fresh start" });
    expect(await decryptJson(KEY, ALICE.sub, "shield", (await shieldRow())!.body_enc)).toEqual({ motto: "Fresh start", proud: [] });
  });

  it("while the motto and lines can't be opened, an empty proud save keeps them; each page says what saving replaces", async () => {
    const b = await signedIn();
    const wrong = await encryptJson("b3RoZXIta2V5LW90aGVyLWtleS1vdGhlci1rZXktb3RoZXItMDE=", ALICE.sub, "shield", { motto: "x", proud: [] });
    await editForm(b, { motto: "Good motto" });
    await db.prepare("UPDATE shield SET body_enc = ? WHERE account_id = ?").bind(wrong, ALICE.sub).run();
    expect(await (await b.fetch("/shield/proud")).text()).toContain("Saving new lines here also clears the motto");
    expect(await (await b.fetch("/shield/edit")).text()).toContain("Saving a new motto here also clears the lines");
    expect(loc(await proudForm(b))).toBe("/shield?notice=saved");
    expect((await shieldRow())!.body_enc).toBe(wrong);
  });

  it("a proud save after the session ended goes to sign-in and back to the proud page", async () => {
    const b = await signedIn();
    const token = await csrfOf(await b.fetch("/shield/proud"));
    const out = new Browser();
    const res = await out.post("/shield/proud", { _csrf: token, proud0: "x" });
    expect(loc(res)).toBe(`/auth/sign-in?next=${encodeURIComponent("/shield/proud?interrupted=1")}`);
  });

  it("the kept view and the print view have the crisis box", async () => {
    const b = await signedIn();
    await keep(b);
    expect(await (await b.fetch(`/shield?q=${thisQ()}`)).text()).toContain('class="crisis"');
    expect(await (await b.fetch("/shield/print")).text()).toContain('class="crisis"');
  });
});

describe("kept shields", () => {
  it("keeping saves a frozen, encrypted copy for this quarter; keeping again replaces it", async () => {
    const b = await signedIn();
    await insertValue("family", 1);
    await editForm(b, { motto: "First motto" });
    expect(loc(await keep(b))).toBe("/shield?notice=kept");
    await editForm(b, { motto: "Second motto" });
    await keep(b);
    const rows = await snapshots();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.quarter).toBe(thisQ());
    expect(rows[0]!.data_enc).not.toContain("motto");
    const data = await decryptJson<{ motto: string; values: string[] }>(KEY, ALICE.sub, "shield", rows[0]!.data_enc);
    expect(data).toMatchObject({ motto: "Second motto", values: ["Family"] });
    // Later changes don't change the kept copy.
    await editForm(b, { motto: "Third motto" });
    const kept = await (await b.fetch(`/shield?q=${thisQ()}`)).text();
    expect(kept).toContain("Second motto");
    expect(kept).not.toContain("Third motto");
    expect(kept).toContain("Delete this kept shield");
    expect(await (await b.fetch("/shield")).text()).toContain("Shields you kept");
  });

  it("keeps under the quarter of the account's time zone, at the edge of a quarter", async () => {
    // 2026-12-31 22:30 UTC is 23:30 in Vienna (Q4); an hour later it is 2027-01-01 00:30 there (Q1) but still Q4 in UTC.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-31T22:30:00Z"));
      const b = await signedIn();
      await insertGoal("Old quarter goal", "2026-Q4");
      await insertGoal("New quarter goal", "2027-Q1");
      await keep(b);
      vi.setSystemTime(new Date("2026-12-31T23:30:00Z"));
      await keep(b);
      const rows = await snapshots();
      expect(rows.map((r) => r.quarter).sort()).toEqual(["2026-Q4", "2027-Q1"]);
      const goalsIn = async (q: string) =>
        (await decryptJson<{ goals: string[] }>(KEY, ALICE.sub, "shield", rows.find((r) => r.quarter === q)!.data_enc)).goals;
      expect(await goalsIn("2026-Q4")).toEqual(["Old quarter goal"]);
      expect(await goalsIn("2027-Q1")).toEqual(["New quarter goal"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a kept shield can be deleted; one that isn't there says so", async () => {
    const b = await signedIn();
    await keep(b);
    const token = await csrfOf(await b.fetch(`/shield?q=${thisQ()}`));
    expect(loc(await b.post("/shield/forget", { _csrf: token, q: thisQ() }))).toBe("/shield?notice=forgotten");
    expect(await snapshots()).toHaveLength(0);
    expect(loc(await b.post("/shield/forget", { _csrf: token, q: thisQ() }))).toBe("/shield?notice=gone");
    expect(await (await b.fetch("/shield?q=2020-Q1")).text()).toContain("That kept shield isn&#39;t there.");
  });

  it("another account's kept shield can't be seen, printed, downloaded or deleted", async () => {
    const bob = await signedIn(BOB.sub);
    await editForm(bob, { motto: "Bob motto" });
    await keep(bob);
    const b = await signedIn();
    expect(await (await b.fetch(`/shield?q=${thisQ()}`)).text()).not.toContain("Bob motto");
    expect(loc(await b.fetch(`/shield/print?q=${thisQ()}`))).toBe("/shield?notice=gone");
    expect(loc(await b.fetch(`/shield/shield.svg?q=${thisQ()}`))).toBe("/shield?notice=gone");
    const token = await csrfOf(await b.fetch("/shield"));
    await b.post("/shield/forget", { _csrf: token, q: thisQ() });
    expect(await snapshots(BOB.sub)).toHaveLength(1);
  });
});

describe("print and download", () => {
  it("the print view shows the shield and the four parts", async () => {
    const b = await signedIn();
    await insertGoal("Read 6 books");
    await editForm(b, { motto: "Print me", proud0: "Proud line" });
    const page = await (await b.fetch("/shield/print")).text();
    expect(page).toContain("Print me");
    expect(page).toContain("Read 6 books");
    expect(page).toContain("Proud line");
    expect(page).toContain("What I&#39;m proud of");
  });

  it("the SVG download is an attachment, escapes the motto, and can be a kept quarter's", async () => {
    const b = await signedIn();
    await editForm(b, { motto: `<a href="x">&</a>` });
    const res = await b.fetch("/shield/shield.svg");
    expect(res.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="my-shield-${thisQ()}.svg"`);
    const svg = await res.text();
    expect(svg).not.toContain("<a href");
    expect(svg).toContain("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
    await keep(b);
    expect((await b.fetch(`/shield/shield.svg?q=${thisQ()}`)).status).toBe(200);
    expect(loc(await b.fetch("/shield/shield.svg?q=nonsense"))).toBe("/shield?notice=gone");
  });
});

describe("the shield elsewhere", () => {
  it("is in the export (decrypted) and in the printable copy", async () => {
    const b = await signedIn();
    await editForm(b, { sym_values: "sun", motto: "Exported motto", proud0: "Exported line" });
    await keep(b);
    const data = await exportData(db, ALICE.sub, decryptWith(KEY));
    expect(data.shield).toMatchObject({ motto: "Exported motto", proud: ["Exported line"] });
    expect((data.shield!.parts as unknown[])[0]).toEqual({ part: "values", symbol: "sun", colour: "azure" });
    expect(data.shieldSnapshots).toHaveLength(1);
    expect(data.shieldSnapshots[0]).toMatchObject({ quarter: thisQ(), shield: { motto: "Exported motto" } });
    const print = await (await b.fetch("/my-data/print")).text();
    expect(print).toContain("Kept shields");
    expect(print).toContain("Exported motto");
  });

  it("deleting the account's Coach data removes the shield and kept copies", async () => {
    const b = await signedIn();
    await editForm(b, { motto: "Gone soon" });
    await keep(b);
    expect(await snapshots()).toHaveLength(1);
    const del = await b.post("/my-data/delete", { _csrf: await csrfOf(await b.fetch("/my-data")), confirm: "yes" });
    expect(del.status).toBeLessThan(400);
    expect(await remainingRows(db, ALICE.sub)).toBe(0); // counts shield and shield_snapshots too (ACCOUNT_TABLES)
  });

  it("the goal delete help says a kept shield keeps the goal's title", async () => {
    const b = await signedIn();
    const id = await insertGoal("Walk more");
    const page = await (await b.fetch(`/goals/${id}`)).text();
    expect(page).toContain("Its title stays in any shield you kept");
  });

  it("the consent text names the shield in every language", async () => {
    const { messages } = await import("../src/i18n");
    expect(messages("en")["consent.what"]).toContain("shield");
    expect(messages("hu")["consent.what"]).toContain("címer");
    expect(messages("de")["consent.what"]).toContain("Wappen");
  });
});
