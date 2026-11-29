// Shared request helpers: security headers, language choice, safe local redirects (plan §2).
import type { Context, MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import { isLang, langFromAcceptLanguage, type Lang } from "./i18n";
import type { Account } from "./session";

export type AppEnv = {
  Bindings: Env;
  Variables: {
    lang: Lang;
    /** Set by loadSession (session.ts). */
    account: Account | null;
    sessionHash: string | null;
    sessionExpired: boolean;
  };
};

export const LANG_COOKIE = "coach_lang";

/** The form-action list must allow Lore Online: sign-out is a POST answered by a redirect there (plan §5.6). */
export function contentSecurityPolicy(loreOnlineUrl: string): string {
  let lo = "";
  try {
    lo = " " + new URL(loreOnlineUrl).origin;
  } catch {
    lo = "";
  }
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "connect-src 'self'",
    "font-src 'self'",
    `form-action 'self'${lo}`,
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Headers on every response: no third parties, no framing, no referrer to other sites, nothing cached (plan §2). */
export const securityHeaders: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  const h = c.res.headers;
  h.set("Content-Security-Policy", contentSecurityPolicy(c.env.LORE_ONLINE_URL));
  h.set("X-Content-Type-Options", "nosniff");
  // same-origin, not no-referrer: with no-referrer browsers send "Origin: null" on form posts, which breaks the
  // CSRF origin check. Other sites still get no referrer.
  h.set("Referrer-Policy", "same-origin");
  h.set("X-Frame-Options", "DENY");
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  h.set("Cross-Origin-Resource-Policy", "same-origin");
  h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), interest-cohort=(), browsing-topics=()");
  if (new URL(c.req.url).protocol === "https:") {
    h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  // Only the stylesheet may be cached; every page can carry personal data once signed in.
  if (!h.has("Cache-Control")) h.set("Cache-Control", "no-store");
};

/** Language: the cookie set by the language switch, else the browser's Accept-Language, else English. */
export const chooseLang: MiddlewareHandler<AppEnv> = async (c, next) => {
  const fromCookie = getCookie(c, LANG_COOKIE);
  c.set("lang", isLang(fromCookie) ? fromCookie : langFromAcceptLanguage(c.req.header("Accept-Language")));
  await next();
};

/** Only same-site paths: "/x" yes; "//host", "/\\host", "https://…" and anything with control characters no. */
export function safeLocalPath(next: string | undefined | null): string {
  if (!next || next.length > 512) return "/";
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return "/";
  return next;
}

export function isHttps(c: Context): boolean {
  return new URL(c.req.url).protocol === "https:";
}
