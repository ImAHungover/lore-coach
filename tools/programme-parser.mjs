// Parser for content/<lang>/programmes/<file>.md (plan §1 slice C7, §6.5 slice R2a). Pure, strict, line-numbered
// errors (like tools/suggestions-parser.mjs). Shape:
//   # Title                                  (ignored)
//   > draft notes                            (ignored, only before the first ##)
//   ## <welcome heading>                     then one or more paragraph lines
//   ## <week 1 heading>                      then intro line(s), an optional "- reading: <slug>", then "1. …" to "7. …"
//   … every week the same
//   ## <finished heading>                    then one or more paragraph lines
// A task may continue on indented lines. Anything else is an error.

/**
 * Every programme: its stored id (a new id when what a day asks changes, since ticks are stored per day number),
 * its address and file name (the slug), and its length. Ids and slugs are fixed once live.
 */
export const PROGRAMMES = [
  { id: "start-4w@1", slug: "start-4w", weeks: 4 },
  { id: "mindful-6w@1", slug: "mindful-6w", weeks: 6 },
  { id: "boundaries-6w@1", slug: "boundaries-6w", weeks: 6 },
  { id: "bigfive-6w@1", slug: "bigfive-6w", weeks: 6 },
  { id: "stress-6w@1", slug: "stress-6w", weeks: 6 },
  { id: "emotions-6w@1", slug: "emotions-6w", weeks: 6 },
  { id: "focus-6w@1", slug: "focus-6w", weeks: 6 },
];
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
 * @param {number} WEEKS
 * @param {string} file
 * @returns {{ welcome: string, weeks: { title: string, intro: string, reading?: string, tasks: string[] }[], finished: string }}
 */
export function parseProgramme(text, lang, WEEKS, file) {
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
    const r = /^- reading: ([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(t);
    if (r) {
      if (week.reading) fail(n, "a second reading in one week");
      week.reading = r[1];
      continue;
    }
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
