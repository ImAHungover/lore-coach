// Values (plan §6.2, slice C12): a person picks 3–5 values from the list in content/<lang>/values.md (up to 2 of
// their own, Q7), says what each means to them, puts them in order, and once a week rates "How much did I live by
// this lately?" 1–5. Notes and own names are encrypted (purpose "value"); scores are numbers. URLs carry no text.
import { Hono, type Context } from "hono";
import { fmtDay, mondayOf } from "./activity";
import { encryptJson } from "./crypt";
import { field, openBody, requireAccountForWriting } from "./forms";
import type { AppEnv } from "./http";
import { fill, translator, type Lang, type T } from "./i18n";
import { shiftDay, todayIn } from "./journal";
import { Layout } from "./layout";
import { Purpose } from "./ui";
import { checkFormToken, formToken, sameOrigin, type Account } from "./session";
import {
  isOwnSlot,
  isSlot,
  MAX_NOTE,
  MAX_OWN_NAME,
  MAX_VALUES,
  MIN_VALUES,
  OWN_SLOTS,
  valuesText,
} from "./values-data";

export const values = new Hono<AppEnv>();

// A save sent after the session ended goes to sign-in, and afterwards back here saying nothing was saved.
values.use(
  "*",
  requireAccountForWriting((path) => (path === "/values/choose" ? "/values/choose?interrupted=1" : "/values?interrupted=1")),
);

/** How many weeks the trend shows. */
export const TREND_WEEKS = 12;

export type ValueBody = { note: string; name: string };
export type MyValue = {
  slot: string;
  rank: number;
  own: boolean;
  /** The list's word, or the own value's name ("" when it can't be opened). */
  word: string;
  /** The list's one line (empty for own values). */
  line: string;
  note: string;
  unreadable: boolean;
};

/** The account's values in their order, with words in the page's language and notes decrypted. */
export async function loadValues(c: Context<AppEnv>, account: Account, lang: Lang): Promise<MyValue[]> {
  const rows = (
    await c.env.DB.prepare("SELECT slot, rank, body_enc FROM value_choices WHERE account_id = ? ORDER BY rank, slot")
      .bind(account.account_id)
      .all<{ slot: string; rank: number; body_enc: string }>()
  ).results;
  const list = new Map(valuesText(lang).values.map((v) => [v.key, v]));
  return Promise.all(
    rows.map(async (r) => {
      const body = await openBody<ValueBody>(c, account, "value", r.body_enc);
      const unreadable = body === "unreadable";
      const own = isOwnSlot(r.slot);
      const fromList = list.get(r.slot);
      return {
        slot: r.slot,
        rank: r.rank,
        own,
        // A key that left the list (a later content change) still shows, by its key.
        word: own ? (unreadable ? "" : body.name) : (fromList?.word ?? r.slot),
        line: own ? "" : (fromList?.line ?? ""),
        note: unreadable ? "" : body.note,
        unreadable,
      };
    }),
  );
}

/** Scores of one week by slot. */
export async function weekScores(c: Context<AppEnv>, account: Account, monday: string): Promise<Map<string, number>> {
  const rows = (
    await c.env.DB.prepare("SELECT slot, score FROM value_checks WHERE account_id = ? AND week = ?")
      .bind(account.account_id, monday)
      .all<{ slot: string; score: number }>()
  ).results;
  return new Map(rows.map((r) => [r.slot, r.score]));
}

const valueName = (v: MyValue, t: T) => (v.word ? v.word : t("values.unreadableName"));

/** The weekly check: a 1–5 scale for each value. `back` says where a save returns to (a fixed choice). */
export function CheckForm({ t, lang, csrf, mine, scores, back }: { t: T; lang: Lang; csrf: string; mine: MyValue[]; scores: Map<string, number>; back: "values" | "week" }) {
  return (
    <form method="post" action="/values/check" class="stack values-check">
      <input type="hidden" name="_csrf" value={csrf} />
      <input type="hidden" name="back" value={back} />
      <p>
        {valuesText(lang).question}{" "}
        <span class="note" id={`scale-help-${back}`}>
          ({t("values.scaleHelp")})
        </span>
      </p>
      {mine.map((v) => (
        <fieldset class="scale" aria-describedby={`scale-help-${back}`}>
          <legend>{valueName(v, t)}</legend>
          {[1, 2, 3, 4, 5].map((n) => (
            <label>
              <input type="radio" name={`score_${v.slot}`} value={String(n)} checked={scores.get(v.slot) === n} /> {String(n)}
            </label>
          ))}
        </fieldset>
      ))}
      <p class="buttons">
        <button class="button" type="submit">
          {t("values.saveCheck")}
        </button>
      </p>
    </form>
  );
}

