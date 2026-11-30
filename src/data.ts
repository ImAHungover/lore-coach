// Coach data rights (plan §1 "My data", GDPR Art. 15/17/20): everything Coach holds for one account, and deleting it.

/** Every table that holds account data, child tables first. accounts is last (its delete cascades to the rest). */
export const ACCOUNT_TABLES = [
  "sessions",
  "big5_results",
  "gratitude_entries",
  "thought_records",
  "programmes",
  "reminder_email",
  "reminders",
  "accounts",
] as const;

/**
 * Turns an encrypted column back into text for the export. C5 brings the encryption (plan §2); until then no
 * page writes *_enc columns. Callers must pass a Decrypt on purpose (no default), and the interim one refuses real
 * ciphertext ("v1:…"), so an export can never hand out ciphertext as if it were the user's text.
 */
export type Decrypt = (accountId: string, value: string) => Promise<unknown>;
export const noDecryptionYet: Decrypt = async (_id, value) => {
  if (value.startsWith("v1:")) throw new Error("encrypted data needs the C5 decryption");
  return value;
};

export type Export = {
  format: "lore-dungeon-coach-export";
  version: 1;
  exportedAt: string;
  account: Record<string, unknown> | null;
  big5Results: Record<string, unknown>[];
  gratitudeEntries: Record<string, unknown>[];
  thoughtRecords: Record<string, unknown>[];
  programme: Record<string, unknown> | null;
  reminderEmail: Record<string, unknown> | null;
  reminders: Record<string, unknown>[];
  /** Sign-in sessions: only how many and when, never the session hashes. */
  sessions: { createdAt: string; lastSeenAt: string }[];
};

const iso = (ms: unknown) => (typeof ms === "number" && ms > 0 ? new Date(ms).toISOString() : null);

export async function exportData(db: D1Database, accountId: string, decrypt: Decrypt): Promise<Export> {
  const all = async (sql: string) => (await db.prepare(sql).bind(accountId).all<Record<string, unknown>>()).results;
  const [accounts, big5, gratitude, thoughts, programmes, emails, reminders, sessions] = await Promise.all([
    all("SELECT * FROM accounts WHERE account_id = ?"),
    all("SELECT * FROM big5_results WHERE account_id = ? ORDER BY taken_at"),
    all("SELECT * FROM gratitude_entries WHERE account_id = ? ORDER BY entry_date"),
    all("SELECT * FROM thought_records WHERE account_id = ? ORDER BY created_at"),
    all("SELECT * FROM programmes WHERE account_id = ?"),
    all("SELECT * FROM reminder_email WHERE account_id = ?"),
    all("SELECT * FROM reminders WHERE account_id = ? ORDER BY id"),
    all("SELECT created_at, last_seen_at FROM sessions WHERE account_id = ? ORDER BY created_at"),
  ]);
  const a = accounts[0];
  const p = programmes[0];
  const e = emails[0];
  return {
    format: "lore-dungeon-coach-export",
    version: 1,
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
        entry: await decrypt(accountId, String(r.body_enc)),
        createdAt: iso(r.created_at),
        updatedAt: iso(r.updated_at),
      })),
    ),
    thoughtRecords: await Promise.all(
      thoughts.map(async (r) => ({
        id: r.id,
        record: await decrypt(accountId, String(r.body_enc)),
        moodBefore: r.mood_before,
        moodAfter: r.mood_after,
        createdAt: iso(r.created_at),
        updatedAt: iso(r.updated_at),
      })),
    ),
    programme: p
      ? {
          programme: p.programme,
          startedOn: p.started_on,
          daysDoneMask: p.done_days,
          finishedAt: iso(p.finished_at),
          stoppedAt: iso(p.stopped_at),
        }
      : null,
    reminderEmail: e
      ? {
          email: await decrypt(accountId, String(e.email_enc)),
          verifiedAt: iso(e.verified_at),
          confirmLinkExpiresAt: iso(e.verify_expires_at),
        }
      : null,
    reminders: reminders.map((r) => ({
      id: r.id,
      kind: r.kind,
      label: r.label,
      daysMask: r.days,
      everyMonths: r.every_months,
      time: r.time_local,
      byEmail: r.email === 1,
      enabled: r.enabled === 1,
      nextAt: iso(r.next_at),
      lastSentAt: iso(r.last_sent_at),
    })),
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
