import { env, exports } from "cloudflare:workers";
import safetyMd from "../content/safety.md?raw";
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { app, onAppError } from "../src/index";
import { decryptText, encryptText } from "../src/crypt";
import { openValue, sealValue } from "../src/crypto";
import { chooseLang, securityHeaders, type AppEnv } from "../src/http";
import { contentSecurityPolicy, safeLocalPath } from "../src/http";
import { translator } from "../src/i18n";
import { Layout } from "../src/layout";
import { langFromAcceptLanguage, LANGS, messages } from "../src/i18n";
import { STYLESHEET_PATH } from "../src/static";

const BASE = "http://localhost:8789";
const get = (path: string, headers: Record<string, string> = {}) =>
  exports.default.fetch(`${BASE}${path}`, { redirect: "manual", headers });

describe("security headers (plan §2)", () => {
  it("every page: strict CSP, no framing, no referrer, not cached", async () => {
    for (const path of ["/", "/help", "/nope"]) {
      const res = await get(path);
      const csp = res.headers.get("content-security-policy") ?? "";
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("script-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("form-action 'self' https://online.loredungeon.com");
      expect(csp).not.toContain("unsafe-inline");
      expect(res.headers.get("x-frame-options")).toBe("DENY");
      expect(res.headers.get("referrer-policy")).toBe("same-origin");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("HSTS only over https", async () => {
    expect((await get("/")).headers.get("strict-transport-security")).toBeNull();
    const res = await exports.default.fetch("https://coach.loredungeon.com/", { redirect: "manual" });
    expect(res.headers.get("strict-transport-security")).toContain("max-age=");
  });

  it("CSP survives a bad Lore Online URL", () => {
    expect(contentSecurityPolicy("not a url")).toContain("form-action 'self';");
  });

  it("pages load nothing from other hosts", async () => {
    for (const path of ["/", "/help"]) {
      const html = await (await get(path)).text();
      expect(html).not.toMatch(/(src|href)="(https?:)?\/\//);
      expect(html).not.toMatch(/<script/i);
      expect(html).not.toMatch(/style="/);
    }
  });

  it("the stylesheet is the only cached response", async () => {
    const res = await get(STYLESHEET_PATH);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/css");
    expect(res.headers.get("cache-control")).toContain("immutable");
  });
});

describe("languages", () => {
  it("Accept-Language picks the best supported language", () => {
    expect(langFromAcceptLanguage("hu-HU,hu;q=0.9,en;q=0.8")).toBe("hu");
    expect(langFromAcceptLanguage("fr-FR,de;q=0.7,en;q=0.5")).toBe("de");
    expect(langFromAcceptLanguage("en;q=0.2,de;q=0.9")).toBe("de");
    expect(langFromAcceptLanguage("fr")).toBe("en");
    expect(langFromAcceptLanguage("de;q=0")).toBe("en");
    expect(langFromAcceptLanguage(undefined)).toBe("en");
    expect(langFromAcceptLanguage("hu_HU")).toBe("hu");
    expect(langFromAcceptLanguage("de;q=5, hu")).toBe("de"); // q clamped to 1; the first of equals wins
    expect(langFromAcceptLanguage("hu;q=0.5, de;q=abc, en;q=0.4")).toBe("de"); // an unreadable q counts as 1
  });

  it("the page follows the browser, then the cookie", async () => {
    expect(await (await get("/", { "Accept-Language": "de" })).text()).toContain('<html lang="de">');
    const res = await get("/lang/hu?next=%2Fhelp");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/help");
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^coach_lang=hu;/);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    const page = await get("/help", { Cookie: "coach_lang=hu", "Accept-Language": "de" });
    const html = await page.text();
    expect(html).toContain('<html lang="hu">');
    expect(html).toContain("116-123");
  });

  it("an unknown language or a bad cookie changes nothing", async () => {
    const res = await get("/lang/fr?next=/help");
    expect(res.status).toBe(303);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await (await get("/", { Cookie: "coach_lang=xx" })).text()).toContain('<html lang="en">');
  });

  it("the language switch never redirects off the site", async () => {
    for (const next of ["//evil.example", "/\\evil.example", "https://evil.example", "/\r\nSet-Cookie:x", "evil"]) {
      const res = await get(`/lang/en?next=${encodeURIComponent(next)}`);
      expect(res.headers.get("location")).toBe("/");
    }
    expect(safeLocalPath("/help?x=1")).toBe("/help?x=1");
    expect(safeLocalPath("/a\u0000b")).toBe("/");
  });

  it("every language has every text, none empty", () => {
    const keys = Object.keys(messages("en"));
    for (const l of LANGS) {
      const m = messages(l);
      expect(Object.keys(m).sort()).toEqual([...keys].sort());
      for (const k of keys) expect((m as Record<string, string>)[k]?.trim()).toBeTruthy();
    }
  });
});

describe("crisis pointers (CLAUDE.md: Coach is not therapy)", () => {
  it("the help page shows the crisis box in every language", async () => {
    const expected = { en: ["112", "findahelpline.com"], hu: ["112", "116-123"], de: ["112", "0800 111 0 111"] };
    for (const l of LANGS) {
      const html = await (await get("/help", { Cookie: `coach_lang=${l}` })).text();
      expect(html).toContain('class="crisis"');
      for (const s of expected[l]) expect(html).toContain(s);
    }
  });

  it("the UI numbers match content/safety.md, which the owner checks", () => {
    const md = safetyMd;
    expect(md).toContain("116-123");
    for (const l of LANGS) {
      const text = `${messages(l)["safety.body"]} ${messages(l)["safety.lines"]}`;
      const numbers = text.match(/\d+(?:[ -]\d+)*/g) ?? [];
      expect(numbers.length).toBeGreaterThan(1);
      for (const n of numbers) expect([l, n, md.includes(n)]).toEqual([l, n, true]);
    }
  });

  it("every page links to help", async () => {
    expect(await (await get("/")).text()).toContain('href="/help"');
  });
});

describe("pages", () => {
  it("not found is a 404 page in the frame", async () => {
    const res = await get("/does-not-exist");
    expect(res.status).toBe(404);
    expect(await res.text()).toContain("Page not found");
  });

  it("text and attributes are escaped (JSX)", async () => {
    const evil = '<script>"&';
    const html = String(
      await Layout({ lang: "en", t: translator("en"), title: evil, path: evil, children: evil }).toString(),
    );
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;&quot;&amp;");
    expect(html).toContain("next=%3Cscript%3E%22%26"); // the path goes into the language links URL-encoded
  });

  it("an error gives the error page with the same headers, and logs only the error's name", async () => {
    // The real middleware and error handler on a test app (routes can't be added to the live app once built).
    const app = new Hono<AppEnv>();
    app.use("*", securityHeaders);
    app.use("*", chooseLang);
    app.get("/__test/throw", () => {
      throw new TypeError("secret journal text");
    });
    app.onError(onAppError);
    const logged: unknown[][] = [];
    const orig = console.error;
    console.error = (...args: unknown[]) => void logged.push(args);
    try {
      const res = await app.request("/__test/throw", {}, env);
      expect(res.status).toBe(500);
      expect(await res.text()).toContain("Something went wrong");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    } finally {
      console.error = orig;
    }
    expect(JSON.stringify(logged)).not.toContain("secret");
    expect(logged).toEqual([["unhandled error", "TypeError"]]);
  });

  it("health checks the database and the data key", async () => {
    expect(await (await get("/health")).json()).toEqual({ ok: true });
    const logged: unknown[][] = [];
    const orig = console.error;
    console.error = (...args: unknown[]) => void logged.push(args);
    try {
      for (const key of ["", "c2hvcnQ", "not base64 !!", undefined]) {
        const res = await app.request("/health", {}, { ...env, COACH_DATA_KEY: key });
        expect([key, res.status, await res.json()]).toEqual([key, 500, { ok: false }]);
      }
      const res2 = await app.request("/health", {}, { ...env, COACH_COOKIE_KEY: "c2hvcnQ" });
      expect([res2.status, await res2.json()]).toEqual([500, { ok: false }]);
      const noDb = { prepare: () => ({ first: async () => Promise.reject(new Error("D1 down: secret detail")) }) };
      const res = await app.request("/health", {}, { ...env, DB: noDb as unknown as D1Database });
      expect([res.status, await res.json()]).toEqual([500, { ok: false }]);
    } finally {
      console.error = orig;
    }
    // The answer never says why; the log names the setting, never a value or a message from elsewhere.
    expect(logged).toEqual([
      ["health failed", "MisconfiguredError", "COACH_DATA_KEY is not set"],
      ["health failed", "MisconfiguredError", "COACH_DATA_KEY must be at least 32 random bytes, base64"],
      ["health failed", "MisconfiguredError", "COACH_DATA_KEY is not base64"],
      ["health failed", "MisconfiguredError", "COACH_DATA_KEY is not set"],
      ["health failed", "MisconfiguredError", "COACH_COOKIE_KEY must be at least 32 random bytes, base64"],
      ["health failed", "Error"],
    ]);
    const spaced = await app.request("/health", {}, { ...env, COACH_DATA_KEY: ` ${env.COACH_DATA_KEY}\n` });
    expect(spaced.status).toBe(200);
    // The same key with spaces or a line break around it opens what the plain key sealed.
    const sealed = await encryptText(env.COACH_DATA_KEY, "acc", "gratitude", "hello");
    expect(await decryptText(` ${env.COACH_DATA_KEY}\n`, "acc", "gratitude", sealed)).toBe("hello");
    // The cookie key too: a cookie sealed with the plain key opens with the spaced one.
    const cookie = await sealValue(env.COACH_COOKIE_KEY, "auth", { a: 1 });
    expect(await openValue(` ${env.COACH_COOKIE_KEY}\n`, "auth", cookie)).toEqual({ a: 1 });
    const spacedCookie = await app.request("/health", {}, { ...env, COACH_COOKIE_KEY: `${env.COACH_COOKIE_KEY}\n` });
    expect(spacedCookie.status).toBe(200);
  });

  it("a misconfiguration logs which setting is wrong, never its value", async () => {
    const test = new Hono<AppEnv>();
    test.get("/__test/key", async (c) => c.text(await encryptText(c.env.COACH_DATA_KEY, "acc", "gratitude", "secret journal text")));
    test.onError(onAppError);
    const logged: unknown[][] = [];
    const orig = console.error;
    console.error = (...args: unknown[]) => void logged.push(args);
    try {
      const res = await test.request("/__test/key", {}, { ...env, COACH_DATA_KEY: "c2hvcnQ" }); // valid base64, 5 bytes
      expect([res.status, await res.text()]).toEqual([500, "Coach is misconfigured."]);
    } finally {
      console.error = orig;
    }
    expect(logged).toEqual([["unhandled error", "MisconfiguredError", "COACH_DATA_KEY must be at least 32 random bytes, base64"]]);
  });
});

describe("schema (plan §3)", () => {
  it("deleting the account row deletes every Coach row for it, and only for it", async () => {
    const now = Date.now();
    const db = env.DB;
    for (const id of ["u_a", "u_b"]) {
      await db.batch([
        db.prepare("INSERT INTO accounts (account_id, name, consent_version, consent_at, created_at) VALUES (?, 'N', 'coach-consent-1', ?, ?)").bind(id, now, now),
        db.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?)").bind(`s_${id}`, id, now, now),
        db.prepare("INSERT INTO big5_results VALUES (?, ?, ?, 'en', 'ipip-bfm-50@1', '[]', 1, 2, 3, 4, 5)").bind(`b_${id}`, id, now),
        db.prepare("INSERT INTO gratitude_entries VALUES (?, ?, '2026-11-29', 'x', ?, ?)").bind(`g_${id}`, id, now, now),
        db.prepare("INSERT INTO thought_records VALUES (?, ?, 'x', 50, 30, ?, ?)").bind(`t_${id}`, id, now, now),
        db.prepare("INSERT INTO programmes (account_id, started_on) VALUES (?, '2026-11-29')").bind(id),
        db.prepare("INSERT INTO reminder_email (account_id, email_enc, unsubscribe_hash) VALUES (?, 'x', ?)").bind(id, `h_${id}`),
        db.prepare("INSERT INTO reminders (id, account_id, kind, time_local) VALUES (?, ?, 'gratitude', '20:00')").bind(`r_${id}`, id),
      ]);
    }
    await db.prepare("DELETE FROM accounts WHERE account_id = 'u_a'").run();
    const tables = ["sessions", "big5_results", "gratitude_entries", "thought_records", "programmes", "reminder_email", "reminders"];
    for (const table of tables) {
      const a = await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE account_id = 'u_a'`).first<{ n: number }>();
      const b = await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE account_id = 'u_b'`).first<{ n: number }>();
      expect([table, a?.n]).toEqual([table, 0]);
      expect([table, b?.n]).toEqual([table, 1]);
    }
  });

  it("checks reject bad values", async () => {
    const now = Date.now();
    await expect(
      env.DB.prepare("INSERT INTO accounts (account_id, name, lang, consent_version, consent_at, created_at) VALUES ('u_x', 'N', 'fr', 'c', ?, ?)").bind(now, now).run(),
    ).rejects.toThrow();
    await expect(
      env.DB.prepare("INSERT INTO sessions VALUES ('s', 'u_missing', ?, ?)").bind(now, now).run(),
    ).rejects.toThrow();
    await env.DB.prepare("INSERT INTO accounts (account_id, name, consent_version, consent_at, created_at) VALUES ('u_h', 'N', 'c', ?, ?)").bind(now, now).run();
    await env.DB.prepare("INSERT INTO reminder_email (account_id, email_enc, unsubscribe_hash) VALUES ('u_h', 'x', 'same')").run();
    await env.DB.prepare("INSERT INTO accounts (account_id, name, consent_version, consent_at, created_at) VALUES ('u_i', 'N', 'c', ?, ?)").bind(now, now).run();
    await expect(
      env.DB.prepare("INSERT INTO reminder_email (account_id, email_enc, unsubscribe_hash) VALUES ('u_i', 'x', 'same')").run(),
    ).rejects.toThrow(); // unsubscribe links must be unique
  });

  it("sva is stored in seconds and named so", async () => {
    const cols = await env.DB.prepare("SELECT name FROM pragma_table_info('accounts')").all<{ name: string }>();
    expect(cols.results.map((r) => r.name)).toContain("sva_s");
  });
});
