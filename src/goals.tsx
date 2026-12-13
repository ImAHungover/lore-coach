// Quarterly goals (plan §6.2, slice C13): 1–3 goals a calendar quarter (Q8), each with what, the value it serves, why
// and an if–then plan; a weekly progress check (the person's own 0–100% in steps of 10, Q9) with an optional line;
// and from 14 days before the quarter ends a review: how it went, what helped, and keep, change or let go. Kept and
// changed goals are copied into the next quarter. Texts are encrypted (purpose "goal"); URLs carry only the quarter
// and random goal ids.
import { Hono, type Context } from "hono";
import { fmtDay, mondayOf } from "./activity";
import { hmac, randomToken } from "./crypto";
import { encryptJson } from "./crypt";
import { field, openBody, requireAccountForWriting } from "./forms";
import {
  carryTarget,
  isNextStep,
  isOutcome,
  isQuarter,
  MAX_CHECK_NOTE,
  MAX_GOALS,
  MAX_GOAL_VALUES,
  MAX_HELPED,
  MAX_PLAN,
  MAX_WHAT,
  MAX_WHY,
  NEXT_STEPS,
  OUTCOMES,
  PROGRESS_STEPS,
  quarterEnd,
  quarterOf,
  quarterStart,
  reviewOpen,
  reviewOpens,
  shiftQuarter,
  type NextStep,
  type Outcome,
} from "./goals-data";
import type { AppEnv } from "./http";
import { fill, translator, type Lang, type MsgKey, type T } from "./i18n";
import { todayIn } from "./journal";
import { Layout } from "./layout";
import { Purpose } from "./ui";
import { checkFormToken, cookieKey, formToken, sameOrigin, type Account } from "./session";
import { loadValues, type MyValue } from "./values";
import { valuesText } from "./values-data";

export const goals = new Hono<AppEnv>();

goals.use(
  "*",
  requireAccountForWriting((path) => (path === "/goals/review" ? "/goals/review?interrupted=1" : "/goals?interrupted=1")),
);

const ID = /^[A-Za-z0-9_-]{22}$/;
/** A goal's own routes; registered last in this file, so /goals/check and /goals/review are matched first. */
const ID_PATH = "/:id";

export type GoalBody = { what: string; why: string; when: string; then: string };
type ReviewBody = { helped: string };

export type Goal = {
  id: string;
  quarter: string;
  /** The values it serves, in the order of the values page (up to MAX_GOAL_VALUES). */
  valueSlots: string[];
  body: GoalBody | "unreadable";
  outcome: Outcome | null;
  nextStep: NextStep | null;
  helped: string | "unreadable";
  reviewed: boolean;
  carried: boolean;
  /** The latest weekly progress, 0 when never checked. */
  progress: number;
  checked: boolean;
};

type Row = {
  id: string;
  quarter: string;
  value_slot: string | null;
  body_enc: string;
  outcome: string | null;
  next_step: string | null;
  review_enc: string | null;
  reviewed_at: number | null;
  carried_from: string | null;
  progress: number | null;
};

const SELECT = `SELECT g.id, g.quarter, g.value_slot, g.body_enc, g.outcome, g.next_step, g.review_enc, g.reviewed_at, g.carried_from,
  (SELECT k.progress FROM goal_checks k WHERE k.goal_id = g.id ORDER BY k.week DESC LIMIT 1) AS progress
  FROM goals g`;

async function toGoal(c: Context<AppEnv>, account: Account, r: Row): Promise<Goal> {
  const review = r.review_enc ? await openBody<ReviewBody>(c, account, "goal", r.review_enc) : null;
  return {
    id: r.id,
    quarter: r.quarter,
    valueSlots: slotsOf(r.value_slot),
    body: await openBody<GoalBody>(c, account, "goal", r.body_enc),
    outcome: isOutcome(r.outcome) ? r.outcome : null,
    nextStep: isNextStep(r.next_step) ? r.next_step : null,
    helped: review === "unreadable" ? "unreadable" : (review?.helped ?? ""),
    reviewed: r.reviewed_at !== null,
    carried: r.carried_from !== null,
    progress: r.progress ?? 0,
    checked: r.progress !== null,
  };
}

/** The account's goals of one quarter, oldest first. */
export async function loadGoals(c: Context<AppEnv>, account: Account, quarter: string): Promise<Goal[]> {
  const rows = (
    await c.env.DB.prepare(`${SELECT} WHERE g.account_id = ? AND g.quarter = ? ORDER BY g.created_at, g.id LIMIT ?`)
      .bind(account.account_id, quarter, MAX_GOALS + 2)
      .all<Row>()
  ).results;
  return Promise.all(rows.map((r) => toGoal(c, account, r)));
}

async function oneGoal(c: Context<AppEnv>, account: Account, id: string): Promise<Goal | null> {
  if (!ID.test(id)) return null;
  const row = await c.env.DB.prepare(`${SELECT} WHERE g.id = ? AND g.account_id = ?`).bind(id, account.account_id).first<Row>();
  return row ? toGoal(c, account, row) : null;
}

