// Sign-in with the Lore Dungeon account (plan §5, contract v1.5 §13.2), Coach's own consent, sign-out.
import { Hono, type Context } from "hono";
import { getCookie } from "hono/cookie";
import { openValue, pkceChallenge, randomToken, safeEqual, sealValue } from "./crypto";
import { safeLocalPath, type AppEnv } from "./http";
import { translator, type Lang } from "./i18n";
import { Layout } from "./layout";
import { loreOnline, MisconfiguredError } from "./lore/client";
import { goneSince } from "./lore/events";
import { CLIENT_ID, TokenError, verifyIdToken } from "./lore/tokens";
import {
  checkFormToken,
  clearHostCookie,
  cookieKey,
  cookieName,
  endSession,
  formToken,
  sameOrigin,
  setHostCookie,
  startSession,
} from "./session";
import { defaultTimeZone, isTimeZone, timeZones, TZ_SCRIPT_PATH } from "./timezones";

// coach-consent-2 (2026-12-05, C12): the text names values and their weekly ratings, and beliefs as a special category.
export const CONSENT_VERSION = "coach-consent-2";
const AUTH_COOKIE = "coach_auth";
const PENDING_COOKIE = "coach_pending";
const AUTH_TTL_S = 600;
const PENDING_TTL_S = 600;

type AuthAttempt = { state: string; verifier: string; next: string; silent: boolean; exp: number };
type Pending = { sub: string; name: string; lang: Lang; sva: number; next: string; exp: number };

export const auth = new Hono<AppEnv>();

const CODE = /^[A-Za-z0-9_-]{43}$/;
const callbackUrl = (c: Context<AppEnv>) => `${new URL(c.req.url).origin}/auth/callback`;

/** Sign-in didn't work. `busy`: too many sign-in tries just now (this visitor, this account or Coach as a whole), so "try again in a minute". */
function failPage(c: Context<AppEnv>, status: 400 | 429 | 502 = 400, busy = false) {
  const lang = c.get("lang");
  const t = translator(lang);
  return c.html(
    <Layout lang={lang} t={t} title={t("auth.failed.title")} path="/">
      <h1>{t("auth.failed.title")}</h1>
      <p>{t(busy ? "auth.busy.body" : "auth.failed.body")}</p>
      <p>
        <a class="button" href="/auth/sign-in">
          {t("auth.retry")}
        </a>
      </p>
    </Layout>,
    status,
    busy ? { "Retry-After": "60" } : undefined,
  );
}

/**
 * At most 10 code exchanges a minute per visitor (the SIGNIN_LIMIT binding). IPv6 counts per /64, a block one
 * household or server gets. On an https host a missing binding is a deploy mistake and stops sign-in rather than
 * turning the limit off; locally (no cf-connecting-ip) there is nothing to count.
 */
async function withinSignInLimit(c: Context<AppEnv>): Promise<boolean> {
  if (!c.env.SIGNIN_LIMIT) {
    if (new URL(c.req.url).protocol === "https:") throw new MisconfiguredError("SIGNIN_LIMIT is not bound");
    return true;
  }
  const ip = c.req.header("cf-connecting-ip");
  if (!ip) return true;
  return (await c.env.SIGNIN_LIMIT.limit({ key: limitKey(ip) })).success;
}

/** The address to count: IPv4 as is, IPv6 by its first four groups (/64). */
export function limitKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head = "", tail = ""] = ip.toLowerCase().split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

// 1. Start: state + PKCE verifier bound to this browser in a sealed, short-lived cookie (§13.2 checklist).
auth.get("/sign-in", async (c) => {
  if (c.get("account")) return c.redirect(safeLocalPath(c.req.query("next")), 303);
  const lo = loreOnline(c);
  // Found before the round trip through Lore Online, not after it has used up the code.
  if (!c.env.LORE_CLIENT_SECRET) throw new MisconfiguredError("LORE_CLIENT_SECRET is not set");
  const attempt: AuthAttempt = {
    state: randomToken(32),
    verifier: randomToken(48),
    next: safeLocalPath(c.req.query("next")),
    silent: c.req.query("silent") === "1",
    exp: Date.now() + AUTH_TTL_S * 1000,
  };
  setHostCookie(c, AUTH_COOKIE, await sealValue(cookieKey(c), "auth", attempt), AUTH_TTL_S);
  return c.redirect(
    lo.authorizeUrl({
      redirectUri: callbackUrl(c),
      state: attempt.state,
      codeChallenge: await pkceChallenge(attempt.verifier),
      lang: c.get("lang"),
      silent: attempt.silent,
    }),
    302,
  );
});

