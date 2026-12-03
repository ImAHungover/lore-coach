// Settings (C1): language and time zone. Export and delete arrive in C2.
import { recomputeAccount } from "./schedule";
import { Hono, type Context } from "hono";
import { setCookie } from "hono/cookie";
import { isHttps, LANG_COOKIE, type AppEnv } from "./http";
import { fill, isLang, LANGS, messages, translator } from "./i18n";
import { Layout, SignOutForm } from "./layout";
import { checkFormToken, formToken, requireAccount, sameOrigin, type Account } from "./session";
import { isTimeZone, timeZones } from "./timezones";

export const settings = new Hono<AppEnv>();
settings.use("*", requireAccount);

async function page(c: Context<AppEnv>, notice: "saved" | "invalid" | null) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const token = await formToken(c, c.get("sessionHash") as string);
  return c.html(
    <Layout lang={lang} t={t} title={t("settings.title")} path="/settings" account={account} csrf={token}>
      <h1>{t("settings.title")}</h1>
      <p>{fill(t("settings.account"), { name: account.name })}</p>
      {notice === "saved" ? (
        <p class="ok" role="status">
          {t("settings.saved")}
        </p>
      ) : null}
      {notice === "invalid" ? (
        <p class="error" role="alert">
          {t("form.invalid")}
        </p>
      ) : null}
      <form method="post" action="/settings" class="stack">
        <input type="hidden" name="_csrf" value={token} />
        <p>
          <label for="lang">{t("settings.lang")}</label>
          <br />
          <select id="lang" name="lang">
            {LANGS.map((l) => (
              <option value={l} selected={l === account.lang} lang={l}>
                {messages(l)["lang.name"]}
              </option>
            ))}
          </select>
        </p>
        <p>
          <label for="tz">{t("settings.tz")}</label>
          <br />
          <select id="tz" name="time_zone">
            {timeZones().map((z) => (
              <option value={z} selected={z === account.time_zone}>
                {z}
              </option>
            ))}
          </select>
        </p>
        <p>
          <button class="button" type="submit">
            {t("settings.save")}
          </button>
        </p>
      </form>
      <p>
        <a href="/my-data">{t("settings.mydata")}</a>
      </p>
      <SignOutForm t={t} csrf={token} />
    </Layout>,
    notice === "invalid" ? 400 : 200,
  );
}

settings.get("/", (c) => page(c, c.req.query("saved") === "1" ? "saved" : null));

settings.post("/", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return c.text("Forbidden", 403);
  const lang = form.get("lang");
  const tz = form.get("time_zone");
  if (!isLang(lang) || !isTimeZone(tz)) return page(c, "invalid");
  const account = c.get("account") as Account;
  await c.env.DB.prepare("UPDATE accounts SET lang = ?, time_zone = ? WHERE account_id = ?")
    .bind(lang, tz, account.account_id)
    .run();
  // Reminder emails follow the new zone's clock (C9).
  if (tz !== account.time_zone) await recomputeAccount(c.env.DB, account.account_id);
  setCookie(c, LANG_COOKIE, lang, { path: "/", httpOnly: true, secure: isHttps(c), sameSite: "Lax", maxAge: 365 * 24 * 3600 });
  return c.redirect("/settings?saved=1", 303);
});