export type WeekCheck = { progress: number; note: string | "unreadable" | null };

/** This account's goal checks of one week, by goal id. */
export async function weekGoalChecks(c: Context<AppEnv>, account: Account, monday: string): Promise<Map<string, WeekCheck>> {
  const rows = (
    await c.env.DB.prepare("SELECT goal_id, progress, note_enc FROM goal_checks WHERE account_id = ? AND week = ?")
      .bind(account.account_id, monday)
      .all<{ goal_id: string; progress: number; note_enc: string | null }>()
  ).results;
  const out = new Map<string, WeekCheck>();
  for (const r of rows) {
    out.set(r.goal_id, { progress: r.progress, note: r.note_enc ? await openBody<string>(c, account, "goal", r.note_enc) : null });
  }
  return out;
}

/** "Q4 2026" in the page's language. */
export const quarterName = (q: string, t: T) => fill(t("goals.quarterName"), { n: q.slice(6), year: q.slice(0, 4) });
const quarterRange = (q: string, lang: Lang) =>
  `${fmtDay(quarterStart(q), lang, { day: "numeric", month: "short" })} – ${fmtDay(quarterEnd(q), lang, { day: "numeric", month: "short", year: "numeric" })}`;

/** A goal's title for lists, or a neutral text when it can't be opened. */
export const goalTitle = (g: Pick<Goal, "body">, t: T) => (g.body === "unreadable" ? t("goals.unreadableTitle") : g.body.what);

/** The word of the value a goal serves: from the person's values, else the list, else a neutral label. */
// goals.value_slot holds up to MAX_GOAL_VALUES value slots separated by spaces (slots are lowercase keys with "-",
// or own1 / own2, so never contain a space). One column, not a link table: no migration, and a carried-over goal
// copies its values with the row.
const slotsOf = (column: string | null) => (column ?? "").split(" ").filter(Boolean);

function valueWord(slot: string, mine: MyValue[], lang: Lang, t: T): string {
  const v = mine.find((m) => m.slot === slot);
  if (v) return v.word || t("values.unreadableName");
  return valuesText(lang).values.find((x) => x.key === slot)?.word ?? t("values.formerValue");
}

/** "Honesty, Health", or null for a goal tied to no value. */
function valueWords(slots: string[], mine: MyValue[], lang: Lang, t: T): string | null {
  return slots.length ? slots.map((s) => valueWord(s, mine, lang, t)).join(", ") : null;
}

// ---- notices ----

type Notice =
  | "added"
  | "saved"
  | "deleted"
  | "checked"
  | "reviewed"
  | "carriedFull"
  | "interrupted"
  | "stale"
  | "tooLong"
  | "tooManyValues"
  | "noWhat"
  | "full"
  | "closed"
  | "reviewIncomplete"
  | "gone";

const OK: Notice[] = ["added", "saved", "deleted", "checked", "reviewed"];
const URL_NOTICES: Notice[] = ["added", "saved", "deleted", "checked", "reviewed", "carriedFull", "gone", "full"];

function noticeFrom(c: Context<AppEnv>): Notice | null {
  if (c.req.query("interrupted") === "1") return "interrupted";
  const n = c.req.query("notice") as Notice | undefined;
  return n && URL_NOTICES.includes(n) ? n : null;
}

function NoticeLine({ t, notice, account }: { t: T; notice: Notice | null; account: Account }) {
  if (!notice) return null;
  const text: Record<Notice, string> = {
    added: t("goals.added"),
    saved: t("goals.saved"),
    deleted: t("goals.deleted"),
    checked: t("goals.checkSaved"),
    reviewed: t("goals.reviewSaved"),
    carriedFull: fill(t("goals.carriedFull"), { n: String(MAX_GOALS) }),
    interrupted: t("goals.interrupted"),
    stale: fill(t("journal.stale"), { name: account.name }),
    tooLong: t("goals.tooLong"),
    tooManyValues: fill(t("goals.tooManyValues"), { n: String(MAX_GOAL_VALUES) }),
    noWhat: t("goals.noWhat"),
    full: fill(t("goals.full"), { n: String(MAX_GOALS) }),
    closed: t("goals.closed"),
    reviewIncomplete: t("goals.reviewIncomplete"),
    gone: t("goals.gone"),
  };
  const ok = OK.includes(notice);
  return (
    <p class={ok ? "ok" : "error"} role={ok ? "status" : "alert"}>
      {text[notice]}
    </p>
  );
}

// ---- the weekly check (also on the week page) ----

