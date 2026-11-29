import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { CONSENT_VERSION } from "../src/auth";
import { pkceChallenge, sealValue } from "../src/crypto";
import { loreOnline, setFetchForTests } from "../src/lore/client";
import { DEV_ACCOUNTS, DEV_CLIENT_SECRET, devSign, devSva, devTokenEndpoint, devUlid } from "../src/lore/devstub";
import { CachedJwks, clearJwksCache, ISSUER, TokenError, verifyEvent, verifyIdToken, type KeySource } from "../src/lore/tokens";
import { devKeys } from "../src/lore/devstub";

const ORIGIN = "http://localhost:8789";
const [ALICE, BOB] = DEV_ACCOUNTS;

/** A tiny browser: a cookie jar and manual redirects. */
class Browser {
  jar = new Map<string, string>();
  async fetch(path: string, init: RequestInit = {}): Promise<Response> {
    const url = path.startsWith("http") ? path : ORIGIN + path;
    const headers = new Headers(init.headers);
    if (this.jar.size) headers.set("Cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "));
    const res = await exports.default.fetch(url, { ...init, headers, redirect: "manual" });
    for (const sc of res.headers.getSetCookie()) {
      const [pair = "", ...attrs] = sc.split(";");
      const i = pair.indexOf("=");
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      const gone = attrs.some((a) => /^\s*max-age=0\s*$/i.test(a) || /^\s*expires=thu, 01 jan 1970/i.test(a));
      if (gone || value === "") this.jar.delete(name);
      else this.jar.set(name, value);
    }
    return res;
  }
  post(path: string, fields: Record<string, string>, origin = ORIGIN) {
    return this.fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: origin },
      body: new URLSearchParams(fields).toString(),
    });
  }
}

const loc = (r: Response) => r.headers.get("location") ?? "";
const csrfOf = async (r: Response) => /name="_csrf" value="([^"]+)"/.exec(await r.text())?.[1] ?? "";

/** Sign-in up to the stub's account page and pick an account; returns the callback response. */
async function signInAt(b: Browser, sub: string, next = "/settings", action = "allow") {
  const start = await b.fetch(`/auth/sign-in?next=${encodeURIComponent(next)}`);
  expect(start.status).toBe(302);
  const authorize = new URL(loc(start));
  expect(authorize.origin + authorize.pathname).toBe(`${ORIGIN}/dev/oauth/authorize`);
  const fields = Object.fromEntries(authorize.searchParams);
  const allow = await b.post("/dev/oauth/authorize", { ...fields, sub, action });
  expect(allow.status).toBe(302);
  return b.fetch(loc(allow));
}

async function firstSignIn(b: Browser, sub: string = ALICE.sub, next = "/settings") {
  const cb = await signInAt(b, sub, next);
  expect(cb.status).toBe(303);
  expect(loc(cb)).toBe("/consent");
  const page = await b.fetch("/consent");
  expect(page.status).toBe(200);
  const csrf = await csrfOf(page);
  const done = await b.post("/consent", { _csrf: csrf, agree: "yes", action: "agree", time_zone: "Europe/Vienna" });
  expect(done.status).toBe(303);
  return done;
}

const account = (sub: string) =>
  env.DB.prepare("SELECT * FROM accounts WHERE account_id = ?").bind(sub).first<Record<string, unknown>>();
const sessionsOf = async (sub: string) =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?").bind(sub).first<{ n: number }>())?.n;

