// Thought record (plan §1, slice C6): the 7-column CBT form. 1 situation, 2 moods (name + 0–100), 3 automatic
// thoughts, 4 evidence for, 5 evidence against, 6 balanced thought, 7 moods after. The text is encrypted
// (purpose "thought"); only the strongest mood before and after stays plain, for the mood trend (plan §3).
// Records use random ids in URLs. One record that can't be decrypted never takes the list down.
import { Hono, type Context } from "hono";
import { hmac, randomToken } from "./crypto";
import { encryptJson } from "./crypt";
import { field, openBody, requireAccountForWriting } from "./forms";
import type { AppEnv } from "./http";
import { fill, translator, type Lang, type MsgKey, type T } from "./i18n";
import { Layout } from "./layout";
import { Purpose } from "./ui";
import { thoughtView } from "./thought-view";
import { checkFormToken, cookieKey, formToken, sameOrigin, type Account } from "./session";

export const thoughts = new Hono<AppEnv>();

const ID = /^[A-Za-z0-9_-]{22}$/;
export const MAX_TEXT = 1000;
export const MAX_MOOD_NAME = 40;
export const MOODS = 3;
export const LIST_LIMIT = 30;

export type Mood = { name: string; rate: number };
export type ThoughtBody = {
  situation: string;
  moodsBefore: Mood[];
  thoughts: string;
  evidenceFor: string;
  evidenceAgainst: string;
  balanced: string;
  moodsAfter: Mood[];
};

const TEXT_FIELDS = ["situation", "thoughts", "evidenceFor", "evidenceAgainst", "balanced"] as const;
type TextField = (typeof TEXT_FIELDS)[number];

// A save sent after the session ended goes to sign-in and then says the text was not saved (as in the journal).
thoughts.use(
  "*",
  requireAccountForWriting((path) => {
    if (path === "/thoughts") return "/thoughts/new?interrupted=1";
    const save = /^\/thoughts\/([A-Za-z0-9_-]{22})$/.exec(path)?.[1];
    return save ? `/thoughts/${save}/edit?interrupted=1` : "/thoughts";
  }),
);

function empty(): ThoughtBody {
  return { situation: "", moodsBefore: [], thoughts: "", evidenceFor: "", evidenceAgainst: "", balanced: "", moodsAfter: [] };
}

const strongest = (moods: Mood[]) => (moods.length ? Math.max(...moods.map((m) => m.rate)) : null);

function dateText(ms: number, lang: Lang, tz: string): string {
  try {
    return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(ms);
  } catch {
    return new Date(ms).toISOString().slice(0, 16).replace("T", " ");
  }
}

// ---- reading the form ----

type Read = { body: ThoughtBody; problem: "toolong" | "rate" | "situation" | null };

/** The form's fields. `problem` says what is wrong; the body is still returned so the page can show it again. */
function readForm(form: FormData): Read {
  const body = empty();
  let problem: Read["problem"] = null;
  for (const k of TEXT_FIELDS) {
    const v = field(form, k);
    if (v.length > MAX_TEXT) problem = "toolong";
    body[k] = v.slice(0, MAX_TEXT);
  }
  for (const side of ["before", "after"] as const) {
    const list: Mood[] = [];
    for (let i = 1; i <= MOODS; i++) {
      const name = field(form, `${side}Name${i}`);
      const rateRaw = field(form, `${side}Rate${i}`);
      if (!name && !rateRaw) continue;
      if (name.length > MAX_MOOD_NAME) problem = "toolong";
      const rate = /^\d{1,3}$/.test(rateRaw) ? Number(rateRaw) : NaN;
      if (!name || !(rate >= 0 && rate <= 100)) {
        problem ??= "rate";
        list.push({ name: name.slice(0, MAX_MOOD_NAME), rate: Number.isNaN(rate) ? -1 : rate });
        continue;
      }
      list.push({ name: name.slice(0, MAX_MOOD_NAME), rate });
    }
    if (side === "before") body.moodsBefore = list;
    else body.moodsAfter = list;
  }
  if (!problem && !body.situation) problem = "situation";
  return { body, problem };
}

// ---- pages ----

const COLUMNS: { key: TextField | "moodsBefore" | "moodsAfter"; label: MsgKey; hint: MsgKey }[] = [
  { key: "situation", label: "thoughts.c1", hint: "thoughts.c1.hint" },
  { key: "moodsBefore", label: "thoughts.c2", hint: "thoughts.c2.hint" },
  { key: "thoughts", label: "thoughts.c3", hint: "thoughts.c3.hint" },
  { key: "evidenceFor", label: "thoughts.c4", hint: "thoughts.c4.hint" },
  { key: "evidenceAgainst", label: "thoughts.c5", hint: "thoughts.c5.hint" },
  { key: "balanced", label: "thoughts.c6", hint: "thoughts.c6.hint" },
  { key: "moodsAfter", label: "thoughts.c7", hint: "thoughts.c7.hint" },
];

