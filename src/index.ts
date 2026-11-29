// Lore Dungeon Coach Worker (docs/plan.md). C0: scaffold, headers, languages, public pages.
import { Hono, type ErrorHandler } from "hono";
import { setCookie } from "hono/cookie";
import { isLang } from "./i18n";
import { chooseLang, isHttps, LANG_COOKIE, safeLocalPath, securityHeaders, type AppEnv } from "./http";
import { errorPage, helpPage, homePage, notFoundPage } from "./pages";
import { STYLESHEET, STYLESHEET_PATH } from "./static";

export const app = new Hono<AppEnv>();

app.use("*", securityHeaders);
app.use("*", chooseLang);

app.get("/", homePage);
app.get("/help", helpPage);

app.get("/health", async (c) => {
  const row = await c.env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
  return c.json({ ok: row?.ok === 1 });
});

app.get(STYLESHEET_PATH, (c) => {
  c.header("Content-Type", "text/css; charset=utf-8");
  c.header("Cache-Control", "public, max-age=31536000, immutable");
  return c.body(STYLESHEET);
});

// Language switch: a cookie with the choice, then back to the page. Only a language, so a GET is harmless.
app.get("/lang/:lang", (c) => {
  const lang = c.req.param("lang");
  const next = safeLocalPath(c.req.query("next"));
  if (!isLang(lang)) return c.redirect(next, 303);
  setCookie(c, LANG_COOKIE, lang, {
    path: "/",
    httpOnly: true,
    secure: isHttps(c),
    sameSite: "Lax",
    maxAge: 365 * 24 * 3600,
  });
  return c.redirect(next, 303);
});

app.notFound(notFoundPage);

// Never log request data: only that an error happened and its kind (plan §2: no bodies, no free text in logs).
export const onAppError: ErrorHandler<AppEnv> = (err, c) => {
  console.error("unhandled error", err instanceof Error ? err.name : "unknown");
  return errorPage(c);
};
app.onError(onAppError);

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Env>;