/** The progress select for one goal, and its optional line. `back` says where a save returns to (a fixed choice). */
export function GoalCheckForm({ t, csrf, list, checks, back }: { t: T; csrf: string; list: Goal[]; checks: Map<string, WeekCheck>; back: "goals" | "week" }) {
  return (
    <form method="post" action="/goals/check" class="stack goals-check">
      <input type="hidden" name="_csrf" value={csrf} />
      <input type="hidden" name="back" value={back} />
      <p>{t("goals.checkQuestion")}</p>
      {list.map((g) => {
        const now = checks.get(g.id);
        const value = now ? now.progress : g.progress;
        const note = now?.note === "unreadable" ? "" : (now?.note ?? "");
        return (
          <fieldset class="goal-check">
            <legend>{goalTitle(g, t)}</legend>
            <p class="inline-field">
              <label for={`progress_${back}_${g.id}`}>{t("goals.progress")}</label>{" "}
              <select id={`progress_${back}_${g.id}`} name={`progress_${g.id}`}>
                {PROGRESS_STEPS.map((n) => (
                  <option value={String(n)} selected={n === value}>
                    {n} %
                  </option>
                ))}
              </select>
            </p>
            {now?.note === "unreadable" ? (
              <p class="notice" role="alert">
                {t("goals.noteUnreadable")}
              </p>
            ) : null}
            <p>
              <label for={`note_${back}_${g.id}`}>
                {t("goals.checkNote")}
                <span class="sr-only"> · {goalTitle(g, t)}</span>
              </label>
              <br />
              <input type="text" id={`note_${back}_${g.id}`} name={`note_${g.id}`} value={note} maxlength={MAX_CHECK_NOTE} autocomplete="off" />
            </p>
          </fieldset>
        );
      })}
      <p class="buttons">
        <button class="button" type="submit">
          {t("goals.saveCheck")}
        </button>
      </p>
    </form>
  );
}

// ---- the quarter page ----

function GoalCard({ g, t, lang, mine, editable }: { g: Goal; t: T; lang: Lang; mine: MyValue[]; editable: boolean }) {
  const word = valueWords(g.valueSlots, mine, lang, t);
  const b = g.body;
  return (
    <div class="goal-card">
      <h3>{goalTitle(g, t)}</h3>
      {b === "unreadable" ? (
        <p class="notice" role="alert">
          {t("goals.unreadable")}
        </p>
      ) : null}
      {word ? <p class="note">{fill(t("goals.serves"), { value: word })}</p> : null}
      {g.carried ? <p class="note">{t("goals.carriedMark")}</p> : null}
      {b !== "unreadable" && b.why ? (
        <p>
          <strong>{t("goals.why")}:</strong> {b.why}
        </p>
      ) : null}
      {b !== "unreadable" && (b.when || b.then) ? (
        <p>
          <strong>{t("goals.plan")}:</strong> {fill(t("goals.planLine"), { when: b.when || "…", then: b.then || "…" })}
        </p>
      ) : null}
      <p class="goal-progress">
        <label for={`bar_${g.id}`}>{t("goals.progress")}</label>{" "}
        <meter id={`bar_${g.id}`} min={0} max={100} value={g.progress}>
          {g.progress} %
        </meter>{" "}
        <span>{g.checked ? `${g.progress} %` : t("goals.notChecked")}</span>
      </p>
      {g.reviewed && g.outcome ? (
        <p class="note">
          {t(`goals.outcome.${g.outcome}` as MsgKey)}
          {g.nextStep ? ` · ${t(`goals.next.${g.nextStep}` as MsgKey)}` : ""}
        </p>
      ) : null}
      {editable ? (
        <p>
          <a href={`/goals/${g.id}`}>
            {t("goals.edit")}
            <span class="sr-only"> ({goalTitle(g, t)})</span>
          </a>
        </p>
      ) : null}
    </div>
  );
}