function MoodRows({ side, moods, t }: { side: "before" | "after"; moods: Mood[]; t: T }) {
  return (
    <div class="moods">
      {Array.from({ length: MOODS }, (_, i) => {
        const m = moods[i];
        const n = i + 1;
        return (
          <div class="mood">
            <label for={`${side}Name${n}`}>{fill(t("thoughts.moodName"), { n: String(n) })}</label>
            <input
              type="text"
              id={`${side}Name${n}`}
              name={`${side}Name${n}`}
              value={m?.name ?? ""}
              maxlength={MAX_MOOD_NAME}
              autocomplete="off"
              aria-describedby={`hint-${side === "before" ? "moodsBefore" : "moodsAfter"}`}
            />
            <label for={`${side}Rate${n}`}>{fill(t("thoughts.moodRate"), { n: String(n) })}</label>
            <input
              type="number"
              id={`${side}Rate${n}`}
              name={`${side}Rate${n}`}
              value={m && m.rate >= 0 ? String(m.rate) : ""}
              min={0}
              max={100}
              step={1}
              inputmode="numeric"
            />
          </div>
        );
      })}
    </div>
  );
}

type Notice = "saved" | "deleted" | "interrupted" | "stale" | "toolong" | "rate" | "situation" | "gone";

async function formPage(
  c: Context<AppEnv>,
  id: string | null,
  body: ThoughtBody | "unreadable",
  notice: Notice | null,
  createdAt?: number,
  /** For a new record: the id the form carries, kept when the form comes back (so a retry is still one record). */
  rid?: string,
) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const unreadable = body === "unreadable";
  const b = unreadable ? empty() : body;
  const messages: Record<Notice, { cls: "ok" | "error"; text: string }> = {
    saved: { cls: "ok", text: t("thoughts.saved") },
    deleted: { cls: "ok", text: t("thoughts.deleted") },
    interrupted: { cls: "error", text: t("thoughts.interrupted") },
    stale: { cls: "error", text: fill(t("thoughts.stale"), { name: account.name }) },
    gone: { cls: "error", text: t("thoughts.gone") },
    toolong: { cls: "error", text: fill(t("thoughts.toolong"), { text: String(MAX_TEXT), mood: String(MAX_MOOD_NAME) }) },
    rate: { cls: "error", text: t("thoughts.rateProblem") },
    situation: { cls: "error", text: t("thoughts.situationMissing") },
  };
  const n = notice ? messages[notice] : null;
  const isError = notice !== null && n?.cls === "error" && notice !== "interrupted";
  return c.html(
    <Layout lang={lang} t={t} title={t("thoughts.title")} path={id ? `/thoughts/${id}/edit` : "/thoughts/new"} account={account} csrf={csrf} crisis>
      <h1>{id ? t("thoughts.editTitle") : t("thoughts.newTitle")}</h1>
      {createdAt ? <p class="note">{dateText(createdAt, lang, account.time_zone)}</p> : <p class="lead">{t("thoughts.intro")}</p>}
      {n ? (
        <p class={n.cls} role={n.cls === "ok" ? "status" : "alert"}>
          {n.text}
        </p>
      ) : null}
      {unreadable ? (
        <p class="notice" role="alert">
          {t("thoughts.unreadable")}
        </p>
      ) : null}
      <form method="post" action={id ? `/thoughts/${id}` : "/thoughts"} class="stack thought">
        <input type="hidden" name="_csrf" value={csrf} />
        {id ? null : <input type="hidden" name="rid" value={rid ?? randomToken(16)} />}
        {COLUMNS.map((col, i) => (
          <fieldset class="column">
            <legend>
              <span class="num">{i + 1}.</span> {t(col.label)}
            </legend>
            <p class="note" id={`hint-${col.key}`}>
              {t(col.hint)}
            </p>
            {col.key === "moodsBefore" || col.key === "moodsAfter" ? (
              <MoodRows side={col.key === "moodsBefore" ? "before" : "after"} moods={b[col.key]} t={t} />
            ) : (
              <textarea
                name={col.key}
                id={col.key}
                rows={col.key === "situation" ? 3 : 3}
                maxlength={MAX_TEXT}
                aria-describedby={`hint-${col.key}`}
                aria-label={t(col.label)}
                required={col.key === "situation" ? true : undefined}
              >
                {b[col.key]}
              </textarea>
            )}
          </fieldset>
        ))}
        <p class="buttons">
          <button class="button" type="submit">
            {t("thoughts.save")}
          </button>
          {id ? (
            <a class="button secondary" href={`/thoughts/${id}`}>
              {t("entry.cancel")}
            </a>
          ) : (
            <a class="button secondary" href="/thoughts">
              {t("thoughts.backToList")}
            </a>
          )}
        </p>
      </form>
      {id ? (
        <form method="post" action={`/thoughts/${id}/delete`} id="delete">
          <input type="hidden" name="_csrf" value={csrf} />
          <button class="link" type="submit">
            {t("thoughts.delete")}
          </button>
        </form>
      ) : null}
    </Layout>,
    isError ? 400 : 200,
  );
}

