// Parser for content/<lang>/strengths.md (plan §6.2, slice C14). Pure, strict, line-numbered errors (like
// tools/values-parser.mjs). Shape:
//   # Title                                  (ignored)
//   > draft notes                            (ignored, only before the first ##)
//   ## Strengths                             then "- TRAIT band | line", one for every trait and band
// The heading, traits and bands are English in every language (structure, not text people read).

export const TRAITS = ["E", "A", "C", "ES", "I"];
export const BANDS = ["low", "middle", "high"];

/**
 * @param {string} text
 * @param {string} file
 * @returns {Record<string, Record<string, string>>} trait → band → line
 */
export function parseStrengths(text, file) {
  const fail = (n, msg) => {
    throw new Error(`${file}:${n}: ${msg}`);
  };
  /** @type {Record<string, Record<string, string>>} */
  const out = Object.fromEntries(TRAITS.map((t) => [t, {}]));
  let section = false;
  let n = 0;
  for (const raw of text.replace(/^﻿/, "").split(/\r?\n/)) {
    n++;
    const line = raw.trim();
    if (line === "") continue;
    if (!section && (line.startsWith("# ") || line.startsWith(">"))) continue;
    if (line.startsWith("## ")) {
      if (section || line.slice(3).trim() !== "Strengths") fail(n, 'expected one "## Strengths"');
      section = true;
      continue;
    }
    if (!section) fail(n, "text before the first ## heading");
    const m = /^- ([A-Z]{1,2}) (low|middle|high) \|(.+)$/.exec(line);
    if (!m) fail(n, 'expected "- TRAIT band | line"');
    const [trait, band, desc] = [m[1], m[2], m[3].trim()];
    if (!TRAITS.includes(trait)) fail(n, `unknown trait "${trait}"`);
    if (out[trait][band]) fail(n, `"${trait} ${band}" twice`);
    if (!desc || desc.length > 160) fail(n, "the line must be 1–160 characters");
    out[trait][band] = desc;
  }
  if (!section) throw new Error(`${file}: missing "## Strengths"`);
  for (const t of TRAITS) for (const b of BANDS) if (!out[t][b]) throw new Error(`${file}: missing "${t} ${b}"`);
  return out;
}
