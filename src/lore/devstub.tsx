// Dev sign-in stub (plan §5): stands in for Lore Online's /v1/oauth/* until it is live. Same parameters, checks
// and token format as contract v1.5 §13, signed with a key made in memory. Runs only with DEV_AUTH=true on
// http://localhost (devAuthAllowed); everything here answers 404 elsewhere. Never deployed behaviour.
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { pkceChallenge, randomToken, safeEqual } from "../crypto";
import type { AppEnv } from "../http";
import { sameOrigin } from "../session";
import { STYLESHEET_PATH } from "../static";
import { devAuthAllowed } from "./client";
import { processLoreEvent } from "./events";
import { CLIENT_ID, ISSUER, type KeySource } from "./tokens";

/** Lore Online's local dev secret for client `coach` (dev only; production gets a real secret). */
export const DEV_CLIENT_SECRET = "lore-dev-coach-secret-not-for-production-0001";
const KID = "dev-1";
const CODE_TTL_MS = 60_000;
const DEV_SESSION_COOKIE = "coach_dev_lore_session";

export const DEV_ACCOUNTS = [
  { sub: "u_01JDEVACC0VNT000000000000A", name: "Dev Alice", idp: "google" },
  { sub: "u_01JDEVACC0VNT000000000000B", name: "Dev Bob", idp: "discord" },
] as const;

type DevAccount = (typeof DEV_ACCOUNTS)[number];
type CodeRecord = {
  sub: string;
  lang: string;
  challenge: string;
  redirectUri: string;
  expiresAt: number;
  authTime: number;
};

const codes = new Map<string, CodeRecord>();
/** "Sessions valid after" per dev account (Unix s); raised by the stub's "sign out everywhere". */
export const devSva = new Map<string, number>();

let keyPair: Promise<CryptoKeyPair> | undefined;
function keys(): Promise<CryptoKeyPair> {
  keyPair ??= generateKeyPair("ES256", { extractable: true }) as Promise<CryptoKeyPair>;
  return keyPair;
}

export const devKeys: KeySource = {
  async getKey(kid) {
    return kid === KID ? (await keys()).publicKey : null;
  },
};

/** The stub's JWKS, as Lore Online publishes it (§13.4). */
export async function devJwks() {
  const jwk = await exportJWK((await keys()).publicKey);
  return { keys: [{ ...jwk, kid: KID, use: "sig", alg: "ES256" }] };
}

/** Signs a JWT with the stub's key: the ID token (§13.3) or, for tests and C2, an event (§13.5). */
export async function devSign(claims: Record<string, unknown>, typ: "JWT" | "lore-event+jwt" = "JWT"): Promise<string> {
  return new SignJWT(claims).setProtectedHeader({ alg: "ES256", typ, kid: KID }).sign((await keys()).privateKey);
}

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export function devUlid(): string {
  const r = crypto.getRandomValues(new Uint8Array(26));
  return [...r].map((b) => CROCKFORD[b % 32]).join("");
}

function account(sub: string | undefined): DevAccount | undefined {
  return DEV_ACCOUNTS.find((a) => a.sub === sub);
}

const STATE = /^[A-Za-z0-9._~-]{16,128}$/;
const CHALLENGE = /^[A-Za-z0-9_-]{43,128}$/;

type AuthorizeQuery = { redirectUri: string; state: string; challenge: string; lang: string; prompt?: string };

/** §13.2.1 checks. null → show an error page and never redirect. */
function checkAuthorize(q: (k: string) => string | undefined, origin: string): AuthorizeQuery | null {
  if (q("client_id") !== CLIENT_ID) return null;
  if (q("redirect_uri") !== `${origin}/auth/callback`) return null;
  if (q("response_type") !== "code" || q("code_challenge_method") !== "S256") return null;
  const state = q("state") ?? "";
  const challenge = q("code_challenge") ?? "";
  if (!STATE.test(state) || !CHALLENGE.test(challenge)) return null;
  const lang = ["en", "hu", "de"].includes(q("lang") ?? "") ? (q("lang") as string) : "en";
  return { redirectUri: `${origin}/auth/callback`, state, challenge, lang, prompt: q("prompt") };
}