type Notice = "saved" | "checked" | "interrupted" | "stale" | "tooLong" | "noScore" | "count";

function noticeFrom(c: Context<AppEnv>): Notice | null {
  const n = c.req.query("notice") ?? (c.req.query("interrupted") === "1" ? "interrupted" : null);
  return n === "saved" || n === "checked" || n === "interrupted" ? n : null;
}

function NoticeLine({ t, notice, account, picked }: { t: T; notice: Notice | null; account: Account; picked?: number }) {
  if (!notice) return null;
  const text: Record<Notice, string> = {
    saved: t("values.saved"),
    checked: t("values.checkSaved"),
    interrupted: t("values.interrupted"),
    stale: fill(t("journal.stale"), { name: account.name }),
    tooLong: fill(t("values.tooLong"), { note: String(MAX_NOTE), name: String(MAX_OWN_NAME) }),
    noScore: t("values.noScore"),
    count: fill(t("values.countError"), { n: String(picked ?? 0) }),
  };
  const ok = notice === "saved" || notice === "checked";
  return (
    <p class={ok ? "ok" : "error"} role={ok ? "status" : "alert"}>
      {text[notice]}
    </p>
  );
}

async function mainPage(c: Context<AppEnv>, notice: Notice | null, typed?: Map<string, string>) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const today = todayIn(account.time_zone);
  const monday = mondayOf(today);
  const first = shiftDay(monday, -7 * (TREND_WEEKS - 1));
  const [mine, scores, history] = await Promise.all([
    loadValues(c, account, lang),
    weekScores(c, account, monday),
    c.env.DB.prepare("SELECT week, slot, score FROM value_checks WHERE account_id = ? AND week >= ? ORDER BY week")
      .bind(account.account_id, first)
      .all<{ week: string; slot: string; score: number }>(),
  ]);
  const weeks = Array.from({ length: TREND_WEEKS }, (_, i) => shiftDay(first, 7 * i));
  const byKey = new Map(history.results.map((r) => [`${r.week}|${r.slot}`, r.score]));
  const short = (d: string) => fmtDay(d, lang, { day: "numeric", month: "short" });

  return c.html(
    <Layout lang={lang} t={t} title={t("values.title")} path="/values" account={account} csrf={csrf} crisis>
      <h1>{t("values.title")}</h1>
      <Purpose t={t} hint="values" />
      <NoticeLine t={t} notice={notice} account={account} />
      {mine.length === 0 ? (
        <>
          <p class="lead">{valuesText(lang).intro}</p>
          <p class="note">{t("values.none")}</p>
          <p>
            <a class="button" href="/values/choose">
              {t("values.choose")}
            </a>
          </p>
        </>
      ) : (
        <>
          <h2>{t("values.checkTitle")}</h2>
          <CheckForm t={t} lang={lang} csrf={csrf} mine={mine} scores={scores} back="values" />

          <h2>{t("values.mine")}</h2>
          <form method="post" action="/values/notes" class="stack values-list">
            <input type="hidden" name="_csrf" value={csrf} />
            {mine.map((v) => (
              <div class="value-card">
                <div class="value-head">
                  <h3>
                    {valueName(v, t)}
                    {v.own ? <span class="note"> · {t("values.ownMark")}</span> : null}
                  </h3>
                  <p class="inline-field">
                    <label for={`rank_${v.slot}`}>
                      {t("values.order")}
                      <span class="sr-only"> · {valueName(v, t)}</span>
                    </label>{" "}
                    <select id={`rank_${v.slot}`} name={`rank_${v.slot}`}>
                      {mine.map((_, i) => (
                        <option value={String(i + 1)} selected={v.rank === i + 1}>
                          {String(i + 1)}
                        </option>
                      ))}
                    </select>
                  </p>
                </div>
                {v.line ? <p class="note">{v.line}</p> : null}
                {v.unreadable ? (
                  <p class="notice" role="alert">
                    {t("values.unreadable")}
                  </p>
                ) : null}
                {v.own && v.unreadable ? null : (
                  <p>
                    <label for={`note_${v.slot}`}>
                      {t("values.meaning")}
                      <span class="sr-only"> · {valueName(v, t)}</span>
                    </label>
                    <br />
                    <textarea id={`note_${v.slot}`} name={`note_${v.slot}`} rows={2} maxlength={MAX_NOTE}>
                      {typed?.get(v.slot) ?? v.note}
                    </textarea>
                  </p>
                )}
                <ol class="trend" aria-label={`${valueName(v, t)}: ${t("values.trend")}`}>
                  {weeks.map((w) => {
                    const s = byKey.get(`${w}|${v.slot}`);
                    return (
                      <li class={s ? `s${s}` : "none"}>
                        <span class="sr-only">
                          {s ? fill(t("values.trendWeek"), { date: short(w), score: String(s) }) : fill(t("values.trendNone"), { date: short(w) })}
                        </span>
                      </li>
                    );
                  })}
                </ol>
                <p class="note trend-label">{t("values.trend")}</p>
              </div>
            ))}
            <p class="buttons">
              <button class="button" type="submit">
                {t("values.saveNotes")}
              </button>{" "}
              <a class="button secondary" href="/values/choose">
                {t("values.change")}
              </a>
            </p>
          </form>
        </>
      )}
    </Layout>,
    notice === "stale" || notice === "tooLong" || notice === "noScore" ? 400 : 200,
  );
}

