// Lore Dungeon Coach Worker (docs/plan.md). C0: scaffold, headers, languages, public pages.
import { Hono, type ErrorHandler } from "hono";
import { setCookie } from "hono/cookie";
import { isLang } from "./i18n";
import { chooseLang, isHttps, LANG_COOKIE, safeLocalPath, securityHeaders, type AppEnv } from "./http";
import { auth, consent } from "./auth";
import { MisconfiguredError } from "./lore/client";
import { secretBytes } from "./crypto";
import { logReason } from "./errors";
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
import { values } from "./values";
import { readings } from "./readings";
import { goals } from "./goals";
import { shield } from "./shield";
import { reminders } from "./reminders";
import { emailLinks, reminderEmail } from "./reminder-email";
import { runReminders } from "./mail-cron";
import { loreEvents } from "./lore/events";
import { runCleanup } from "./cron";
import { TZ_SCRIPT, TZ_SCRIPT_PATH } from "./timezones";
import { todayPage } from "./today";
import { views } from "./calendar";
import { MENU_SCRIPT, MENU_SCRIPT_PATH, STYLESHEET, STYLESHEET_PATH } from "./static";

export const app = new Hono<AppEnv>();

app.use("*", securityHeaders);
// http → https anywhere but this machine (C11). Cloudflare's "Always Use HTTPS" does the same at the edge; this keeps
// it true if that setting is ever off. Only GET and HEAD move: a form sent over http is refused, not resent.
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
app.use("*", async (c, next) => {
  const url = new URL(c.req.url);
  if (url.protocol !== "http:" || LOOPBACK.has(url.hostname)) return next();
  if (c.req.method !== "GET" && c.req.method !== "HEAD") return c.text("Use https.", 400);
  url.protocol = "https:";
  return c.redirect(url.toString(), 301);
});
app.use("*", chooseLang);
app.use("*", async (c, next) => {
  // Static files need no session lookup (saves a D1 read per request).
  if (c.req.path.startsWith("/static/") || c.req.path === "/health") return next();
  return loadSession(c, next);
});

// Signed in: Today (C10a); signed out: the start page.
app.get("/", (c) => (c.get("account") ? todayPage(c) : homePage(c)));
app.route("/", views);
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
app.route("/values", values);
app.route("/goals", goals);
app.route("/shield", shield);
app.route("/readings", readings);
app.route("/reminders/email", reminderEmail);
app.route("/reminders", reminders);
app.route("/email", emailLinks);
app.route("/api/lore-events", loreEvents);
app.route("/dev", devStub);

app.get("/health", async (c) => {
  // The database and both keys: a bad key otherwise shows only at the first sign-in or encrypted save (2026-12-09).
  // The answer never says why; the log names the setting.
  try {
    const row = await c.env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
    if (row?.ok !== 1) throw new Error("database");
    secretBytes("COACH_DATA_KEY", c.env.COACH_DATA_KEY);
    secretBytes("COACH_COOKIE_KEY", c.env.COACH_COOKIE_KEY);
    return c.json({ ok: true });
  } catch (e) {
    console.error("health failed", ...logReason(e));
    return c.json({ ok: false }, 500);
  }
});

app.get(STYLESHEET_PATH, (c) => {
  c.header("Content-Type", "text/css; charset=utf-8");
  c.header("Cache-Control", "public, max-age=31536000, immutable");
  return c.body(STYLESHEET);
});

app.get(MENU_SCRIPT_PATH, (c) => {
  c.header("Content-Type", "text/javascript; charset=utf-8");
  c.header("Cache-Control", "public, max-age=31536000, immutable");
  return c.body(MENU_SCRIPT);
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
  console.error("unhandled error", ...logReason(err));
  if (err instanceof MisconfiguredError) return c.text("Coach is misconfigured.", 500);
  return errorPage(c);
};
app.onError(onAppError);

export default {
  fetch: app.fetch,
  // One cron trigger every 15 minutes (plan §2: Coach has one). Reminder emails every run (C9); the clean-up once an
  // hour, in the run at minutes 0–14. The clock is the real one: a late run still sends what is due by now.
  async scheduled(controller, env) {
    // The clean-up runs even when sending fails (it deletes personal data on time).
    const sending = runReminders(env).catch((e) => {
      console.error("reminders run failed", ...logReason(e));
    });
    try {
      if (new Date(controller.scheduledTime).getUTCMinutes() < 15) await runCleanup(env.DB, controller.scheduledTime);
    } finally {
      await sending; // claimed reminders finish sending even if the clean-up fails
    }
  },
} satisfies ExportedHandler<Env>;
