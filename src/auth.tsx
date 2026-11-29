// Sign-in with the Lore Dungeon account (plan §5, contract v1.5 §13.2), Coach's own consent, sign-out.
import { Hono, type Context } from "hono";
import { getCookie } from "hono/cookie";
import { openValue, pkceChallenge, randomToken, safeEqual, sealValue } from "./crypto";
import { safeLocalPath, type AppEnv } from "./http";
import { translator, type Lang } from "./i18n";
import { Layout } from "./layout";
import { loreOnline, MisconfiguredError } from "./lore/client";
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

export const CONSENT_VERSION = "coach-consent-1";
const AUTH_COOKIE = "coach_auth";
const PENDING_COOKIE = "coach_pending";
const AUTH_TTL_S = 600;
const PENDING_TTL_S = 1800;

type AuthAttempt = { state: string; verifier: string; next: string; silent: boolean; exp: number };
type Pending = { sub: string; name: string; lang: Lang; sva: number; next: string; exp: number };

export const auth = new Hono<AppEnv>();

const callbackUrl = (c: Context<AppEnv>) => `${new URL(c.req.url).origin}/auth/callback`;

function failPage(c: Context<AppEnv>, status: 400 | 502 = 400) {
  const lang = c.get("lang");
  const t = translator(lang);
  return c.html(
    <Layout lang={lang} t={t} title={t("auth.failed.title")} path="/">
      <h1>{t("auth.failed.title")}</h1>
      <p>{t("auth.failed.body")}</p>
      <p>
        <a class="button" href="/auth/sign-in">
          {t("auth.retry")}
        </a>
      </p>
    </Layout>,
    status,
  );
}

// 1. Start: state + PKCE verifier bound to this browser in a sealed, short-lived cookie (§13.2 checklist).
auth.get("/sign-in", async (c) => {
  if (c.get("account")) return c.redirect(safeLocalPath(c.req.query("next")), 303);
  const lo = loreOnline(c);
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
    return failPage(c);
  }
  const code = c.req.query("code");
  if (!code || code.length > 512) return failPage(c);

  if (!c.env.LORE_CLIENT_SECRET) throw new MisconfiguredError("LORE_CLIENT_SECRET is not set");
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
    console.warn("sign-in: token exchange failed", answer.error);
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
  await startSession(c, p.pending.sub, Math.max(row?.sva_s ?? 0, p.pending.sva));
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