values.get("/", (c) => mainPage(c, noticeFrom(c)));

// ---- choosing ----

type Choice = { slots: Set<string>; own: [string, string]; keep: [boolean, boolean] };

async function choosePage(c: Context<AppEnv>, notice: Notice | null, typed?: Choice) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const mine = await loadValues(c, account, lang);
  const chosen = typed?.slots ?? new Set(mine.map((v) => v.slot));
  const own: [string, string] = typed?.own ?? [
    mine.find((v) => v.slot === "own1")?.word ?? "",
    mine.find((v) => v.slot === "own2")?.word ?? "",
  ];
  // An own value that can't be opened (wrong key after a restore) is kept unless the person unticks it or types a
  // new name over it: it may open again once the right key is back.
  const locked = OWN_SLOTS.map((s) => !!mine.find((v) => v.slot === s && v.unreadable));
  const keep = typed?.keep ?? [locked[0]!, locked[1]!];
  const text = valuesText(lang);
  const picked = typed ? typed.slots.size + typed.own.filter((n, i) => n || typed.keep[i]).length : 0;
  return c.html(
    <Layout lang={lang} t={t} title={t("values.choose")} path="/values/choose" account={account} csrf={csrf} crisis>
      <h1>{t("values.choose")}</h1>
      <p class="lead">{text.intro}</p>
      <NoticeLine t={t} notice={notice} account={account} picked={picked} />
      <form method="post" action="/values/choose" class="stack">
        <input type="hidden" name="_csrf" value={csrf} />
        <fieldset class="value-pick">
          <legend>{t("values.chooseHelp")}</legend>
          <ul class="value-options">
            {text.values.map((v) => (
              <li>
                <label title={v.line}>
                  <input type="checkbox" name="value" value={v.key} checked={chosen.has(v.key)} />
                  <span class="value-word">{v.word}</span>
                  <span class="sr-only"> · {v.line}</span>
                </label>
              </li>
            ))}
          </ul>
          <details class="value-meanings">
            <summary>{t("values.meanings")}</summary>
            <dl>
              {text.values.map((v) => (
                <>
                  <dt>{v.word}</dt>
                  <dd>{v.line}</dd>
                </>
              ))}
            </dl>
          </details>
        </fieldset>
        <fieldset>
          <legend>{t("values.own")}</legend>
          {OWN_SLOTS.map((s, i) => (
            <p>
              <label for={s}>{fill(t("values.ownN"), { n: String(i + 1) })}</label>
              <br />
              <input type="text" id={s} name={s} value={own[i]} maxlength={MAX_OWN_NAME} autocomplete="off" />
              {locked[i] ? (
                <>
                  <br />
                  <label>
                    <input type="checkbox" name={`keep_${s}`} value="1" checked={keep[i]} /> {t("values.keepUnreadable")}
                  </label>
                </>
              ) : null}
            </p>
          ))}
        </fieldset>
        <p class="buttons">
          <button class="button" type="submit">
            {t("values.saveChoice")}
          </button>{" "}
          <a href="/values">{t("values.back")}</a>
        </p>
      </form>
    </Layout>,
    notice === "stale" || notice === "tooLong" || notice === "count" ? 400 : 200,
  );
}

