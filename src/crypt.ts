// Coach's own encryption of free text (plan §2, slice C5): journal entries, thought records, the reminder email and
// own reminders' labels (C8), the notes and own names of values (C12), quarterly goals and their checks (C13), and
// the shield's motto, its "proud" lines and the kept copies (C14).
// D1 is encrypted at rest by Cloudflare; this adds "a database export or console view shows only ciphertext".
//
// - Master key: the Worker secret COACH_DATA_KEY (32 random bytes, base64). Never in git or logs.
// - Per account: HKDF-SHA-256(master, salt "coach-data-v1", info account_id) → an AES-GCM-256 key.
// - Each value: a fresh random 96-bit nonce; additional data "purpose|account_id", so a ciphertext only opens for
//   the same account and the same kind of field (it can't be moved to another account or column).
// - Stored as "v1:" + base64url(nonce ‖ ciphertext+tag). The prefix lets a later key or format replace v1.
import { b64url, b64urlDecode } from "./crypto";
import { MisconfiguredError } from "./errors";

export type Purpose = "gratitude" | "thought" | "email" | "reminder" | "value" | "goal" | "shield";

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });
const PREFIX = "v1:";

const masterCache = new Map<string, Promise<CryptoKey>>();
/** Per master secret, the derived account keys (bounded; cleared when full). */
const accountCache = new Map<string, Map<string, Promise<CryptoKey>>>();
const MAX_CACHED_ACCOUNTS = 500;

/** The master key's 32+ bytes, or a MisconfiguredError naming what is wrong (fixed text, never the value). */
function masterBytes(secret: string | undefined): Uint8Array {
  // Spaces and line breaks around the value (a paste into `wrangler secret put`) are ignored.
  const s = secret?.trim();
  if (!s) throw new MisconfiguredError("COACH_DATA_KEY is not set");
  let raw: Uint8Array;
  try {
    raw = b64urlDecode(s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
  } catch {
    throw new MisconfiguredError("COACH_DATA_KEY is not base64");
  }
  if (raw.length < 32) throw new MisconfiguredError("COACH_DATA_KEY must be at least 32 random bytes, base64");
  return raw;
}

/** For /health: throws the MisconfiguredError naming what is wrong with COACH_DATA_KEY, or returns. */
export function checkDataKey(secret: string | undefined): void {
  masterBytes(secret);
}

function master(secret: string | undefined): Promise<CryptoKey> {
  let k = secret ? masterCache.get(secret) : undefined;
  if (!k) {
    k = crypto.subtle.importKey("raw", masterBytes(secret), "HKDF", false, ["deriveKey"]);
    masterCache.set(secret as string, k);
  }
  return k;
}

async function accountKey(secret: string | undefined, accountId: string): Promise<CryptoKey> {
  const m0 = await master(secret); // throws without a valid secret
  let perSecret = accountCache.get(secret as string);
  if (!perSecret) accountCache.set(secret as string, (perSecret = new Map()));
  let k = perSecret.get(accountId);
  if (!k) {
    const m = m0;
    k = crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: enc.encode("coach-data-v1"), info: enc.encode(accountId) },
      m,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    if (perSecret.size >= MAX_CACHED_ACCOUNTS) perSecret.clear();
    perSecret.set(accountId, k);
  }
  return k;
}

const aad = (purpose: Purpose, accountId: string) => enc.encode(`${purpose}|${accountId}`);

export async function encryptText(secret: string | undefined, accountId: string, purpose: Purpose, text: string): Promise<string> {
  const key = await accountKey(secret, accountId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(purpose, accountId) }, key, enc.encode(text)),
  );
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return PREFIX + b64url(out);
}

export class DecryptError extends Error {
  constructor() {
    super("could not decrypt");
    this.name = "DecryptError";
  }
}

export async function decryptText(secret: string | undefined, accountId: string, purpose: Purpose, stored: string): Promise<string> {
  if (!stored.startsWith(PREFIX)) throw new DecryptError();
  let bytes: Uint8Array;
  try {
    bytes = b64urlDecode(stored.slice(PREFIX.length));
  } catch {
    throw new DecryptError();
  }
  if (bytes.length < 12 + 16) throw new DecryptError();
  const key = await accountKey(secret, accountId);
  try {
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: aad(purpose, accountId) },
      key,
      bytes.slice(12),
    );
    return dec.decode(pt);
  } catch {
    throw new DecryptError();
  }
}

/** JSON in, encrypted text out (journal bodies are small JSON objects). */
export async function encryptJson(secret: string | undefined, accountId: string, purpose: Purpose, value: unknown): Promise<string> {
  return encryptText(secret, accountId, purpose, JSON.stringify(value));
}

export async function decryptJson<T>(secret: string | undefined, accountId: string, purpose: Purpose, stored: string): Promise<T> {
  return JSON.parse(await decryptText(secret, accountId, purpose, stored)) as T;
}
