// Readings (plan §6.5, slice R1): short articles by topic and a search, signed in. Nothing about what someone opens
// or searches is stored, and the search words never go into a redirect, the language switch or a log line.
import { Hono, type Context } from "hono";
import type { Child } from "hono/jsx";
import type { AppEnv } from "./http";
import { fill, translator, type T } from "./i18n";
import { Layout } from "./layout";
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
        topicsOf(lang).map((topic) => (
          <section aria-labelledby={`topic-${topic.key}`}>
            <h2 id={`topic-${topic.key}`}>
              <a href={`/readings/topic/${topic.key}`}>{topic.name}</a>
            </h2>
            <p class="muted">{topic.line}</p>
            <ReadingList t={t} list={readingsOf(lang).filter((r) => r.topic === topic.key)} />
          </section>
        ))
      )}
    </>,
  );
});

readings.get("/topic/:key", (c) => {
  const lang = c.get("lang");
  const t = translator(lang);
  const topic = topicOf(lang, c.req.param("key"));
  if (!topic) return c.notFound();
  return page(
    c,
    topic.name,
    `/readings/topic/${topic.key}`,
    <>
      <p class="note">
        <a href="/readings">{t("nav.readings")}</a>
      </p>
      <h1>{topic.name}</h1>
      <p class="lead">{topic.line}</p>
      <ReadingList t={t} list={readingsOf(lang).filter((r) => r.topic === topic.key)} />
    </>,
  );
});

readings.get("/:slug", (c) => {
  const lang = c.get("lang");
  const t = translator(lang);
  const r = readingOf(lang, c.req.param("slug"));
  if (!r) return c.notFound();
  const topic = topicOf(lang, r.topic);
  const others = readingsOf(lang).filter((o) => o.topic === r.topic && o.slug !== r.slug);
  return page(
    c,
    r.title,
    `/readings/${r.slug}`,
    <article class="reading">
      <p class="note">
        <a href="/readings">{t("nav.readings")}</a>
        {topic ? (
          <>
            {" · "}
            <a href={`/readings/topic/${topic.key}`}>{topic.name}</a>
          </>
        ) : null}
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
      {others.length ? (
        <section aria-labelledby="more-h">
          <h2 id="more-h">{t("readings.more")}</h2>
          <ReadingList t={t} list={others} />
        </section>
      ) : null}
    </article>,
  );
});
