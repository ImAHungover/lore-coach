// My data (plan §1, C2): download everything (JSON, printable page) and delete Coach data.
import { Hono, type Context } from "hono";
import { decryptWith, deleteCoachData, exportData, type Export } from "./data";
import { describeExported } from "./reminders";
import type { AppEnv } from "./http";
import { fill, translator, type Lang, type MsgKey } from "./i18n";
import { ANSWERS } from "./catchups";
import { programmeById } from "./programme-data";
import { Layout } from "./layout";
import { checkFormToken, clearHostCookie, formToken, requireAccount, sameOrigin, type Account } from "./session";

export const myData = new Hono<AppEnv>();
myData.use("*", requireAccount);

async function page(c: Context<AppEnv>, showError: boolean) {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const csrf = await formToken(c, c.get("sessionHash") as string);
  return c.html(
    <Layout lang={lang} t={t} title={t("mydata.title")} path="/my-data" account={account} csrf={csrf}>
      <h1>{t("mydata.title")}</h1>
      <p class="lead">{t("mydata.intro")}</p>
      <h2>{t("mydata.export.title")}</h2>
      <p>{t("mydata.export.body")}</p>
      <p class="buttons">
        <a class="button" href="/my-data/export.json" download>
          {t("mydata.export.json")}
        </a>
        <a class="button secondary" href="/my-data/print">
          {t("mydata.export.print")}
        </a>
      </p>
      <h2 id="delete">{t("mydata.delete.title")}</h2>
      <p>{t("mydata.delete.body")}</p>
      <form method="post" action="/my-data/delete" class="stack">
        <input type="hidden" name="_csrf" value={csrf} />
        {showError ? (
          <p class="error" role="alert" id="confirm-error">
            {t("mydata.delete.required")}
          </p>
        ) : null}
        <p>
          <label class="check">
            <input
              type="checkbox"
              name="confirm"
              value="yes"
              required
              aria-invalid={showError ? "true" : undefined}
              aria-describedby={showError ? "confirm-error" : undefined}
            />
            <span>{t("mydata.delete.check")}</span>
          </label>
        </p>
        <p>
          <button class="button danger" type="submit">
            {t("mydata.delete.button")}
          </button>
        </p>
      </form>
    </Layout>,
    showError ? 400 : 200,
  );
}

myData.get("/", (c) => page(c, false));

myData.get("/export.json", async (c) => {
  const account = c.get("account") as Account;
  const data = await exportData(c.env.DB, account.account_id, decryptWith(c.env.COACH_DATA_KEY));
  const day = new Date().toISOString().slice(0, 10);
  c.header("Content-Disposition", `attachment; filename="lore-dungeon-coach-${day}.json"`);
  return c.body(JSON.stringify(data, null, 2), 200, { "Content-Type": "application/json; charset=utf-8" });
});

const SECTIONS: [keyof Export, MsgKey][] = [
  ["account", "print.account"],
  ["big5Results", "print.big5"],
  ["gratitudeEntries", "print.gratitude"],
  ["thoughtRecords", "print.thoughts"],
  ["programmes", "print.programme"],
  ["programmeCatchups", "print.catchups"],
  ["values", "print.values"],
  ["valueChecks", "print.valueChecks"],
  ["goals", "print.goals"],
  ["goalChecks", "print.goalChecks"],
  ["shield", "print.shield"],
  ["shieldSnapshots", "print.shieldSnapshots"],
  ["reminders", "print.reminders"],
  ["reminderEmail", "print.email"],
  ["confirmationEmailsSent", "print.confirmSends"],
  ["sessions", "print.sessions"],
];

