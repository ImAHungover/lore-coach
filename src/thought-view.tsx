// A thought record, read only (plan §6.1, slice C10a): where it sits (breadcrumb), Older / Newer, each feeling's
// strength before and after, the other columns, Edit and Delete, the same day's other entries.
import type { Context } from "hono";
import { activities, dayLong, dayShort, thoughtTitle, timeOf } from "./activity";
import { openBody } from "./forms";
import type { AppEnv } from "./http";
import { fill, translator, type MsgKey } from "./i18n";
import { todayIn } from "./journal";
import { Layout } from "./layout";
import { formToken, type Account } from "./session";
import type { ThoughtBody } from "./thoughts";
import { Crumbs, PrevNext, Rows, Tag } from "./ui";

const ID = /^[A-Za-z0-9_-]{22}$/;
type Row = { id: string; body_enc: string; mood_before: number | null; mood_after: number | null; created_at: number; updated_at: number };
type Ref = { id: string; created_at: number };

const TEXT_COLUMNS: [number, MsgKey, "situation" | "thoughts" | "evidenceFor" | "evidenceAgainst" | "balanced"][] = [
  [1, "thoughts.c1", "situation"],
  [3, "thoughts.c3", "thoughts"],
  [4, "thoughts.c4", "evidenceFor"],
  [5, "thoughts.c5", "evidenceAgainst"],
  [6, "thoughts.c6", "balanced"],
];

/** A rate 0–100 as a whole number for the bar classes (stored rates are whole numbers already). */
const pct = (n: number | null) => Math.max(0, Math.min(100, Math.round(n ?? 0)));

