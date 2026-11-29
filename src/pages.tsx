// Pages that need no sign-in (C0): start page, help, not found, error.
import type { Context } from "hono";
import { translator } from "./i18n";
import type { AppEnv } from "./http";
import { Layout } from "./layout";

function frame(c: Context<AppEnv>) {
  const lang = c.get("lang");
  return { lang, t: translator(lang), path: new URL(c.req.url).pathname };
}

export function homePage(c: Context<AppEnv>) {
  const f = frame(c);
  const { t } = f;
  return c.html(
    <Layout {...f} title={t("site.name")}>
      <h1>{t("home.title")}</h1>
      <p class="lead">{t("site.tagline")}</p>
      <p>{t("home.intro")}</p>
      <p>{t("home.private")}</p>
      <p>
        {/* The sign-in route arrives in C1 (plan §5). */}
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
