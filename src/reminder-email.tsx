// The reminder email address (plan §1 Reminders, §3 reminder_email; slice C9). Stored encrypted (purpose "email").
// Nothing is sent to an address until its owner opens the link in the confirmation email (double opt-in); every
// reminder email has a one-click unsubscribe link (RFC 8058) that needs no sign-in.
//
// - Confirmation: a random token in the link; only its SHA-256 is stored, for 24 hours. At most one confirmation
//   email per account every 10 minutes and 5 a day, counted in confirm_sends (so removing the address or sending in
//   parallel doesn't reset it). The link opens a page with a button (mail scanners that open links don't confirm
//   anything). An address never confirmed is deleted a day after its link expired (src/cron.ts).
// - Unsubscribe: the token is an HMAC of the account ID (so the cron can put it in every email without storing it);
//   its SHA-256 is stored to find the account. Unsubscribing deletes the address and turns email off for every
//   reminder. Unknown tokens get the same page: nothing tells whether an address was signed up.
import { MisconfiguredError } from "./errors";
import { Hono, type Context } from "hono";
import { hmac, randomToken, sha256Hex } from "./crypto";
import { encryptText } from "./crypt";
import { field, openText } from "./forms";
import type { AppEnv } from "./http";
import { translator, type Lang } from "./i18n";
import { Layout } from "./layout";
import { appOrigin, sendMail } from "./mail";
import { recomputeAccount } from "./schedule";
import { checkFormToken, formToken, requireAccount, sameOrigin, type Account } from "./session";

export const CONFIRM_VALID_MS = 24 * 3_600_000;
export const RESEND_AFTER_MS = 10 * 60_000;
export const MAX_CONFIRMS_PER_DAY = 5;
export const DAY_MS = 24 * 3_600_000;
export const MAX_EMAIL = 254;
const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

export function validEmail(s: string): boolean {
  return s.length <= MAX_EMAIL && EMAIL.test(s);
}

/** The unsubscribe token of an account: the same in every email, never stored (only its hash). */
export function unsubscribeToken(env: Env, accountId: string): Promise<string> {
  if (!env.COACH_COOKIE_KEY) throw new MisconfiguredError("COACH_COOKIE_KEY is not set");
  return hmac(env.COACH_COOKIE_KEY, "unsubscribe-v1", accountId);
}

export type EmailState = { state: "none" } | { state: "pending" | "expired" | "verified" | "unreadable"; email: string; sentAt: number | null };

type Row = { email_enc: string; verified_at: number | null; verify_expires_at: number | null };

/** The account's address as the reminders page shows it. */
export async function emailState(c: Context<AppEnv>, account: Account): Promise<EmailState> {
  const row = await c.env.DB.prepare("SELECT email_enc, verified_at, verify_expires_at FROM reminder_email WHERE account_id = ?")
    .bind(account.account_id)
    .first<Row>();
  if (!row) return { state: "none" };
  const email = await openText(c, account, "email", row.email_enc);
  const sentAt = row.verify_expires_at ? row.verify_expires_at - CONFIRM_VALID_MS : null;
  if (email === "unreadable") return { state: "unreadable", email: "", sentAt };
  if (row.verified_at) return { state: "verified", email, sentAt };
  return { state: row.verify_expires_at && row.verify_expires_at > Date.now() ? "pending" : "expired", email, sentAt };
}

// ---- signed in: set, resend, remove ----

export const reminderEmail = new Hono<AppEnv>();
reminderEmail.use("*", requireAccount);

async function guard(c: Context<AppEnv>): Promise<FormData | Response> {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return c.redirect("/reminders?email=stale", 303);
  return form;
}

function confirmMail(lang: Lang, link: string) {
  const t = translator(lang);
  return {
    subject: t("mail.confirm.subject"),
    text: [t("mail.confirm.body"), "", link, "", t("mail.confirm.notYou"), "", "Lore Dungeon Coach"].join("\n"),
  };
}

reminderEmail.post("/", async (c) => {
  const form = await guard(c);
  if (form instanceof Response) return form;
  const account = c.get("account") as Account;
  const email = field(form, "email");
  if (!validEmail(email)) return c.redirect("/reminders?email=invalid#email", 303);
  const db = c.env.DB;
  const now = Date.now();
  const row = await db.prepare("SELECT email_enc, verified_at, verify_expires_at FROM reminder_email WHERE account_id = ?")
    .bind(account.account_id)
    .first<Row>();
  if (row) {
    const current = await openText(c, account, "email", row.email_enc);
    // The same confirmed address again: nothing to do.
    if (row.verified_at && current !== "unreadable" && current.toLowerCase() === email.toLowerCase()) return c.redirect("/reminders?email=same#email", 303);
  }
  // One confirmation email per 10 minutes and 5 a day, whichever address: reserved in one statement, so parallel
  // requests can't both get through. A send that then fails still counts (no retry loop against a bad address).
  const reserved = await db
    .prepare(
      `INSERT INTO confirm_sends (account_id, sent_at)
       SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM confirm_sends WHERE account_id = ?1 AND sent_at > ?3)
         AND (SELECT COUNT(*) FROM confirm_sends WHERE account_id = ?1 AND sent_at > ?4) < ?5`,
    )
    .bind(account.account_id, now, now - RESEND_AFTER_MS, now - DAY_MS, MAX_CONFIRMS_PER_DAY)
    .run();
  if (reserved.meta.changes !== 1) return c.redirect("/reminders?email=wait#email", 303);
  const token = randomToken(32);
  const link = `${appOrigin(c.env)}/email/confirm?t=${token}`;
  const sent = await sendMail(c.env, { to: email, ...confirmMail(account.lang, link) });
  if (!sent) return c.redirect("/reminders?email=failed#email", 303);
  const enc = await encryptText(c.env.COACH_DATA_KEY, account.account_id, "email", email);
  const unsub = await sha256Hex(await unsubscribeToken(c.env, account.account_id));
  // A new address (or a pending one sent again) starts unconfirmed: no reminder goes out until the link is opened.
  await db.batch([
    db
      .prepare(
        `INSERT INTO reminder_email (account_id, email_enc, verified_at, verify_hash, verify_expires_at, unsubscribe_hash)
         VALUES (?, ?, NULL, ?, ?, ?)
         ON CONFLICT (account_id) DO UPDATE SET email_enc = excluded.email_enc, verified_at = NULL,
           verify_hash = excluded.verify_hash, verify_expires_at = excluded.verify_expires_at,
           unsubscribe_hash = excluded.unsubscribe_hash`,
      )
      .bind(account.account_id, enc, await sha256Hex(token), now + CONFIRM_VALID_MS, unsub),
    db.prepare("UPDATE reminders SET next_at = NULL WHERE account_id = ?").bind(account.account_id),
  ]);
  return c.redirect("/reminders?email=sent#email", 303);
});