async function quarterPage(c: Context<AppEnv>, notice: Notice | null) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const today = todayIn(account.time_zone);
  const current = quarterOf(today);
  const asked = c.req.query("q");
  // Past quarters to read, and the next one to plan; nothing further ahead.
  const q = isQuarter(asked) && asked <= shiftQuarter(current, 1) ? asked : current;
  const editable = q >= current;
  const monday = mondayOf(today);
  const [list, mine, checks] = await Promise.all([loadGoals(c, account, q), loadValues(c, account, lang), weekGoalChecks(c, account, monday)]);
  const canReview = list.length > 0 && reviewOpen(q, today);
  const reviewedAll = list.length > 0 && list.every((g) => g.reviewed);

  return c.html(
    <Layout lang={lang} t={t} title={t("goals.title")} path={q === current ? "/goals" : `/goals?q=${q}`} account={account} csrf={csrf} crisis>
      <h1>{t("goals.title")}</h1>
      <Purpose t={t} hint="goals" />
      <NoticeLine t={t} notice={notice} account={account} />
      <h2>
        {quarterName(q, t)} <span class="note">({quarterRange(q, lang)})</span>
      </h2>
      <nav class="days" aria-label={t("goals.quarterNav")}>
        {q > "2000-Q1" ? <a href={`/goals?q=${shiftQuarter(q, -1)}`}>← {quarterName(shiftQuarter(q, -1), t)}</a> : null}
        {q !== current ? <a href="/goals">{t("goals.thisQuarter")}</a> : null}
        {q < shiftQuarter(current, 1) ? <a href={`/goals?q=${shiftQuarter(q, 1)}`}>{quarterName(shiftQuarter(q, 1), t)} →</a> : null}
      </nav>
      {list.length === 0 ? (
        <>
          <p class="lead">{t("goals.intro")}</p>
          <p class="note">{editable ? t("goals.none") : t("goals.noneThen")}</p>
        </>
      ) : null}

      {canReview ? (
        <p class="notice">
          {reviewedAll
            ? t("goals.reviewDone")
            : q < current
              ? t("goals.reviewInvitePast")
              : fill(t("goals.reviewInvite"), { date: fmtDay(quarterEnd(q), lang, { day: "numeric", month: "long" }) })}{" "}
          <a href={`/goals/review?q=${q}`}>{reviewedAll ? t("goals.reviewAgain") : t("goals.reviewStart")}</a>
        </p>
      ) : null}

      {q === current && list.length ? (
        <>
          <h2>{t("goals.checkTitle")}</h2>
          <GoalCheckForm t={t} csrf={csrf} list={list} checks={checks} back="goals" />
        </>
      ) : null}

      {list.length ? <h2>{q === current ? t("goals.mine") : t("goals.mineThen")}</h2> : null}
      {list.map((g) => (
        <GoalCard g={g} t={t} lang={lang} mine={mine} editable={editable} />
      ))}

      {editable ? (
        list.length < MAX_GOALS ? (
          <p>
            <a class="button" href={`/goals/new?q=${q}`}>
              {t("goals.add")}
            </a>
          </p>
        ) : (
          <p class="note">{fill(t("goals.full"), { n: String(MAX_GOALS) })}</p>
        )
      ) : null}
      {!canReview && list.length && q === current ? (
        <p class="note">{fill(t("goals.reviewLater"), { date: fmtDay(reviewOpens(q), lang, { day: "numeric", month: "long" }) })}</p>
      ) : null}
      {mine.length === 0 ? (
        <p class="note">
          <a href="/values">{t("goals.valuesFirst")}</a>
        </p>
      ) : null}
    </Layout>,
    notice === "stale" || notice === "tooLong" ? 400 : 200,
  );
}

goals.get("/", (c) => quarterPage(c, noticeFrom(c)));

// ---- add and change ----

type Draft = { q: string; what: string; values: string[]; why: string; when: string; then: string };