describe("sign-in and consent (plan §5, contract §13.2)", () => {
  it("first sign-in: nothing stored before consent; consent stores the account and starts a session", async () => {
    const b = new Browser();
    const cb = await signInAt(b, ALICE.sub);
    expect(loc(cb)).toBe("/consent");
    expect(await account(ALICE.sub)).toBeNull();
    const page = await b.fetch("/consent");
    const html = await page.text();
    expect(html).toContain("special category");
    expect(html).toContain('name="agree"');
    expect(html).not.toMatch(/name="agree"[^>]*checked/); // explicit: never pre-ticked
    const csrf = /name="_csrf" value="([^"]+)"/.exec(html)?.[1] ?? "";
    const done = await b.post("/consent", { _csrf: csrf, agree: "yes", action: "agree", time_zone: "Europe/Vienna" });
    expect(loc(done)).toBe("/settings");
    const a = await account(ALICE.sub);
    expect(a).toMatchObject({ name: ALICE.name, consent_version: CONSENT_VERSION, time_zone: "Europe/Vienna", lang: "en" });
    const settings = await b.fetch("/settings");
    expect(settings.status).toBe(200);
    expect(await settings.text()).toContain(`Signed in as ${ALICE.name}`);
  });

  it("the session cookie is HttpOnly, SameSite=Lax, 1 day; the session row holds only a hash", async () => {
    const b = new Browser();
    const cb = await signInAt(b, BOB.sub);
    await b.fetch(loc(cb));
    const page = await b.fetch("/consent");
    const res = await b.post("/consent", { _csrf: await csrfOf(page), agree: "yes", action: "agree", time_zone: "UTC" });
    const sc = res.headers.getSetCookie().find((c) => c.startsWith("coach="))!;
    expect(sc).toMatch(/HttpOnly/i);
    expect(sc).toMatch(/SameSite=Lax/i);
    expect(sc).toMatch(/Max-Age=86400/);
    const token = b.jar.get("coach")!;
    const row = await env.DB.prepare("SELECT id_hash FROM sessions WHERE account_id = ?").bind(BOB.sub).first<{ id_hash: string }>();
    expect(row?.id_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.id_hash).not.toContain(token);
  });

  it("declining stores nothing", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await signInAt(b, ALICE.sub);
    const page = await b.fetch("/consent");
    const res = await b.post("/consent", { _csrf: await csrfOf(page), action: "decline" });
    expect(loc(res)).toBe("/?notice=declined");
    expect(await account(ALICE.sub)).toBeNull();
    expect(b.jar.has("coach_pending")).toBe(false);
    expect(await (await b.fetch("/consent")).status).toBe(303);
  });

  it("agree without the tick box is refused and stores nothing", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await signInAt(b, ALICE.sub);
    const page = await b.fetch("/consent");
    const res = await b.post("/consent", { _csrf: await csrfOf(page), action: "agree" });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Please tick the box");
    expect(await account(ALICE.sub)).toBeNull();
  });

  it("consent needs the form token and same origin", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await signInAt(b, ALICE.sub);
    const page = await b.fetch("/consent");
    const csrf = await csrfOf(page);
    expect((await b.post("/consent", { _csrf: "x", agree: "yes", action: "agree" })).status).toBe(403);
    expect((await b.post("/consent", { _csrf: csrf, agree: "yes", action: "agree" }, "https://evil.example")).status).toBe(403);
    expect(await account(ALICE.sub)).toBeNull();
  });

  it("a forged pending cookie is ignored", async () => {
    const b = new Browser();
    b.jar.set("coach_pending", "eyJzdWIiOiJ1X1gifQ.forged");
    expect(loc(await b.fetch("/consent"))).toBe("/");
  });

  it("a returning user skips consent and lands on `next`; the name is refreshed and sva only rises", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    await firstSignIn(new Browser());
    await env.DB.prepare("UPDATE accounts SET name = 'Old', sva_s = 5 WHERE account_id = ?").bind(ALICE.sub).run();
    const b = new Browser();
    const cb = await signInAt(b, ALICE.sub, "/help");
    expect(loc(cb)).toBe("/help");
    expect(await account(ALICE.sub)).toMatchObject({ name: ALICE.name, sva_s: 5 });
  });

  it("cancel at Lore Online comes back as a notice", async () => {
    const b = new Browser();
    const cb = await signInAt(b, ALICE.sub, "/", "deny");
    expect(loc(cb)).toBe("/?notice=cancelled");
  });

  it("`next` never leaves the site", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    expect(loc(await firstSignIn(new Browser(), ALICE.sub, "//evil.example/x"))).toBe("/");
    for (const next of ["https://evil.example", "/\\evil.example", "//evil.example"]) {
      expect(loc(await signInAt(new Browser(), ALICE.sub, next))).toBe("/");
    }
  });
});