type Row = { id: string; body_enc: string; mood_before: number | null; mood_after: number | null; created_at: number };

thoughts.get("/", async (c) => {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const beforeRaw = c.req.query("before");
  // Paging key (created_at, id): two records with the same millisecond are never skipped. ?before=<ms>.<id>
  const m = beforeRaw ? /^(\d{1,15})\.([A-Za-z0-9_-]{22})$/.exec(beforeRaw) : null;
  const beforeMs = m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
  const beforeId = m ? m[2]! : "~"; // "~" sorts after every id character
  const rows = (
    await c.env.DB.prepare(
      `SELECT id, body_enc, mood_before, mood_after, created_at FROM thought_records
        WHERE account_id = ? AND (created_at < ? OR (created_at = ? AND id < ?))
        ORDER BY created_at DESC, id DESC LIMIT ?`,
    )
      .bind(account.account_id, beforeMs, beforeMs, beforeId, LIST_LIMIT + 1)
      .all<Row>()
  ).results;
  const more = rows.length > LIST_LIMIT;
  const shown = rows.slice(0, LIST_LIMIT);
  const items = await Promise.all(
    shown.map(async (r) => {
      const b = await openBody<ThoughtBody>(c, account, "thought", r.body_enc);
      return { ...r, situation: b === "unreadable" ? null : b.situation };
    }),
  );
  // Mood trend: over the records on this page that have a strongest mood before and after (from two up; for one
  // record its own line below says the same).
  const pairs = shown.filter((r) => r.mood_before !== null && r.mood_after !== null);
  // Rounded to whole points; anything that rounds to 0 (also -0) is "about the same", never "eased by 0".
  const avg = pairs.length >= 2 ? Math.round(pairs.reduce((s, r) => s + (r.mood_after! - r.mood_before!), 0) / pairs.length) || 0 : null;
  const notice = c.req.query("deleted") === "1";
  return c.html(
    <Layout lang={lang} t={t} title={t("thoughts.title")} path="/thoughts" account={account} csrf={csrf} crisis>
      <h1>{t("thoughts.title")}</h1>
      <Purpose t={t} hint="thoughts" />
      <p class="lead">{t("thoughts.intro")}</p>
      {notice ? (
        <p class="ok" role="status">
          {t("thoughts.deleted")}
        </p>
      ) : null}
      <p>
        <a class="button" href="/thoughts/new">
          {t("thoughts.new")}
        </a>
      </p>
      {avg !== null ? (
        <p class="trend">
          {fill(t(avg < 0 ? "thoughts.trendDown" : avg > 0 ? "thoughts.trendUp" : "thoughts.trendSame"), {
            points: String(Math.abs(avg)),
            count: String(pairs.length),
          })}
        </p>
      ) : null}
      {items.length === 0 ? (
        <p class="note">{t("thoughts.none")}</p>
      ) : (
        <ul class="entries">
          {items.map((r) => (
            <li>
              <a href={`/thoughts/${r.id}`}>{dateText(r.created_at, lang, account.time_zone)}</a>
              {r.mood_before !== null && r.mood_after !== null ? (
                <span class="note">
                  {" "}
                  · {fill(t("thoughts.moodChange"), { before: String(r.mood_before), after: String(r.mood_after) })}
                </span>
              ) : null}
              <br />
              <span class="note">
                {r.situation === null
                  ? t("thoughts.unreadableShort")
                  : r.situation.length > 100
                    ? `${r.situation.slice(0, 100)}…`
                    : r.situation}
              </span>
            </li>
          ))}
        </ul>
      )}
      {more ? (
        <p>
          <a href={`/thoughts?before=${shown.at(-1)!.created_at}.${shown.at(-1)!.id}`}>{t("thoughts.older")}</a>
        </p>
      ) : null}
    </Layout>,
  );
});

