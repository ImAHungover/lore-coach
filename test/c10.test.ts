// C10: the production sign-in path (https host, DEV_AUTH off, Lore Online's real address) with Lore Online's answers
// replaced, plus the C10 review fixes: sign-in limit, stale consent after a deletion, fail closed on missing config.
import { env } from "cloudflare:workers";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runCleanup } from "../src/cron";
import { limitKey } from "../src/auth";
import { app } from "../src/index";
import { setFetchForTests } from "../src/lore/client";
import { GONE_KEEP_MS } from "../src/lore/events";
import { clearJwksCache } from "../src/lore/tokens";

const C = "https://coach.loredungeon.com";
const LO = "https://online.loredungeon.com";
const SUB = "u_01JQ7ZKX3M5N8P9R2S4T6V8W0Y";
const penv = { ...env, DEV_AUTH: "", LORE_ONLINE_URL: LO } as unknown as Env;
const ctx = { waitUntil() {}, passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
const db = env.DB;
const CODE43 = "a".repeat(43);

let kp: CryptoKeyPair;
let sva = 0;
let tokenAnswer: () => Promise<Response>;
let jtiN = 0;
const jti = () => `01JQ7ZKX3M5N8P9R2S${String(++jtiN).padStart(8, "0")}`;

async function idToken() {
  const iat = Math.floor(Date.now() / 1000);
  return new SignJWT({ iss: LO, aud: "coach", sub: SUB, name: "Ember Mage", lang: "en", idp: "google", auth_time: iat, iat, exp: iat + 600, jti: jti(), sva })
    .setProtectedHeader({ alg: "ES256", typ: "JWT", kid: "k" })
    .sign(kp.privateKey);
}

async function event(name: string, extra: Record<string, unknown> = {}) {
  const iat = Math.floor(Date.now() / 1000);
  return new SignJWT({ iss: LO, aud: "coach", sub: SUB, iat, exp: iat + 600, jti: jti(), eid: jti(), event: name, ...extra })
    .setProtectedHeader({ alg: "ES256", typ: "lore-event+jwt", kid: "k" })
    .sign(kp.privateKey);
}

beforeEach(async () => {
  await db.prepare("DELETE FROM accounts").run();
  await db.prepare("DELETE FROM lore_events").run();
  clearJwksCache();
  kp = await generateKeyPair("ES256", { extractable: true });
  const jwks = { keys: [{ ...(await exportJWK(kp.publicKey)), kid: "k", use: "sig", alg: "ES256" }] };
  sva = Math.floor(Date.now() / 1000) + 1; // Lore Online rounds sva up: a second ahead of the clock
  tokenAnswer = async () => new Response(JSON.stringify({ id_token: await idToken(), token_type: "Bearer", expires_in: 600 }));
  setFetchForTests(async (u, init) => {
    const url = String(u);
    if (url === `${LO}/.well-known/jwks.json`) return new Response(JSON.stringify(jwks));
    expect(url).toBe(`${LO}/v1/oauth/token`);
    expect(new URLSearchParams(String(init?.body)).get("redirect_uri")).toBe(`${C}/auth/callback`);
    return tokenAnswer();
  });
});
afterEach(() => setFetchForTests(null));

/** A browser on the https host: keeps cookies, never follows redirects. */
class Https {
  jar = new Map<string, string>();
  constructor(readonly e: Env = penv) {}
  async go(path: string, init: RequestInit = {}) {
    const h = new Headers(init.headers);
    if (this.jar.size) h.set("Cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "));
    const res = await app.fetch(new Request(C + path, { ...init, headers: h, redirect: "manual" }), this.e, ctx);
    for (const sc of res.headers.getSetCookie()) {
      const [pair, ...attrs] = sc.split(";");
      const i = pair!.indexOf("=");
      if (attrs.some((a) => /max-age=0/i.test(a))) this.jar.delete(pair!.slice(0, i));
      else this.jar.set(pair!.slice(0, i), pair!.slice(i + 1));
    }
    return res;
  }
  post(path: string, fields: Record<string, string>, headers: Record<string, string> = {}) {
    return this.go(path, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: C, ...headers },
      body: new URLSearchParams(fields).toString(),
    });
  }
  /** Sign-in up to Lore Online's answer; returns the callback's response. */
  async callback(headers: Record<string, string> = {}, extra = `code=${CODE43}`) {
    const start = await this.go("/auth/sign-in?next=/settings");
    expect(start.status).toBe(302);
    const to = new URL(start.headers.get("location")!);
    expect(to.origin + to.pathname).toBe(`${LO}/v1/oauth/authorize`);
    return this.go(`/auth/callback?${extra}&state=${to.searchParams.get("state")}&iss=${encodeURIComponent(LO)}`, { headers });
  }
  async consent() {
    const csrf = /name="_csrf" value="([^"]+)"/.exec(await (await this.go("/consent")).text())?.[1] ?? "";
    return this.post("/consent", { _csrf: csrf, agree: "yes", action: "agree", time_zone: "UTC" });
  }
}