describe("callback checks (§13.2 checklist)", () => {
  async function toCallback() {
    const b = new Browser();
    const start = await b.fetch("/auth/sign-in");
    const fields = Object.fromEntries(new URL(loc(start)).searchParams);
    const allow = await b.post("/dev/oauth/authorize", { ...fields, sub: ALICE.sub, action: "allow" });
    return { b, callback: new URL(loc(allow)) };
  }

  it("a wrong state fails", async () => {
    const { b, callback } = await toCallback();
    callback.searchParams.set("state", "A".repeat(43));
    expect((await b.fetch(callback.toString())).status).toBe(400);
  });

  it("a missing sign-in cookie (another browser) fails", async () => {
    const { callback } = await toCallback();
    expect((await new Browser().fetch(callback.toString())).status).toBe(400);
  });

  it("the attempt is single use", async () => {
    const { b, callback } = await toCallback();
    const saved = new Map(b.jar);
    expect((await b.fetch(callback.toString())).status).toBe(303);
    b.jar = saved; // replay with the old cookie: the code is used up at the token endpoint
    expect((await b.fetch(callback.toString())).status).toBe(502);
  });

  it("a wrong iss fails", async () => {
    const { b, callback } = await toCallback();
    callback.searchParams.set("iss", "https://evil.example");
    expect((await b.fetch(callback.toString())).status).toBe(400);
  });
});

describe("sessions (plan §5.5)", () => {
  it("pages for signed-in users send others to sign in", async () => {
    const res = await new Browser().fetch("/settings");
    expect(res.status).toBe(303);
    expect(loc(res)).toBe("/auth/sign-in?next=%2Fsettings");
  });

  it("after 1 day the session ends and a silent prompt=none sign-in follows", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await firstSignIn(b);
    await env.DB.prepare("UPDATE sessions SET created_at = created_at - 86400001 WHERE account_id = ?").bind(ALICE.sub).run();
    const res = await b.fetch("/settings");
    expect(loc(res)).toBe("/auth/sign-in?next=%2Fsettings&silent=1");
    expect(await sessionsOf(ALICE.sub)).toBe(0);
    const start = await b.fetch(loc(res));
    expect(new URL(loc(start)).searchParams.get("prompt")).toBe("none");
    const back = await b.fetch(loc(start)); // the stub's own session is still there → a code at once
    const cb = await b.fetch(loc(back));
    expect(loc(cb)).toBe("/settings");
    expect((await b.fetch("/settings")).status).toBe(200);
  });

  it("silent sign-in without a Lore Dungeon session comes back to the start page, no loop", async () => {
    const b = new Browser();
    const start = await b.fetch("/auth/sign-in?silent=1");
    const back = await b.fetch(loc(start));
    expect(new URL(loc(back)).searchParams.get("error")).toBe("login_required");
    expect(loc(await b.fetch(loc(back)))).toBe("/?notice=silent");
  });

  it("a session started before the account's sva ends (sign out everywhere, ban, delete)", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await firstSignIn(b);
    expect((await b.fetch("/settings")).status).toBe(200);
    const s = Math.floor(Date.now() / 1000) + 1;
    await env.DB.prepare("UPDATE accounts SET sva_s = ? WHERE account_id = ?").bind(s, ALICE.sub).run();
    expect((await b.fetch("/settings")).status).toBe(303);
    expect(await sessionsOf(ALICE.sub)).toBe(0);
  });

  it("a session started after sva (in seconds) stays valid", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await firstSignIn(b);
    const s = Math.floor(Date.now() / 1000) - 1;
    await env.DB.prepare("UPDATE accounts SET sva_s = ? WHERE account_id = ?").bind(s, ALICE.sub).run();
    expect((await b.fetch("/settings")).status).toBe(200);
  });

  it("an unknown or malformed session cookie is cleared", async () => {
    const b = new Browser();
    b.jar.set("coach", "A".repeat(43));
    expect((await b.fetch("/settings")).status).toBe(303);
    expect(b.jar.has("coach")).toBe(false);
  });
});