async function goalForm(c: Context<AppEnv>, id: string | null, d: Draft, notice: Notice | null, rid?: string, unreadable = false) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const mine = await loadValues(c, account, lang);
  const badWhat = notice === "noWhat" || notice === "tooLong";
  return c.html(
    <Layout
      lang={lang}
      t={t}
      title={id ? t("goals.editTitle") : t("goals.newTitle")}
      path={id ? `/goals/${id}` : `/goals/new?q=${d.q}`}
      account={account}
      csrf={csrf}
      crisis
    >
      <h1>{id ? t("goals.editTitle") : t("goals.newTitle")}</h1>
      <p class="lead">{fill(t("goals.formFor"), { quarter: quarterName(d.q, t) })}</p>
      <NoticeLine t={t} notice={notice} account={account} />
      {unreadable ? (
        <p class="notice" role="alert">
          {t("goals.unreadableLong")}
        </p>
      ) : null}
      <form method="post" action={id ? `/goals/${id}` : "/goals/new"} class="stack">
        <input type="hidden" name="_csrf" value={csrf} />
        {id ? null : (
          <>
            <input type="hidden" name="q" value={d.q} />
            <input type="hidden" name="rid" value={rid ?? randomToken(16)} />
          </>
        )}
        <p>
          <label for="what">{t("goals.what")}</label>
          <br />
          <input
            type="text"
            id="what"
            name="what"
            value={d.what}
            maxlength={MAX_WHAT}
            required
            autocomplete="off"
            aria-describedby="what-help"
            aria-invalid={badWhat ? "true" : undefined}
          />
          <br />
          <span class="note" id="what-help">
            {t("goals.whatHelp")}
          </span>
        </p>
        <fieldset class="value-pick" aria-invalid={notice === "tooManyValues" ? "true" : undefined} aria-describedby="value-help">
          <legend>{t("goals.value")}</legend>
          <span class="note" id="value-help">
            {mine.length ? fill(t("goals.valueHelp"), { n: String(MAX_GOAL_VALUES) }) : t("goals.noValuesYet")}{" "}
            {mine.length ? null : <a href="/values">{t("nav.values")}</a>}
          </span>
          {mine.length ? (
            <ul class="value-options">
              {mine.map((v) => (
                <li>
                  <label>
                    <input type="checkbox" name="value" value={v.slot} checked={d.values.includes(v.slot)} />
                    <span class="value-word">{v.word || t("values.unreadableName")}</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : null}
        </fieldset>
        <p>
          <label for="why">{t("goals.why")}</label>
          <br />
          <textarea id="why" name="why" rows={2} maxlength={MAX_WHY}>
            {d.why}
          </textarea>
        </p>
        <fieldset>
          <legend>{t("goals.plan")}</legend>
          <p class="note" id="plan-help">
            {t("goals.planHelp")}
          </p>
          <p>
            <label for="when">{t("goals.when")}</label>
            <br />
            <input type="text" id="when" name="when" value={d.when} maxlength={MAX_PLAN} autocomplete="off" aria-describedby="plan-help" />
          </p>
          <p>
            <label for="then">{t("goals.then")}</label>
            <br />
            <input type="text" id="then" name="then" value={d.then} maxlength={MAX_PLAN} autocomplete="off" aria-describedby="plan-help" />
          </p>
        </fieldset>
        <p class="buttons">
          <button class="button" type="submit">
            {t("goals.save")}
          </button>{" "}
          <a href={`/goals?q=${d.q}`}>{t("goals.back")}</a>
        </p>
      </form>
      {id ? (
        <form method="post" action={`/goals/${id}/delete`}>
          <input type="hidden" name="_csrf" value={csrf} />
          <p class="note">{t("goals.deleteHelp")}</p>
          <button class="link" type="submit">
            {t("goals.delete")}
          </button>
        </form>
      ) : null}
    </Layout>,
    notice && !OK.includes(notice) ? 400 : 200,
  );
}

function readDraft(form: FormData, q: string): { draft: Draft; problem: Notice | null } {
  const raw = { what: field(form, "what"), why: field(form, "why"), when: field(form, "when"), then: field(form, "then") };
  const values = [...new Set(form.getAll("value").filter((v): v is string => typeof v === "string" && v !== ""))];
  const draft: Draft = {
    q,
    what: raw.what.slice(0, MAX_WHAT),
    values,
    why: raw.why.slice(0, MAX_WHY),
    when: raw.when.slice(0, MAX_PLAN),
    then: raw.then.slice(0, MAX_PLAN),
  };
  let problem: Notice | null = null;
  if (!raw.what) problem = "noWhat";
  else if (raw.what.length > MAX_WHAT || raw.why.length > MAX_WHY || raw.when.length > MAX_PLAN || raw.then.length > MAX_PLAN) problem = "tooLong";
  return { draft, problem };
}

/** The value slot to store: one of the person's values now, else none. */
/** The picked slots that are still among the person's values, in the values page's order. */
async function checkedSlots(c: Context<AppEnv>, account: Account, picked: string[]): Promise<string[]> {
  if (!picked.length) return [];
  const { results } = await c.env.DB.prepare("SELECT slot FROM value_choices WHERE account_id = ? ORDER BY rank, slot LIMIT 20")
    .bind(account.account_id)
    .all<{ slot: string }>();
  const kept = results.map((r) => r.slot).filter((s) => picked.includes(s));
  return kept;
}

const editableQuarter = (q: string, today: string) => q >= quarterOf(today) && q <= shiftQuarter(quarterOf(today), 1);

goals.get("/new", async (c) => {
  const account = c.get("account") as Account;
  const today = todayIn(account.time_zone);
  const asked = c.req.query("q");
  const q = isQuarter(asked) && editableQuarter(asked, today) ? asked : quarterOf(today);
  const interrupted = c.req.query("interrupted") === "1" ? "interrupted" : null;
  return goalForm(c, null, { q, what: "", values: [], why: "", when: "", then: "" }, interrupted);
});

goals.post("/new", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const account = c.get("account") as Account;
  const today = todayIn(account.time_zone);
  const qRaw = field(form, "q");
  const q = isQuarter(qRaw) && editableQuarter(qRaw, today) ? qRaw : quarterOf(today);
  const ridRaw = field(form, "rid");
  const rid = ID.test(ridRaw) ? ridRaw : randomToken(16);
  const { draft, problem } = readDraft(form, q);
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return goalForm(c, null, draft, "stale", rid);
  if (problem) return goalForm(c, null, draft, problem, rid);
  // Counted after dropping values the person no longer has, so the refusal matches the ticks the form shows again.
  const kept = await checkedSlots(c, account, draft.values);
  if (kept.length > MAX_GOAL_VALUES) return goalForm(c, null, draft, "tooManyValues", rid);
  const slot = kept.length ? kept.join(" ") : null;
  const id = account.account_id;
  const body = await encryptJson(c.env.COACH_DATA_KEY, id, "goal", { what: draft.what, why: draft.why, when: draft.when, then: draft.then } satisfies GoalBody);
  // The row id comes from the form's random rid: the same form sent twice is one goal, its latest text wins.
  const goalId = (await hmac(cookieKey(c), "goal", `${id}|${rid}`)).slice(0, 22);
  const now = Date.now();
  const db = c.env.DB;
  const update = db
    .prepare("UPDATE goals SET value_slot = ?, body_enc = ?, updated_at = ? WHERE id = ? AND account_id = ? AND quarter = ?")
    .bind(slot, body, now, goalId, id, q);
  // At most MAX_GOALS a quarter, checked in the same statement as the insert.
  const insert = db
    .prepare(
      `INSERT INTO goals (id, account_id, quarter, value_slot, body_enc, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, ?, ?
       WHERE (SELECT COUNT(*) FROM goals WHERE account_id = ? AND quarter = ?) < ?
       ON CONFLICT (id) DO NOTHING`,
    )
    .bind(goalId, id, q, slot, body, now, now, id, q, MAX_GOALS);
  const [updated, inserted] = await db.batch([update, insert]);
  if (updated!.meta.changes === 0 && inserted!.meta.changes === 0) return goalForm(c, null, draft, "full", rid);
  return c.redirect(`/goals?q=${q}&notice=added`, 303);
});

goals.get("/review", async (c) => reviewPage(c, c.req.query("interrupted") === "1" ? "interrupted" : null));

// ---- the weekly check ----

goals.post("/check", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const account = c.get("account") as Account;
  const back = form.get("back") === "week" ? "/week" : "/goals";
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return quarterPage(c, "stale");
  const today = todayIn(account.time_zone);
  const monday = mondayOf(today);
  // Only this quarter's goals are checked; a week that spans two quarters counts for the one today is in.
  const [list, before] = await Promise.all([loadGoals(c, account, quarterOf(today)), weekGoalChecks(c, account, monday)]);
  if (list.some((g) => field(form, `note_${g.id}`).length > MAX_CHECK_NOTE)) return quarterPage(c, "tooLong");
  const db = c.env.DB;
  const now = Date.now();
  const stmts: D1PreparedStatement[] = [];
  for (const g of list) {
    const n = Number(field(form, `progress_${g.id}`));
    if (!form.has(`progress_${g.id}`) || !(PROGRESS_STEPS as readonly number[]).includes(n)) continue;
    const typed = field(form, `note_${g.id}`);
    const prev = before.get(g.id);
    // A line that can't be opened stays as it is unless something new was typed (it may open again).
    const keep = prev?.note === "unreadable" && !typed;
    const note = keep ? null : typed ? await encryptJson(c.env.COACH_DATA_KEY, account.account_id, "goal", typed) : null;
    stmts.push(
      db
        .prepare(
          `INSERT INTO goal_checks (account_id, goal_id, week, progress, note_enc, checked_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (account_id, goal_id, week) DO UPDATE SET progress = excluded.progress,
             note_enc = ${keep ? "goal_checks.note_enc" : "excluded.note_enc"}, checked_at = excluded.checked_at`,
        )
        .bind(account.account_id, g.id, monday, n, note, now),
    );
  }
  // Nothing matched this quarter's goals (a form from the quarter before, sent after midnight): say nothing was saved.
  if (stmts.length === 0) return quarterPage(c, "stale");
  await db.batch(stmts);
  return c.redirect(back === "/week" ? "/week?notice=goalsChecked" : "/goals?notice=checked", 303);
});

// ---- the review ----

type ReviewDraft = Map<string, { outcome: string; next: string; helped: string }>;

/** A goal's review answers that were started but can't be saved: one of the two picked, or text without both. */
const incomplete = (d: { outcome: string; next: string; helped: string }) =>
  isOutcome(d.outcome) !== isNextStep(d.next) || (!!d.helped && !(isOutcome(d.outcome) && isNextStep(d.next)));

/** The quarter to review when none is named: this one once its review is open, else the last one. */
function defaultReviewQuarter(today: string): string {
  const current = quarterOf(today);
  return reviewOpen(current, today) ? current : shiftQuarter(current, -1);
}

async function reviewPage(c: Context<AppEnv>, notice: Notice | null, typed?: ReviewDraft, quarter?: string) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const today = todayIn(account.time_zone);
  const asked = quarter ?? c.req.query("q");
  const q = isQuarter(asked) ? asked : defaultReviewQuarter(today);
  const [list, mine] = await Promise.all([loadGoals(c, account, q), loadValues(c, account, lang)]);
  const open = reviewOpen(q, today);
  const target = carryTarget(q, today);
  return c.html(
    <Layout lang={lang} t={t} title={t("goals.reviewTitle")} path={`/goals/review?q=${q}`} account={account} csrf={csrf} crisis>
      <h1>{fill(t("goals.reviewHeading"), { quarter: quarterName(q, t) })}</h1>
      <NoticeLine t={t} notice={notice} account={account} />
      {!open ? (
        <p class="note">{fill(t("goals.reviewNotYet"), { date: fmtDay(reviewOpens(q), lang, { day: "numeric", month: "long" }) })}</p>
      ) : list.length === 0 ? (
        <p class="note">{t("goals.reviewNothing")}</p>
      ) : (
        <>
          <p class="lead">{t("goals.reviewIntro")}</p>
          <form method="post" action="/goals/review" class="stack">
            <input type="hidden" name="_csrf" value={csrf} />
            <input type="hidden" name="q" value={q} />
            {list.map((g) => {
              const d = typed?.get(g.id);
              const outcome = d ? d.outcome : (g.outcome ?? "");
              const next = d ? d.next : (g.nextStep ?? "");
              const helped = d ? d.helped : g.helped === "unreadable" ? "" : g.helped;
              const word = valueWords(g.valueSlots, mine, lang, t);
              const bad = notice === "reviewIncomplete" && !!d && incomplete(d) ? "true" : undefined;
              return (
                <section class="goal-card" aria-labelledby={`r_${g.id}`}>
                  <h2 id={`r_${g.id}`}>{goalTitle(g, t)}</h2>
                  <p class="note">
                    {g.checked ? fill(t("goals.lastProgress"), { n: String(g.progress) }) : t("goals.notChecked")}
                    {word ? ` · ${fill(t("goals.serves"), { value: word })}` : ""}
                  </p>
                  <fieldset class="scale" aria-invalid={bad}>
                    <legend>
                      {t("goals.howWent")}
                      <span class="sr-only"> · {goalTitle(g, t)}</span>
                    </legend>
                    {OUTCOMES.map((o) => (
                      <label>
                        <input type="radio" name={`outcome_${g.id}`} value={o} checked={outcome === o} /> {t(`goals.outcome.${o}` as MsgKey)}
                      </label>
                    ))}
                  </fieldset>
                  {g.helped === "unreadable" ? (
                    <p class="notice" role="alert">
                      {t("goals.helpedUnreadable")}
                    </p>
                  ) : null}
                  <p>
                    <label for={`helped_${g.id}`}>
                      {t("goals.helped")}
                      <span class="sr-only"> · {goalTitle(g, t)}</span>
                    </label>
                    <br />
                    <textarea id={`helped_${g.id}`} name={`helped_${g.id}`} rows={2} maxlength={MAX_HELPED}>
                      {helped}
                    </textarea>
                  </p>
                  <fieldset class="scale" aria-invalid={bad}>
                    <legend>
                      {t("goals.nextQuestion")}
                      <span class="sr-only"> · {goalTitle(g, t)}</span>
                    </legend>
                    {NEXT_STEPS.map((s) => (
                      <label>
                        <input type="radio" name={`next_${g.id}`} value={s} checked={next === s} /> {t(`goals.next.${s}` as MsgKey)}
                      </label>
                    ))}
                  </fieldset>
                </section>
              );
            })}
            <p class="note">{fill(t("goals.carryHelp"), { quarter: quarterName(target, t) })}</p>
            <p class="buttons">
              <button class="button" type="submit">
                {t("goals.saveReview")}
              </button>{" "}
              <a href={`/goals?q=${q}`}>{t("goals.back")}</a>
            </p>
          </form>
        </>
      )}
    </Layout>,
    notice && !OK.includes(notice) && notice !== "interrupted" ? 400 : 200,
  );
}

