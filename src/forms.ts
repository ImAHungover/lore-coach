// Shared pieces for pages where people write free text (journal C5, thought record C6): reading form fields the way
// browsers count them, opening encrypted bodies without one bad row taking a page down, and not losing typed text
// silently when the session ends before a save.
import type { Context, MiddlewareHandler } from "hono";
import { decryptJson, decryptText, DecryptError, type Purpose } from "./crypt";
import type { AppEnv } from "./http";
import { requireAccount, type Account } from "./session";

/** Browsers send textarea line breaks as CRLF but maxlength counts each as one character: count them the same way. */
export function field(form: FormData, k: string): string {
  const v = form.get(k);
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : "";
}

/**
 * Decrypts a stored body. One that can't be decrypted (wrong key after a restore, corruption) is "unreadable" and
 * logged with a fixed line (no ids, no text; many at once mean a wrong COACH_DATA_KEY). A missing key still throws.
 */
export async function openBody<T>(c: Context<AppEnv>, account: Account, purpose: Purpose, bodyEnc: string): Promise<T | "unreadable"> {
  try {
    return await decryptJson<T>(c.env.COACH_DATA_KEY, account.account_id, purpose, bodyEnc);
  } catch (e) {
    if (e instanceof DecryptError || e instanceof SyntaxError) {
      console.error("decrypt failed", purpose);
      return "unreadable";
    }
    throw e;
  }
}

/** Like openBody, for a value stored as plain encrypted text (the reminder email address). */
export async function openText(c: Context<AppEnv>, account: Account, purpose: Purpose, enc: string): Promise<string | "unreadable"> {
  try {
    return await decryptText(c.env.COACH_DATA_KEY, account.account_id, purpose, enc);
  } catch (e) {
    if (e instanceof DecryptError) {
      console.error("decrypt failed", purpose);
      return "unreadable";
    }
    throw e;
  }
}

/**
 * requireAccount, plus: a POST that arrives after the session ended goes to sign-in, and afterwards `next` decides
 * where the user lands. `next(path)` returns the page to come back to, with "?interrupted=1" when typed text was lost.
 */
export function requireAccountForWriting(next: (path: string) => string): MiddlewareHandler<AppEnv> {
  return async (c, nextHandler) => {
    if (!c.get("account") && c.req.method === "POST") {
      const q = new URLSearchParams({ next: next(new URL(c.req.url).pathname) });
      if (c.get("sessionExpired")) q.set("silent", "1");
      return c.redirect(`/auth/sign-in?${q}`, 303);
    }
    return requireAccount(c, nextHandler);
  };
}