reminderEmail.post("/delete", async (c) => {
  const form = await guard(c);
  if (form instanceof Response) return form;
  const account = c.get("account") as Account;
  await removeAddress(c.env.DB, account.account_id);
  return c.redirect("/reminders?email=removed#email", 303);
});

/** Deletes the address and turns email off for every reminder of the account. */
async function removeAddress(db: D1Database, accountId: string): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM reminder_email WHERE account_id = ?").bind(accountId),
    db.prepare("UPDATE reminders SET email = 0, next_at = NULL WHERE account_id = ?").bind(accountId),
  ]);
}

// ---- links in emails: no sign-in ----

export const emailLinks = new Hono<AppEnv>();

function linkPage(c: Context<AppEnv>, title: string, body: string, form?: { action: string; token: string; button: string; path?: string }, status: 200 | 400 = 200) {
  const lang = c.get("lang");
  const t = translator(lang);
  return c.html(
    <Layout lang={lang} t={t} title={title} path={form?.path ?? "/"}>
      <h1>{title}</h1>
      <p>{body}</p>
      {form ? (
        <form method="post" action={form.action}>
          <input type="hidden" name="t" value={form.token} />
          <button class="button" type="submit">
            {form.button}
          </button>
        </form>
      ) : (
        <p>
          <a href="/reminders">{t("mail.page.toReminders")}</a>
        </p>
      )}
    </Layout>,
    status,
  );
}

emailLinks.get("/confirm", (c) => {
  const t = translator(c.get("lang"));
  const token = c.req.query("t") ?? "";
  if (!TOKEN.test(token)) return linkPage(c, t("mail.page.confirmTitle"), t("mail.page.confirmBad"), undefined, 400);
  return linkPage(c, t("mail.page.confirmTitle"), t("mail.page.confirmAsk"), { action: "/email/confirm", token, button: t("mail.page.confirmButton"), path: `/email/confirm?t=${token}` });
});

emailLinks.post("/confirm", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const t = translator(c.get("lang"));
  const form = await c.req.formData();
  const token = form.get("t");
  if (typeof token !== "string" || !TOKEN.test(token)) return linkPage(c, t("mail.page.confirmTitle"), t("mail.page.confirmBad"), undefined, 400);
  const now = Date.now();
  const row = await c.env.DB.prepare(
    `UPDATE reminder_email SET verified_at = ?, verify_hash = NULL, verify_expires_at = NULL
     WHERE verify_hash = ? AND verify_expires_at > ? RETURNING account_id`,
  )
    .bind(now, await sha256Hex(token), now)
    .first<{ account_id: string }>();
  if (!row) return linkPage(c, t("mail.page.confirmTitle"), t("mail.page.confirmBad"), undefined, 400);
  await recomputeAccount(c.env.DB, row.account_id, now);
  return linkPage(c, t("mail.page.confirmTitle"), t("mail.page.confirmed"));
});

emailLinks.get("/unsubscribe", (c) => {
  const t = translator(c.get("lang"));
  const token = c.req.query("t") ?? "";
  if (!TOKEN.test(token)) return linkPage(c, t("mail.page.unsubTitle"), t("mail.page.unsubDone"));
  return linkPage(c, t("mail.page.unsubTitle"), t("mail.page.unsubAsk"), { action: `/email/unsubscribe?t=${token}`, token, button: t("mail.page.unsubButton"), path: `/email/unsubscribe?t=${token}` });
});

// One-click unsubscribe (RFC 8058): mail providers POST "List-Unsubscribe=One-Click" to the link from their own
// servers, so there is no origin or form token to check. The token itself is the authority, and the only thing it
// can do is stop emails.
emailLinks.post("/unsubscribe", async (c) => {
  const t = translator(c.get("lang"));
  let token = c.req.query("t") ?? "";
  if (!TOKEN.test(token)) {
    const form = await c.req.formData().catch(() => null);
    const v = form?.get("t");
    token = typeof v === "string" ? v : "";
  }
  if (TOKEN.test(token)) {
    const row = await c.env.DB.prepare("SELECT account_id FROM reminder_email WHERE unsubscribe_hash = ?")
      .bind(await sha256Hex(token))
      .first<{ account_id: string }>();
    if (row) await removeAddress(c.env.DB, row.account_id);
  }
  return linkPage(c, t("mail.page.unsubTitle"), t("mail.page.unsubDone"));
});