goals.post("/review", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const account = c.get("account") as Account;
  const today = todayIn(account.time_zone);
  const qRaw = field(form, "q");
  if (!isQuarter(qRaw)) return c.redirect("/goals", 303);
  const q = qRaw;
  // A form shown again keeps the quarter that was sent.
  const again = (n: Notice, d: ReviewDraft) => reviewPage(c, n, d, q);
  const list = await loadGoals(c, account, q);
  const typed: ReviewDraft = new Map(
    list.map((g) => [g.id, { outcome: field(form, `outcome_${g.id}`), next: field(form, `next_${g.id}`), helped: field(form, `helped_${g.id}`).slice(0, MAX_HELPED) }]),
  );
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return again("stale", typed);
  if (!reviewOpen(q, today) || list.length === 0) return c.redirect(`/goals?q=${q}`, 303);
  if (list.some((g) => field(form, `helped_${g.id}`).length > MAX_HELPED)) return again("tooLong", typed);
  // A goal is reviewed when both "how it went" and "what next" are picked; one without the other is a mistake to show.
  const done = list.filter((g) => {
    const d = typed.get(g.id)!;
    return isOutcome(d.outcome) && isNextStep(d.next);
  });
  // Started but not finished: one of the two picked, or "what helped" typed without both (it would be lost).
  const half = list.some((g) => incomplete(typed.get(g.id)!));
  if (half || done.length === 0) return again("reviewIncomplete", typed);

  const db = c.env.DB;
  const id = account.account_id;
  const now = Date.now();
  const target = carryTarget(q, today);
  const stmts: D1PreparedStatement[] = [];
  const carry: string[] = [];
  for (const g of done) {
    const d = typed.get(g.id)!;
    const keepHelped = g.helped === "unreadable" && !d.helped;
    const review = keepHelped ? null : await encryptJson(c.env.COACH_DATA_KEY, id, "goal", { helped: d.helped } satisfies ReviewBody);
    stmts.push(
      db
        .prepare(
          `UPDATE goals SET outcome = ?, next_step = ?, ${keepHelped ? "" : "review_enc = ?, "}reviewed_at = ?, updated_at = ? WHERE id = ? AND account_id = ?`,
        )
        .bind(...(keepHelped ? [d.outcome, d.next, now, now, g.id, id] : [d.outcome, d.next, review, now, now, g.id, id])),
    );
    // Copied only when the goal first moves to keep or change: saving the review again doesn't bring back a copy the
    // person deleted, and a later "let go" leaves the copy for them to delete (the page says so).
    const wasCarried = g.nextStep === "keep" || g.nextStep === "change";
    if ((d.next === "keep" || d.next === "change") && !wasCarried) carry.push(g.id);
  }
  // Kept and changed goals are copied once (a unique index on carried_from), while the target quarter has room. The
  // stored text is copied as it is: same account, same purpose, so it opens the same way.
  for (const gid of carry) {
    const newId = (await hmac(cookieKey(c), "goal-carry", `${id}|${gid}`)).slice(0, 22);
    stmts.push(
      db
        .prepare(
          `INSERT INTO goals (id, account_id, quarter, value_slot, body_enc, carried_from, created_at, updated_at)
           SELECT ?, account_id, ?, value_slot, body_enc, id, ?, ? FROM goals
           WHERE id = ? AND account_id = ? AND quarter <> ?
             AND (SELECT COUNT(*) FROM goals WHERE account_id = ? AND quarter = ?) < ?
           ON CONFLICT DO NOTHING`,
        )
        .bind(newId, target, now, now, gid, id, target, id, target, MAX_GOALS),
    );
  }
  await db.batch(stmts);
  // Anything that should have been copied and isn't there now: the target quarter was full.
  let missing = 0;
  if (carry.length) {
    const rows = (
      await db
        .prepare(`SELECT carried_from FROM goals WHERE account_id = ? AND carried_from IN (${carry.map(() => "?").join(",")})`)
        .bind(id, ...carry)
        .all<{ carried_from: string }>()
    ).results;
    missing = carry.length - rows.length;
  }
  return c.redirect(`/goals?q=${carry.length ? target : q}&notice=${missing ? "carriedFull" : "reviewed"}`, 303);
});