// 2. Callback: one use of the attempt, iss and state checked, code exchanged on the server, ID token checked.
auth.get("/callback", async (c) => {
  const attempt = await openValue<AuthAttempt>(cookieKey(c), "auth", getCookie(c, cookieName(c, AUTH_COOKIE)));
  clearHostCookie(c, AUTH_COOKIE);
  const state = c.req.query("state") ?? "";
  if (!attempt || attempt.exp < Date.now() || !safeEqual(state, attempt.state)) return failPage(c);
  const lo = loreOnline(c);
  if (c.req.query("iss") !== lo.issuer) return failPage(c);

  const error = c.req.query("error");
  if (error) {
    if (error === "access_denied") return c.redirect("/?notice=cancelled", 303);
    if (attempt.silent && (error === "login_required" || error === "consent_required")) {
      return c.redirect("/?notice=silent", 303);
    }
    // Lore Online gives an account at most 10 codes a minute (contract v1.6, §13.2).
    if (error === "temporarily_unavailable") return failPage(c, 429, true);
    return failPage(c);
  }
  // Lore Online's codes are 43 base64url characters: anything else is refused here, without a call to /token.
  const code = c.req.query("code");
  if (!code || !CODE.test(code)) return failPage(c);

  if (!c.env.LORE_CLIENT_SECRET) throw new MisconfiguredError("LORE_CLIENT_SECRET is not set");
  // Every exchange counts against Lore Online's /token limit, shared by all Coach users (Coach calls it from
  // Cloudflare's addresses): at most 10 a minute per visitor address here, so one visitor can't use it up.
  if (!(await withinSignInLimit(c))) return failPage(c, 429, true);
  const answer = await lo.exchangeCode(
    new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: callbackUrl(c),
      client_id: CLIENT_ID,
      client_secret: c.env.LORE_CLIENT_SECRET,
      code_verifier: attempt.verifier,
    }),
  );
  if (!answer.ok) {
    // invalid_client (401) means Coach's client secret or ID is wrong: a deploy problem, logged as such.
    if (answer.error === "invalid_client") console.error("sign-in: Lore Online refused Coach's client ID or secret");
    else console.warn("sign-in: token exchange failed", answer.error);
    if (answer.status === 429) return failPage(c, 429, true);
    return failPage(c, 502);
  }
  let claims;
  try {
    claims = await verifyIdToken(answer.idToken, lo.keys, Date.now(), lo.issuer);
  } catch (e) {
    console.warn("sign-in: id token rejected", e instanceof TokenError ? e.reason : "error");
    return failPage(c, 502);
  }

  const db = c.env.DB;
  const existing = await db
    .prepare("SELECT account_id, sva_s FROM accounts WHERE account_id = ?")
    .bind(claims.sub)
    .first<{ account_id: string; sva_s: number }>();
  if (existing) {
    await db
      .prepare("UPDATE accounts SET name = ?, sva_s = MAX(sva_s, ?) WHERE account_id = ?")
      .bind(claims.name, claims.sva, claims.sub)
      .run();
    await startSession(c, claims.sub, Math.max(existing.sva_s, claims.sva));
    return c.redirect(attempt.next, 303);
  }
  // First visit: nothing is stored until Coach's own consent (plan §1, §5.8).
  const pending: Pending = {
    sub: claims.sub,
    name: claims.name,
    lang: c.get("lang"),
    sva: claims.sva,
    next: attempt.next,
    exp: Date.now() + PENDING_TTL_S * 1000,
  };
  setHostCookie(c, PENDING_COOKIE, await sealValue(cookieKey(c), "pending", pending), PENDING_TTL_S);
  return c.redirect("/consent", 303);
});

async function readPending(c: Context<AppEnv>): Promise<{ pending: Pending; raw: string } | null> {
  const raw = getCookie(c, cookieName(c, PENDING_COOKIE));
  const pending = await openValue<Pending>(cookieKey(c), "pending", raw);
  if (!raw || !pending || pending.exp < Date.now()) return null;
  return { pending, raw };
}

