// How Coach talks to Lore Online (contract v1.5 §13): the real service, or the local dev stub (plan §5).
// Both give the same URLs, token answers and keys; only the base address and the signing key differ.
import type { Context } from "hono";
import type { AppEnv } from "../http";
import { devKeys, devTokenEndpoint } from "./devstub";
import { CachedJwks, CLIENT_ID, ISSUER, type KeySource } from "./tokens";

export type AuthorizeParams = {
  redirectUri: string;
  state: string;
  codeChallenge: string;
  lang: string;
  silent: boolean;
};

export type TokenAnswer = { ok: true; idToken: string } | { ok: false; error: string; status?: number };

export interface LoreOnline {
  /** The `iss` Coach expects in the redirect and in tokens: Lore Online's base address. */
  issuer: string;
  authorizeUrl(p: AuthorizeParams): string;
  logoutUrl(postLogoutRedirectUri: string, state: string): string;
  exchangeCode(form: URLSearchParams): Promise<TokenAnswer>;
  keys: KeySource;
}

/** The dev stub runs only with DEV_AUTH=true on plain http://localhost. */
export function devAuthAllowed(c: { env: Pick<Env, "DEV_AUTH">; req: { url: string } }): boolean {
  if (c.env.DEV_AUTH !== "true") return false;
  const u = new URL(c.req.url);
  // localhost only: Lore Online's local client lists http://localhost:8789/auth/callback, not 127.0.0.1.
  return u.protocol === "http:" && u.hostname === "localhost";
}

import { MisconfiguredError } from "../errors";
export { MisconfiguredError };

/** Outgoing fetch; tests replace it to exercise the production path. */
let httpFetch: typeof fetch = (input, init) => fetch(input, init);
export function setFetchForTests(f: typeof fetch | null): void {
  httpFetch = f ?? ((input, init) => fetch(input, init));
}

type LoreCtx = { env: Pick<Env, "DEV_AUTH" | "LORE_ONLINE_URL">; req: { url: string } };

export function loreOnline(c: Context<AppEnv> | LoreCtx): LoreOnline {
  if (c.env.DEV_AUTH === "true") {
    // Fail closed: the stub's key must never be trusted on a real host.
    if (!devAuthAllowed(c)) throw new MisconfiguredError("DEV_AUTH is on outside localhost");
    const origin = new URL(c.req.url).origin;
    return {
      issuer: ISSUER,
      authorizeUrl: (p) => `${origin}/dev/oauth/authorize?${authorizeQuery(p)}`,
      logoutUrl: (uri, state) => `${origin}/dev/oauth/logout?${logoutQuery(uri, state)}`,
      exchangeCode: async (form) => readTokenAnswer(await devTokenEndpoint(form, origin)),
      keys: devKeys,
    };
  }
  // No silent fallback: the CSP's form-action (http.ts) takes the same variable, so a missing one must stop sign-in
  // rather than let sign-out skip Lore Online's logout (C10 review).
  const base = String(c.env.LORE_ONLINE_URL || "").replace(/\/+$/, "");
  if (!base) throw new MisconfiguredError("LORE_ONLINE_URL is not set");
  return {
    issuer: base,
    authorizeUrl: (p) => `${base}/v1/oauth/authorize?${authorizeQuery(p)}`,
    logoutUrl: (uri, state) => `${base}/v1/oauth/logout?${logoutQuery(uri, state)}`,
    exchangeCode: async (form) => {
      try {
        const res = await httpFetch(`${base}/v1/oauth/token`, {
          method: "POST",
          // Workers' fetch has no redirect "error"; "manual" returns the 3xx, which counts as a failure, so the
          // client secret is never re-sent to another address.
          redirect: "manual",
          headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
          body: form.toString(),
          signal: AbortSignal.timeout(10_000),
        });
        return await readTokenAnswer(res);
      } catch {
        return { ok: false, error: "unreachable" };
      }
    },
    keys: new CachedJwks(`${base}/.well-known/jwks.json`, async () => {
      const res = await httpFetch(`${base}/.well-known/jwks.json`, {
        redirect: "manual", // a 3xx is not ok → no key set
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error("jwks " + res.status);
      return res.json();
    }),
  };
}

function authorizeQuery(p: AuthorizeParams): string {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: p.redirectUri,
    state: p.state,
    code_challenge: p.codeChallenge,
    code_challenge_method: "S256",
    lang: p.lang,
  });
  if (p.silent) q.set("prompt", "none");
  return q.toString();
}

function logoutQuery(uri: string, state: string): string {
  return new URLSearchParams({ client_id: CLIENT_ID, post_logout_redirect_uri: uri, state }).toString();
}

async function readTokenAnswer(res: Response): Promise<TokenAnswer> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, error: `http_${res.status}`, status: res.status };
  }
  const b = body as { id_token?: unknown; token_type?: unknown; error?: unknown };
  if (res.status === 200 && typeof b.id_token === "string" && b.token_type === "Bearer") {
    return { ok: true, idToken: b.id_token };
  }
  return { ok: false, error: typeof b.error === "string" ? b.error.slice(0, 40) : `http_${res.status}`, status: res.status };
}