// ---- one goal (last, so /goals/check and /goals/review are matched first) ----

goals.get(ID_PATH, async (c) => {
  const account = c.get("account") as Account;
  const g = await oneGoal(c, account, c.req.param("id"));
  if (!g) return c.notFound();
  const today = todayIn(account.time_zone);
  if (!editableQuarter(g.quarter, today)) return c.redirect(`/goals?q=${g.quarter}`, 303);
  const b = g.body === "unreadable" ? { what: "", why: "", when: "", then: "" } : g.body;
  return goalForm(c, g.id, { q: g.quarter, values: g.valueSlots, ...b }, null, undefined, g.body === "unreadable");
});

goals.post(ID_PATH, async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const account = c.get("account") as Account;
  const g = await oneGoal(c, account, c.req.param("id"));
  if (!g) return c.redirect("/goals?notice=gone", 303);
  const today = todayIn(account.time_zone);
  const { draft, problem } = readDraft(form, g.quarter);
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return goalForm(c, g.id, draft, "stale");
  if (!editableQuarter(g.quarter, today)) return goalForm(c, g.id, draft, "closed");
  if (problem) return goalForm(c, g.id, draft, problem);
  const kept = await checkedSlots(c, account, draft.values);
  if (kept.length > MAX_GOAL_VALUES) return goalForm(c, g.id, draft, "tooManyValues");
  const slot = kept.length ? kept.join(" ") : null;
  const body = await encryptJson(c.env.COACH_DATA_KEY, account.account_id, "goal", { what: draft.what, why: draft.why, when: draft.when, then: draft.then } satisfies GoalBody);
  const res = await c.env.DB.prepare("UPDATE goals SET value_slot = ?, body_enc = ?, updated_at = ? WHERE id = ? AND account_id = ?")
    .bind(slot, body, Date.now(), g.id, account.account_id)
    .run();
  if (res.meta.changes === 0) return c.redirect("/goals?notice=gone", 303);
  return c.redirect(`/goals?q=${g.quarter}&notice=saved`, 303);
});

goals.post(`${ID_PATH}/delete`, async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return c.text("Forbidden", 403);
  const account = c.get("account") as Account;
  const id = c.req.param("id");
  if (!ID.test(id)) return c.notFound();
  const row = await c.env.DB.prepare("SELECT quarter FROM goals WHERE id = ? AND account_id = ?").bind(id, account.account_id).first<{ quarter: string }>();
  if (!row) return c.redirect("/goals?notice=gone", 303);
  // Its weekly checks go with it (ON DELETE CASCADE); a copy made at a review stays, as a goal of its own.
  await c.env.DB.prepare("DELETE FROM goals WHERE id = ? AND account_id = ?").bind(id, account.account_id).run();
  return c.redirect(`/goals?q=${row.quarter}&notice=deleted`, 303);
});
