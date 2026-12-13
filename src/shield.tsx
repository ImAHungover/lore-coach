// The personal shield (plan §6.2, slice C14): a coat of arms in four parts — my values, my strengths (one line per
// Big Five trait from the latest test, content/<lang>/strengths.md), this quarter's goals and what I'm proud of — and
// a motto. Each part has a symbol and a colour the person picks; the words come from what already exists. "Keep this
// quarter's shield" saves a frozen copy, one per quarter. A print view and an SVG download. Pages work without
// JavaScript. Texts are encrypted (purpose "shield"); URLs carry only a quarter.
import { Hono, type Context } from "hono";
import { dayShort } from "./activity";
import { TRAIT_COLUMNS, TRAITS, type Scores } from "./big5";
import { encryptJson } from "./crypt";
import { field, openBody, requireAccountForWriting } from "./forms";
import { isQuarter, quarterOf, quarterStart } from "./goals-data";
import { goalTitle, loadGoals, quarterName } from "./goals";
import type { AppEnv } from "./http";
import { fill, translator, type Lang, type MsgKey, type T } from "./i18n";
import { dateLabel, todayIn, type GratitudeBody } from "./journal";
import { Layout } from "./layout";
import { checkFormToken, formToken, sameOrigin, type Account } from "./session";
import {
  chipSvg,
  cleanParts,
  cleanView,
  DEFAULT_PARTS,
  filledParts,
  isSym,
  isTint,
  MAX_MOTTO,
  MAX_PROUD,
  MAX_PROUD_LINES,
  PART_KEYS,
  shieldSvg,
  stripControl,
  strengthLines,
  swatchSvg,
  symbolIcon,
  SYMBOLS,
  TINTS,
  VALUES_SHOWN,
  type Part,
  type PartKey,
  type ShieldView,
} from "./shield-data";
import { Purpose } from "./ui";
import { loadValues } from "./values";

export const shield = new Hono<AppEnv>();

shield.use(
  "*",
  requireAccountForWriting((path) => (path === "/shield/edit" || path === "/shield/proud" ? `${path}?interrupted=1` : "/shield?interrupted=1")),
);

type Body = { motto: string; proud: string[] };
type Stored = { parts: Part[]; body: Body | "unreadable"; saved: boolean };

/** How many kept shields the page lists (newest first). */
const KEPT_LIST = 40;
/** How many journal days the "pick from my journal" list reads. */
const PICK_DAYS = 31;

async function loadShield(c: Context<AppEnv>, account: Account): Promise<Stored> {
  const row = await c.env.DB.prepare("SELECT parts, body_enc FROM shield WHERE account_id = ?")
    .bind(account.account_id)
    .first<{ parts: string; body_enc: string }>();
  if (!row) return { parts: DEFAULT_PARTS, body: { motto: "", proud: [] }, saved: false };
  let parts: unknown = null;
  try {
    parts = JSON.parse(row.parts);
  } catch {
    parts = null;
  }
  const body = await openBody<Body>(c, account, "shield", row.body_enc);
  return {
    parts: cleanParts(parts),
    body: body === "unreadable" ? body : { motto: String(body.motto ?? ""), proud: Array.isArray(body.proud) ? body.proud.filter((x) => typeof x === "string") : [] },
    saved: true,
  };
}

/** The latest Big Five result: its scores and the local day it was taken, or null. */
async function latestTest(c: Context<AppEnv>, account: Account): Promise<{ scores: Scores; day: string } | null> {
  const cols = TRAITS.map((t) => TRAIT_COLUMNS[t]).join(", ");
  const row = await c.env.DB.prepare(`SELECT taken_at, ${cols} FROM big5_results WHERE account_id = ? ORDER BY taken_at DESC LIMIT 1`)
    .bind(account.account_id)
    .first<Record<string, number>>();
  if (!row) return null;
  const scores = Object.fromEntries(TRAITS.map((t) => [t, row[TRAIT_COLUMNS[t]] ?? 50])) as Scores;
  return { scores, day: todayIn(account.time_zone, row.taken_at) };
}

