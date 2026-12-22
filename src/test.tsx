// Big Five test and results (plan §1, §4; slice C3).
// The test is 5 pages of 10 items. Answers from earlier pages travel in hidden fields; nothing is written to D1
// until the last page is answered (no half-finished tests stored, one write per test).
import { readingOf } from "./readings-data";
import { recomputeAccount } from "./schedule";
import { Hono, type Context } from "hono";
import {
  band,
  INSTRUCTIONS,
  ITEM_SET,
  ITEMS,
  NOT_VALIDATED_NOTE,
  pageItems,
  PAGES,
  PER_PAGE,
  realChange,
  SCALE,
  score,
  TRAIT_COLUMNS,
  TRAIT_NAMES,
  TRAITS,
  type Scores,
  type Trait,
} from "./big5";
import { hmac, randomToken } from "./crypto";
import { suggestion } from "./suggestions";
import type { AppEnv } from "./http";
import { fill, isLang, LANGS, messages, translator, type Lang, type MsgKey, type T } from "./i18n";
import { Layout } from "./layout";
import { dayShort } from "./activity";
import { todayIn } from "./journal";
import { Crumbs, Place, PrevNext, Purpose } from "./ui";
import { checkFormToken, cookieKey, formToken, requireAccount, sameOrigin, type Account } from "./session";

export const test = new Hono<AppEnv>();
// A test page sent after the session ended (1 day, or signed out elsewhere) loses its answers: after sign-in the
// intro says so instead of starting silently.
test.use("*", async (c, next) => {
  if (!c.get("account") && c.req.method === "POST") {
    const q = new URLSearchParams({ next: "/test?interrupted=1" });
    if (c.get("sessionExpired")) q.set("silent", "1");
    return c.redirect(`/auth/sign-in?${q}`, 303);
  }
  return requireAccount(c, next);
});
export const results = new Hono<AppEnv>();
results.use("*", requireAccount);

function frame(c: Context<AppEnv>) {
  const lang = c.get("lang");
  return { lang, t: translator(lang), account: c.get("account") as Account };
}

function NotValidated({ itemLang }: { itemLang: Lang }) {
  const note = NOT_VALIDATED_NOTE[itemLang];
  return note ? (
    <p class="notice" lang={itemLang}>
      {note}
    </p>
  ) : null;
}

async function intro(c: Context<AppEnv>, restarted: boolean) {
  const { lang, t, account } = frame(c);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const taken = await c.env.DB.prepare("SELECT 1 FROM big5_results WHERE account_id = ? LIMIT 1").bind(account.account_id).first();
  return c.html(
    <Layout lang={lang} t={t} title={t("test.title")} path="/test" account={account} csrf={csrf} crisis>
      <h1>{t("test.title")}</h1>
      <Purpose t={t} hint="test" />
      {taken ? (
        <p>
          <a href="/results">{t("nav.results")} →</a>
        </p>
      ) : null}
      {restarted ? (
        <p class="error" role="alert">
          {t("test.restart")}
        </p>
      ) : null}
      <p class="lead">{t("test.intro")}</p>
      <p>{INSTRUCTIONS[lang]}</p>
      <NotValidated itemLang={lang} />
      <form method="post" action="/test">
        <input type="hidden" name="_csrf" value={csrf} />
        <input type="hidden" name="page" value="0" />
        <input type="hidden" name="item_lang" value={lang} />
        <input type="hidden" name="tid" value={randomToken(16)} />
        <p>
          <button class="button" type="submit">
            {t("test.start")}
          </button>
        </p>
      </form>
      <p class="note">{t("test.source")}</p>
    </Layout>,
    restarted && c.req.method === "POST" ? 400 : 200,
  );
}

/** Answers a1..aN from the form: a number 1..5 where given and valid, else undefined. */
function readAnswers(form: FormData, upTo: number): (number | undefined)[] {
  const out: (number | undefined)[] = [];
  for (let n = 1; n <= upTo; n++) {
    const v = form.get(`a${n}`);
    out.push(typeof v === "string" && /^[1-5]$/.test(v) ? Number(v) : undefined);
  }
  return out;
}

