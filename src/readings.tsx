// Readings (plan §6.5, slice R1): short articles by topic and a search, signed in. Nothing about what someone opens
// or searches is stored, and the search words never go into a redirect, the language switch or a log line.
import { Hono, type Context } from "hono";
import type { Child } from "hono/jsx";
import type { AppEnv } from "./http";
import { fill, translator, type T } from "./i18n";
import { Layout } from "./layout";
import { PROGRAMMES } from "./programme-data";
import { readingOf, readingsOf, searchReadings, topicOf, topicsOf, MAX_QUERY, type Reading } from "./readings-data";
import { ReadingFigure } from "./readings-figures";
import { formToken, type Account } from "./session";
import { Purpose } from "./ui";

export const readings = new Hono<AppEnv>();

// Signed in only (owner, 2026-12-15). Unlike requireAccount, the way back drops the query, so search words don't
// travel through the sign-in.
readings.use("*", async (c, next) => {
  if (c.get("account")) return next();
  const q = new URLSearchParams({ next: new URL(c.req.url).pathname });
  if (c.get("sessionExpired")) q.set("silent", "1");
  return c.redirect(`/auth/sign-in?${q}`, 303);
});

const minutes = (t: T, r: Reading) => fill(t("readings.minutes"), { n: String(r.minutes) });

function ReadingList({ t, list }: { t: T; list: Reading[] }) {
  return (
    <ul class="reading-list">
      {list.map((r) => (
        <li>
          <a href={`/readings/${r.slug}`}>{r.title}</a> <span class="note">{minutes(t, r)}</span>
          <br />
          <span class="muted">{r.summary}</span>
        </li>
      ))}
    </ul>
  );
}

async function page(c: Context<AppEnv>, title: string, path: string, body: Child) {
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  return c.html(
    <Layout lang={lang} t={t} title={title} path={path} account={c.get("account") as Account} csrf={csrf} crisis>
      {body}
    </Layout>,
  );
}

readings.get("/", (c) => {
  const lang = c.get("lang");
  const t = translator(lang);
  const raw = c.req.query("q") ?? "";
  const q = raw.trim().slice(0, MAX_QUERY);
  const found = q ? searchReadings(lang, q) : [];
  return page(
    c,
    t("nav.readings"),
    "/readings",
    <>
      <h1>{t("nav.readings")}</h1>
      <Purpose t={t} hint="readings" />
      <form method="get" action="/readings" class="search" role="search">
        <label for="q">{t("readings.search")}</label>
        <span class="search-row">
          <input type="search" id="q" name="q" value={q} maxlength={MAX_QUERY} autocomplete="off" />
          <button class="button" type="submit">
            {t("readings.searchButton")}
          </button>
        </span>
      </form>
      {q ? (
        <section aria-labelledby="results-h">
          <h2 id="results-h">{fill(t("readings.results"), { n: String(found.length) })}</h2>
          {found.length ? <ReadingList t={t} list={found} /> : <p>{t("readings.none")}</p>}
          <p>
            <a href="/readings">{t("readings.all")}</a>
          </p>
        </section>
      ) : (
        topicsOf(lang).map((topic) => {
          const list = readingsOf(lang).filter((r) => r.topic === topic.key);
          // The programme built on this topic's readings, if any.
          const prog = PROGRAMMES.find((p) => p.text(lang).weeks.some((w) => list.some((r) => r.slug === w.reading)));
          return (
            <section class="toc-topic" aria-labelledby={`topic-${topic.key}`}>
              <h2 id={`topic-${topic.key}`}>{topic.name}</h2>
              <p class="muted">{topic.line}</p>
              <ol class="toc" role="list">
                {list.map((r) => (
                  <li>
                    <a href={`/readings/${r.slug}`}>
                      <span class="toc-t">{r.title}</span>{" "}
                      <span class="toc-lead" aria-hidden="true"></span>{" "}
                      <span class="toc-min">{fill(t("readings.min"), { n: String(r.minutes) })}</span>
                    </a>
                  </li>
                ))}
              </ol>
              {prog ? (
                <p class="note">
                  <a href={`/programme/${prog.slug}`}>
                    {t(prog.name)}
                    <span aria-hidden="true"> →</span>
                  </a>
                </p>
              ) : null}
            </section>
          );
        })
      )}
    </>,
  );
});

// Topic pages were folded into the Readings page (owner, 2026-12-17): old links land on the topic there.
readings.get("/topic/:key", (c) => {
  const topic = topicOf(c.get("lang"), c.req.param("key"));
  return topic ? c.redirect(`/readings#topic-${topic.key}`, 301) : c.notFound();
});

readings.get("/:slug", (c) => {
  const lang = c.get("lang");
  const t = translator(lang);
  const r = readingOf(lang, c.req.param("slug"));
  if (!r) return c.notFound();
  // Previous and next within the topic, in the topic's order (the programme weeks follow it).
  const inTopic = readingsOf(lang).filter((o) => o.topic === r.topic);
  const at = inTopic.findIndex((o) => o.slug === r.slug);
  const prev = inTopic[at - 1];
  const next = inTopic[at + 1];
  // The programme week this reading opens, if any.
  const week = PROGRAMMES.flatMap((p) => p.text(lang).weeks.map((w, i) => ({ p, n: i + 1, reading: w.reading }))).find((w) => w.reading === r.slug);
  return page(
    c,
    r.title,
    `/readings/${r.slug}`,
    <article class="reading">
      <p class="note">
        <a href="/readings">
          <span aria-hidden="true">← </span>
          {t("nav.readings")}
        </a>
      </p>
      <h1>{r.title}</h1>
      <p class="lead">{r.summary}</p>
      <p class="note">{minutes(t, r)}</p>
      {r.blocks.map((b) =>
        "h" in b ? (
          <h2>{b.h}</h2>
        ) : "p" in b ? (
          <p>{b.p}</p>
        ) : "ul" in b ? (
          <ul>
            {b.ul.map((i) => (
              <li>{i}</li>
            ))}
          </ul>
        ) : (
          <ReadingFigure name={b.fig} caption={b.cap} />
        ),
      )}
      <section class="based-on" aria-labelledby="based-on-h">
        <h2 id="based-on-h">{t("readings.basedOn")}</h2>
        <ul>
          {r.basedOn.map((s) => (
            <li>{s}</li>
          ))}
        </ul>
      </section>
      {week ? (
        <p class="note">
          <a href={`/programme/${week.p.slug}`}>{fill(t("readings.inProgramme"), { n: String(week.n), name: t(week.p.short) })}</a>
        </p>
      ) : null}
      {prev || next ? (
        <nav class="read-nav" aria-label={t("readings.prevNext")}>
          {prev ? (
            <a href={`/readings/${prev.slug}`} rel="prev">
              <span class="note">{t("readings.prev")}</span>
              <span>
                <span aria-hidden="true">← </span>
                {prev.title}
              </span>
            </a>
          ) : (
            <span></span>
          )}
          {next ? (
            <a href={`/readings/${next.slug}`} rel="next" class="next">
              <span class="note">{t("readings.next")}</span>
              <span>
                {next.title}
                <span aria-hidden="true"> →</span>
              </span>
            </a>
          ) : null}
        </nav>
      ) : null}
    </article>,
  );
});
