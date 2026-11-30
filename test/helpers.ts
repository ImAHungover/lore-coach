import { env, exports } from "cloudflare:workers";
import { expect } from "vitest";
import { DEV_ACCOUNTS } from "../src/lore/devstub";

export const ORIGIN = "http://localhost:8789";
export const [ALICE, BOB] = DEV_ACCOUNTS;

/** A tiny browser: a cookie jar and manual redirects. */
export class Browser {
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

export const loc = (r: Response) => r.headers.get("location") ?? "";
export const csrfOf = async (r: Response) => /name="_csrf" value="([^"]+)"/.exec(await r.text())?.[1] ?? "";

/** Sign-in up to the stub's account page and pick an account; returns the callback response. */
export async function signInAt(b: Browser, sub: string, next = "/settings", action = "allow") {
  const start = await b.fetch(`/auth/sign-in?next=${encodeURIComponent(next)}`);
  expect(start.status).toBe(302);
  const authorize = new URL(loc(start));
  expect(authorize.origin + authorize.pathname).toBe(`${ORIGIN}/dev/oauth/authorize`);
  const fields = Object.fromEntries(authorize.searchParams);
  const allow = await b.post("/dev/oauth/authorize", { ...fields, sub, action });
  expect(allow.status).toBe(302);
  return b.fetch(loc(allow));
}

export async function firstSignIn(b: Browser, sub: string = ALICE.sub, next = "/settings") {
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

export const account = (sub: string) =>
  env.DB.prepare("SELECT * FROM accounts WHERE account_id = ?").bind(sub).first<Record<string, unknown>>();
export const sessionsOf = async (sub: string) =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM sessions WHERE account_id = ?").bind(sub).first<{ n: number }>())?.n;