describe("sign-out (§13.2.4)", () => {
  it("ends Coach's session, then Lore Online's, and comes back to /auth/signed-out", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await firstSignIn(b);
    const csrf = await csrfOf(await b.fetch("/settings"));
    const res = await b.post("/auth/sign-out", { _csrf: csrf });
    expect(res.status).toBe(303);
    const logout = new URL(loc(res));
    expect(logout.pathname).toBe("/dev/oauth/logout");
    expect(logout.searchParams.get("client_id")).toBe("coach");
    expect(logout.searchParams.get("post_logout_redirect_uri")).toBe(`${ORIGIN}/auth/signed-out`);
    expect(logout.searchParams.get("state")).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
    expect(await sessionsOf(ALICE.sub)).toBe(0);
    const back = await b.fetch(logout.toString());
    expect(new URL(loc(back)).pathname).toBe("/auth/signed-out");
    expect(b.jar.has("coach_dev_lore_session")).toBe(false);
    expect(await (await b.fetch(loc(back))).text()).toContain("signed out");
    // prompt=none now finds no Lore Dungeon session: the next person is not signed back in.
    const start = await b.fetch("/auth/sign-in?silent=1");
    expect(new URL(loc(await b.fetch(loc(start)))).searchParams.get("error")).toBe("login_required");
  });

  it("needs the form token and same origin while signed in", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await firstSignIn(b);
    expect((await b.post("/auth/sign-out", { _csrf: "x" })).status).toBe(403);
    const csrf = await csrfOf(await b.fetch("/settings"));
    expect((await b.post("/auth/sign-out", { _csrf: csrf }, "https://evil.example")).status).toBe(403);
    expect(await sessionsOf(ALICE.sub)).toBe(1);
  });
});

describe("CSRF origin check", () => {
  it("Origin: null passes only with Sec-Fetch-Site same-origin (what real browsers send)", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await firstSignIn(b);
    const csrf = await csrfOf(await b.fetch("/settings"));
    const post = (headers: Record<string, string>) =>
      b.fetch("/settings", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers },
        body: new URLSearchParams({ _csrf: csrf, lang: "de", time_zone: "UTC" }).toString(),
      });
    expect((await post({ Origin: "null", "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    expect((await post({ Origin: "null" })).status).toBe(403);
    expect((await post({})).status).toBe(403);
    expect((await post({ Origin: "null", "Sec-Fetch-Site": "same-origin" })).status).toBe(303);
  });
});

describe("settings", () => {
  it("saves language and time zone; the account's language wins over the cookie", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await firstSignIn(b);
    const csrf = await csrfOf(await b.fetch("/settings"));
    const res = await b.post("/settings", { _csrf: csrf, lang: "hu", time_zone: "Europe/Berlin" });
    expect(loc(res)).toBe("/settings?saved=1");
    expect(await account(ALICE.sub)).toMatchObject({ lang: "hu", time_zone: "Europe/Berlin" });
    b.jar.set("coach_lang", "de");
    const html = await (await b.fetch("/settings?saved=1")).text();
    expect(html).toContain('<html lang="hu">');
    expect(html).toContain("Elmentve.");
  });

  it("the header's language switch also changes a signed-in account's language", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await firstSignIn(b);
    await b.fetch("/lang/de?next=/settings");
    expect(await account(ALICE.sub)).toMatchObject({ lang: "de" });
    expect(await (await b.fetch("/settings")).text()).toContain('<html lang="de">');
  });

  it("refuses an unknown time zone or language, a bad token and another origin", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await firstSignIn(b);
    const csrf = await csrfOf(await b.fetch("/settings"));
    expect((await b.post("/settings", { _csrf: csrf, lang: "en", time_zone: "Mars/Olympus" })).status).toBe(400);
    expect((await b.post("/settings", { _csrf: csrf, lang: "fr", time_zone: "UTC" })).status).toBe(400);
    expect((await b.post("/settings", { _csrf: "x", lang: "hu", time_zone: "UTC" })).status).toBe(403);
    expect((await b.post("/settings", { _csrf: csrf, lang: "hu", time_zone: "UTC" }, "https://evil.example")).status).toBe(403);
    expect(await account(ALICE.sub)).toMatchObject({ lang: "en", time_zone: "Europe/Vienna" });
  });
});