export async function thoughtView(c: Context<AppEnv>) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const tz = account.time_zone;
  const id = c.req.param("id") ?? "";
  if (!ID.test(id)) return c.notFound();
  const db = c.env.DB;
  const aid = account.account_id;
  const row = await db
    .prepare("SELECT id, body_enc, mood_before, mood_after, created_at, updated_at FROM thought_records WHERE id = ? AND account_id = ?")
    .bind(id, aid)
    .first<Row>();
  if (!row) return c.notFound();
  // Neighbours in the list's order (created_at, then id), so two records in the same millisecond are both reachable.
  const [older, newer, newerCount, stats] = await Promise.all([
    db.prepare(
      "SELECT id, created_at FROM thought_records WHERE account_id = ? AND (created_at < ? OR (created_at = ? AND id < ?)) ORDER BY created_at DESC, id DESC LIMIT 1",
    )
      .bind(aid, row.created_at, row.created_at, row.id)
      .first<Ref>(),
    db.prepare(
      "SELECT id, created_at FROM thought_records WHERE account_id = ? AND (created_at > ? OR (created_at = ? AND id > ?)) ORDER BY created_at ASC, id ASC LIMIT 1",
    )
      .bind(aid, row.created_at, row.created_at, row.id)
      .first<Ref>(),
    db.prepare("SELECT COUNT(*) AS n FROM thought_records WHERE account_id = ? AND (created_at > ? OR (created_at = ? AND id > ?))")
      .bind(aid, row.created_at, row.created_at, row.id)
      .first<{ n: number }>(),
    db.prepare(
      "SELECT COUNT(*) AS n, AVG(mood_after - mood_before) AS avg, COUNT(mood_after - mood_before) AS pairs FROM thought_records WHERE account_id = ?",
    )
      .bind(aid)
      .first<{ n: number; avg: number | null; pairs: number }>(),
  ]);
  const body = await openBody<ThoughtBody>(c, account, "thought", row.body_enc);
  const day = todayIn(tz, row.created_at);
  const sameDay = (await activities(c, account, t, day, day)).filter((i) => i.href !== `/thoughts/${row.id}`);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  const title = thoughtTitle(body, t);
  const ref = (r: Ref | null) => (r ? { href: `/thoughts/${r.id}`, label: dayShort(todayIn(tz, r.created_at), lang) } : null);
  const moods =
    body === "unreadable"
      ? []
      : [...new Set([...body.moodsBefore, ...body.moodsAfter].map((m) => m.name))].map((name) => ({
          name,
          before: body.moodsBefore.find((m) => m.name === name)?.rate ?? null,
          after: body.moodsAfter.find((m) => m.name === name)?.rate ?? null,
        }));
  const avg = stats && stats.pairs >= 2 && stats.avg !== null ? Math.round(stats.avg) || 0 : null;
  const saved = c.req.query("saved") === "1";

  return c.html(
    <Layout lang={lang} t={t} title={`${t("kind.thought")} · ${dayShort(day, lang)}`} path={`/thoughts/${row.id}`} account={account} csrf={csrf} wide crisis>
      <div class="entry-nav">
        <Crumbs t={t} kind="thought" typeKey="thought" label={dayShort(day, lang)} />
        <PrevNext t={t} older={ref(older)} newer={ref(newer)} position={{ n: (newerCount?.n ?? 0) + 1, total: stats?.n ?? 1 }} />
      </div>
      <div class="entry-layout">
        <article class="entry">
          {saved ? (
            <p class="ok" role="status">
              {t("thoughts.saved")}
            </p>
          ) : null}
          <Tag kind="thought" t={t} />
          <h1>{title}</h1>
          <p class="note">
            {dayLong(day, lang)} · {timeOf(row.created_at, tz)}
            {row.updated_at - row.created_at > 60_000 ? ` · ${fill(t("entry.edited"), { time: timeOf(row.updated_at, tz) })}` : ""}
          </p>
          {body === "unreadable" ? (
            <p class="notice" role="alert">
              {t("thoughts.unreadable")}
            </p>
          ) : (
            <>
              {moods.length ? (
                <section class="card" aria-labelledby="feel-h">
                  <h2 id="feel-h">{t("entry.feelings")}</h2>
                  <dl class="mood-bars">
                    {moods.map((m) => (
                      <>
                        <dt>
                          {m.name}
                          <span class="change">
                            {m.before ?? "–"} → {m.after ?? "–"}
                          </span>
                        </dt>
                        <dd aria-hidden="true">
                          <span class={`bar before w${pct(m.before)}`}></span>
                          <span class={`bar after w${pct(m.after)}`}></span>
                        </dd>
                      </>
                    ))}
                  </dl>
                  <p class="note">{t("entry.barsNote")}</p>
                </section>
              ) : null}
              {TEXT_COLUMNS.map(([n, label, key]) =>
                body[key] ? (
                  <section class="card col" aria-labelledby={`c${n}`}>
                    <h2 id={`c${n}`}>
                      <span class="col-n" aria-hidden="true">
                        {n}
                      </span>
                      {t(label)}
                    </h2>
                    <p class="pre">{body[key]}</p>
                  </section>
                ) : null,
              )}
            </>
          )}
          <p class="buttons">
            <a class="button" href={`/thoughts/${row.id}/edit`}>
              {t("entry.edit")}
            </a>
            <a class="button secondary" href={`/thoughts/${row.id}/edit#delete`}>
              {t("entry.delete")}
            </a>
          </p>
        </article>
        <aside class="side" aria-labelledby="same-h">
          <section class="card">
            <h2 id="same-h">{t("entry.sameDay")}</h2>
            {sameDay.length ? (
              <Rows items={sameDay} when={(it) => (it.ms !== null ? timeOf(it.ms, tz) : "")} t={t} />
            ) : (
              <p class="note">{t("entry.sameDayNone")}</p>
            )}
          </section>
          <section class="card" aria-labelledby="all-h">
            <h2 id="all-h">{t("entry.yourThoughts")}</h2>
            <p class="note">
              {(stats?.n ?? 1) === 1 ? t("entry.thoughtCountOne") : fill(t("entry.thoughtCount"), { n: String(stats?.n ?? 1) })}
              {avg !== null ? ` · ${fill(t(avg < 0 ? "entry.avgDown" : avg > 0 ? "entry.avgUp" : "entry.avgSame"), { points: String(Math.abs(avg)) })}` : ""}
            </p>
            <a href="/history?type=thought">{t("entry.seeAllThoughts")}</a>
          </section>
        </aside>
      </div>
    </Layout>,
  );
}
