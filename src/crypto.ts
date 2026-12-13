// Small crypto helpers on Web Crypto (Workers runtime).
import { MisconfiguredError } from "./errors";

const enc = new TextEncoder();

export function b64url(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const b of u8) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("bad base64url");
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

/** n random bytes as base64url (32 bytes → 43 characters). */
export function randomToken(n = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(n)));
}

export async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text)));
}

export async function sha256Hex(text: string): Promise<string> {
  return [...(await sha256(text))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** PKCE S256 challenge for a verifier (RFC 7636). */
export async function pkceChallenge(verifier: string): Promise<string> {
  return b64url(await sha256(verifier));
}

/** Constant-time string comparison (length is not secret here: both sides have fixed formats). */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  if (x.length !== y.length) return false;
  return crypto.subtle.timingSafeEqual(x, y);
}

/** A key secret's 32+ bytes, or a MisconfiguredError naming the setting and what is wrong (never the value).
 *  Spaces and line breaks around the value (a paste into `wrangler secret put`) are ignored. */
export function secretBytes(name: "COACH_COOKIE_KEY" | "COACH_DATA_KEY", secret: string | undefined): Uint8Array {
  const s = secret?.trim();
  if (!s) throw new MisconfiguredError(`${name} is not set`);
  let raw: Uint8Array;
  try {
    raw = b64urlDecode(s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
  } catch {
    throw new MisconfiguredError(`${name} is not base64`);
  }
  if (raw.length < 32) throw new MisconfiguredError(`${name} must be at least 32 random bytes, base64`);
  return raw;
}

const keyCache = new Map<string, Promise<CryptoKey>>();

function hmacKey(secret: string): Promise<CryptoKey> {
  let k = keyCache.get(secret);
  if (!k) {
    const raw = secretBytes("COACH_COOKIE_KEY", secret);
    k = crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    keyCache.set(secret, k);
  }
  return k;
}

export async function hmac(secret: string, purpose: string, data: string): Promise<string> {
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(`${purpose}\n${data}`));
  return b64url(sig);
}

/** A value with an HMAC tag, for cookies that must not be forged: "<b64url(json)>.<tag>". */
export async function sealValue(secret: string, purpose: string, value: unknown): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify(value)));
  return `${body}.${await hmac(secret, purpose, body)}`;
}

export async function openValue<T>(secret: string, purpose: string, sealed: string | undefined): Promise<T | null> {
  if (!sealed) return null;
  const dot = sealed.indexOf(".");
  if (dot <= 0 || dot !== sealed.lastIndexOf(".")) return null;
  const body = sealed.slice(0, dot);
  const tag = sealed.slice(dot + 1);
  if (!safeEqual(tag, await hmac(secret, purpose, body))) return null;
  try {
    return JSON.parse(new TextDecoder().decode(b64urlDecode(body))) as T;
  } catch {
    return null;
  }
}
