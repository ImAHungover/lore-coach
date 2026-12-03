// Lore Dungeon Coach Worker (docs/plan.md). C0: scaffold, headers, languages, public pages.
import { Hono, type ErrorHandler } from "hono";
import { setCookie } from "hono/cookie";
import { isLang } from "./i18n";
import { chooseLang, isHttps, LANG_COOKIE, safeLocalPath, securityHeaders, type AppEnv } from "./http";
import { auth, consent } from "./auth";
import { MisconfiguredError } from "./lore/client";
import { devStub } from "./lore/devstub";
import { errorPage, helpPage, homePage, notFoundPage } from "./pages";
import { loadSession } from "./session";
import { settings } from "./settings";
import { myData } from "./mydata";
import { results, test } from "./test";
import { journal } from "./journal";
import { thoughts } from "./thoughts";
import { programme } from "./programme";
import { week } from "./week";
import { reminders } from "./reminders";
import { loreEvents } from "./lore/events";
import { runCleanup } from "./cron";
import { TZ_SCRIPT, TZ_SCRIPT_PATH } from "./timezones";
import { STYLESHEET, STYLESHEET_PATH } from "./static";

export const app = new Hono<AppEnv>();

app.use("*", securityHeaders);
app.use("*", chooseLang);
app.use("*", async (c, next) => {
  // Static files need no session lookup (saves a D1 read per request).
  if (c.req.path.startsWith("/static/") || c.req.path === "/health") return next();
  return loadSession(c, next);
});

app.get("/", homePage);
app.get("/help", helpPage);
app.route("/auth", auth);
app.route("/consent", consent);
app.route("/settings", settings);
app.route("/my-data", myData);
app.route("/test", test);
app.route("/results", results);
app.route("/journal", journal);
app.route("/thoughts", thoughts);
app.route("/programme", programme);
app.route("/week", week);
app.route("/reminders", reminders);
app.route("/api/lore-events", loreEvents);
app.route("/dev", devStub);

app.get("/health", async (c) => {
  const row = await c.env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
  return c.json({ ok: row?.ok === 1 });
});

app.get(STYLESHEET_PATH, (c) => {
  c.header("Content-Type", "text/css; charset=utf-8");
  c.header("Cache-Control", "public, max-age=31536000, immutable");
  return c.body(STYLESHEET);
});

app.get(TZ_SCRIPT_PATH, (c) => {
  c.header("Content-Type", "text/javascript; charset=utf-8");
  c.header("Cache-Control", "public, max-age=31536000, immutable");
  return c.body(TZ_SCRIPT);
});

// Language switch: a cookie with the choice (and the signed-in account's language, which wins over the cookie),
// then back to the page. It changes only the language, so a GET is harmless.
app.get("/lang/:lang", async (c) => {
  const lang = c.req.param("lang");
  const next = safeLocalPath(c.req.query("next"));
  if (!isLang(lang)) return c.redirect(next, 303);
  const account = c.get("account");
  if (account && account.lang !== lang) {
    await c.env.DB.prepare("UPDATE accounts SET lang = ? WHERE account_id = ?").bind(lang, account.account_id).run();
  }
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
  if (err instanceof MisconfiguredError) return c.text("Coach is misconfigured.", 500);
  return errorPage(c);
};
app.onError(onAppError);

export default {
  fetch: app.fetch,
  // One cron trigger every 15 minutes (plan §2: Coach has one). The clean-up runs once an hour, in the run at
  // minutes 0–14; C9 adds the reminder sender to every run.
  async scheduled(controller, env) {
    if (new Date(controller.scheduledTime).getUTCMinutes() < 15) await runCleanup(env.DB, controller.scheduledTime);
  },
} satisfies ExportedHandler<Env>;
