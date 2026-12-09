// Checking Lore Online's signed JWTs (contract v1.5 §13.3, §13.5), in the contract's order:
// header (alg ES256, exact typ, kid in the JWKS) → signature → iss → aud → event claim → iat/exp ±60 s → claims.
import { decodeProtectedHeader, importJWK, jwtVerify, type JSONWebKeySet, type JWK } from "jose";

/** Production issuer. Lore Online's issuer is its own base address (locally http://localhost:8787). */
export const ISSUER = "https://online.loredungeon.com";
export const CLIENT_ID = "coach";
const SKEW_S = 60;
/** A key set older than this is not used at all (§13.4: a removed key stays trusted about 1 h). */
const MAX_STALE_MS = 2 * 3600_000;

const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const SUB = /^u_[0-9A-HJKMNP-TV-Z]{26}$/;
const DISPLAY_NAME = /^[\p{L}\p{N}_-](?:[\p{L}\p{N} _-]*[\p{L}\p{N}_-])?$/u;

export type IdClaims = {
  sub: string;
  name: string;
  lang: "en" | "hu" | "de";
  /** The provider used: discord, google, apple today; any other name is accepted (contract v1.7, §13.3). */
  idp: string;
  auth_time: number;
  iat: number;
  exp: number;
  jti: string;
  sva: number;
};

export type EventClaims = {
  sub: string;
  iat: number;
  exp: number;
  jti: string;
  eid: string;
  event: "app.data_delete" | "account.deleted" | "account.signed_out";
  sva?: number;
};

export class TokenError extends Error {
  constructor(public readonly reason: string) {
    super(reason);
    this.name = "TokenError";
  }
}

/** Where public keys come from: Lore Online's JWKS (cached) or the dev stub's local key. */
export interface KeySource {
  getKey(kid: string): Promise<CryptoKey | null>;
}

type CacheEntry = { keys: Map<string, CryptoKey>; fetchedAt: number; lastFetchAt: number };
const jwksCache = new Map<string, CacheEntry>();

/**
 * §13.4: JWKS cached for 1 h; an unknown kid fetches again, at most once a minute.
 * `load` returns the key set (a fetch of the JWKS URL in production).
 */
export class CachedJwks implements KeySource {
  constructor(
    private readonly cacheKey: string,
    private readonly load: () => Promise<JSONWebKeySet>,
    private readonly now: () => number = Date.now,
  ) {}

  async getKey(kid: string): Promise<CryptoKey | null> {
    const t = this.now();
    let e = jwksCache.get(this.cacheKey);
    const mayFetch = !e || t - e.lastFetchAt > 60_000; // at most one fetch a minute, failed ones included
    const stale = !e || t - e.fetchedAt > 3600_000;
    if (mayFetch && (stale || !e!.keys.has(kid))) {
      try {
        e = { keys: await importKeySet(await this.load()), fetchedAt: t, lastFetchAt: t };
      } catch {
        e = e ? { ...e, lastFetchAt: t } : { keys: new Map(), fetchedAt: 0, lastFetchAt: t };
      }
      jwksCache.set(this.cacheKey, e);
    }
    if (!e || t - e.fetchedAt > MAX_STALE_MS) return null; // a withdrawn key must not stay trusted while LO is down
    return e.keys.get(kid) ?? null;
  }
}

export function clearJwksCache(): void {
  jwksCache.clear();
}

async function importKeySet(set: JSONWebKeySet): Promise<Map<string, CryptoKey>> {
  if (!set || !Array.isArray(set.keys)) throw new Error("bad JWKS");
  const keys = new Map<string, CryptoKey>();
  for (const jwk of set.keys as JWK[]) {
    if (jwk.kty !== "EC" || jwk.crv !== "P-256" || typeof jwk.kid !== "string") continue;
    if (jwk.alg !== undefined && jwk.alg !== "ES256") continue;
    if (jwk.use !== undefined && jwk.use !== "sig") continue;
    if ("d" in jwk) continue; // never accept a private key as a verification key
    keys.set(jwk.kid, (await importJWK({ ...jwk, alg: "ES256" }, "ES256")) as CryptoKey);
  }
  return keys;
}