describe("dev stub is localhost only (plan §5)", () => {
  it("on an https host the stub answers 404 and sign-in fails closed", async () => {
    const stub = await exports.default.fetch("https://coach.loredungeon.com/dev/oauth/authorize", { redirect: "manual" });
    expect(stub.status).toBe(404);
    const signIn = await exports.default.fetch("https://coach.loredungeon.com/auth/sign-in", { redirect: "manual" });
    expect(signIn.status).toBe(500);
  });

  it("the stub refuses unknown clients and return addresses without redirecting", async () => {
    const q = new URLSearchParams({
      response_type: "code", client_id: "coach", redirect_uri: "https://evil.example/cb",
      state: "s".repeat(20), code_challenge: "c".repeat(43), code_challenge_method: "S256",
    });
    const res = await exports.default.fetch(`${ORIGIN}/dev/oauth/authorize?${q}`, { redirect: "manual" });
    expect(res.status).toBe(400);
    expect(res.headers.get("location")).toBeNull();
  });

  it("the token endpoint: client secret, single-use code, PKCE verifier, redirect address", async () => {
    const b = new Browser();
    const verifier = "v".repeat(64);
    const q = new URLSearchParams({
      response_type: "code", client_id: "coach", redirect_uri: `${ORIGIN}/auth/callback`,
      state: "s".repeat(20), code_challenge: await pkceChallenge(verifier), code_challenge_method: "S256", lang: "de",
    });
    const allow = await b.post("/dev/oauth/authorize", { ...Object.fromEntries(q), sub: ALICE.sub, action: "allow" });
    const code = new URL(loc(allow)).searchParams.get("code")!;
    const form = (o: Record<string, string>) =>
      new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: `${ORIGIN}/auth/callback`, client_id: "coach", client_secret: DEV_CLIENT_SECRET, code_verifier: verifier, ...o });
    expect((await devTokenEndpoint(form({ client_secret: "wrong" }), ORIGIN)).status).toBe(401);
    // the wrong secret didn't use the code up; a wrong verifier does
    expect((await devTokenEndpoint(form({ code_verifier: "w".repeat(64) }), ORIGIN)).status).toBe(400);
    expect((await devTokenEndpoint(form({}), ORIGIN)).status).toBe(400);
  });
});

describe("ID token checks (§13.3)", () => {
  const now = Date.now();
  const iat = Math.floor(now / 1000);
  const base = () => ({
    iss: ISSUER, aud: "coach", sub: ALICE.sub, name: "Ember Mage", lang: "hu", idp: "discord",
    auth_time: iat - 10, iat, exp: iat + 600, jti: devUlid(), sva: 0,
  });
  const reason = async (p: Promise<unknown>) => {
    try {
      await p;
      return "ok";
    } catch (e) {
      return e instanceof TokenError ? e.reason : String(e);
    }
  };

  it("accepts a good token and returns the claims", async () => {
    const claims = await verifyIdToken(await devSign(base()), devKeys, now);
    expect(claims).toMatchObject({ sub: ALICE.sub, name: "Ember Mage", lang: "hu", idp: "discord", sva: 0 });
  });

  it("rejects each broken rule", async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ iss: "https://evil.example" }, "claims"],
      [{ aud: "website" }, "claims"],
      [{ aud: ["coach", "website"] }, "claims"],
      [{ event: "account.deleted" }, "claims"],
      [{ exp: iat - 61, iat: iat - 700 }, "expired"],
      [{ iat: iat + 120, exp: iat + 720 }, "expired"],
      [{ sub: "1234" }, "claims"],
      [{ sub: "u_abc" }, "claims"],
      [{ name: "<b>x</b>" }, "claims"],
      [{ name: "ab" }, "claims"],
      [{ lang: "fr" }, "claims"],
      [{ idp: "apple" }, "claims"],
      [{ sva: -1 }, "claims"],
      [{ jti: "x" }, "claims"],
      [{ sva: undefined }, "claims"],
    ];
    for (const [change, want] of cases) {
      const claims = { ...base(), ...change };
      for (const k of Object.keys(change)) if (change[k] === undefined) delete (claims as Record<string, unknown>)[k];
      expect([change, await reason(verifyIdToken(await devSign(claims), devKeys, now))]).toEqual([change, want]);
    }
  });

  it("allows 60 s of clock skew, not more", async () => {
    expect(await reason(verifyIdToken(await devSign({ ...base(), exp: iat - 59, iat: iat - 659 }), devKeys, now))).toBe("ok");
    expect(await reason(verifyIdToken(await devSign({ ...base(), iat: iat + 59, exp: iat + 659 }), devKeys, now))).toBe("ok");
  });

  it("rejects a wrong header typ, an unknown kid, a tampered signature, garbage", async () => {
    const good = await devSign(base());
    expect(await reason(verifyIdToken(await devSign(base(), "lore-event+jwt"), devKeys, now))).toBe("header");
    const noKeys: KeySource = { getKey: async () => null };
    expect(await reason(verifyIdToken(good, noKeys, now))).toBe("unknown_kid");
    const [h, p, s] = good.split(".");
    const flipped = (s![0] === "A" ? "B" : "A") + s!.slice(1);
    expect(await reason(verifyIdToken(`${h}.${p}.${flipped}`, devKeys, now))).toBe("signature");
    const otherPayload = btoa(JSON.stringify({ ...base(), sub: BOB.sub })).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
    expect(await reason(verifyIdToken(`${h}.${otherPayload}.${s}`, devKeys, now))).toBe("signature");
    expect(await reason(verifyIdToken("not.a.jwt", devKeys, now))).toBe("malformed");
    const none = btoa(JSON.stringify({ alg: "none", typ: "JWT", kid: "dev-1" })).replace(/=+$/, "");
    expect(await reason(verifyIdToken(`${none}.${p}.`, devKeys, now))).toBe("header");
  });

  it("events: typ lore-event+jwt with an event claim; an ID token is never an event and back", async () => {
    const ev = { iss: ISSUER, aud: "coach", sub: ALICE.sub, iat, exp: iat + 600, jti: devUlid(), eid: devUlid(), event: "account.signed_out", sva: iat };
    expect(await verifyEvent(await devSign(ev, "lore-event+jwt"), devKeys, now)).toMatchObject({ event: "account.signed_out", sva: iat });
    expect(await reason(verifyEvent(await devSign(base()), devKeys, now))).toBe("header");
    expect(await reason(verifyEvent(await devSign({ ...base() }, "lore-event+jwt"), devKeys, now))).toBe("claims");
    expect(await reason(verifyEvent(await devSign({ ...ev, event: "other" }, "lore-event+jwt"), devKeys, now))).toBe("claims");
    expect(await reason(verifyIdToken(await devSign(ev, "lore-event+jwt"), devKeys, now))).toBe("header");
  });
});

