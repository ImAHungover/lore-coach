// Reminder emails (plan §2 Cron, slice C9): every run of the 15-minute cron sends the reminders that are due, to
// confirmed addresses only, at most MAX_PER_RUN per run. Each reminder is claimed first (next_at moved on with a
// compare-and-set), then sent: two overlapping runs never send the same reminder twice; a send that fails is not
// retried (one missed reminder rather than a flood). A reminder more than LATE_MS overdue (the cron didn't run) is
// skipped and moved on: a gratitude reminder for 20:00 doesn't arrive the next morning. One reminder that fails
// (unreadable text, a database error) is logged by kind only and doesn't stop the others.
//
// Scale: at most MAX_PER_RUN emails per 15 minutes, sent CONCURRENCY at a time, i.e. 96 runs × MAX_PER_RUN a day.
// Reminders over the cap wait for the next run (and are skipped once LATE_MS late); raise the cap when the number of
// reminder emails a day gets near it (plan §8 C9). Each email costs up to 4 D1 queries (claim, hash refresh after a
// key change, last_sent_at), so 100 stays well under D1's 1000 queries per invocation.
import { decryptText, DecryptError } from "./crypt";
import { sha256Hex } from "./crypto";
import { logReason } from "./errors";
import { translator, type Lang, isLang } from "./i18n";
import { todayIn } from "./journal";
import { appOrigin, sendMail } from "./mail";
import { dayOf } from "./programme";
import { programmeById, taskOf } from "./programme-data";
import { REMINDER_META, isKind, type Kind } from "./reminder-kinds";
import { unsubscribeToken } from "./reminder-email";
import { nextSendAt } from "./schedule";

export const MAX_PER_RUN = 100;
const CONCURRENCY = 10;
export const LATE_MS = 3 * 3_600_000;

type Due = {
  id: string;
  account_id: string;
  kind: string;
  label: string | null;
  days: number;
  time_local: string;
  next_at: number;
  lang: string;
  time_zone: string;
  email_enc: string;
  unsubscribe_hash: string;
  programme: string | null;
  started_on: string | null;
  stopped_at: number | null;
  finished_at: number | null;
};

function decrypt(env: Env, accountId: string, purpose: "email" | "reminder", value: string): Promise<string | null> {
  return decryptText(env.COACH_DATA_KEY, accountId, purpose, value).catch((e) => {
    if (e instanceof DecryptError) {
      console.error("decrypt failed", purpose);
      return null;
    }
    throw e;
  });
}

/** Today's day and task of the reminder's programme, when it runs; null otherwise (nothing to remind of). */
function programmeDay(r: Due, today: string, lang: Lang) {
  const p = programmeById(r.programme ?? "");
  if (!p || !r.started_on || r.stopped_at || r.finished_at) return null;
  const day = dayOf(r.started_on, today);
  if (day > p.days) return null;
  const task = taskOf(p, lang, day);
  return task ? { p, day, task } : null;
}

/** Builds one reminder email; null when there is nothing to send (programme not running, unreadable text). */
async function message(env: Env, r: Due & { kind: Kind }, lang: Lang, today: string, unsubscribeUrl: string) {
  const t = translator(lang);
  const origin = appOrigin(env);
  const meta = REMINDER_META[r.kind];
  const lines: string[] = [];
  let path = meta.path;
  let subject = t(meta.name);
  if (r.kind === "custom") {
    const text = r.label ? await decrypt(env, r.account_id, "reminder", r.label) : null;
    let label: unknown = null;
    try {
      label = text === null ? null : JSON.parse(text);
    } catch {
      console.error("reminder label unreadable");
    }
    if (typeof label !== "string") return null;
    lines.push(label);
  } else if (r.kind === "programme") {
    const p = programmeDay(r, today, lang);
    if (!p) return null;
    lines.push(`${t("mail.reminder.day").replace("{day}", String(p.day))} ${p.task}`, "", t("mail.reminder.why"), "", t(p.p.name)); // the name and link stay low: inbox previews show the first lines
    path = `/programme/${p.p.slug}`;
    subject = t("mail.reminder.programme"); // neutral: a programme's name ("Emotions") would show in the inbox (owner, 2026-12-24)
  } else {
    lines.push(t(meta.what));
  }
  lines.push("", `${origin}${path}`, "", "—", ...(r.kind === "programme" ? [] : [t("mail.reminder.why")]), `${t("mail.reminder.change")} ${origin}/reminders`, `${t("mail.reminder.unsubscribe")} ${unsubscribeUrl}`, `${t("mail.reminder.notTherapy")} ${origin}/help`);
  return { subject: `Coach: ${subject}`, text: lines.join("\n") };
}