async function testPage(
  c: Context<AppEnv>,
  page: number,
  itemLang: Lang,
  tid: string,
  answers: (number | undefined)[],
  missing: boolean,
) {
  const { lang, t, account } = frame(c);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const before = answers.slice(0, (page - 1) * PER_PAGE);
  const last = page === PAGES;
  return c.html(
    <Layout lang={lang} t={t} title={t("test.title")} path="/test" account={account} csrf={csrf} crisis>
      <h1>{t("test.title")}</h1>
      <p class="note">
        {fill(t("test.page"), { n: String(page), total: String(PAGES) })} · {t("test.langwarn")}
      </p>
      <progress max={PAGES} value={page - 1} aria-hidden="true"></progress>
      <NotValidated itemLang={itemLang} />
      {missing ? (
        <p class="error" role="alert" id="missing">
          {t("test.missing")}
        </p>
      ) : null}
      <form method="post" action="/test" class="items">
        <input type="hidden" name="_csrf" value={csrf} />
        <input type="hidden" name="page" value={String(page)} />
        <input type="hidden" name="item_lang" value={itemLang} />
        <input type="hidden" name="tid" value={tid} />
        {before.map((a, i) => (
          <input type="hidden" name={`a${i + 1}`} value={String(a)} />
        ))}
        {pageItems(page).map((item) => {
          const current = answers[item.n - 1];
          const unanswered = missing && current === undefined;
          return (
            <fieldset
              class={unanswered ? "item missing" : "item"}
              aria-describedby={unanswered ? `missing-${item.n}` : undefined}
            >
              <legend lang={itemLang}>
                <span class="num">{item.n}.</span> {item.text[itemLang]}
              </legend>
              {unanswered ? (
                <p class="error" id={`missing-${item.n}`}>
                  {t("test.unanswered")}
                </p>
              ) : null}
              <div class="scale">
                {SCALE[itemLang].map((label, i) => (
                  <label lang={itemLang}>
                    <input type="radio" name={`a${item.n}`} value={String(i + 1)} checked={current === i + 1} required />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          );
        })}
        <p>
          <button class="button" type="submit">
            {last ? t("test.finish") : t("test.next")}
          </button>
        </p>
      </form>
    </Layout>,
    missing ? 400 : 200,
  );
}

test.get("/", (c) => intro(c, c.req.query("interrupted") === "1"));

test.post("/", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return c.text("Forbidden", 403);
  const itemLang = form.get("item_lang");
  const pageRaw = form.get("page");
  const page = typeof pageRaw === "string" && /^[0-5]$/.test(pageRaw) ? Number(pageRaw) : -1;
  const tidRaw = form.get("tid");
  const tid = typeof tidRaw === "string" && ID.test(tidRaw) ? tidRaw : null;
  if (!isLang(itemLang) || page < 0 || !tid) return intro(c, true);
  if (page === 0) return testPage(c, 1, itemLang, tid, [], false);

  const answers = readAnswers(form, page * PER_PAGE);
  // Earlier pages travel in hidden fields; if any is gone, the test can't be finished honestly: start again.
  if (answers.slice(0, (page - 1) * PER_PAGE).some((a) => a === undefined)) return intro(c, true);
  if (answers.slice((page - 1) * PER_PAGE).some((a) => a === undefined)) return testPage(c, page, itemLang, tid, answers, true);
  if (page < PAGES) return testPage(c, page + 1, itemLang, tid, answers, false);

  const all = answers as number[];
  const s = score(all);
  const account = c.get("account") as Account;
  // One test, one row: the id comes from this test's tid (set on its first page) and the account, so a double
  // click or a resubmit after Back finds the same row. The HMAC keeps ids unguessable and per account.
  const id = (await hmac(cookieKey(c), "big5-result", `${account.account_id}|${tid}`)).slice(0, 22);
  await c.env.DB.prepare(
    `INSERT INTO big5_results (id, account_id, taken_at, lang, item_set, answers,
       extraversion, agreeableness, conscientiousness, emotional_stability, intellect)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
  )
    .bind(id, account.account_id, Date.now(), itemLang, ITEM_SET, JSON.stringify(all), s.E, s.A, s.C, s.ES, s.I)
    .run();
  // A retake reminder by email now counts its 3 months from this test (C9).
  await recomputeAccount(c.env.DB, account.account_id);
  return c.redirect(`/results/${id}`, 303);
});

// ---- Results ----

type ResultRow = {
  id: string;
  taken_at: number;
  lang: string;
  item_set: string;
  extraversion: number;
  agreeableness: number;
  conscientiousness: number;
  emotional_stability: number;
  intellect: number;
};

function scoresOf(r: ResultRow): Scores {
  const out = {} as Scores;
  for (const t of TRAITS) out[t] = r[TRAIT_COLUMNS[t] as keyof ResultRow] as number;
  return out;
}

function dateText(ms: number, lang: Lang, tz: string, style: "long" | "medium" = "long"): string {
  try {
    // English dates the European way ("1 December 2026"): Coach's users are in Europe.
    return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { dateStyle: style, timeZone: tz }).format(ms);
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

/** The last comparable test, if any. */
type Before = { scores: Scores; date: string } | null;

/** Each trait's reading (R4b, Q17). */
const TRAIT_READINGS: Record<Trait, string> = {
  E: "big5-extraversion",
  A: "big5-agreeableness",
  C: "big5-conscientiousness",
  ES: "big5-stability",
  I: "big5-intellect",
};

function TraitScore({ trait, value, lang, t, before }: { trait: Trait; value: number; lang: Lang; t: T; before: Before }) {
  const b = band(value);
  const id = `trait-${trait}`;
  const low = t(`trait.${trait}.low` as MsgKey);
  const high = t(`trait.${trait}.high` as MsgKey);
  const diff = before ? value - before.scores[trait] : 0;
  return (
    <section class="trait" aria-labelledby={id}>
      <h2 id={id}>{TRAIT_NAMES[trait][lang]}</h2>
      <p class="note">{t(`trait.${trait}` as MsgKey)}</p>
      <Place value={value} label={fill(t("results.aria"), { score: String(value), low, high })} />
      <p class="ends" aria-hidden="true">
        <span>{low}</span>
        <span>{high}</span>
      </p>
      <p class="score">{b === "middle" ? t("results.mid") : fill(t("results.near"), { end: b === "low" ? low : high })}</p>
      {before ? (
        <p class="note">
          {realChange(diff)
            ? fill(t("results.moved"), { date: before.date, end: diff > 0 ? high : low })
            : fill(t("results.same"), { date: before.date })}
        </p>
      ) : null}
      {/* The study's average is above the middle part (60) on these two only (plan §6.6, finding 2). */}
      {trait === "A" || trait === "I" ? <p class="note">{fill(t("results.common"), { end: high })}</p> : null}
      <Suggestions trait={trait} lang={lang} t={t} b={b} />
      <details class="others">
        <summary>{t("results.other")}</summary>
        {(["low", "middle", "high"] as const)
          .filter((x) => x !== b)
          .map((x) => (
            <>
              <h3>{x === "middle" ? t("results.mid") : x === "low" ? low : high}</h3>
              <Suggestions trait={trait} lang={lang} t={t} b={x} />
            </>
          ))}
      </details>
      <p>
        <a href={`/readings/${TRAIT_READINGS[trait]}`}>{fill(t("results.read"), { title: readingOf(lang, TRAIT_READINGS[trait])!.title })}</a>
      </p>
    </section>
  );
}

function Suggestions({ trait, lang, t, b }: { trait: Trait; lang: Lang; t: T; b: ReturnType<typeof band> }) {
  const s = suggestion(lang, trait, b);
  return (
    <div class="suggestion">
      <p>{s.summary}</p>
      <dl>
        <dt>{t("results.strengths")}</dt>
        <dd>{s.strengths}</dd>
        <dt>{t("results.try")}</dt>
        <dd>{s.try}</dd>
        <dt>
          {s.exercise.kind === "gratitude" ? (
            <a href="/journal">{s.exercise.label}</a>
          ) : s.exercise.kind === "thoughts" ? (
            <a href="/thoughts/new">{s.exercise.label}</a>
          ) : s.exercise.kind === "reminders" ? (
            <a href="/reminders/new?kind=custom">{s.exercise.label}</a>
          ) : (
            s.exercise.label
          )}
        </dt>
        <dd>{s.exercise.text}</dd>
      </dl>
      {/* Extra notes (e.g. "talk to a doctor… Coach is not therapy") stand out, never the quietest line. */}
      {s.extra.map((x) => (
        <p class="notice">{x}</p>
      ))}
    </div>
  );
}

const ID = /^[A-Za-z0-9_-]{22}$/;

results.get("/", async (c) => {
  const { lang, t, account } = frame(c);
  const rows = (
    await c.env.DB.prepare("SELECT * FROM big5_results WHERE account_id = ? ORDER BY taken_at DESC LIMIT 100")
      .bind(account.account_id)
      .all<ResultRow>()
  ).results;
  const csrf = await formToken(c, c.get("sessionHash") as string);
  return c.html(
    <Layout lang={lang} t={t} title={t("results.history")} path="/results" account={account} csrf={csrf} crisis>
      <h1>{t("results.history")}</h1>
      <Purpose t={t} hint="results" />
      {rows.length === 0 ? (
        <p>{t("results.none")}</p>
      ) : (
        <div class="scroll">
        <table class="history">
          <thead>
            <tr>
              <th scope="col">{t("results.date")}</th>
              <th scope="col">{t("results.lang")}</th>
              {TRAITS.map((tr) => (
                <th scope="col">{TRAIT_NAMES[tr][lang]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const s = scoresOf(r);
              return (
                <tr>
                  <th scope="row">
                    <a href={`/results/${r.id}`}>{dateText(r.taken_at, lang, account.time_zone, "medium")}</a>
                  </th>
                  <td class="lang">
                    {isLang(r.lang) ? messages(r.lang)["lang.name"] : r.lang}
                    {isLang(r.lang) && NOT_VALIDATED_NOTE[r.lang] ? <span aria-hidden="true">*</span> : null}
                  </td>
                  {TRAITS.map((tr) => (
                    <td>{s[tr]}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      )}
      {rows.length > 0 ? <p class="note">{t("results.nocompare")}</p> : null}
      {LANGS.filter((l) => NOT_VALIDATED_NOTE[l] && rows.some((r) => r.lang === l)).map((l) => (
        <p class="notice" lang={l}>
          * {messages(l)["lang.name"]}: {NOT_VALIDATED_NOTE[l]}
        </p>
      ))}
      <p>
        <a class="button" href="/test">
          {rows.length === 0 ? t("test.start") : t("results.again")}
        </a>
      </p>
    </Layout>,
  );
});

results.get("/:id", async (c) => {
  const { lang, t, account } = frame(c);
  const id = c.req.param("id");
  const row = ID.test(id)
    ? await c.env.DB.prepare("SELECT * FROM big5_results WHERE id = ? AND account_id = ?").bind(id, account.account_id).first<ResultRow>()
    : null;
  if (!row) return c.notFound();
  const s = scoresOf(row);
  const itemLang = isLang(row.lang) ? row.lang : "en";
  const csrf = await formToken(c, c.get("sessionHash") as string);
  // Older / Newer results in the history's order (taken_at, then id) (C10a: entry navigation).
  type Ref = { id: string; taken_at: number };
  const [older, newer] = await Promise.all([
    c.env.DB.prepare(
      "SELECT id, taken_at FROM big5_results WHERE account_id = ? AND (taken_at < ? OR (taken_at = ? AND id < ?)) ORDER BY taken_at DESC, id DESC LIMIT 1",
    )
      .bind(account.account_id, row.taken_at, row.taken_at, row.id)
      .first<Ref>(),
    c.env.DB.prepare(
      "SELECT id, taken_at FROM big5_results WHERE account_id = ? AND (taken_at > ? OR (taken_at = ? AND id > ?)) ORDER BY taken_at ASC, id ASC LIMIT 1",
    )
      .bind(account.account_id, row.taken_at, row.taken_at, row.id)
      .first<Ref>(),
  ]);
  // Only the same questions compare: the last test in the same language and item set (Q20).
  const last = await c.env.DB.prepare(
    "SELECT * FROM big5_results WHERE account_id = ? AND lang = ? AND item_set = ? AND (taken_at < ? OR (taken_at = ? AND id < ?)) ORDER BY taken_at DESC, id DESC LIMIT 1",
  )
    .bind(account.account_id, row.lang, row.item_set, row.taken_at, row.taken_at, row.id)
    .first<ResultRow>();
  const before: Before = last ? { scores: scoresOf(last), date: dateText(last.taken_at, lang, account.time_zone, "medium") } : null;
  const ref = (r: Ref | null) => (r ? { href: `/results/${r.id}`, label: dayShort(todayIn(account.time_zone, r.taken_at), lang) } : null);
  return c.html(
    <Layout lang={lang} t={t} title={t("results.title")} path={`/results/${id}`} account={account} csrf={csrf} crisis>
      <div class="entry-nav">
        <Crumbs t={t} kind="test" typeKey="test" label={dayShort(todayIn(account.time_zone, row.taken_at), lang)} />
        <PrevNext t={t} older={ref(older)} newer={ref(newer)} />
      </div>
      <h1>{t("results.title")}</h1>
      <p class="note">{fill(t("results.taken"), { date: dateText(row.taken_at, lang, account.time_zone) })}</p>
      <p>{t("results.note")}</p>
      <NotValidated itemLang={itemLang} />
      {TRAITS.map((tr) => (
        <TraitScore trait={tr} value={s[tr]} lang={lang} t={t} before={before} />
      ))}
      <h2>
        <a href="/programme/bigfive-6w">{t("programme.name.bigfive-6w")}</a>
      </h2>
      <p>{t("programme.line.bigfive-6w")}</p>
      <p class="buttons">
        <a class="button secondary" href="/results">
          {t("results.history")}
        </a>
        <a class="button secondary" href="/test">
          {t("results.again")}
        </a>
      </p>
    </Layout>,
  );
});

/** For tests: how many items the test has. */
export const ITEM_COUNT = ITEMS.length;