thoughts.get("/new", (c) => formPage(c, null, empty(), c.req.query("interrupted") === "1" ? "interrupted" : null));

async function loadRow(c: Context<AppEnv>, account: Account, id: string) {
  if (!ID.test(id)) return null;
  return c.env.DB.prepare("SELECT id, body_enc, mood_before, mood_after, created_at FROM thought_records WHERE id = ? AND account_id = ?")
    .bind(id, account.account_id)
    .first<Row>();
}

// The read-only view (C10a); editing is on /:id/edit.
thoughts.get("/:id", (c) => thoughtView(c));

thoughts.get("/:id/edit", async (c) => {
  const account = c.get("account") as Account;
  const row = await loadRow(c, account, c.req.param("id"));
  if (!row) return c.notFound();
  const body = await openBody<ThoughtBody>(c, account, "thought", row.body_enc);
  const q = c.req.query();
  const notice: Notice | null = q.saved === "1" ? "saved" : q.interrupted === "1" ? "interrupted" : null;
  return formPage(c, row.id, body, notice, row.created_at);
});

/** A new record's row id: from the form's random rid and the account, so the same form saved twice is one record
 *  (a double click, or Back and Save again), and a rid can't point at another account's row. */
async function newRowId(c: Context<AppEnv>, account: Account, rid: string): Promise<string> {
  return (await hmac(cookieKey(c), "thought-record", `${account.account_id}|${rid}`)).slice(0, 22);
}

async function save(c: Context<AppEnv>, id: string | null) {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const account = c.get("account") as Account;
  const ridRaw = form.get("rid");
  const rid = typeof ridRaw === "string" && ID.test(ridRaw) ? ridRaw : randomToken(16);
  const { body, problem } = readForm(form);
  let existing: Row | null = null;
  if (id) {
    if (!ID.test(id)) return c.notFound();
    existing = await loadRow(c, account, id);
    // Deleted in another tab while being edited: the text comes back as a new record to save, not a dead end.
    if (!existing) return formPage(c, null, body, "gone", undefined, randomToken(16));
  }
  // Same origin but a form token of an earlier session: nothing is saved, the text comes back to check and save.
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) {
    return formPage(c, id, body, "stale", existing?.created_at, rid);
  }
  if (problem) return formPage(c, id, body, problem, existing?.created_at, rid);
  const now = Date.now();
  const bodyEnc = await encryptJson(c.env.COACH_DATA_KEY, account.account_id, "thought", body);
  const before = strongest(body.moodsBefore);
  const after = strongest(body.moodsAfter);
  if (existing) {
    await c.env.DB.prepare(
      "UPDATE thought_records SET body_enc = ?, mood_before = ?, mood_after = ?, updated_at = ? WHERE id = ? AND account_id = ?",
    )
      .bind(bodyEnc, before, after, now, existing.id, account.account_id)
      .run();
    return c.redirect(`/thoughts/${existing.id}?saved=1`, 303);
  }
  // The same new form again (double click, Back and Save) updates its record, but only while that record was never
  // edited on its own page (updated_at = created_at). If it was, the resubmitted text becomes a separate new record:
  // nothing is overwritten and nothing is lost.
  const insert = (rowId: string) =>
    c.env.DB.prepare(
      `INSERT INTO thought_records (id, account_id, body_enc, mood_before, mood_after, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET body_enc = excluded.body_enc, mood_before = excluded.mood_before,
         mood_after = excluded.mood_after
       WHERE thought_records.account_id = excluded.account_id AND thought_records.updated_at = thought_records.created_at`,
    )
      .bind(rowId, account.account_id, bodyEnc, before, after, now, now)
      .run();
  let newId = await newRowId(c, account, rid);
  if ((await insert(newId)).meta.changes === 0) {
    newId = await newRowId(c, account, randomToken(16));
    await insert(newId);
  }
  return c.redirect(`/thoughts/${newId}?saved=1`, 303);
}

thoughts.post("/", (c) => save(c, null));
thoughts.post("/:id", (c) => save(c, c.req.param("id")));

thoughts.post("/:id/delete", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return c.text("Forbidden", 403);
  const account = c.get("account") as Account;
  const id = c.req.param("id");
  if (!ID.test(id)) return c.notFound();
  await c.env.DB.prepare("DELETE FROM thought_records WHERE id = ? AND account_id = ?").bind(id, account.account_id).run();
  return c.redirect("/thoughts?deleted=1", 303);
});