function show(v: unknown): string {
  if (v === null || v === undefined) return "–";
  if (Array.isArray(v) && v.every((x) => typeof x === "string")) return v.length ? v.join(", ") : "–";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** A journal entry as the user wrote it: the date, the good things as a list, the note. */
function GratitudeEntry({ row, t }: { row: Record<string, unknown>; t: (k: MsgKey) => string }) {
  const entry = row.entry as { items?: unknown; note?: unknown; unreadable?: boolean } | undefined;
  const items = Array.isArray(entry?.items) ? entry.items.filter((x): x is string => typeof x === "string") : [];
  const note = typeof entry?.note === "string" ? entry.note : "";
  return (
    <div class="journal-entry">
      <strong>{String(row.date ?? "")}</strong>
      {entry?.unreadable ? (
        <p class="note">{t("print.unreadable")}</p>
      ) : (
        <>
          {items.length ? (
            <ul>
              {items.map((x) => (
                <li>{x}</li>
              ))}
            </ul>
          ) : null}
          {note ? <p>{note}</p> : null}
        </>
      )}
    </div>
  );
}

/** A weekly catch-up as written: the programme and week, then each question with its answer. */
function CatchupEntry({ row, t, when }: { row: Record<string, unknown>; t: (k: MsgKey) => string; when: string }) {
  const p = programmeById(String(row.programme ?? ""));
  const a = row.answers as Record<string, unknown> | undefined;
  return (
    <div class="journal-entry">
      <strong>{fill(t("act.catchup"), { name: p ? t(p.name) : String(row.programme ?? ""), n: String(row.week ?? "") })}</strong>{" "}
      <span class="note">{when}</span>
      {(a as { unreadable?: boolean } | undefined)?.unreadable ? (
        <p class="note">{t("print.unreadable")}</p>
      ) : (
        ANSWERS.map((k) =>
          typeof a?.[k] === "string" && a[k] ? (
            <p>
              <span class="note">{t(`catchup.q${ANSWERS.indexOf(k) + 1}` as MsgKey)}</span>
              <br />
              {a[k] as string}
            </p>
          ) : null,
        )
      )}
    </div>
  );
}

/** A thought record as written: its date, then the seven columns with their names. */
/** An ISO time from the export as the user's local date and time (the printable page is for people, not machines). */
function localTime(iso: string, lang: Lang, tz: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  try {
    return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(ms);
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

function ThoughtEntry({ row, t, when }: { row: Record<string, unknown>; t: (k: MsgKey) => string; when: string }) {
  const r = row.record as Record<string, unknown> | undefined;
  const text = (k: string) => (typeof r?.[k] === "string" ? (r[k] as string) : "");
  const moods = (k: string) =>
    Array.isArray(r?.[k])
      ? (r[k] as { name?: unknown; rate?: unknown }[]).map((m) => `${String(m.name ?? "")} ${String(m.rate ?? "")}`).join(", ")
      : "";
  const cols: [MsgKey, string][] = [
    ["thoughts.c1", text("situation")],
    ["thoughts.c2", moods("moodsBefore")],
    ["thoughts.c3", text("thoughts")],
    ["thoughts.c4", text("evidenceFor")],
    ["thoughts.c5", text("evidenceAgainst")],
    ["thoughts.c6", text("balanced")],
    ["thoughts.c7", moods("moodsAfter")],
  ];
  return (
    <div class="journal-entry">
      <strong>{when}</strong>
      {r?.unreadable ? (
        <p class="note">{t("print.unreadable")}</p>
      ) : (
        <dl class="thought-print">
          {cols
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <>
                <dt>{t(k)}</dt>
                <dd>{v}</dd>
              </>
            ))}
        </dl>
      )}
    </div>
  );
}

function RecordTable({ row }: { row: Record<string, unknown> }) {
  return (
    <table class="record">
      <tbody>
        {Object.entries(row).map(([k, v]) => (
          <tr>
            <th scope="row">{k}</th>
            <td>{show(v)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

myData.get("/print", async (c) => {
  const account = c.get("account") as Account;
  const lang = c.get("lang");
  const t = translator(lang);
  const data = await exportData(c.env.DB, account.account_id, decryptWith(c.env.COACH_DATA_KEY));
  const csrf = await formToken(c, c.get("sessionHash") as string);
  return c.html(
    <Layout lang={lang} t={t} title={t("print.title")} path="/my-data/print" account={account} csrf={csrf}>
      <h1>{t("print.title")}</h1>
      <p class="note">
        {t("print.exported")}: {data.exportedAt}
      </p>
      {SECTIONS.map(([key, label]) => {
        const v = data[key];
        const rows = (Array.isArray(v) ? v : v ? [v] : []).map((x) => (typeof x === "string" ? { sentAt: x } : x)) as Record<string, unknown>[];
        return (
          <section>
            <h2>{t(label)}</h2>
            {rows.length === 0 ? (
              <p class="note">{t("print.none")}</p>
            ) : key === "gratitudeEntries" ? (
              rows.map((r) => <GratitudeEntry row={r} t={t} />)
            ) : key === "programmeCatchups" ? (
              rows.map((r) => <CatchupEntry row={r} t={t} when={localTime(String(r.createdAt ?? ""), lang, account.time_zone)} />)
            ) : key === "thoughtRecords" ? (
              rows.map((r) => <ThoughtEntry row={r} t={t} when={localTime(String(r.createdAt ?? ""), lang, account.time_zone)} />)
            ) : key === "reminders" ? (
              rows.map((r) => {
                const d = describeExported(r, t, lang);
                return (
                  <div class="journal-entry">
                    <strong>{d.name}</strong>
                    <br />
                    <span class="note">{d.when}</span>
                    {typeof r.nextAt === "string" ? (
                      <>
                        <br />
                        <span class="note">
                          {t("print.nextEmail")}: {localTime(r.nextAt, lang, account.time_zone)}
                        </span>
                      </>
                    ) : null}
                    {typeof r.lastSentAt === "string" ? (
                      <>
                        <br />
                        <span class="note">
                          {t("print.lastEmail")}: {localTime(r.lastSentAt, lang, account.time_zone)}
                        </span>
                      </>
                    ) : null}
                  </div>
                );
              })
            ) : (
              rows.map((r) => <RecordTable row={r} />)
            )}
          </section>
        );
      })}
    </Layout>,
  );
});

myData.post("/delete", async (c) => {
  if (!sameOrigin(c)) return c.text("Forbidden", 403);
  const form = await c.req.formData();
  if (!(await checkFormToken(c, c.get("sessionHash") as string, form.get("_csrf")))) return c.text("Forbidden", 403);
  if (form.get("confirm") !== "yes") return page(c, true);
  const account = c.get("account") as Account;
  await deleteCoachData(c.env.DB, account.account_id); // throws (error page) unless everything is gone
  clearHostCookie(c, "coach");
  return c.redirect("/?notice=deleted", 303);
});
