// Page frame: header with language switch, main, crisis box where asked, footer (plan §2).
import type { Child } from "hono/jsx";
import { fill, LANGS, messages, type Lang, type MsgKey, type T } from "./i18n";
import { PROGRAMMES } from "./programme-data";
import type { Account } from "./session";
import { MENU_SCRIPT_PATH, STYLESHEET_PATH } from "./static";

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
  /** A wider page (Today, Calendar, History, entry views). */
  wide?: boolean;
  children?: Child;
}) {
  const { lang, t } = props;
  const signedIn = !!(props.account && props.csrf);
  const section = sectionOf(props.path);
  const next = encodeURIComponent(props.path);
  return (
    <html lang={lang}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <title>{props.title === t("site.name") ? props.title : `${props.title} · ${t("site.name")}`}</title>
        <link rel="stylesheet" href={STYLESHEET_PATH} />
        {signedIn ? <script src={MENU_SCRIPT_PATH} defer></script> : null}
        {(props.scripts ?? []).map((s) => (
          <script src={s} defer></script>
        ))}
      </head>
      <body>
        <a class="skip" href="#main">
          {t("nav.skip")}
        </a>
        <header class={signedIn ? "top signed-in" : "top"}>
          <a class="brand" href="/">
            {t("site.name")}
          </a>
          {signedIn ? (
            <nav class="primary" aria-label={t("nav.main")}>
              <a href="/" aria-current={section === "today" ? "page" : undefined}>
                {t("nav.today")}
              </a>
              <a href="/calendar" aria-current={section === "calendar" ? "page" : undefined}>
                {t("nav.calendar")}
              </a>
              <a href="/readings" aria-current={section === "readings" ? "page" : undefined}>
                {t("nav.readings")}
              </a>
              <details class="menu">
                <summary class={section === "programmes" ? "current" : undefined}>{t("nav.programme")}</summary>
                <ProgrammeList t={t} hints={false} />
              </details>
              <details class="menu">
                <summary class={section === "tools" ? "current" : undefined}>{t("nav.tools")}</summary>
                <ToolList t={t} hints={false} />
              </details>
            </nav>
          ) : null}
          <div class="right">
            <nav aria-label={t("nav.language")} class="langs">
              <LangLinks lang={lang} next={next} />
            </nav>
            {signedIn ? (
              <>
                <details class="menu new-menu">
                  <summary class="button small">+ {t("nav.new")}</summary>
                  <NewList t={t} />
                </details>
                <details class="menu me">
                  <summary class="avatar" aria-label={fill(t("nav.accountMenu"), { name: props.account!.name })}>
                    {initial(props.account!.name)}
                  </summary>
                  <AccountList t={t} csrf={props.csrf!} name={props.account!.name} />
                </details>
              </>
            ) : null}
          </div>
        </header>
        <main id="main" tabindex={-1} class={props.wide ? "wide" : undefined}>
          {props.children}
          {props.crisis ? <CrisisBox t={t} /> : null}
        </main>
        {signedIn ? (
          <nav class="tabs" aria-label={t("nav.main")}>
            <a href="/" aria-current={section === "today" ? "page" : undefined}>
              <span class="ic" aria-hidden="true">⌂</span>
              <span class="lbl">{t("nav.today")}</span>
            </a>
            <a href="/calendar" aria-current={section === "calendar" ? "page" : undefined}>
              <span class="ic" aria-hidden="true">▦</span>
              <span class="lbl">{t("nav.calendar")}</span>
            </a>
            <a href="/new" class="plus" aria-current={section === "new" ? "page" : undefined}>
              <span class="ic" aria-hidden="true">+</span>
              <span class="lbl">{t("nav.new")}</span>
            </a>
            <a href="/readings" aria-current={section === "readings" ? "page" : undefined}>
              <span class="ic" aria-hidden="true">❦</span>
              <span class="lbl">{t("nav.readings")}</span>
            </a>
            <a href="/more" aria-current={section === "tools" || section === "programmes" || section === "more" ? "page" : undefined}>
              <span class="ic" aria-hidden="true">⋯</span>
              <span class="lbl">{t("nav.more")}</span>
            </a>
          </nav>
        ) : null}
        <footer class={props.wide ? "bottom wide" : "bottom"}>
          <a href="/help">{t("nav.help")}</a>
          <span>{t("footer.privacy")}</span>
        </footer>
      </body>
    </html>
  );
}

// ---- Navigation (C10a, plan §6.1) ----

/** Which part of the navigation a page belongs to. */
export function sectionOf(path: string): string {
  if (path === "/") return "today";
  // History is Calendar's third view (owner, 2026-12-17).
  if (path.startsWith("/calendar") || path.startsWith("/week") || path.startsWith("/history")) return "calendar";
  if (path === "/programme" || path.startsWith("/programme/")) return "programmes";
  if (path === "/new") return "new";
  if (path === "/more") return "more";
  if (path === "/readings" || path.startsWith("/readings/") || path.startsWith("/readings?")) return "readings";
  // A thought record opened from History belongs to the calendar.
  if (/^\/thoughts\/[A-Za-z0-9_-]{22}$/.test(path)) return "calendar";
  return "tools";
}