/** The shield as it is now: the person's design, and the words from their values, test and this quarter's goals. */
async function liveView(c: Context<AppEnv>, account: Account, lang: Lang, t: T) {
  const quarter = quarterOf(todayIn(account.time_zone));
  const [stored, mine, test, goals] = await Promise.all([
    loadShield(c, account),
    loadValues(c, account, lang),
    latestTest(c, account),
    loadGoals(c, account, quarter),
  ]);
  const body = stored.body === "unreadable" ? { motto: "", proud: [] } : stored.body;
  const view: ShieldView = {
    quarter,
    parts: stored.parts,
    motto: body.motto,
    values: mine
      .map((v) => v.word)
      .filter(Boolean)
      .slice(0, VALUES_SHOWN),
    strengths: test ? strengthLines(lang, test.scores) : [],
    goals: goals.filter((g) => g.body !== "unreadable").map((g) => goalTitle(g, t)),
    proud: body.proud.filter(Boolean).slice(0, MAX_PROUD_LINES),
  };
  return { view, stored, testDay: test?.day ?? null };
}

type Kept = { quarter: string; view: ShieldView | null; keptAt: number };

async function keptList(c: Context<AppEnv>, account: Account): Promise<Kept[]> {
  const rows = (
    await c.env.DB.prepare("SELECT quarter, data_enc, kept_at FROM shield_snapshots WHERE account_id = ? ORDER BY quarter DESC LIMIT ?")
      .bind(account.account_id, KEPT_LIST)
      .all<{ quarter: string; data_enc: string; kept_at: number }>()
  ).results;
  return Promise.all(
    rows.map(async (r) => {
      const data = await openBody<unknown>(c, account, "shield", r.data_enc);
      return { quarter: r.quarter, view: data === "unreadable" ? null : cleanView(data, r.quarter), keptAt: r.kept_at };
    }),
  );
}

async function oneKept(c: Context<AppEnv>, account: Account, q: string): Promise<Kept | null> {
  const r = await c.env.DB.prepare("SELECT quarter, data_enc, kept_at FROM shield_snapshots WHERE account_id = ? AND quarter = ?")
    .bind(account.account_id, q)
    .first<{ quarter: string; data_enc: string; kept_at: number }>();
  if (!r) return null;
  const data = await openBody<unknown>(c, account, "shield", r.data_enc);
  return { quarter: r.quarter, view: data === "unreadable" ? null : cleanView(data, r.quarter), keptAt: r.kept_at };
}

// ---- notices ----

type Notice = "saved" | "kept" | "forgotten" | "gone" | "interrupted" | "stale" | "tooLong" | "lineTooLong" | "tooMany" | "pickChanged";
const OK: Notice[] = ["saved", "kept", "forgotten"];
const URL_NOTICES: Notice[] = ["saved", "kept", "forgotten", "gone"];

function noticeFrom(c: Context<AppEnv>): Notice | null {
  if (c.req.query("interrupted") === "1") return "interrupted";
  const n = c.req.query("notice") as Notice | undefined;
  return n && URL_NOTICES.includes(n) ? n : null;
}

function NoticeLine({ t, notice, account }: { t: T; notice: Notice | null; account: Account }) {
  if (!notice) return null;
  const text: Record<Notice, string> = {
    saved: t("shield.saved"),
    kept: t("shield.keptOk"),
    forgotten: t("shield.forgotten"),
    gone: t("shield.gone"),
    interrupted: t("shield.interrupted"),
    stale: fill(t("journal.stale"), { name: account.name }),
    tooLong: fill(t("shield.tooLong"), { motto: String(MAX_MOTTO) }),
    lineTooLong: fill(t("shield.lineTooLong"), { line: String(MAX_PROUD) }),
    tooMany: fill(t("shield.tooMany"), { n: String(MAX_PROUD_LINES) }),
    pickChanged: t("shield.pickChanged"),
  };
  const ok = OK.includes(notice);
  return (
    <p class={ok ? "ok" : "error"} role={ok ? "status" : "alert"}>
      {text[notice]}
    </p>
  );
}

// ---- the shield page ----

const PART_TITLE: Record<PartKey, MsgKey> = {
  values: "shield.part.values",
  strengths: "shield.part.strengths",
  quarter: "shield.part.quarter",
  proud: "shield.part.proud",
};
const EMPTY: Record<PartKey, [MsgKey, string, MsgKey]> = {
  values: ["shield.empty.values", "/values", "shield.go.values"],
  strengths: ["shield.empty.strengths", "/test", "shield.go.strengths"],
  quarter: ["shield.empty.quarter", "/goals", "shield.go.quarter"],
  proud: ["shield.empty.proud", "/shield/proud", "shield.go.proud"],
};
const listOf = (v: ShieldView, k: PartKey) => (k === "values" ? v.values : k === "strengths" ? v.strengths : k === "quarter" ? v.goals : v.proud);