describe("JWKS cache (§13.4)", () => {
  it("caches 1 h, refetches an unknown kid at most once a minute, ignores private keys", async () => {
    clearJwksCache();
    const { exportJWK, generateKeyPair } = await import("jose");
    const a = await generateKeyPair("ES256", { extractable: true });
    const pub = { ...(await exportJWK(a.publicKey)), kid: "k1", use: "sig", alg: "ES256" };
    const priv = { ...(await exportJWK(a.privateKey)), kid: "kpriv", use: "sig", alg: "ES256" };
    let t = 1_000_000;
    let fetches = 0;
    const src = new CachedJwks("test", async () => (fetches++, { keys: [pub, priv] as never }), () => t);
    expect(await src.getKey("k1")).not.toBeNull();
    expect(await src.getKey("kpriv")).toBeNull();
    expect(fetches).toBe(1);
    expect(await src.getKey("k2")).toBeNull(); // within a minute of the last fetch: no refetch
    expect(fetches).toBe(1);
    t += 61_000;
    expect(await src.getKey("k2")).toBeNull();
    expect(fetches).toBe(2);
    t += 3_601_000;
    await src.getKey("k1");
    expect(fetches).toBe(3);
  });
});

describe("review fixes (C1)", () => {
  it("signing in again right after sva was raised (Lore Online's clock ahead) gives a valid session, no loop", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    await firstSignIn(new Browser());
    devSva.set(ALICE.sub, Math.floor(Date.now() / 1000) + 3);
    try {
      const b = new Browser();
      const cb = await signInAt(b, ALICE.sub);
      expect(loc(cb)).toBe("/settings");
      expect((await b.fetch("/settings")).status).toBe(200);
    } finally {
      devSva.delete(ALICE.sub);
    }
  });

  it("a deleted account signs in again through the consent page", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await firstSignIn(b);
    await env.DB.prepare("DELETE FROM accounts WHERE account_id = ?").bind(ALICE.sub).run();
    const res = await b.fetch("/settings");
    expect(loc(res)).toBe("/auth/sign-in?next=%2Fsettings&silent=1");
    const start = await b.fetch(loc(res));
    const back = await b.fetch(loc(start));
    expect(loc(await b.fetch(loc(back)))).toBe("/consent");
  });

  it("a second sign-in in the same browser ends the earlier session", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await firstSignIn(b);
    // A sign-in started in another tab before this one was signed in: its callback arrives with the session cookie.
    const state = "t".repeat(43);
    const verifier = "w".repeat(64);
    const q = new URLSearchParams({
      response_type: "code", client_id: "coach", redirect_uri: `${ORIGIN}/auth/callback`,
      state, code_challenge: await pkceChallenge(verifier), code_challenge_method: "S256", lang: "en",
    });
    const allow = await b.post("/dev/oauth/authorize", { ...Object.fromEntries(q), sub: ALICE.sub, action: "allow" });
    b.jar.set("coach_auth", await sealValue(env.COACH_COOKIE_KEY, "auth", { state, verifier, next: "/help", silent: false, exp: Date.now() + 60_000 }));
    const cb = await b.fetch(loc(allow));
    expect(loc(cb)).toBe("/help");
    expect(await sessionsOf(ALICE.sub)).toBe(1);
  });

  it("last_seen_at is written at most every 5 minutes", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await firstSignIn(b);
    const seen = async () =>
      (await env.DB.prepare("SELECT last_seen_at AS t FROM sessions WHERE account_id = ?").bind(ALICE.sub).first<{ t: number }>())!.t;
    await env.DB.prepare("UPDATE sessions SET last_seen_at = last_seen_at - 60000 WHERE account_id = ?").bind(ALICE.sub).run();
    const before = await seen();
    await b.fetch("/settings");
    expect(await seen()).toBe(before);
    await env.DB.prepare("UPDATE sessions SET last_seen_at = last_seen_at - 300000 WHERE account_id = ?").bind(ALICE.sub).run();
    await b.fetch("/settings");
    expect(await seen()).toBeGreaterThan(before);
  });

  it("a double consent submit makes one account and both sessions work", async () => {
    await env.DB.prepare("DELETE FROM accounts").run();
    const b = new Browser();
    await signInAt(b, ALICE.sub);
    const csrf = await csrfOf(await b.fetch("/consent"));
    const copy = new Browser();
    copy.jar = new Map(b.jar);
    const fields = { _csrf: csrf, agree: "yes", action: "agree", time_zone: "UTC" };
    const [r1, r2] = await Promise.all([b.post("/consent", fields), copy.post("/consent", fields)]);
    expect([r1.status, r2.status]).toEqual([303, 303]);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM accounts").first<{ n: number }>();
    expect(n?.n).toBe(1);
    expect((await b.fetch("/settings")).status).toBe(200);
    expect((await copy.fetch("/settings")).status).toBe(200);
  });

  it("expired pending and sign-in cookies are refused even while the cookie itself lives", async () => {
    const key = env.COACH_COOKIE_KEY;
    const b = new Browser();
    b.jar.set("coach_pending", await sealValue(key, "pending", { sub: ALICE.sub, name: "N", lang: "en", sva: 0, next: "/", exp: Date.now() - 1 }));
    expect(loc(await b.fetch("/consent"))).toBe("/");
    const state = "s".repeat(43);
    b.jar.set("coach_auth", await sealValue(key, "auth", { state, verifier: "v".repeat(64), next: "/", silent: false, exp: Date.now() - 1 }));
    expect((await b.fetch(`/auth/callback?state=${state}&code=x&iss=${encodeURIComponent(ISSUER)}`)).status).toBe(400);
  });

  it("sign-out while signed out: same origin only, then Lore Online's logout", async () => {
    const b = new Browser();
    expect((await b.post("/auth/sign-out", {}, "https://evil.example")).status).toBe(403);
    const res = await b.post("/auth/sign-out", {});
    expect(new URL(loc(res)).pathname).toBe("/dev/oauth/logout");
  });

  it("JWKS: a failed first fetch is throttled; a set older than 2 h is not trusted", async () => {
    clearJwksCache();
    let t = 5_000_000;
    let fetches = 0;
    let fail = true;
    const { exportJWK, generateKeyPair } = await import("jose");
    const kp = await generateKeyPair("ES256", { extractable: true });
    const pub = { ...(await exportJWK(kp.publicKey)), kid: "k1" };
    const src = new CachedJwks("t2", async () => {
      fetches++;
      if (fail) throw new Error("down");
      return { keys: [pub] as never };
    }, () => t);
    expect(await src.getKey("k1")).toBeNull();
    expect(await src.getKey("k1")).toBeNull();
    expect(fetches).toBe(1);
    t += 61_000;
    fail = false;
    expect(await src.getKey("k1")).not.toBeNull();
    fail = true;
    t += 3_700_000; // stale: refetch fails, the old set is still used below 2 h
    expect(await src.getKey("k1")).not.toBeNull();
    t += 3_600_000; // over 2 h old and Lore Online still down: not trusted
    expect(await src.getKey("k1")).toBeNull();
  });
});

