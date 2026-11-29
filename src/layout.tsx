// Page frame: header with language switch, main, crisis box where asked, footer (plan §2).
import type { Child } from "hono/jsx";
import { LANGS, messages, type Lang, type T } from "./i18n";
import type { Account } from "./session";
import { STYLESHEET_PATH } from "./static";

export function CrisisBox({ t }: { t: T }) {
  return (
    <aside class="crisis" aria-labelledby="crisis-title">
      <h2 id="crisis-title">{t("safety.title")}</h2>
      <p>{t("safety.body")}</p>
      <p>{t("safety.lines")}</p>
    </aside>
  );
}

/** Sign-out is a POST with the form token (plan §2); it ends Coach's and Lore Online's browser session. */
export function SignOutForm({ t, csrf }: { t: T; csrf: string }) {
  return (
    <form method="post" action="/auth/sign-out" class="inline">
      <input type="hidden" name="_csrf" value={csrf} />
      <button type="submit" class="link">
        {t("auth.signout")}
      </button>
    </form>
  );
}

export function Layout(props: {
  lang: Lang;
  t: T;
  title: string;
  /** The current path, so the language switch comes back here. */
  path: string;
  /** Journal, thought-record, check-in, results and help pages show the crisis box (CLAUDE.md rules). */
  crisis?: boolean;
  /** First-party scripts (CSP script-src 'self'); pages work without them. */
  scripts?: string[];
  /** Signed in: the header shows Settings and Sign out. */
  account?: Account | null;
  csrf?: string;
  children?: Child;
}) {
  const { lang, t } = props;
  const next = encodeURIComponent(props.path);
  return (
    <html lang={lang}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{props.title === t("site.name") ? props.title : `${props.title} · ${t("site.name")}`}</title>
        <link rel="stylesheet" href={STYLESHEET_PATH} />
        {(props.scripts ?? []).map((s) => (
          <script src={s} defer></script>
        ))}
      </head>
      <body>
        <a class="skip" href="#main">
          {t("nav.skip")}
        </a>
        <header class="top">
          <a class="brand" href="/">
            {t("site.name")}
          </a>
          <nav aria-label={t("nav.language")} class="langs">
            {LANGS.map((l) =>
              l === lang ? (
                <strong>{messages(l)["lang.name"]}</strong>
              ) : (
                <a href={`/lang/${l}?next=${next}`} hreflang={l} lang={l}>
                  {messages(l)["lang.name"]}
                </a>
              ),
            )}
          </nav>
          {props.account && props.csrf ? (
            <nav class="account" aria-label={t("home.settings")}>
              <a href="/settings">{t("home.settings")}</a>
              <SignOutForm t={t} csrf={props.csrf} />
            </nav>
          ) : null}
        </header>
        <main id="main" tabindex={-1}>
          {props.children}
          {props.crisis ? <CrisisBox t={t} /> : null}
        </main>
        <footer class="bottom">
          <a href="/help">{t("nav.help")}</a>
          <span>{t("footer.privacy")}</span>
        </footer>
      </body>
    </html>
  );
}
