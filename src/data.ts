// Coach data rights (plan §1 "My data", GDPR Art. 15/17/20): everything Coach holds for one account, and deleting it.
import { decryptJson, decryptText, DecryptError, type Purpose } from "./crypt";

/** Every table that holds account data, child tables first. accounts is last (its delete cascades to the rest). */
/** The shield's parts in the order they are stored (src/shield-data.ts PART_KEYS). */
const SHIELD_PARTS = ["values", "strengths", "quarter", "proud"];

export const ACCOUNT_TABLES = [
  "sessions",
  "big5_results",
  "gratitude_entries",
  "thought_records",
  "programme_catchups",
  "programmes",
  "reminder_email",
  "reminders",
  "confirm_sends",
  "value_checks",
  "value_choices",
  "goal_checks",
  "goals",
  "shield_snapshots",
  "shield",
  "accounts",
] as const;

/**
 * Turns an encrypted column back into the user's text for the export (src/crypt.ts). Required, so an export can
 * never hand out ciphertext as if it were the user's text. A single value that does not decrypt (wrong key after a
 * restore, corruption) becomes { unreadable: true } so the rest of the export still works; a missing key still fails.
 */
export type Decrypt = (accountId: string, purpose: Purpose, value: string) => Promise<unknown>;

/** The real one: journal and thought bodies are JSON, the email is text. */
export function decryptWith(secret: string | undefined): Decrypt {
  return async (accountId, purpose, value) => {
    try {
      return purpose === "email" ? await decryptText(secret, accountId, purpose, value) : await decryptJson(secret, accountId, purpose, value);
    } catch (e) {
      if (e instanceof DecryptError || e instanceof SyntaxError) {
        console.error("decrypt failed", purpose); // fixed text, no ids: many at once mean a wrong COACH_DATA_KEY
        return UNREADABLE;
      }
      throw e;
    }
  };
}

export const UNREADABLE = { unreadable: true } as const;

export type Export = {
  format: "lore-dungeon-coach-export";
  /** 2 since R2a: `programme` (one) became `programmes` (one per programme). */
  version: 2;
  exportedAt: string;
  account: Record<string, unknown> | null;
  big5Results: Record<string, unknown>[];
  gratitudeEntries: Record<string, unknown>[];
  thoughtRecords: Record<string, unknown>[];
  programmes: Record<string, unknown>[];
  reminderEmail: Record<string, unknown> | null;
  reminders: Record<string, unknown>[];
  /** The values picked (C12): the list's key or own1/own2, the place, the note, an own value's name. */
  values: Record<string, unknown>[];
  /** The weekly "How much did I live by this?" scores (C12). */
  valueChecks: Record<string, unknown>[];
  /** Quarterly goals (C13): the quarter, the values it serves (a list), the texts, and the review. */
  goals: Record<string, unknown>[];
  /** Weekly goal checks (C13): the goal, the week's Monday, progress 0–100 and the optional line. */
  goalChecks: Record<string, unknown>[];
  /** The shield (C14): each part's symbol and colour, the motto and the "proud" lines. */
  shield: Record<string, unknown> | null;
  /** Kept shields (C14): one frozen copy per quarter, as it was shown. */
  shieldSnapshots: Record<string, unknown>[];
  /** Weekly catch-ups in programmes (R2b): the programme, its run's start date, the week and the answers. */
  programmeCatchups: Record<string, unknown>[];
  /** When confirmation emails were sent (the last 24 hours; kept for the sending limit). */
  confirmationEmailsSent: string[];
  /** Sign-in sessions: only how many and when, never the session hashes. */
  sessions: { createdAt: string; lastSeenAt: string }[];
};

const iso = (ms: unknown) => (typeof ms === "number" && ms > 0 ? new Date(ms).toISOString() : null);

