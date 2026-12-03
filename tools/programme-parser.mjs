// Parser for content/<lang>/programme.md (plan §1, slice C7). Pure, strict, line-numbered errors (like
// tools/suggestions-parser.mjs). Shape:
//   # Title                                  (ignored)
//   > draft notes                            (ignored, only before the first ##)
//   ## <welcome heading>                     then one or more paragraph lines
//   ## <week 1 heading>                      then intro line(s), then exactly "1. …" to "7. …"
//   … weeks 2–4 the same
//   ## <finished heading>                    then one or more paragraph lines
// A task may continue on indented lines. Anything else is an error.

export const PROGRAMME_ID = "start-4w@1";
export const WEEKS = 4;
export const DAYS_PER_WEEK = 7;
/** The fixed headings per language (week headings are "<prefix>N<suffix>: Title"). */
export const HEADINGS = {
  en: { welcome: "Welcome", finished: "Finished", week: (n) => `Week ${n}: ` },
  hu: { welcome: "Üdvözlés", finished: "Befejezve", week: (n) => `${n}. hét: ` },
  de: { welcome: "Willkommen", finished: "Abgeschlossen", week: (n) => `Woche ${n}: ` },
};

/**
 * @param {string} text
 * @param {"en"|"hu"|"de"} lang
 * @param {string} [file]
 * @returns {{ welcome: string, weeks: { title: string, intro: string, tasks: string[] }[], finished: string }}
 */
export function parseProgramme(text, lang, file = `content/${lang}/programme.md`) {
  const h = HEADINGS[lang];
  const fail = (n, msg) => {
    throw new Error(`${file}:${n}: ${msg}`);
  };
  const out = { welcome: "", weeks: [], finished: "" };
  let section = null; // "welcome" | "week" | "finished"
  let week = null;
  let lastTask = -1;
  let n = 0;
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  for (const raw of lines) {
    n++;
    const line = raw.trimEnd();
    if (line === "") continue;
    if (section === null && (line.startsWith("# ") || line.startsWith(">"))) continue;
    if (line.startsWith("## ")) {
      const name = line.slice(3).trim();
      if (section === null) {
        if (name !== h.welcome) fail(n, `expected "## ${h.welcome}"`);
        section = "welcome";
      } else if (out.weeks.length < WEEKS && (section === "welcome" || section === "week")) {
        if (section === "week") finishWeek(n);
        const prefix = h.week(out.weeks.length + 1);
        if (!name.startsWith(prefix) || name.length === prefix.length) fail(n, `expected "## ${prefix}<title>"`);
        week = { title: name.slice(prefix.length).trim(), intro: "", tasks: [] };
        out.weeks.push(week);
        section = "week";
        lastTask = -1;
      } else if (section === "week" && out.weeks.length === WEEKS) {
        finishWeek(n);
        if (name !== h.finished) fail(n, `expected "## ${h.finished}"`);
        section = "finished";
      } else {
        fail(n, `unexpected heading "${line}"`);
      }
      continue;
    }
    if (section === null) fail(n, "text before the first ## heading");
    const t = line.trimStart();
    if (t.startsWith("#") || t.startsWith(">")) fail(n, `unexpected "${t.slice(0, 20)}"`);
    if (section === "welcome" || section === "finished") {
      if (/^(\d+\.|[-*+]) /.test(t)) fail(n, "a list item outside a week");
      out[section] = out[section] ? `${out[section]} ${t}` : t;
      continue;
    }
    // In a week.
    const m = /^(\d+)\. (.+)$/.exec(line);
    if (m) {
      const num = Number(m[1]);
      if (num !== week.tasks.length + 1 || num > DAYS_PER_WEEK) fail(n, `expected task ${week.tasks.length + 1}, found ${num}`);
      week.tasks.push(m[2].trim());
      lastTask = week.tasks.length - 1;
      continue;
    }
    if (/^\s+\S/.test(raw) && lastTask >= 0) {
      if (/^[*+-] |^\d+\. /.test(t)) fail(n, "a nested list item");
      week.tasks[lastTask] = `${week.tasks[lastTask]} ${t}`;
      continue;
    }
    if (week.tasks.length > 0) fail(n, `a line after the tasks that belongs nowhere: "${t.slice(0, 40)}"`);
    if (/^[-*+] /.test(t)) fail(n, "tasks are numbered 1. to 7.");
    week.intro = week.intro ? `${week.intro} ${t}` : t;
  }
  if (section !== "finished") throw new Error(`${file}: missing "## ${h.finished}" after ${out.weeks.length} of ${WEEKS} weeks`);
  if (!out.welcome) throw new Error(`${file}: the welcome section is empty`);
  if (!out.finished) throw new Error(`${file}: the finished section is empty`);
  return out;

  function finishWeek(at) {
    if (!week.intro) fail(at, `week ${out.weeks.length} has no intro line`);
    if (week.tasks.length !== DAYS_PER_WEEK) fail(at, `week ${out.weeks.length} has ${week.tasks.length} of ${DAYS_PER_WEEK} tasks`);
  }
}