const Html = ({ html, class: cls }: { html: string; class?: string }) => <span class={cls} dangerouslySetInnerHTML={{ __html: html }} />;

/** The shield and its four cards. `kept` shows a frozen copy (empty parts say so instead of linking). */
function ShieldBlock({ v, t, label, kept }: { v: ShieldView; t: T; label: string; kept: boolean }) {
  const filled = filledParts(v);
  return (
    <div class="shield-wrap">
      <figure class="shield-fig">
        <Html html={shieldSvg(v, { id: kept ? `kept-${v.quarter}` : "now", label })} />
        {!v.motto && !kept ? <figcaption class="note">{t("shield.mottoHint")}</figcaption> : null}
      </figure>
      <div class="shield-parts">
        {PART_KEYS.map((k, i) => {
          const items = listOf(v, k);
          const [emptyText, href, linkText] = EMPTY[k];
          return (
            <section class="card shield-part" aria-labelledby={`part-${k}`}>
              <div class="shield-part-head">
                {filled[i] ? <Html class="shield-chip" html={chipSvg(v.parts[i]!)} /> : <span class="shield-chip blank" aria-hidden="true"></span>}
                <h2 id={`part-${k}`}>{t(PART_TITLE[k])}</h2>
              </div>
              {items.length ? (
                <>
                  <ul class={k === "strengths" ? "shield-list small" : "shield-list"}>
                    {items.map((x) => (
                      <li>{x}</li>
                    ))}
                  </ul>
                  {k === "proud" && !kept ? (
                    <p class="note">
                      <a href="/shield/proud">{t("shield.proudChange")}</a>
                    </p>
                  ) : null}
                </>
              ) : kept ? (
                <p class="note">{t("shield.keptEmpty")}</p>
              ) : (
                <p class="note">
                  {t(emptyText)} <a href={href}>{t(linkText)}</a>
                </p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function KeptThumbs({ list, t }: { list: Kept[]; t: T }) {
  if (!list.length) return null;
  return (
    <section class="card" aria-labelledby="kept-title">
      <h2 id="kept-title">{t("shield.keptTitle")}</h2>
      <ul class="shield-past">
        {list.map((k) => (
          <li>
            <a href={`/shield?q=${k.quarter}`}>
              {k.view ? (
                <Html html={shieldSvg(k.view, { id: `thumb-${k.quarter}`, label: "", motto: false, decorative: true })} />
              ) : (
                <span class="shield-chip blank" aria-hidden="true"></span>
              )}
              {quarterName(k.quarter, t)}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function shieldPage(c: Context<AppEnv>, notice: Notice | null) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const asked = c.req.query("q");
  if (isQuarter(asked)) {
    const kept = await oneKept(c, account, asked);
    if (kept) return keptPage(c, kept, csrf);
    notice = "gone";
  }
  const [{ view, stored }, list] = await Promise.all([liveView(c, account, lang, t), keptList(c, account)]);
  const label = fill(t("shield.label"), { quarter: quarterName(view.quarter, t) });
  return c.html(
    <Layout lang={lang} t={t} title={t("shield.title")} path="/shield" account={account} csrf={csrf} crisis wide>
      <h1>{t("shield.title")}</h1>
      <Purpose t={t} hint="shield" />
      <NoticeLine t={t} notice={notice} account={account} />
      {stored.body === "unreadable" ? (
        <p class="notice" role="alert">
          {t("shield.unreadable")}
        </p>
      ) : null}
      <p class="lead">{quarterName(view.quarter, t)}</p>
      <ShieldBlock v={view} t={t} label={label} kept={false} />
      <div class="buttons shield-actions">
        <a class="button" href="/shield/edit">
          {t("shield.change")}
        </a>
        {stored.body === "unreadable" ? null : (
          <form method="post" action="/shield/keep" class="inline">
            <input type="hidden" name="_csrf" value={csrf} />
            <button type="submit" class="button secondary">
              {t("shield.keep")}
            </button>
          </form>
        )}
        <a class="button secondary" href="/shield/print">
          {t("shield.print")}
        </a>
        <a class="button secondary" href="/shield/shield.svg" download>
          {t("shield.download")}
        </a>
      </div>
      <p class="note">{t("shield.keepNote")}</p>
      <p class="note">{t("shield.notTest")}</p>
      <KeptThumbs list={list} t={t} />
    </Layout>,
  );
}

async function keptPage(c: Context<AppEnv>, kept: Kept, csrf: string) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const name = quarterName(kept.quarter, t);
  const keptOn = dateLabel(todayIn(account.time_zone, kept.keptAt), lang);
  return c.html(
    <Layout lang={lang} t={t} title={fill(t("shield.label"), { quarter: name })} path={`/shield?q=${kept.quarter}`} account={account} csrf={csrf} crisis wide>
      <p class="note">
        <a href="/shield">{t("shield.backToNow")}</a>
      </p>
      <h1>{fill(t("shield.label"), { quarter: name })}</h1>
      <p class="lead">{fill(t("shield.keptOn"), { date: keptOn })}</p>
      {kept.view ? (
        <ShieldBlock v={kept.view} t={t} label={fill(t("shield.label"), { quarter: name })} kept={true} />
      ) : (
        <p class="notice" role="alert">
          {t("shield.keptUnreadable")}
        </p>
      )}
      <div class="buttons shield-actions">
        {kept.view ? (
          <>
            <a class="button secondary" href={`/shield/print?q=${kept.quarter}`}>
              {t("shield.print")}
            </a>
            <a class="button secondary" href={`/shield/shield.svg?q=${kept.quarter}`} download>
              {t("shield.download")}
            </a>
          </>
        ) : null}
        <form method="post" action="/shield/forget" class="inline">
          <input type="hidden" name="_csrf" value={csrf} />
          <input type="hidden" name="q" value={kept.quarter} />
          <button type="submit" class="button danger">
            {t("shield.forget")}
          </button>
        </form>
      </div>
    </Layout>,
  );
}

shield.get("/", (c) => shieldPage(c, noticeFrom(c)));

// ---- keep a copy, and forget one ----

shield.post("/keep", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return shieldPage(c, "stale");
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const { view, stored } = await liveView(c, account, lang, translator(lang));
  // A motto and lines that can't be opened would be kept as empty, over a copy that may still be good.
  if (stored.body === "unreadable") return c.redirect("/shield", 303);
  const data = await encryptJson(c.env.COACH_DATA_KEY, account.account_id, "shield", view);
  await c.env.DB.prepare(
    `INSERT INTO shield_snapshots (account_id, quarter, data_enc, kept_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (account_id, quarter) DO UPDATE SET data_enc = excluded.data_enc, kept_at = excluded.kept_at`,
  )
    .bind(account.account_id, view.quarter, data, Date.now())
    .run();
  return c.redirect("/shield?notice=kept", 303);
});

shield.post("/forget", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return shieldPage(c, "stale");
  const account = c.get("account") as Account;
  const q = field(form, "q");
  if (!isQuarter(q)) return c.redirect("/shield?notice=gone", 303);
  const res = await c.env.DB.prepare("DELETE FROM shield_snapshots WHERE account_id = ? AND quarter = ?").bind(account.account_id, q).run();
  return c.redirect(res.meta.changes ? "/shield?notice=forgotten" : "/shield?notice=gone", 303);
});

// ---- change ----

type Pick = { ref: string; day: string; text: string };

/** This quarter's gratitude lines to copy from, newest first, each referred to as "YYYY-MM-DD:n". */
async function journalPicks(c: Context<AppEnv>, account: Account): Promise<Pick[]> {
  const today = todayIn(account.time_zone);
  const rows = (
    await c.env.DB.prepare(
      "SELECT entry_date, body_enc FROM gratitude_entries WHERE account_id = ? AND entry_date >= ? AND entry_date <= ? ORDER BY entry_date DESC LIMIT ?",
    )
      .bind(account.account_id, quarterStart(quarterOf(today)), today, PICK_DAYS)
      .all<{ entry_date: string; body_enc: string }>()
  ).results;
  const out: Pick[] = [];
  const short = async (s: string) =>
    [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].slice(0, 4).map((b) => b.toString(16).padStart(2, "0")).join("");
  for (const r of rows) {
    const body = await openBody<GratitudeBody>(c, account, "gratitude", r.body_enc);
    if (body === "unreadable" || !Array.isArray(body.items)) continue;
    for (const [i, x] of body.items.entries()) {
      // The ref names the day, the line and a short hash of its text: a line edited since the form was shown no longer matches.
      if (typeof x === "string" && x.trim()) out.push({ ref: `${r.entry_date}:${i}:${await short(x.trim())}`, day: r.entry_date, text: x.trim() });
    }
  }
  return out;
}

/** A journal line as a "proud" line: cut at a word to fit, with an ellipsis. */
export function fitLine(s: string, max = MAX_PROUD): string {
  const one = s.replace(/\s+/g, " ").trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

type Draft = { parts: Part[]; motto: string };

async function editPage(c: Context<AppEnv>, draft: Draft | null, notice: Notice | null) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const { stored, testDay } = await liveView(c, account, lang, t);
  const body = stored.body === "unreadable" ? { motto: "", proud: [] } : stored.body;
  const d: Draft = draft ?? { parts: stored.parts, motto: body.motto };
  const shows: Record<PartKey, unknown> = {
    values: (
      <>
        {t("shield.shows.values")} <a href="/values">{t("shield.go.changeValues")}</a>
      </>
    ),
    strengths: testDay ? (
      fill(t("shield.shows.strengths"), { date: dateLabel(testDay, lang) })
    ) : (
      <>
        {t("shield.empty.strengths")} <a href="/test">{t("shield.go.strengths")}</a>
      </>
    ),
    quarter: (
      <>
        {t("shield.shows.quarter")} <a href="/goals">{t("shield.go.goals")}</a>
      </>
    ),
    // The lines have their own page (owner, 2026-12-13): here only the part's symbol and colour. The link to it is
    // after the form, so following it doesn't look like it keeps unsaved choices here.
    proud: t("shield.shows.proud"),
  };
  return c.html(
    <Layout lang={lang} t={t} title={t("shield.editTitle")} path="/shield/edit" account={account} csrf={csrf} crisis>
      <h1>{t("shield.editTitle")}</h1>
      <p class="lead">{t("shield.editLead")}</p>
      <NoticeLine t={t} notice={notice} account={account} />
      {stored.body === "unreadable" && !draft ? (
        <p class="notice" role="alert">
          {t("shield.unreadableEdit")}
        </p>
      ) : null}
      <form method="post" action="/shield/edit">
        <input type="hidden" name="_csrf" value={csrf} />
        {PART_KEYS.map((k, i) => (
          <fieldset class="shield-edit">
            <legend>{t(PART_TITLE[k])}</legend>
            <p class="note">{shows[k]}</p>
            <div class="shield-choose">
              <fieldset class="sym-grid">
                <legend class="small-legend">{t("shield.symbol")}</legend>
                {SYMBOLS.map((s) => (
                  <label class="sym-tile" title={t(`sym.${s}` as MsgKey)}>
                    <input type="radio" name={`sym_${k}`} value={s} checked={s === d.parts[i]!.sym} />
                    <Html html={symbolIcon(s, 28)} />
                    <span class="sr-only">{t(`sym.${s}` as MsgKey)}</span>
                  </label>
                ))}
              </fieldset>
              <fieldset class="tint-row">
                <legend class="small-legend">{t("shield.colour")}</legend>
                {TINTS.map((tn) => (
                  <label class="tint-tile">
                    <input type="radio" name={`tint_${k}`} value={tn} checked={tn === d.parts[i]!.tint} />
                    <Html class="tint-swatch" html={swatchSvg(tn)} />
                    {t(`tint.${tn}` as MsgKey)}
                  </label>
                ))}
              </fieldset>
            </div>
          </fieldset>
        ))}
        <p>
          <label for="motto">{fill(t("shield.motto"), { n: String(MAX_MOTTO) })}</label>
          <input
            type="text"
            id="motto"
            name="motto"
            value={d.motto}
            maxlength={MAX_MOTTO}
            autocomplete="off"
            aria-invalid={notice === "tooLong" && d.motto.length > MAX_MOTTO ? "true" : undefined}
          />
        </p>
        <p class="buttons">
          <button type="submit" class="button">
            {t("shield.save")}
          </button>
          <a href="/shield" class="button secondary">
            {t("shield.back")}
          </a>
        </p>
      </form>
      <p>
        <a href="/shield/proud">{t("shield.proudChange")}</a>
      </p>
    </Layout>,
  );
}

shield.get("/edit", (c) => editPage(c, null, c.req.query("interrupted") === "1" ? "interrupted" : null));

shield.post("/edit", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const account = c.get("account") as Account;
  const current = await loadShield(c, account);
  // Anything unknown keeps that part as it was.
  const parts = PART_KEYS.map((k, i) => {
    const sym = field(form, `sym_${k}`);
    const tint = field(form, `tint_${k}`);
    return { sym: isSym(sym) ? sym : current.parts[i]!.sym, tint: isTint(tint) ? tint : current.parts[i]!.tint };
  });
  const motto = stripControl(field(form, "motto")).replace(/\s+/g, " ");
  const draft: Draft = { parts, motto };
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return editPage(c, draft, "stale");
  if (motto.length > MAX_MOTTO) return editPage(c, draft, "tooLong");
  // The proud lines stay as stored; a motto and lines that can't be opened stay too unless a new motto is written.
  const proud = current.body === "unreadable" ? [] : current.body.proud;
  return saveShield(c, account, current, parts, motto, proud);
});

/**
 * Writes the shield. A stored motto and lines that can't be opened stay as they are (they may open again with the
 * right key) when nothing new is written over them; then only the symbols and colours change.
 */
async function saveShield(c: Context<AppEnv>, account: Account, current: Stored, parts: Part[], motto: string, proud: string[]) {
  const now = Date.now();
  if (current.body === "unreadable" && !motto && !proud.length) {
    await c.env.DB.prepare("UPDATE shield SET parts = ?, updated_at = ? WHERE account_id = ?")
      .bind(JSON.stringify(parts), now, account.account_id)
      .run();
    return c.redirect("/shield?notice=saved", 303);
  }
  const body = await encryptJson(c.env.COACH_DATA_KEY, account.account_id, "shield", { motto, proud } satisfies Body);
  await c.env.DB.prepare(
    `INSERT INTO shield (account_id, parts, body_enc, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (account_id) DO UPDATE SET parts = excluded.parts, body_enc = excluded.body_enc, updated_at = excluded.updated_at`,
  )
    .bind(account.account_id, JSON.stringify(parts), body, now, now)
    .run();
  return c.redirect("/shield?notice=saved", 303);
}

// ---- what I'm proud of: its own page (owner, 2026-12-13: "separate the whole shield edit and what I am proud of") ----

type ProudDraft = { proud: string[]; picks: string[] };

async function proudPage(c: Context<AppEnv>, draft: ProudDraft | null, notice: Notice | null) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const [stored, picks] = await Promise.all([loadShield(c, account), journalPicks(c, account)]);
  const d: ProudDraft = draft ?? { proud: stored.body === "unreadable" ? [] : stored.body.proud, picks: [] };
  return c.html(
    <Layout lang={lang} t={t} title={t("shield.part.proud")} path="/shield/proud" account={account} csrf={csrf} crisis>
      <h1>{t("shield.part.proud")}</h1>
      <p class="lead">{fill(t("shield.proudLead"), { n: String(MAX_PROUD_LINES) })}</p>
      <NoticeLine t={t} notice={notice} account={account} />
      {stored.body === "unreadable" && !draft ? (
        <p class="notice" role="alert">
          {t("shield.unreadableProud")}
        </p>
      ) : null}
      <form method="post" action="/shield/proud" class="stack">
        <input type="hidden" name="_csrf" value={csrf} />
        {Array.from({ length: MAX_PROUD_LINES }, (_, n) => {
          const long = notice === "lineTooLong" && (d.proud[n] ?? "").length > MAX_PROUD;
          return (
            <p>
              <label for={`proud${n}`}>{fill(t("shield.proudLine"), { n: String(n + 1) })}</label>
              <input
                type="text"
                id={`proud${n}`}
                name={`proud${n}`}
                value={d.proud[n] ?? ""}
                maxlength={MAX_PROUD}
                autocomplete="off"
                aria-invalid={long ? "true" : undefined}
              />
            </p>
          );
        })}
        {picks.length ? (
          <details class="shield-pick" open={d.picks.length > 0 || notice === "tooMany"}>
            <summary>{t("shield.pick")}</summary>
            <p class="note">{t("shield.pickNote")}</p>
            <ul class="shield-picks">
              {picks.map((p) => (
                <li>
                  <label class="shield-pick-item">
                    <input type="checkbox" name="pick" value={p.ref} checked={d.picks.includes(p.ref)} />
                    <span>
                      <span class="note">{dayShort(p.day, lang)}</span> {p.text}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </details>
        ) : (
          <p class="note">{t("shield.pickNone")}</p>
        )}
        <p class="buttons">
          <button type="submit" class="button">
            {t("shield.proudSave")}
          </button>
          <a href="/shield" class="button secondary">
            {t("shield.back")}
          </a>
        </p>
      </form>
    </Layout>,
  );
}

shield.get("/proud", (c) => proudPage(c, null, c.req.query("interrupted") === "1" ? "interrupted" : null));

const PICK_REF = /^\d{4}-\d{2}-\d{2}:[0-9]:[0-9a-f]{8}$/;

shield.post("/proud", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  const account = c.get("account") as Account;
  const current = await loadShield(c, account);
  const typed = Array.from({ length: MAX_PROUD_LINES }, (_, n) => stripControl(field(form, `proud${n}`)).replace(/\s+/g, " "));
  const pickRefs = [...new Set(form.getAll("pick").filter((x): x is string => typeof x === "string" && PICK_REF.test(x)))].slice(0, 10);
  const draft: ProudDraft = { proud: typed, picks: pickRefs };
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return proudPage(c, draft, "stale");
  if (typed.some((l) => l.length > MAX_PROUD)) return proudPage(c, draft, "lineTooLong");
  // Picked journal lines are read again here (only this account's, only this quarter's), never taken from the form.
  const picked: string[] = [];
  if (pickRefs.length) {
    const byRef = new Map((await journalPicks(c, account)).map((p) => [p.ref, p.text]));
    for (const r of pickRefs) {
      const text = byRef.get(r);
      if (text) picked.push(fitLine(stripControl(text)));
    }
    // A ticked line was deleted or edited since the form was shown: say so rather than save without it.
    if (picked.length < pickRefs.length) return proudPage(c, { ...draft, picks: [] }, "pickChanged");
  }
  const lines = [...typed.filter(Boolean)];
  for (const p of picked) if (!lines.includes(p)) lines.push(p);
  if (lines.length > MAX_PROUD_LINES) return proudPage(c, draft, "tooMany");
  // The symbols, colours and motto stay as stored.
  const motto = current.body === "unreadable" ? "" : current.body.motto;
  return saveShield(c, account, current, current.parts, motto, lines);
});

// ---- print and download ----

/** The shield to print or download: a kept quarter's (`?q=`) or the one now; null when that kept one isn't there. */
async function viewFor(c: Context<AppEnv>, account: Account, lang: Lang, t: T): Promise<ShieldView | null> {
  const asked = c.req.query("q");
  if (asked !== undefined) {
    if (!isQuarter(asked)) return null;
    return (await oneKept(c, account, asked))?.view ?? null;
  }
  return (await liveView(c, account, lang, t)).view;
}

shield.get("/print", async (c) => {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const v = await viewFor(c, account, lang, t);
  if (!v) return c.redirect("/shield?notice=gone", 303);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const label = fill(t("shield.label"), { quarter: quarterName(v.quarter, t) });
  const filled = filledParts(v);
  return c.html(
    <Layout lang={lang} t={t} title={label} path={c.req.query("q") ? `/shield/print?q=${v.quarter}` : "/shield/print"} account={account} csrf={csrf} crisis>
      <p class="note no-print">
        {t("shield.printHint")} <a href={c.req.query("q") ? `/shield?q=${v.quarter}` : "/shield"}>{t("shield.back")}</a>
      </p>
      <div class="shield-print">
        <h1>{label}</h1>
        <div class="shield-print-fig">
          <Html html={shieldSvg(v, { id: "print", label })} />
        </div>
        <div class="shield-print-parts">
          {PART_KEYS.map((k, i) => (
            <section>
              <h2>
                {filled[i] ? <Html class="shield-chip" html={chipSvg(v.parts[i]!)} /> : null} {t(PART_TITLE[k])}
              </h2>
              <ul class="shield-list">
                {listOf(v, k).map((x) => (
                  <li>{x}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </Layout>,
  );
});

shield.get("/shield.svg", async (c) => {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const v = await viewFor(c, account, lang, t);
  if (!v) return c.redirect("/shield?notice=gone", 303);
  const label = fill(t("shield.label"), { quarter: quarterName(v.quarter, t) });
  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n${shieldSvg(v, { id: "file", label, file: true })}\n`;
  return c.body(svg, 200, {
    "Content-Type": "image/svg+xml; charset=utf-8",
    "Content-Disposition": `attachment; filename="my-shield-${v.quarter}.svg"`,
  });
});