async function verify(token: string, typ: "JWT" | "lore-event+jwt", keys: KeySource, nowMs: number, issuer: string) {
  if (typeof token !== "string" || token.length > 8192) throw new TokenError("malformed");
  let header: ReturnType<typeof decodeProtectedHeader>;
  try {
    header = decodeProtectedHeader(token);
  } catch {
    throw new TokenError("malformed");
  }
  if (header.alg !== "ES256" || header.typ !== typ || typeof header.kid !== "string") throw new TokenError("header");
  const key = await keys.getKey(header.kid);
  if (!key) throw new TokenError("unknown_kid");
  let payload: Record<string, unknown>;
  try {
    ({ payload } = await jwtVerify(token, key, {
      algorithms: ["ES256"],
      issuer,
      audience: CLIENT_ID,
      clockTolerance: SKEW_S,
      currentDate: new Date(nowMs),
      requiredClaims: ["iat", "exp", "sub", "jti"],
    }));
  } catch (e) {
    const code = (e as { code?: string }).code ?? "";
    if (code === "ERR_JWT_EXPIRED") throw new TokenError("expired");
    if (code === "ERR_JWS_SIGNATURE_VERIFICATION_FAILED") throw new TokenError("signature");
    if (code === "ERR_JWT_CLAIM_VALIDATION_FAILED") throw new TokenError("claims");
    throw new TokenError("invalid");
  }
  if (Array.isArray(payload.aud)) throw new TokenError("claims"); // §13: aud is one client_id
  const hasEvent = Object.prototype.hasOwnProperty.call(payload, "event");
  if (typ === "JWT" && hasEvent) throw new TokenError("claims");
  if (typ === "lore-event+jwt" && !hasEvent) throw new TokenError("claims");
  const now = Math.floor(nowMs / 1000);
  if (!isUint(payload.iat) || !isUint(payload.exp)) throw new TokenError("claims");
  if (payload.iat - SKEW_S > now || now > payload.exp + SKEW_S) throw new TokenError("expired");
  if (typeof payload.sub !== "string" || !SUB.test(payload.sub)) throw new TokenError("claims");
  if (typeof payload.jti !== "string" || !ULID.test(payload.jti)) throw new TokenError("claims");
  return payload;
}

function isUint(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
}

/** §13.3. Throws TokenError; on success returns the claims Coach uses. */
export async function verifyIdToken(
  token: string,
  keys: KeySource,
  nowMs = Date.now(),
  issuer: string = ISSUER,
): Promise<IdClaims> {
  const p = await verify(token, "JWT", keys, nowMs, issuer);
  const name = p.name;
  if (typeof name !== "string" || [...name].length < 3 || [...name].length > 16 || !DISPLAY_NAME.test(name)) {
    throw new TokenError("claims");
  }
  if (p.lang !== "en" && p.lang !== "hu" && p.lang !== "de") throw new TokenError("claims");
  // v1.7 §13.3: accept any provider name, also one Coach doesn't know yet (e.g. Steam later). Coach never stores,
  // logs or shows it, so only "a short string" is checked.
  if (typeof p.idp !== "string" || p.idp.length < 1 || p.idp.length > 64) throw new TokenError("claims");
  if (!isUint(p.auth_time) || !isUint(p.sva)) throw new TokenError("claims");
  return {
    sub: p.sub as string,
    name,
    lang: p.lang,
    idp: p.idp,
    auth_time: p.auth_time,
    iat: p.iat as number,
    exp: p.exp as number,
    jti: p.jti as string,
    sva: p.sva,
  };
}

/** §13.5 (used from C2 on). */
export async function verifyEvent(
  token: string,
  keys: KeySource,
  nowMs = Date.now(),
  issuer: string = ISSUER,
): Promise<EventClaims> {
  const p = await verify(token, "lore-event+jwt", keys, nowMs, issuer);
  if (p.event !== "app.data_delete" && p.event !== "account.deleted" && p.event !== "account.signed_out") {
    throw new TokenError("claims");
  }
  if (typeof p.eid !== "string" || !ULID.test(p.eid)) throw new TokenError("claims");
  if (p.sva !== undefined && !isUint(p.sva)) throw new TokenError("claims");
  return {
    sub: p.sub as string,
    iat: p.iat as number,
    exp: p.exp as number,
    jti: p.jti as string,
    eid: p.eid,
    event: p.event,
    ...(p.sva !== undefined ? { sva: p.sva as number } : {}),
  };
}
