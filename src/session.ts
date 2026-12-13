// Coach's own sessions and cookies (plan §2, §5.5): 1 day, then a silent prompt=none round trip; sessions started
// before the account's sva_s end. Also CSRF: every form POST checks Origin and a form token bound to the browser.
import { MisconfiguredError } from "./errors";
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { hmac, randomToken, safeEqual, sha256Hex } from "./crypto";
import { isHttps, type AppEnv } from "./http";
import { isLang, type Lang } from "./i18n";

export const SESSION_MAX_MS = 24 * 3600_000;
const LAST_SEEN_STEP_MS = 5 * 60_000; // write last_seen_at at most every 5 minutes (D1 write budget)

export type Account = {
  account_id: string;
  name: string;
  lang: Lang;
  time_zone: string;
  consent_version: string;
  consent_at: number;
  created_at: number;
  sva_s: number;
};

/** `__Host-` cookies over https (no Domain, path /, Secure); a plain name on http://localhost in development. */
export function cookieName(c: Context<AppEnv>, base: string): string {
  return isHttps(c) ? `__Host-${base}` : base;
}

export function setHostCookie(c: Context<AppEnv>, base: string, value: string, maxAgeS: number) {
  setCookie(c, cookieName(c, base), value, {
    path: "/",
    httpOnly: true,
    secure: isHttps(c),
    sameSite: "Lax",
    maxAge: maxAgeS,
  });
}

export function clearHostCookie(c: Context<AppEnv>, base: string) {
  deleteCookie(c, cookieName(c, base), { path: "/", secure: isHttps(c) });
}

export function cookieKey(c: Context<AppEnv>): string {
  const k = c.env.COACH_COOKIE_KEY;
  if (!k) throw new MisconfiguredError("COACH_COOKIE_KEY is not set");
  return k;
}

const SESSION = "coach";

/**
 * Starts a session. `svaS` is the account's sessions-valid-after (Unix s) from Lore Online's clock: the session's
 * start is never earlier than it, else a clock running a second ahead at Lore Online would make the new session
 * count as signed out at once and loop through prompt=none. Ends this browser's earlier session first.
 */
/**
 * Starts a session. `startedAt` dates it from the sign-in rather than now (the consent page): a sign-out everywhere
 * between the two still ends it when its event arrives late (C10 review).
 */
export async function startSession(c: Context<AppEnv>, accountId: string, svaS: number, startedAt = Date.now()): Promise<void> {
  const old = c.get("sessionHash");
  if (old) await c.env.DB.prepare("DELETE FROM sessions WHERE id_hash = ?").bind(old).run();
  const token = randomToken(32);
  const now = Math.max(Math.min(startedAt, Date.now()), svaS * 1000);
  await c.env.DB.prepare("INSERT INTO sessions (id_hash, account_id, created_at, last_seen_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256Hex(token), accountId, now, now)
    .run();
  setHostCookie(c, SESSION, token, SESSION_MAX_MS / 1000);
}

export async function endSession(c: Context<AppEnv>): Promise<void> {
  const hash = c.get("sessionHash");
  if (hash) await c.env.DB.prepare("DELETE FROM sessions WHERE id_hash = ?").bind(hash).run();
  clearHostCookie(c, SESSION);
}

type Row = Account & { s_created_at: number; s_last_seen_at: number };

/** Loads the signed-in account (if any) for every request; an account's own language wins over the cookie. */
export const loadSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("account", null);
  c.set("sessionHash", null);
  c.set("sessionExpired", false);
  const token = getCookie(c, cookieName(c, SESSION));
  if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) {
    const hash = await sha256Hex(token);
    const row = await c.env.DB.prepare(
      `SELECT a.*, s.created_at AS s_created_at, s.last_seen_at AS s_last_seen_at
         FROM sessions s JOIN accounts a ON a.account_id = s.account_id WHERE s.id_hash = ?`,
    )
      .bind(hash)
      .first<Row>();
    const now = Date.now();
    if (row && now - row.s_created_at < SESSION_MAX_MS && row.s_created_at >= row.sva_s * 1000) {
      const { s_created_at: _c, s_last_seen_at: lastSeen, ...account } = row;
      c.set("account", account);
      c.set("sessionHash", hash);
      if (isLang(account.lang)) c.set("lang", account.lang);
      if (now - lastSeen > LAST_SEEN_STEP_MS) {
        await c.env.DB.prepare("UPDATE sessions SET last_seen_at = ? WHERE id_hash = ?").bind(now, hash).run();
      }
    } else {
      if (row) await c.env.DB.prepare("DELETE FROM sessions WHERE id_hash = ?").bind(hash).run();
      c.set("sessionExpired", true);
      clearHostCookie(c, SESSION);
    }
  } else if (token) {
    clearHostCookie(c, SESSION);
  }
  await next();
};

/** Pages for signed-in users. An expired session tries a silent re-sign-in first (§5.5). */
export const requireAccount: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get("account")) return next();
  const u = new URL(c.req.url);
  const q = new URLSearchParams({ next: u.pathname + u.search });
  if (c.get("sessionExpired")) q.set("silent", "1");
  return c.redirect(`/auth/sign-in?${q}`, 303);
};

// ---- CSRF (plan §2: Origin and a form token) ----

/**
 * POSTs from forms must come from this origin. Origin must match; when it is missing or "null" (privacy settings,
 * some redirects) the browser's Sec-Fetch-Site must say same-origin. Neither → refused.
 */
export function sameOrigin(c: Context<AppEnv>): boolean {
  const origin = c.req.header("Origin");
  if (origin && origin !== "null") return origin === new URL(c.req.url).origin;
  return c.req.header("Sec-Fetch-Site") === "same-origin";
}

/** A form token bound to what identifies this browser: the session, or the pending sign-in before consent. */
export async function formToken(c: Context<AppEnv>, binding: string): Promise<string> {
  return hmac(cookieKey(c), "csrf", binding);
}

export async function checkFormToken(c: Context<AppEnv>, binding: string, token: unknown): Promise<boolean> {
  return typeof token === "string" && token.length > 0 && safeEqual(token, await formToken(c, binding));
}