values.get("/choose", (c) => choosePage(c, c.req.query("interrupted") === "1" ? "interrupted" : null));

/** An own value removed or renamed: the slot may hold another value next, so its scores go and goals stop pointing at it. */
const ownSlotGone = (db: D1Database, id: string, slot: string) => [
  db.prepare("DELETE FROM value_checks WHERE account_id = ? AND slot = ?").bind(id, slot),
  // value_slot holds a goal's slots separated by spaces (goals.tsx): take out this one, keep the others.
  db.prepare(
    `UPDATE goals SET value_slot = NULLIF(trim(replace(' ' || value_slot || ' ', ' ' || ?2 || ' ', ' ')), '')
     WHERE account_id = ?1 AND instr(' ' || value_slot || ' ', ' ' || ?2 || ' ') > 0`,
  ).bind(id, slot),
];

values.post("/choose", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const account = c.get("account") as Account;
  const picked = new Set(form.getAll("value").filter((v): v is string => typeof v === "string" && isSlot(v) && !isOwnSlot(v)));
  const ownRaw: [string, string] = [field(form, "own1"), field(form, "own2")];
  const keepRaw: [boolean, boolean] = [form.get("keep_own1") === "1" && !ownRaw[0], form.get("keep_own2") === "1" && !ownRaw[1]];
  const typed: Choice = { slots: picked, own: [ownRaw[0].slice(0, MAX_OWN_NAME), ownRaw[1].slice(0, MAX_OWN_NAME)], keep: keepRaw };
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return choosePage(c, "stale", typed);
  if (ownRaw.some((n) => n.length > MAX_OWN_NAME)) return choosePage(c, "tooLong", typed);
  const db = c.env.DB;
  const id = account.account_id;
  const key = c.env.COACH_DATA_KEY;
  const lang = c.get("lang");
  const before = await loadValues(c, account, lang);
  const old = new Map(before.map((v) => [v.slot, v]));
  // "Keep" counts only for an own value that really can't be opened.
  const kept = OWN_SLOTS.map((s, i) => keepRaw[i] && !!old.get(s)?.unreadable);
  const ownIn = OWN_SLOTS.map((_, i) => !!ownRaw[i] || kept[i]!);
  const total = picked.size + ownIn.filter(Boolean).length;
  if (total < MIN_VALUES || total > MAX_VALUES) return choosePage(c, "count", typed);

  const now = Date.now();
  // The new set in order: values kept stay in their order, new ones go after them in list order.
  const want = [
    ...before.filter((v) => (v.own ? ownIn[OWN_SLOTS.indexOf(v.slot as "own1")] : picked.has(v.slot))).map((v) => v.slot),
    ...[...picked].filter((s) => !old.has(s)),
    ...OWN_SLOTS.filter((s, i) => ownRaw[i] && !old.has(s)),
  ];
  const stmts: D1PreparedStatement[] = [];
  for (const v of before) {
    if (want.includes(v.slot)) continue;
    stmts.push(db.prepare("DELETE FROM value_choices WHERE account_id = ? AND slot = ?").bind(id, v.slot));
    // An own value's past scores go with it (the slot may hold another value next); a list value's stay for later.
    if (v.own) stmts.push(...ownSlotGone(db, id, v.slot));
  }
  for (const [i, slot] of want.entries()) {
    const prev = old.get(slot);
    const own = isOwnSlot(slot);
    const name = own ? ownRaw[OWN_SLOTS.indexOf(slot)]! : "";
    const keepAsIs = prev?.unreadable && (own ? !name : true);
    // A renamed own value (or a new name typed over one that can't be opened) is a different value: its scores go.
    if (own && prev && name && (prev.unreadable || prev.word !== name)) stmts.push(...ownSlotGone(db, id, slot));
    if (keepAsIs) {
      // Can't be opened: the stored text stays as it is (it may open again with the right key); only its place moves.
      stmts.push(db.prepare("UPDATE value_choices SET rank = ?, updated_at = ? WHERE account_id = ? AND slot = ?").bind(i + 1, now, id, slot));
      continue;
    }
    const note = prev && !prev.unreadable ? prev.note : "";
    const body = await encryptJson(key, id, "value", { note, name } satisfies ValueBody);
    stmts.push(
      db
        .prepare(
          `INSERT INTO value_choices (account_id, slot, rank, body_enc, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (account_id, slot) DO UPDATE SET rank = excluded.rank, body_enc = excluded.body_enc, updated_at = excluded.updated_at`,
        )
        .bind(id, slot, i + 1, body, now, now),
    );
  }
  if (stmts.length) await db.batch(stmts);
  return c.redirect("/values?notice=saved", 303);
});