const initial = (name: string) => (Array.from(name.trim())[0] ?? "?").toUpperCase();

export function LangLinks({ lang, next }: { lang: Lang; next: string }) {
  return (
    <>
      {LANGS.map((l) =>
        l === lang ? (
          <strong lang={l} title={messages(l)["lang.name"]}>
            {l.toUpperCase()}
          </strong>
        ) : (
          <a href={`/lang/${l}?next=${next}`} hreflang={l} lang={l} title={messages(l)["lang.name"]} aria-label={messages(l)["lang.name"]}>
            {l.toUpperCase()}
          </a>
        ),
      )}
    </>
  );
}

/**
 * The Tools menu, grouped: Write, Grow, Know yourself, then Reminders on its own. Each group is a list named by its
 * heading. My results sits under the test (owner, 2026-12-17). The desktop dropdown shows names only (`hints={false}`);
 * the phone's More page shows the hints.
 * `id` keeps the headings' ids apart when the menu is on a page twice (top bar and More).
 */
export function ToolList({ t, hints = true, id = "tools" }: { t: T; hints?: boolean; id?: string }) {
  // Each tool: address, name, and a short hint saying what it is for (owner, 2026-12-04).
  const groups: [MsgKey, [string, MsgKey, MsgKey, boolean?][]][] = [
    ["tools.write", [["/journal", "nav.journal", "hint.journal"], ["/thoughts", "nav.thoughts", "hint.thoughts"]]],
    ["tools.grow", [["/goals", "nav.goals", "hint.goals"], ["/week", "nav.week", "hint.week"]]],
    [
      "tools.know",
      [
        ["/test", "nav.test", "hint.test"],
        ["/results", "nav.results", "hint.results", true],
        ["/values", "nav.values", "hint.values"],
        ["/shield", "nav.shield", "hint.shield"],
      ],
    ],
  ];
  return (
    <ul class="menu-list grouped">
      {groups.map(([head, links], i) => (
        <li>
          <span class="group-h" id={`${id}-g${i + 1}`}>
            {t(head)}
          </span>
          <ul aria-labelledby={`${id}-g${i + 1}`}>
            {links.map(([href, label, hint, sub]) => (
              <li class={sub ? "sub" : undefined}>
                <a href={href}>
                  <span class="tool">
                    <span>{t(label)}</span>
                    {hints ? (
                      <>
                        {" "}
                        <span class="hint">{t(hint)}</span>
                      </>
                    ) : null}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </li>
      ))}
      <li>
        <a href="/reminders">
          <span class="tool">
            <span>{t("nav.reminders")}</span>
            {hints ? (
              <>
                {" "}
                <span class="hint">{t("hint.reminders")}</span>
              </>
            ) : null}
          </span>
        </a>
      </li>
    </ul>
  );
}

/**
 * The Programmes menu (owner, 2026-12-17): its own place in the top bar, one line per programme, so it grows as
 * programmes are added; then the overview. The phone's More page shows it with each programme's length.
 */
export function ProgrammeList({ t, hints = true }: { t: T; hints?: boolean }) {
  return (
    <ul class="menu-list">
      {PROGRAMMES.map((p) => (
        <li>
          <a href={`/programme/${p.slug}`}>
            <span class="tool">
              <span>{t(p.short)}</span>
              {hints ? (
                <>
                  {" "}
                  <span class="hint">{fill(t("programme.weeksN"), { n: String(p.weeks) })}</span>
                </>
              ) : null}
            </span>
          </a>
        </li>
      ))}
      <li class="all">
        <a href="/programme">{t("programme.all")}</a>
      </li>
    </ul>
  );
}

export function NewList({ t }: { t: T }) {
  return (
    <ul class="menu-list">
      <li>
        <a href="/journal">
          <span class="dot k-journal" aria-hidden="true"></span>
          {t("new.gratitude")}
        </a>
      </li>
      <li>
        <a href="/thoughts/new">
          <span class="dot k-thought" aria-hidden="true"></span>
          {t("thoughts.new")}
        </a>
      </li>
      <li>
        <a href="/programme">
          <span class="dot k-programme" aria-hidden="true"></span>
          {t("new.programme")}
        </a>
      </li>
      <li>
        <a href="/reminders">
          <span class="dot k-reminder" aria-hidden="true"></span>
          {t("new.reminder")}
        </a>
      </li>
    </ul>
  );
}

export function AccountList({ t, csrf, name }: { t: T; csrf: string; name: string }) {
  return (
    <ul class="menu-list">
      <li class="note">{name}</li>
      <li>
        <a href="/settings">{t("home.settings")}</a>
      </li>
      <li>
        <a href="/my-data">{t("mydata.title")}</a>
      </li>
      <li class="sep">
        <SignOutForm t={t} csrf={csrf} />
      </li>
    </ul>
  );
}