function redirectBack(q: AuthorizeQuery, params: Record<string, string>): string {
  const u = new URL(q.redirectUri);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("state", q.state);
  u.searchParams.set("iss", ISSUER);
  return u.toString();
}

function issueCode(q: AuthorizeQuery, sub: string): string {
  const code = randomToken(32);
  codes.set(code, {
    sub,
    lang: q.lang,
    challenge: q.challenge,
    redirectUri: q.redirectUri,
    expiresAt: Date.now() + CODE_TTL_MS,
    authTime: Math.floor(Date.now() / 1000),
  });
  return code;
}

/** POST /v1/oauth/token, in process (§13.2.2). */
export async function devTokenEndpoint(form: URLSearchParams, origin: string): Promise<Response> {
  const err = (status: number, error: string) =>
    new Response(JSON.stringify({ error }), { status, headers: { "Content-Type": "application/json" } });
  if (form.get("grant_type") !== "authorization_code") return err(400, "unsupported_grant_type");
  for (const k of ["code", "redirect_uri", "client_id", "client_secret", "code_verifier"]) {
    if (!form.get(k)) return err(400, "invalid_request");
  }
  if (form.get("client_id") !== CLIENT_ID || !safeEqual(form.get("client_secret") ?? "", DEV_CLIENT_SECRET)) {
    return err(401, "invalid_client");
  }
  const code = form.get("code") ?? "";
  const rec = codes.get(code);
  codes.delete(code); // a code works once, right or wrong
  if (!rec || rec.expiresAt < Date.now()) return err(400, "invalid_grant");
  if (form.get("redirect_uri") !== rec.redirectUri || rec.redirectUri !== `${origin}/auth/callback`) {
    return err(400, "invalid_grant");
  }
  if (!safeEqual(await pkceChallenge(form.get("code_verifier") ?? ""), rec.challenge)) return err(400, "invalid_grant");
  const acc = account(rec.sub);
  if (!acc) return err(400, "invalid_grant");
  const iat = Math.floor(Date.now() / 1000);
  const idToken = await devSign({
    iss: ISSUER,
    aud: CLIENT_ID,
    sub: acc.sub,
    name: acc.name,
    lang: rec.lang,
    idp: acc.idp,
    auth_time: rec.authTime,
    iat,
    exp: iat + 600,
    jti: devUlid(),
    sva: devSva.get(acc.sub) ?? 0,
  });
  return new Response(JSON.stringify({ id_token: idToken, token_type: "Bearer", expires_in: 600 }), {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const devStub = new Hono<AppEnv>();

devStub.use("*", async (c, next) => {
  if (!devAuthAllowed(c)) return c.notFound();
  await next();
});

function StubPage(props: { title: string; children?: unknown }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{props.title}</title>
        <link rel="stylesheet" href={STYLESHEET_PATH} />
      </head>
      <body>
        <main>
          <p class="note">Lore Online dev stub (localhost only)</p>
          <h1>{props.title}</h1>
          {props.children as never}
        </main>
      </body>
    </html>
  );
}

devStub.get("/oauth/authorize", (c) => {
  const origin = new URL(c.req.url).origin;
  const q = checkAuthorize((k) => c.req.query(k), origin);
  if (!q) return c.html(<StubPage title="Unknown app or return address" />, 400);
  if (q.prompt === "none") {
    const sub = getCookie(c, DEV_SESSION_COOKIE);
    if (!account(sub)) return c.redirect(redirectBack(q, { error: "login_required" }), 302);
    return c.redirect(redirectBack(q, { code: issueCode(q, sub as string) }), 302);
  }
  return c.html(
    <StubPage title="Sign in to Lore Dungeon Coach">
      <form method="post" action="/dev/oauth/authorize">
        {[
          ["client_id", CLIENT_ID],
          ["redirect_uri", q.redirectUri],
          ["response_type", "code"],
          ["code_challenge_method", "S256"],
          ["state", q.state],
          ["code_challenge", q.challenge],
          ["lang", q.lang],
        ].map(([n, v]) => (
          <input type="hidden" name={n} value={v} />
        ))}
        {DEV_ACCOUNTS.map((a, i) => (
          <p>
            <label>
              <input type="radio" name="sub" value={a.sub} checked={i === 0} /> {a.name} ({a.idp})
            </label>
          </p>
        ))}
        <p>
          <button class="button" type="submit" name="action" value="allow">
            Continue
          </button>{" "}
          <button type="submit" name="action" value="deny">
            Cancel
          </button>
        </p>
      </form>
    </StubPage>,
  );
});

devStub.post("/oauth/authorize", async (c) => {
  const url = new URL(c.req.url);
  if (!sameOrigin(c)) return c.text("forbidden", 403);
  const form = await c.req.formData();
  const get = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : undefined;
  };
  const q = checkAuthorize(get, url.origin);
  if (!q) return c.html(<StubPage title="Unknown app or return address" />, 400);
  if (get("action") !== "allow") return c.redirect(redirectBack(q, { error: "access_denied" }), 302);
  const acc = account(get("sub"));
  if (!acc) return c.html(<StubPage title="Pick a test account" />, 400);
  setCookie(c, DEV_SESSION_COOKIE, acc.sub, { path: "/dev/oauth", httpOnly: true, sameSite: "Lax" });
  return c.redirect(redirectBack(q, { code: issueCode(q, acc.sub) }), 302);
});

devStub.get("/oauth/logout", (c) => {
  const origin = new URL(c.req.url).origin;
  deleteCookie(c, DEV_SESSION_COOKIE, { path: "/dev/oauth" });
  const uri = c.req.query("post_logout_redirect_uri");
  if (c.req.query("client_id") !== CLIENT_ID || uri !== `${origin}/auth/signed-out`) {
    return c.html(<StubPage title="You are signed out" />);
  }
  const u = new URL(uri);
  const state = c.req.query("state") ?? "";
  if (STATE.test(state)) u.searchParams.set("state", state);
  return c.redirect(u.toString(), 302);
});

devStub.get("/jwks.json", async (c) => c.json(await devJwks()));

// "Send test event" (plan §5): what Lore Online's §13.5 events will do, signed with the stub's key and handled by
// the real code (processLoreEvent). account.signed_out also raises the stub's sva, like "sign out everywhere".
const EVENTS = ["app.data_delete", "account.deleted", "account.signed_out"] as const;

devStub.get("/events", (c) =>
  c.html(
    <StubPage title="Send a test event to Coach">
      <form method="post" action="/dev/events">
        {DEV_ACCOUNTS.map((a, i) => (
          <p>
            <label>
              <input type="radio" name="sub" value={a.sub} checked={i === 0} /> {a.name}
            </label>
          </p>
        ))}
        {EVENTS.map((e, i) => (
          <p>
            <label>
              <input type="radio" name="event" value={e} checked={i === 0} /> {e}
            </label>
          </p>
        ))}
        <p>
          <button class="button" type="submit">
            Send
          </button>
        </p>
      </form>
    </StubPage>,
  ),
);

devStub.post("/events", async (c) => {
  if (!sameOrigin(c)) return c.text("forbidden", 403);
  const form = await c.req.formData();
  const acc = account(String(form.get("sub")));
  const event = String(form.get("event"));
  if (!acc || !(EVENTS as readonly string[]).includes(event)) return c.html(<StubPage title="Pick an account and an event" />, 400);
  const iat = Math.floor(Date.now() / 1000);
  const claims: Record<string, unknown> = { iss: ISSUER, aud: CLIENT_ID, sub: acc.sub, iat, exp: iat + 600, jti: devUlid(), eid: devUlid(), event };
  if (event === "account.signed_out") {
    devSva.set(acc.sub, iat);
    claims.sva = iat;
  }
  const r = await processLoreEvent(c.env.DB, await devSign(claims, "lore-event+jwt"), devKeys, ISSUER);
  return c.html(
    <StubPage title={`${event} for ${acc.name}: ${r.status}`}>
      <p>
        <a href="/dev/events">Send another</a> · <a href="/">Coach</a>
      </p>
    </StubPage>,
  );
});