// ---- notes and order ----

values.post("/notes", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const mine = await loadValues(c, account, lang);
  const typed = new Map(mine.map((v) => [v.slot, field(form, `note_${v.slot}`).slice(0, MAX_NOTE)]));
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return mainPage(c, "stale", typed);
  if (mine.some((v) => field(form, `note_${v.slot}`).length > MAX_NOTE)) return mainPage(c, "tooLong", typed);
  // The new order: by the place picked, ties by the old order.
  const place = (v: MyValue) => {
    const n = Number(field(form, `rank_${v.slot}`));
    return Number.isInteger(n) && n >= 1 && n <= mine.length ? n : v.rank;
  };
  const ordered = [...mine].sort((a, b) => place(a) - place(b) || a.rank - b.rank);
  const db = c.env.DB;
  const id = account.account_id;
  const now = Date.now();
  const stmts = await Promise.all(
    ordered.map(async (v, i) => {
      // Only notes that were on the submitted form change (an older tab must not wipe a newer note). A row that can't
      // be opened keeps its stored text unless something new was typed for it; an own one always does (its name is
      // in the same encrypted text).
      const note = typed.get(v.slot) ?? "";
      if (!form.has(`note_${v.slot}`) || (v.unreadable && (v.own || !note))) {
        return db.prepare("UPDATE value_choices SET rank = ?, updated_at = ? WHERE account_id = ? AND slot = ?").bind(i + 1, now, id, v.slot);
      }
      const body = await encryptJson(c.env.COACH_DATA_KEY, id, "value", { note, name: v.own ? v.word : "" } satisfies ValueBody);
      return db
        .prepare("UPDATE value_choices SET rank = ?, body_enc = ?, updated_at = ? WHERE account_id = ? AND slot = ?")
        .bind(i + 1, body, now, id, v.slot);
    }),
  );
  if (stmts.length) await db.batch(stmts);
  return c.redirect("/values?notice=saved", 303);
});

// ---- the weekly check ----

values.post("/check", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const account = c.get("account") as Account;
  const back = form.get("back") === "week" ? "/week" : "/values";
  // Nothing typed is lost here (only taps), so a stale token just shows the page again.
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return mainPage(c, "stale");
  const rows = (
    await c.env.DB.prepare("SELECT slot FROM value_choices WHERE account_id = ?").bind(account.account_id).all<{ slot: string }>()
  ).results;
  const scores: [string, number][] = [];
  for (const { slot } of rows) {
    const n = Number(field(form, `score_${slot}`));
    if (Number.isInteger(n) && n >= 1 && n <= 5) scores.push([slot, n]);
  }
  if (scores.length === 0) return back === "/week" ? c.redirect("/week?notice=noScore", 303) : mainPage(c, "noScore");
  const monday = mondayOf(todayIn(account.time_zone));
  const now = Date.now();
  await c.env.DB.batch(
    scores.map(([slot, score]) =>
      c.env.DB.prepare(
        `INSERT INTO value_checks (account_id, week, slot, score, checked_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (account_id, week, slot) DO UPDATE SET score = excluded.score, checked_at = excluded.checked_at`,
      ).bind(account.account_id, monday, slot, score, now),
    ),
  );
  return c.redirect(`${back}?notice=checked`, 303);
});