async function consentPage(c: Context<AppEnv>, raw: string, showError: boolean) {
  const lang = c.get("lang");
  const t = translator(lang);
  const tz = defaultTimeZone(lang);
  return c.html(
    <Layout lang={lang} t={t} title={t("consent.title")} path="/consent" scripts={[TZ_SCRIPT_PATH]}>
      <h1>{t("consent.title")}</h1>
      <p class="lead">{t("consent.intro")}</p>
      <h2>{t("consent.what.title")}</h2>
      <p>{t("consent.what")}</p>
      <h2>{t("consent.special.title")}</h2>
      <p>{t("consent.special")}</p>
      <h2>{t("consent.how.title")}</h2>
      <p>{t("consent.how")}</p>
      <h2>{t("consent.rights.title")}</h2>
      <p>{t("consent.rights")}</p>
      <form method="post" action="/consent" class="stack">
        <input type="hidden" name="_csrf" value={await formToken(c, raw)} />
        {showError ? (
          <p class="error" role="alert">
            {t("consent.required")}
          </p>
        ) : null}
        <p>
          <label class="check">
            <input type="checkbox" name="agree" value="yes" required />
            <span>{t("consent.check")}</span>
          </label>
        </p>
        <p>
          <label for="tz">{t("consent.tz")}</label>
          <br />
          <select id="tz" name="time_zone" data-tz-auto>
            {timeZones().map((z) => (
              <option value={z} selected={z === tz}>
                {z}
              </option>
            ))}
          </select>
        </p>
        <p class="buttons">
          <button class="button" type="submit" name="action" value="agree">
            {t("consent.agree")}
          </button>
          <button class="button secondary" type="submit" name="action" value="decline" formnovalidate>
            {t("consent.decline")}
          </button>
        </p>
      </form>
    </Layout>,
    showError ? 400 : 200,
  );
}

export const consent = new Hono<AppEnv>();

consent.get("/", async (c) => {
  if (c.get("account")) return c.redirect("/", 303);
  const p = await readPending(c);
  if (!p) return c.redirect("/", 303);
  return consentPage(c, p.raw, false);
});

consent.post("/", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const p = await readPending(c);
  if (!p) return c.redirect("/", 303);
  const form = await c.req.formData();
  if (!(await checkFormToken(c, p.raw, form.get("_csrf")))) return c.text("Forbidden", 403);
  if (form.get("action") === "decline") {
    clearHostCookie(c, PENDING_COOKIE);
    return c.redirect("/?notice=declined", 303);
  }
  if (form.get("action") !== "agree" || form.get("agree") !== "yes") return consentPage(c, p.raw, true);
  // Deleted or signed out everywhere on Lore Online after this sign-in (another tab, the next person at a shared
  // computer): the consent from before doesn't count (C10 review). goneSince is in ms.
  const gone = await goneSince(c.env.DB, p.pending.sub);
  if (gone !== null && gone >= p.pending.exp - PENDING_TTL_S * 1000) {
    clearHostCookie(c, PENDING_COOKIE);
    return c.redirect("/?notice=silent", 303);
  }
  const tzIn = form.get("time_zone");
  const tz = isTimeZone(tzIn) ? tzIn : defaultTimeZone(p.pending.lang);
  const now = Date.now();
  await c.env.DB.prepare(
    `INSERT INTO accounts (account_id, name, lang, time_zone, consent_version, consent_at, created_at, sva_s)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (account_id) DO NOTHING`,
  )
    .bind(p.pending.sub, p.pending.name, p.pending.lang, tz, CONSENT_VERSION, now, now, p.pending.sva)
    .run();
  clearHostCookie(c, PENDING_COOKIE);
  const row = await c.env.DB.prepare("SELECT sva_s FROM accounts WHERE account_id = ?")
    .bind(p.pending.sub)
    .first<{ sva_s: number }>();
  await startSession(c, p.pending.sub, Math.max(row?.sva_s ?? 0, p.pending.sva), p.pending.exp - PENDING_TTL_S * 1000);
  return c.redirect(safeLocalPath(p.pending.next), 303);
});

// Sign-out: end Coach's session, then Lore Online's browser session (§13.2.4), else prompt=none would sign the
// next person on a shared computer back in.
auth.post("/sign-out", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const hash = c.get("sessionHash");
  if (hash && !(await checkFormToken(c, hash, form.get("_csrf")))) return c.text("Forbidden", 403);
  await endSession(c);
  const origin = new URL(c.req.url).origin;
  return c.redirect(loreOnline(c).logoutUrl(`${origin}/auth/signed-out`, randomToken(24)), 303);
});

auth.get("/signed-out", (c) => {
  const lang = c.get("lang");
  const t = translator(lang);
  return c.html(
    <Layout lang={lang} t={t} title={t("auth.signedout.title")} path="/auth/signed-out">
      <h1>{t("auth.signedout.title")}</h1>
      <p>{t("auth.signedout.body")}</p>
      <p>
        <a href="/">{t("notfound.home")}</a>
      </p>
    </Layout>,
  );
});