/**
 * One-click unsubscribe headers (RFC 2369, RFC 8058). Cloudflare accepts only https links here and rejects the whole
 * email otherwise, so on a plain-http origin (local development) they are left out; the link is in the text anyway.
 */
export function unsubscribeHeaders(url: string): Record<string, string> | null {
  return url.startsWith("https://") ? { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : null;
}

export async function runReminders(env: Env, nowMs = Date.now()): Promise<{ sent: number; skipped: number }> {
  const db = env.DB;
  const due = (
    await db
      .prepare(
        `SELECT r.id, r.account_id, r.kind, r.label, r.days, r.time_local, r.next_at, a.lang, a.time_zone, e.email_enc,
                e.unsubscribe_hash, COALESCE(r.programme, 'start-4w@1') AS programme, p.started_on, p.stopped_at, p.finished_at
         FROM reminders r
         JOIN accounts a ON a.account_id = r.account_id
         JOIN reminder_email e ON e.account_id = r.account_id AND e.verified_at IS NOT NULL
         LEFT JOIN programmes p ON p.account_id = r.account_id AND p.programme = COALESCE(r.programme, 'start-4w@1') -- NULL: written before R2a
         WHERE r.enabled = 1 AND r.email = 1 AND r.next_at IS NOT NULL AND r.next_at <= ?
         ORDER BY r.next_at LIMIT ?`,
      )
      .bind(nowMs, MAX_PER_RUN)
      .all<Due>()
  ).results;
  let sent = 0;
  let skipped = 0;
  for (let i = 0; i < due.length; i += CONCURRENCY) {
    const results = await Promise.all(
      due.slice(i, i + CONCURRENCY).map((r) =>
        sendOne(env, r, nowMs).catch((e) => {
          console.error("reminder failed", r.kind, ...logReason(e));
          return false;
        }),
      ),
    );
    for (const ok of results) ok ? sent++ : skipped++;
  }
  return { sent, skipped };
}

/** Claims one due reminder, moves it on and sends it. True when an email went out. */
async function sendOne(env: Env, r: Due, nowMs: number): Promise<boolean> {
  const db = env.DB;
  // The retake moves on 3 months from the date just due; the others to their next day after now.
  const dueDate = todayIn(r.time_zone, r.next_at);
  const next = nextSendAt({ kind: isKind(r.kind) ? r.kind : "custom", days: r.days, time: r.time_local }, r.time_zone, Math.max(nowMs, r.next_at), r.kind === "big5_retake" ? dueDate : null);
  const claimed = await db
    .prepare("UPDATE reminders SET next_at = ? WHERE id = ? AND next_at = ? AND email = 1")
    .bind(next, r.id, r.next_at)
    .run();
  if (claimed.meta.changes !== 1) return false; // another run has it
  if (!isKind(r.kind) || nowMs - r.next_at > LATE_MS) return false;
  const lang: Lang = isLang(r.lang) ? r.lang : "en";
  const to = await decrypt(env, r.account_id, "email", r.email_enc);
  const token = await unsubscribeToken(env, r.account_id);
  // The stored hash follows the current key: after COACH_COOKIE_KEY is changed, the link in this email still works.
  const hash = await sha256Hex(token);
  if (hash !== r.unsubscribe_hash) {
    await db.prepare("UPDATE reminder_email SET unsubscribe_hash = ? WHERE account_id = ?").bind(hash, r.account_id).run();
  }
  const unsubscribeUrl = `${appOrigin(env)}/email/unsubscribe?t=${token}`;
  const m = to ? await message(env, r as Due & { kind: Kind }, lang, todayIn(r.time_zone, nowMs), unsubscribeUrl) : null;
  if (!to || !m) return false;
  const headers = unsubscribeHeaders(unsubscribeUrl);
  if (!(await sendMail(env, { to, ...m, ...(headers ? { headers } : {}) }))) return false;
  await db.prepare("UPDATE reminders SET last_sent_at = ? WHERE id = ?").bind(nowMs, r.id).run();
  return true;
}
