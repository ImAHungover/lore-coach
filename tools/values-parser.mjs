// Parser for content/<lang>/values.md (plan §6.2, slice C12). Pure, strict, line-numbered errors (like
// tools/programme-parser.mjs). Shape:
//   # Title                                  (ignored)
//   > draft notes                            (ignored, only before the first ##)
//   ## Intro                                 then one or more paragraph lines
//   ## Weekly check                          then one line: the weekly question
//   ## Values                                then "- key | word | line", one per value
// The headings are English in every language (they are structure, not text people read).

export const SECTIONS = ["Intro", "Weekly check", "Values"];
const KEY = /^[a-z][a-z-]{1,23}$/;

/**
 * @param {string} text
 * @param {string} file
 * @returns {{ intro: string, question: string, values: { key: string, word: string, line: string }[] }}
 */
export function parseValues(text, file) {
  const fail = (n, msg) => {
    throw new Error(`${file}:${n}: ${msg}`);
  };
  const out = { intro: "", question: "", values: [] };
  let section = -1;
  let n = 0;
  const seen = new Set();
  for (const raw of text.replace(/^﻿/, "").split(/\r?\n/)) {
    n++;
    const line = raw.trim();
    if (line === "") continue;
    if (section === -1 && (line.startsWith("# ") || line.startsWith(">"))) continue;
    if (line.startsWith("## ")) {
      const want = SECTIONS[section + 1];
      if (line.slice(3).trim() !== want) fail(n, `expected "## ${want ?? "(end)"}"`);
      section++;
      continue;
    }
    if (section === -1) fail(n, "text before the first ## heading");
    if (line.startsWith("#") || line.startsWith(">")) fail(n, `unexpected "${line.slice(0, 20)}"`);
    if (section === 0) {
      out.intro = out.intro ? `${out.intro} ${line}` : line;
    } else if (section === 1) {
      if (out.question) fail(n, "the weekly check is one line");
      out.question = line;
    } else {
      const m = /^- ([^|]+)\|([^|]+)\|([^|]+)$/.exec(line);
      if (!m) fail(n, 'expected "- key | word | line"');
      const [key, word, desc] = [m[1].trim(), m[2].trim(), m[3].trim()];
      if (!KEY.test(key)) fail(n, `bad key "${key}" (lowercase letters and -)`);
      if (seen.has(key)) fail(n, `"${key}" twice`);
      if (!word || word.length > 40) fail(n, "the word must be 1–40 characters");
      if (!desc || desc.length > 160) fail(n, "the line must be 1–160 characters");
      seen.add(key);
      out.values.push({ key, word, line: desc });
    }
  }
  if (section !== 2) throw new Error(`${file}: missing "## ${SECTIONS[section + 1]}"`);
  if (!out.intro) throw new Error(`${file}: the intro is empty`);
  if (!out.question) throw new Error(`${file}: the weekly check question is missing`);
  if (out.values.length < 10) throw new Error(`${file}: only ${out.values.length} values`);
  return out;
}