const sendEvent = (jwt: string) =>
  app.fetch(new Request(`${C}/api/lore-events`, { method: "POST", body: jwt, headers: { "Content-Type": "application/jwt", "Content-Length": String(jwt.length) } }), penv, ctx);
const accountRow = () => db.prepare("SELECT account_id FROM accounts WHERE account_id = ?").bind(SUB).first();

describe("the production path (https, DEV_AUTH off)", () => {
  it("signs in with __Host- cookies, sva a second ahead, consent, then the account's pages", async () => {
    const b = new Https();
    const cb = await b.callback();
    expect(cb.headers.get("location")).toBe("/consent");
    const set = cb.headers.getSetCookie();
    expect(set.some((sc) => sc.startsWith("__Host-coach_pending="))).toBe(true);
    for (const sc of set) {
      expect(sc).toMatch(/^__Host-coach_\w+=/);
      const attrs = sc.split("; ");
      for (const attr of ["Path=/", "Secure"]) expect(attrs).toContain(attr);
      // A cookie with a value is also HttpOnly and Lax (the one that clears the sign-in attempt is empty).
      if (!/^[^=]+=;/.test(sc)) for (const attr of ["HttpOnly", "SameSite=Lax"]) expect(attrs).toContain(attr);
    }
    expect((await b.consent()).headers.get("location")).toBe("/settings");
    const settings = await b.go("/settings");
    expect(settings.status).toBe(200);
    expect(settings.headers.get("content-security-policy")).toContain(`form-action 'self' ${LO}`);
    const csrf = /name="_csrf" value="([^"]+)"/.exec(await settings.text())?.[1] ?? "";
    const out = await b.post("/auth/sign-out", { _csrf: csrf });
    expect(out.headers.get("location")).toMatch(new RegExp(`^${LO}/v1/oauth/logout\\?.*post_logout_redirect_uri=${encodeURIComponent(`${C}/auth/signed-out`)}`));
  });

  it("events answer without redirects; a replay is refused", async () => {
    const b = new Https();
    await b.callback();
    await b.consent();
    const ev = await event("account.deleted");
    const r = await sendEvent(ev);
    expect(r.status).toBe(200);
    expect(await accountRow()).toBeNull();
    expect((await sendEvent(ev)).status).toBe(409);
  });

  it("a 429 from Lore Online's /token fails cleanly", async () => {
    tokenAnswer = async () => new Response(JSON.stringify({ error: { code: "rate_limited", message: "slow down", retryAfterSec: 5 } }), { status: 429 });
    const r = await new Https().callback();
    expect(r.status).toBe(429);
    expect(await r.text()).toContain("try again in a minute");
  });

  it("contract v1.6: Lore Online's code limit, a malformed code, a wrong client secret", async () => {
    let calls = 0;
    const real = tokenAnswer;
    tokenAnswer = async () => (calls++, real());
    // Over the per-account code limit Lore Online sends the browser back with temporarily_unavailable.
    const busy = await new Https().callback({}, "error=temporarily_unavailable");
    expect(busy.status).toBe(429);
    expect(busy.headers.get("retry-after")).toBe("60");
    expect(await busy.text()).toContain("try again in a minute");
    // A code that isn't 43 base64url characters never reaches /token.
    for (const bad of ["code=x", `code=${"a".repeat(44)}`, `code=${"a".repeat(42)}%2B`]) {
      expect((await new Https().callback({}, bad)).status, bad).toBe(400);
    }
    expect(calls).toBe(0);
    // A wrong secret is 401 invalid_client now: sign-in fails cleanly.
    tokenAnswer = async () => new Response(JSON.stringify({ error: "invalid_client" }), { status: 401 });
    expect((await new Https().callback()).status).toBe(502);
  });

  it("missing configuration stops sign-in before the round trip (C10 review)", async () => {
    const noSecret = await new Https({ ...penv, LORE_CLIENT_SECRET: "" } as Env).go("/auth/sign-in");
    expect(noSecret.status).toBe(500);
    const noUrl = await new Https({ ...penv, LORE_ONLINE_URL: "" } as unknown as Env).go("/auth/sign-in");
    expect(noUrl.status).toBe(500);
  });

  it("at most 10 code exchanges a minute per visitor address (C10 review)", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await new Https().callback({ "cf-connecting-ip": "203.0.113.7" })).status);
    expect(statuses.slice(0, 10).every((s) => s === 303)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
    // Another address isn't affected.
    expect((await new Https().callback({ "cf-connecting-ip": "203.0.113.8" })).status).toBe(303);
  });
});