export async function exportData(db: D1Database, accountId: string, decrypt: Decrypt): Promise<Export> {
  const all = async (sql: string) => (await db.prepare(sql).bind(accountId).all<Record<string, unknown>>()).results;
  const [accounts, big5, gratitude, thoughts, programmes, emails, reminders, sessions, confirms, valueRows, checkRows, goalRows, goalCheckRows, shieldRows, snapshotRows, catchupRows] = await Promise.all([
    all("SELECT * FROM accounts WHERE account_id = ?"),
    all("SELECT * FROM big5_results WHERE account_id = ? ORDER BY taken_at"),
    all("SELECT * FROM gratitude_entries WHERE account_id = ? ORDER BY entry_date"),
    all("SELECT * FROM thought_records WHERE account_id = ? ORDER BY created_at"),
    all("SELECT * FROM programmes WHERE account_id = ?"),
    all("SELECT * FROM reminder_email WHERE account_id = ?"),
    all("SELECT * FROM reminders WHERE account_id = ? ORDER BY id"),
    all("SELECT created_at, last_seen_at FROM sessions WHERE account_id = ? ORDER BY created_at"),
    all("SELECT sent_at FROM confirm_sends WHERE account_id = ? ORDER BY sent_at"),
    all("SELECT * FROM value_choices WHERE account_id = ? ORDER BY rank, slot"),
    all("SELECT * FROM value_checks WHERE account_id = ? ORDER BY week, slot"),
    all("SELECT * FROM goals WHERE account_id = ? ORDER BY quarter, created_at, id"),
    all("SELECT * FROM goal_checks WHERE account_id = ? ORDER BY week, goal_id"),
    all("SELECT * FROM shield WHERE account_id = ?"),
    all("SELECT * FROM shield_snapshots WHERE account_id = ? ORDER BY quarter"),
    all("SELECT * FROM programme_catchups WHERE account_id = ? ORDER BY programme, run_started_on, week"),
  ]);
  const sh = shieldRows[0];
  const a = accounts[0];
  const e = emails[0];
  return {
    format: "lore-dungeon-coach-export",
    version: 2,
    exportedAt: new Date().toISOString(),
    account: a
      ? {
          accountId: a.account_id,
          name: a.name,
          language: a.lang,
          timeZone: a.time_zone,
          consentVersion: a.consent_version,
          consentGivenAt: iso(a.consent_at),
          createdAt: iso(a.created_at),
          signInsValidAfter: typeof a.sva_s === "number" && a.sva_s > 0 ? iso(a.sva_s * 1000) : null,
        }
      : null,
    big5Results: big5.map((r) => ({
      id: r.id,
      takenAt: iso(r.taken_at),
      language: r.lang,
      itemSet: r.item_set,
      answers: safeJson(r.answers),
      scores: {
        extraversion: r.extraversion,
        agreeableness: r.agreeableness,
        conscientiousness: r.conscientiousness,
        emotionalStability: r.emotional_stability,
        intellect: r.intellect,
      },
    })),
    gratitudeEntries: await Promise.all(
      gratitude.map(async (r) => ({
        id: r.id,
        date: r.entry_date,
        entry: await decrypt(accountId, "gratitude", String(r.body_enc)),
        createdAt: iso(r.created_at),
        updatedAt: iso(r.updated_at),
      })),
    ),
    thoughtRecords: await Promise.all(
      thoughts.map(async (r) => ({
        id: r.id,
        record: await decrypt(accountId, "thought", String(r.body_enc)),
        moodBefore: r.mood_before,
        moodAfter: r.mood_after,
        createdAt: iso(r.created_at),
        updatedAt: iso(r.updated_at),
      })),
    ),
    programmes: programmes.map((p) => ({
      programme: p.programme,
      startedOn: p.started_on,
      daysDoneMask: p.done_days,
      finishedAt: iso(p.finished_at),
      stoppedAt: iso(p.stopped_at),
    })),
    reminderEmail: e
      ? {
          email: await decrypt(accountId, "email", String(e.email_enc)),
          verifiedAt: iso(e.verified_at),
          confirmLinkExpiresAt: iso(e.verify_expires_at),
        }
      : null,
    reminders: await Promise.all(
      reminders.map(async (r) => ({
      id: r.id,
      kind: r.kind,
      label: typeof r.label === "string" ? await decrypt(accountId, "reminder", r.label) : null,
      daysMask: r.days,
      everyMonths: r.every_months,
      programme: r.programme,
      time: r.time_local,
      byEmail: r.email === 1,
      enabled: r.enabled === 1,
      nextAt: iso(r.next_at),
      lastSentAt: iso(r.last_sent_at),
      })),
    ),
    values: await Promise.all(
      valueRows.map(async (r) => {
        const body = await decrypt(accountId, "value", String(r.body_enc));
        const b = body && typeof body === "object" && !("unreadable" in body) ? (body as { note?: unknown; name?: unknown }) : null;
        return {
          value: r.slot,
          place: r.rank,
          ...(b ? { ownName: b.name ? b.name : null, note: b.note ?? "" } : { entry: body }),
          createdAt: iso(r.created_at),
          updatedAt: iso(r.updated_at),
        };
      }),
    ),
    valueChecks: checkRows.map((r) => ({ week: r.week, value: r.slot, score: r.score, checkedAt: iso(r.checked_at) })),
    goals: await Promise.all(
      goalRows.map(async (r) => {
        const body = await decrypt(accountId, "goal", String(r.body_enc));
        const b = body && typeof body === "object" && !("unreadable" in body) ? (body as Record<string, unknown>) : null;
        const review = typeof r.review_enc === "string" ? await decrypt(accountId, "goal", r.review_enc) : null;
        const rv = review && typeof review === "object" && !("unreadable" in review) ? (review as Record<string, unknown>) : null;
        return {
          id: r.id,
          quarter: r.quarter,
          values: typeof r.value_slot === "string" ? r.value_slot.split(" ").filter(Boolean) : [],
          ...(b ? { what: b.what ?? "", why: b.why ?? "", if: b.when ?? "", then: b.then ?? "" } : { entry: body }),
          outcome: r.outcome ?? null,
          nextStep: r.next_step ?? null,
          ...(review === null ? { whatHelped: null } : rv ? { whatHelped: rv.helped ?? "" } : { whatHelped: review }),
          reviewedAt: iso(r.reviewed_at),
          carriedFrom: r.carried_from ?? null,
          createdAt: iso(r.created_at),
          updatedAt: iso(r.updated_at),
        };
      }),
    ),
    goalChecks: await Promise.all(
      goalCheckRows.map(async (r) => ({
        goal: r.goal_id,
        week: r.week,
        progress: r.progress,
        note: typeof r.note_enc === "string" ? await decrypt(accountId, "goal", r.note_enc) : null,
        checkedAt: iso(r.checked_at),
      })),
    ),
    shield: sh
      ? await (async () => {
          const body = await decrypt(accountId, "shield", String(sh.body_enc));
          const b = body && typeof body === "object" && !("unreadable" in body) ? (body as Record<string, unknown>) : null;
          const parts = safeJson(sh.parts);
          return {
            parts: Array.isArray(parts)
              ? parts.map((p, i) => ({ part: SHIELD_PARTS[i] ?? String(i), symbol: (p as Record<string, unknown>)?.sym ?? null, colour: (p as Record<string, unknown>)?.tint ?? null }))
              : parts,
            ...(b ? { motto: b.motto ?? "", proud: b.proud ?? [] } : { entry: body }),
            createdAt: iso(sh.created_at),
            updatedAt: iso(sh.updated_at),
          };
        })()
      : null,
    shieldSnapshots: await Promise.all(
      snapshotRows.map(async (r) => ({ quarter: r.quarter, keptAt: iso(r.kept_at), shield: await decrypt(accountId, "shield", String(r.data_enc)) })),
    ),
    programmeCatchups: await Promise.all(
      catchupRows.map(async (r) => ({
        programme: r.programme,
        runStartedOn: r.run_started_on,
        week: r.week,
        answers: await decrypt(accountId, "catchup", String(r.body_enc)),
        createdAt: iso(r.created_at),
        updatedAt: iso(r.updated_at),
      })),
    ),
    confirmationEmailsSent: confirms.map((r) => iso(r.sent_at) ?? ""),
    sessions: sessions.map((s) => ({ createdAt: iso(s.created_at) ?? "", lastSeenAt: iso(s.last_seen_at) ?? "" })),
  };
}

function safeJson(v: unknown): unknown {
  try {
    return JSON.parse(String(v));
  } catch {
    return v;
  }
}

/**
 * Deletes every Coach row for the account (Art. 17). One statement: the accounts row cascades to every other table
 * (foreign keys are on in D1). Then checks that nothing is left; throws if anything is, so a caller never reports
 * "deleted" (or answers Lore Online 2xx) while data remains. An account that doesn't exist counts as deleted.
 */
export async function deleteCoachData(db: D1Database, accountId: string): Promise<void> {
  await db.batch([
    // Explicit deletes first, so a missing cascade could never leave rows behind.
    ...ACCOUNT_TABLES.map((t) => db.prepare(`DELETE FROM ${t} WHERE account_id = ?`).bind(accountId)),
  ]);
  const left = await remainingRows(db, accountId);
  if (left > 0) throw new Error("coach data delete incomplete");
}

export async function remainingRows(db: D1Database, accountId: string): Promise<number> {
  const counts = await db.batch(
    ACCOUNT_TABLES.map((t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE account_id = ?`).bind(accountId)),
  );
  return counts.reduce((sum, r) => sum + Number((r.results[0] as { n: number } | undefined)?.n ?? 0), 0);
}
