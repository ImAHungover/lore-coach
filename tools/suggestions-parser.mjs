// Parser for content/<lang>/big5-suggestions.md (plan §4, slice C4). Pure: text in, data out, no file access, so
// both the build (tools/build-content.mjs) and the tests use it. Strict on purpose: anything it does not expect is
// an error with a line number, never text silently put in the wrong place.
//
// Shape of a band block:
//   ### low                       (band heading, in the file's language)
//   One or more summary lines.    (only here: right after the heading, before any bullet)
//   - **Strengths:** text         (exactly once)
//   - **Try:** text               (exactly once)
//   - → Gratitude journal: text   (exactly once; a known Coach exercise)
//   - any other bullet            (extra notes, optional)
//     an indented line continues the bullet above it

export const LANGS = ["en", "hu", "de"];
export const TRAITS = ["E", "A", "C", "ES", "I"];
export const BAND_KEYS = ["low", "middle", "high"];
export const BANDS = { en: ["low", "middle", "high"], hu: ["alacsony", "közepes", "magas"], de: ["niedrig", "mittel", "hoch"] };
export const LABELS = { en: ["Strengths", "Try"], hu: ["Erősségek", "Próbáld ki"], de: ["Stärken", "Probier"] };
/** A Coach exercise: the label is one of these names, or one of them followed by ", …" (e.g. "Gratitude journal, note"). */
export const EXERCISES = {
  gratitude: ["Gratitude journal", "Hálanapló", "Dankbarkeitstagebuch"],
  thoughts: ["Thought record", "Gondolatnapló", "Gedankenprotokoll"],
  reminders: ["Reminders", "Emlékeztetők", "Erinnerungen"],
};

/**
 * @param {string} text the Markdown file
 * @param {"en"|"hu"|"de"} lang
 * @param {Record<string, Record<string, string>>} traitNames content/big5-items.json `traits`
 * @param {string} [file] name for error messages
 */
export function parseSuggestions(text, lang, traitNames, file = `content/${lang}/big5-suggestions.md`) {
  const fail = (n, msg) => {
    throw new Error(`${file}:${n}: ${msg}`);
  };
  const out = {};
  let trait = null;
  let traitIndex = -1;
  let bandIndex = -1;
  let block = null;
  let phase = "none"; // none | summary | bullets
  let last = null; // the field the last bullet wrote, for continuation lines: [obj, key] or [array, index]
  let inTraits = false;

  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  lines.forEach((raw, i) => {
    const n = i + 1;
    const line = raw.trimEnd();
    if (line === "") return;

    if (!inTraits) {
      // Before the first trait: the title, the draft note (>) and the "results page note" section (in src/i18n.ts).
      if (line.startsWith("## ") && line.slice(3).trim() === traitNames.E[lang]) {
        inTraits = true;
      } else {
        return;
      }
    }

    if (line.startsWith("## ")) {
      const name = line.slice(3).trim();
      const want = TRAITS[traitIndex + 1];
      if (!want || name !== traitNames[want][lang]) {
        fail(n, `expected "## ${want ? traitNames[want][lang] : "(no more traits)"}", found "${line}"`);
      }
      if (trait && bandIndex !== 2) fail(n, `"${traitNames[trait][lang]}" has ${bandIndex + 1} of 3 bands`);
      traitIndex++;
      trait = want;
      out[trait] = {};
      bandIndex = -1;
      block = null;
      phase = "none";
      return;
    }
    if (line.startsWith("### ")) {
      if (block) finish(block, n);
      const name = line.slice(4).trim();
      bandIndex++;
      if (bandIndex > 2 || name !== BANDS[lang][bandIndex]) fail(n, `expected "### ${BANDS[lang][bandIndex] ?? "(no more bands)"}"`);
      block = { summary: "", strengths: "", try: "", exercise: null, extra: [] };
      out[trait][BAND_KEYS[bandIndex]] = block;
      phase = "summary";
      last = null;
      return;
    }
    const t = line.trimStart();
    if (t.startsWith("#") || t.startsWith(">")) fail(n, `unexpected "${t.slice(0, 20)}" inside the traits`);
    // Bullets start with "- " at the start of the line; "* ", "+ " or an indented "- " would otherwise be read as text.
    if (/^[*+-] /.test(t) && !line.startsWith("- ")) fail(n, `a bullet must start with "- " at the start of the line`);
    if (!block) fail(n, "text before the first band heading of a trait");

    // An indented line continues the bullet above it.
    if (/^\s+\S/.test(raw) && !raw.trimStart().startsWith("- ")) {
      if (phase !== "bullets" || !last) fail(n, "an indented line that continues nothing");
      const [obj, key] = last;
      obj[key] = `${obj[key]} ${line.trim()}`;
      return;
    }

    let m;
    if (line.startsWith("- ")) {
      phase = "bullets";
      if ((m = /^- → (.+?): (.+)$/.exec(line))) {
        const label = m[1];
        const kind = Object.keys(EXERCISES).find((k) =>
          EXERCISES[k].some((p) => label === p || label.startsWith(p + ",")),
        );
        if (!kind) fail(n, `unknown exercise "${label}"`);
        if (block.exercise) fail(n, "a second exercise line");
        block.exercise = { kind, label, text: m[2] };
        last = [block.exercise, "text"];
      } else if ((m = /^- \*\*(.+?):\*\* (.+)$/.exec(line))) {
        const [s, t] = LABELS[lang];
        const key = m[1] === s ? "strengths" : m[1] === t ? "try" : null;
        if (!key) fail(n, `unknown label "${m[1]}" (expected ${s} or ${t})`);
        if (block[key]) fail(n, `a second "${m[1]}" line`);
        block[key] = m[2];
        last = [block, key];
      } else if (/^- \*\*/.test(line)) {
        fail(n, `a bold label not written as "**Label:** text"`);
      } else {
        block.extra.push(line.slice(2).trim());
        last = [block.extra, block.extra.length - 1];
      }
      return;
    }
    if (phase !== "summary") fail(n, `a line after the bullets that belongs nowhere: "${line.slice(0, 40)}"`);
    block.summary = block.summary ? `${block.summary} ${line.trim()}` : line.trim();
  });

  if (block) finish(block, lines.length);
  if (traitIndex !== TRAITS.length - 1) throw new Error(`${file}: only ${traitIndex + 1} of ${TRAITS.length} traits`);
  if (bandIndex !== 2) throw new Error(`${file}: the last trait has ${bandIndex + 1} of 3 bands`);
  return out;

  function finish(b, n) {
    for (const k of ["summary", "strengths", "try"]) if (!b[k]) fail(n, `the block above has no ${k}`);
    if (!b.exercise) fail(n, "the block above has no exercise line");
  }
}