describe("sign-in limit details (C10 re-check)", () => {
  it("counts IPv6 per /64", () => {
    expect(limitKey("203.0.113.7")).toBe("203.0.113.7");
    expect(limitKey("2001:db8:aa:1::5")).toBe("2001:db8:aa:1::/64");
    expect(limitKey("2001:0db8:00aa:0001:ffff:1:2:3")).toBe("2001:db8:aa:1::/64");
    expect(limitKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
  });

  it("an https host without the binding stops sign-in instead of dropping the limit", async () => {
    const b = new Https({ ...penv, SIGNIN_LIMIT: undefined } as unknown as Env);
    expect((await b.callback({ "cf-connecting-ip": "203.0.113.9" })).status).toBe(500);
  });
});

describe("a consent page opened before a deletion on Lore Online (C10 review)", () => {
  for (const name of ["app.data_delete", "account.deleted"]) {
    it(`${name} for an account with no Coach rows yet: the consent doesn't create it`, async () => {
      const b = new Https();
      await b.callback();
      expect((await sendEvent(await event(name))).status).toBe(200);
      const r = await b.consent();
      expect(r.headers.get("location")).toBe("/?notice=silent");
      expect(await accountRow()).toBeNull();
    });
  }

  it("signed out everywhere after the sign-in: refused; before it: allowed", async () => {
    const b = new Https();
    await b.callback();
    await sendEvent(await event("account.signed_out", { sva: Math.floor(Date.now() / 1000) + 2 }));
    expect((await b.consent()).headers.get("location")).toBe("/?notice=silent");
    expect(await accountRow()).toBeNull();
    // A sign-out from well before this sign-in doesn't block the next one.
    await db.prepare("UPDATE lore_events SET received_at = received_at - 600000 WHERE id LIKE 'gone:%'").run();
    const again = new Https();
    await again.callback();
    expect((await again.consent()).headers.get("location")).toBe("/settings");
    expect(await accountRow()).not.toBeNull();
  });

  it("a sign-out everywhere whose event arrives after the consent still ends that session", async () => {
    sva = Math.floor(Date.now() / 1000) - 10; // no earlier sign-out: the session's start is its own
    const t0 = Date.now();
    const b = new Https();
    await b.callback();
    await new Promise((r) => setTimeout(r, 2100));
    // Between the sign-in (about t0) and the consent (after t0 + 2.1 s).
    const signedOutAt = Math.ceil(t0 / 1000) + 1;
    expect((await b.consent()).headers.get("location")).toBe("/settings"); // the event hasn't arrived yet
    expect((await sendEvent(await event("account.signed_out", { sva: signedOutAt }))).status).toBe(200);
    const n = await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?").bind(SUB).first<{ n: number }>();
    expect(n!.n).toBe(0);
  });

  it("keeps only a hash of the ID, for an hour", async () => {
    await sendEvent(await event("app.data_delete"));
    const rows = (await db.prepare("SELECT id FROM lore_events WHERE id LIKE 'gone:%'").all<{ id: string }>()).results;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).not.toContain(SUB);
    await runCleanup(db, Date.now() + GONE_KEEP_MS + 1000);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM lore_events WHERE id LIKE 'gone:%'").first<{ n: number }>())!.n).toBe(0);
  });
});