describe("production path (real Lore Online, fetch replaced)", () => {
  const base = "http://localhost:8787";
  // LORE_ONLINE_URL's generated type is the production literal; locally it is overridden with --var.
  const ctx = { env: { DEV_AUTH: "", LORE_ONLINE_URL: base }, req: { url: "https://coach.loredungeon.com/auth/callback" } } as unknown as Parameters<typeof loreOnline>[0];

  it("URLs, issuer and the token exchange", async () => {
    const lo = loreOnline(ctx);
    expect(lo.issuer).toBe(base);
    const a = new URL(lo.authorizeUrl({ redirectUri: "https://coach.loredungeon.com/auth/callback", state: "s".repeat(43), codeChallenge: "c".repeat(43), lang: "hu", silent: true }));
    expect(a.origin + a.pathname).toBe(`${base}/v1/oauth/authorize`);
    expect(Object.fromEntries(a.searchParams)).toMatchObject({ response_type: "code", client_id: "coach", code_challenge_method: "S256", prompt: "none", lang: "hu" });
    expect(lo.logoutUrl("https://coach.loredungeon.com/auth/signed-out", "x".repeat(32))).toBe(
      `${base}/v1/oauth/logout?client_id=coach&post_logout_redirect_uri=https%3A%2F%2Fcoach.loredungeon.com%2Fauth%2Fsigned-out&state=${"x".repeat(32)}`,
    );
    const seen: RequestInit[] = [];
    const answer = (status: number, body: string) => {
      setFetchForTests(async (_u, init) => (seen.push(init ?? {}), new Response(body, { status })));
    };
    try {
      answer(200, JSON.stringify({ id_token: "a.b.c", token_type: "Bearer", expires_in: 600 }));
      expect(await lo.exchangeCode(new URLSearchParams({ code: "x" }))).toEqual({ ok: true, idToken: "a.b.c" });
      expect(seen[0]).toMatchObject({ method: "POST", redirect: "manual" });
      answer(307, "");
      expect(await lo.exchangeCode(new URLSearchParams())).toEqual({ ok: false, error: "http_307" });
      answer(200, JSON.stringify({ id_token: "a.b.c", token_type: "MAC" }));
      expect(await lo.exchangeCode(new URLSearchParams())).toEqual({ ok: false, error: "http_200" });
      answer(400, JSON.stringify({ error: "invalid_grant" }));
      expect(await lo.exchangeCode(new URLSearchParams())).toEqual({ ok: false, error: "invalid_grant" });
      answer(502, "<html>bad gateway</html>");
      expect(await lo.exchangeCode(new URLSearchParams())).toEqual({ ok: false, error: "http_502" });
      setFetchForTests(async () => {
        throw new TypeError("network");
      });
      expect(await lo.exchangeCode(new URLSearchParams())).toEqual({ ok: false, error: "unreachable" });
    } finally {
      setFetchForTests(null);
    }
  });

  it("fetches the JWKS and checks a token from the local issuer", async () => {
    clearJwksCache();
    const { exportJWK, generateKeyPair, SignJWT } = await import("jose");
    const kp = await generateKeyPair("ES256", { extractable: true });
    const jwks = { keys: [{ ...(await exportJWK(kp.publicKey)), kid: "dev-a", use: "sig", alg: "ES256" }] };
    const urls: string[] = [];
    setFetchForTests(async (u) => (urls.push(String(u)), new Response(JSON.stringify(jwks))));
    try {
      const lo = loreOnline(ctx);
      const iat = Math.floor(Date.now() / 1000);
      const token = await new SignJWT({ iss: base, aud: "coach", sub: ALICE.sub, name: "Ember Mage", lang: "en", idp: "google", auth_time: iat, iat, exp: iat + 600, jti: devUlid(), sva: 0 })
        .setProtectedHeader({ alg: "ES256", typ: "JWT", kid: "dev-a" })
        .sign(kp.privateKey);
      expect((await verifyIdToken(token, lo.keys, Date.now(), lo.issuer)).sub).toBe(ALICE.sub);
      expect(urls).toEqual([`${base}/.well-known/jwks.json`]);
      // the production issuer is not accepted from the local one, and back
      await expect(verifyIdToken(token, lo.keys, Date.now(), ISSUER)).rejects.toThrow();
    } finally {
      setFetchForTests(null);
      clearJwksCache();
    }
  });
});
