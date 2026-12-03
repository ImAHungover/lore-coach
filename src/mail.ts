// Sending email (plan §1 Reminders, slice C9; Q1 decided 2026-12-03: Cloudflare Email Sending on Workers Paid).
// Plain text only: no tracking pixels, no remote images, no links other than Coach's own. Never logs an address or
// a message: only that a send failed and the binding's error code.

export type Mail = { to: string; subject: string; text: string; headers?: Record<string, string> };
type Sender = (env: Env, mail: Mail) => Promise<void>;

const cloudflare: Sender = async (env, mail) => {
  await env.EMAIL.send({
    from: { email: env.MAIL_FROM, name: "Lore Dungeon Coach" },
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    ...(mail.headers ? { headers: mail.headers } : {}),
  });
};

let sender: Sender = cloudflare;

/** Tests swap the sender to see what would be sent; null puts the real one back. */
export function setSenderForTests(s: Sender | null): void {
  sender = s ?? cloudflare;
}

/** Sends one email. False when it failed (logged with the error code only). */
export async function sendMail(env: Env, mail: Mail): Promise<boolean> {
  if (!originOk(env)) {
    console.error("mail not sent: APP_ORIGIN must be https");
    return false;
  }
  try {
    await sender(env, mail);
    return true;
  } catch (e) {
    const code = typeof (e as { code?: unknown })?.code === "string" ? (e as { code: string }).code : e instanceof Error ? e.name : "unknown";
    console.error("mail send failed", code.slice(0, 40));
    return false;
  }
}

/**
 * Links in emails must point at the real Coach: https, or http://localhost while developing (the dev sign-in stub,
 * or signing in against Lore Online's local service). A production Worker left with a localhost origin sends nothing.
 */
function originOk(env: Env): boolean {
  const origin = appOrigin(env);
  if (origin.startsWith("https://")) return true;
  const local = (u: string) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(u);
  return local(origin) && (env.DEV_AUTH === "true" || local(String(env.LORE_ONLINE_URL)));
}

/** Coach's address for links in emails (the cron has no request to take it from). */
export function appOrigin(env: Env): string {
  return String(env.APP_ORIGIN || "").replace(/\/+$/, "");
}
