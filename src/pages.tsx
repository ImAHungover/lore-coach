// Pages that need no sign-in (C0): start page, help, not found, error.
import type { Context } from "hono";
import { fill, translator } from "./i18n";
import { formToken } from "./session";
import type { AppEnv } from "./http";
import { Layout } from "./layout";

function frame(c: Context<AppEnv>) {
  const lang = c.get("lang");
  return { lang, t: translator(lang), path: new URL(c.req.url).pathname };
}

const NOTICES = {
  cancelled: "home.notice.cancelled",
  declined: "home.notice.declined",
  silent: "home.notice.silent",
  deleted: "home.notice.deleted",
} as const;

export async function homePage(c: Context<AppEnv>) {
  const f = frame(c);
  const { t } = f;
  const account = c.get("account");
  if (account) {
    const csrf = await formToken(c, c.get("sessionHash") as string);
    return c.html(
      <Layout {...f} title={t("site.name")} account={account} csrf={csrf}>
        <h1>{fill(t("home.hello"), { name: account.name })}</h1>
        <p>{t("home.test.body")}</p>
        <p class="buttons">
          <a class="button" href="/test">
            {t("nav.test")}
          </a>
          <a class="button secondary" href="/results">
            {t("nav.results")}
          </a>
          <a class="button secondary" href="/journal">
            {t("nav.journal")}
          </a>
          <a class="button secondary" href="/thoughts">
            {t("nav.thoughts")}
          </a>
          <a class="button secondary" href="/programme">
            {t("nav.programme")}
          </a>
          <a class="button secondary" href="/week">
            {t("nav.week")}
          </a>
          <a class="button secondary" href="/reminders">
            {t("nav.reminders")}
          </a>
        </p>
        <p>{t("home.signedin.intro")}</p>
        <p>
          <a href="/settings">{t("home.settings")}</a>
        </p>
      </Layout>,
    );
  }
  const n = c.req.query("notice");
  const notice = n && Object.hasOwn(NOTICES, n) ? NOTICES[n as keyof typeof NOTICES] : null;
  return c.html(
    <Layout {...f} title={t("site.name")}>
      {notice ? (
        <p class="ok" role="status">
          {t(notice)}
        </p>
      ) : null}
      <h1>{t("home.title")}</h1>
      <p class="lead">{t("site.tagline")}</p>
      <p>{t("home.intro")}</p>
      <p>{t("home.private")}</p>
      <p>
        <a class="button" href="/auth/sign-in">
          {t("home.signin")}
        </a>
      </p>
      <p class="note">{t("home.signin.note")}</p>
    </Layout>,
  );
}

export function helpPage(c: Context<AppEnv>) {
  const f = frame(c);
  const { t } = f;
  return c.html(
    <Layout {...f} title={t("help.title")} crisis>
      <h1>{t("help.title")}</h1>
      <p>{t("help.intro")}</p>
    </Layout>,
  );
}

export function notFoundPage(c: Context<AppEnv>) {
  const f = frame(c);
  const { t } = f;
  return c.html(
    <Layout {...f} title={t("notfound.title")}>
      <h1>{t("notfound.title")}</h1>
      <p>{t("notfound.body")}</p>
      <p>
        <a href="/">{t("notfound.home")}</a>
      </p>
    </Layout>,
    404,
  );
}

export function errorPage(c: Context<AppEnv>) {
  const f = frame(c);
  const { t } = f;
  return c.html(
    <Layout {...f} title={t("error.title")}>
      <h1>{t("error.title")}</h1>
      <p>{t("error.body")}</p>
    </Layout>,
    500,
  );
}
