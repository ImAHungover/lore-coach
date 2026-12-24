// Parsers for content/<lang>/readings/ (plan §6.5, slice R1). Pure, strict, line-numbered errors (like
// tools/values-parser.mjs). The headings and field names are English in every language (structure, not text people
// read). A reading file:
//   # Title
//   > draft notes                         (ignored, only before the fields)
//   - topic: key  /  - order: n  /  - summary: one line
//   ## Text                               then paragraphs (one per line), "### Heading", "- item" lists and
//                                         "::figure name | caption"
//   ## Based on                           then "- source" lines
// topics.md: "## Topics" then "- key | name | one line".

export const FIGURES = ["breath-loop", "body-scan", "leaves-stream", "breathing-space", "three-circles", "fence-gate", "three-styles", "two-ends", "one-person", "stress-log", "two-sides", "finer-words", "feeling-urge-action", "come-back", "focus-block"];
const WORDS_PER_MINUTE = 200;

/**
 * @param {string} text
 * @param {string} file
 */
export function parseTopics(text, file) {
  const fail = (n, msg) => {
    throw new Error(`${file}:${n}: ${msg}`);
  };
  const topics = [];
  let section = false;
  let n = 0;
  for (const raw of text.replace(/^﻿/, "").split(/\r?\n/)) {
    n++;
    const line = raw.trim();
    if (line === "" || (!section && (line.startsWith("# ") || line.startsWith(">")))) continue;
    if (line.startsWith("## ")) {
      if (section || line.slice(3).trim() !== "Topics") fail(n, 'expected one "## Topics"');
      section = true;
      continue;
    }
    if (!section) fail(n, "text before ## Topics");
    const m = /^- ([a-z][a-z-]*) \|(.+)\|(.+)$/.exec(line);
    if (!m) fail(n, 'expected "- key | name | one line"');
    const [key, name, desc] = [m[1], m[2].trim(), m[3].trim()];
    if (topics.some((t) => t.key === key)) fail(n, `topic "${key}" twice`);
    if (!name || name.length > 60 || !desc || desc.length > 160) fail(n, "name 1–60, line 1–160 characters");
    topics.push({ key, name, line: desc });
  }
  if (topics.length === 0) throw new Error(`${file}: no topics`);
  return topics;
}

/**
 * @param {string} text
 * @param {string} file
 * @param {string} slug
 */
export function parseReading(text, file, slug) {
  const fail = (n, msg) => {
    throw new Error(`${file}:${n}: ${msg}`);
  };
  // The file name is the address and stays fixed once live (plan §6.5).
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw new Error(`${file}: the file name must be lower-case words joined by "-"`);
  let title = "";
  const fields = {};
  let section = "head";
  const blocks = [];
  const basedOn = [];
  let words = 0;
  const count = (s) => (words += s.split(/\s+/).filter(Boolean).length);
  let n = 0;
  for (const raw of text.replace(/^﻿/, "").split(/\r?\n/)) {
    n++;
    const line = raw.trim();
    if (line === "") continue;
    if (section === "head") {
      if (line.startsWith("# ")) {
        if (title) fail(n, "a second # title");
        title = line.slice(2).trim();
        continue;
      }
      if (line.startsWith(">")) continue;
      const f = /^- (topic|order|summary): (.+)$/.exec(line);
      if (f) {
        if (fields[f[1]]) fail(n, `"${f[1]}" twice`);
        fields[f[1]] = f[2].trim();
        continue;
      }
      if (line === "## Text") {
        section = "text";
        continue;
      }
      fail(n, 'expected "# Title", "> note", "- topic|order|summary: …" or "## Text"');
    }
    if (line === "## Based on") {
      if (section !== "text") fail(n, '"## Based on" must follow "## Text"');
      section = "based";
      continue;
    }
    if (line.startsWith("## ") || line.startsWith("# ")) fail(n, "unexpected heading");
    if (section === "based") {
      if (!line.startsWith("- ")) fail(n, 'expected "- source"');
      basedOn.push(line.slice(2).trim());
      continue;
    }
    if (line.startsWith("### ")) {
      const h = line.slice(4).trim();
      if (!h) fail(n, "empty heading");
      blocks.push({ h });
      count(h);
    } else if (line.startsWith("::figure ")) {
      const m = /^::figure ([a-z-]+) \|(.+)$/.exec(line);
      if (!m) fail(n, 'expected "::figure name | caption"');
      if (!FIGURES.includes(m[1])) fail(n, `unknown figure "${m[1]}"`);
      blocks.push({ fig: m[1], cap: m[2].trim() });
    } else if (line.startsWith("- ")) {
      const last = blocks[blocks.length - 1];
      if (last && "ul" in last) last.ul.push(line.slice(2).trim());
      else blocks.push({ ul: [line.slice(2).trim()] });
      count(line.slice(2));
    } else {
      blocks.push({ p: line });
      count(line);
    }
  }
  if (!title || title.length > 80) throw new Error(`${file}: the title must be 1–80 characters`);
  for (const k of ["topic", "order", "summary"]) if (!fields[k]) throw new Error(`${file}: missing "- ${k}: …"`);
  if (!/^[1-9][0-9]?$/.test(fields.order)) throw new Error(`${file}: order must be 1–99`);
  if (fields.summary.length > 200) throw new Error(`${file}: the summary must be up to 200 characters`);
  if (section !== "based" || basedOn.length === 0) throw new Error(`${file}: missing "## Based on" with at least one source`);
  if (!blocks.some((b) => "p" in b)) throw new Error(`${file}: no text`);
  return {
    slug,
    topic: fields.topic,
    order: Number(fields.order),
    title,
    summary: fields.summary,
    minutes: Math.max(1, Math.ceil(words / WORDS_PER_MINUTE)),
    blocks,
    basedOn,
  };
}

/** The same readings, topics, order, block structure and sources count in every language; every topic exists. */
export function checkReadings(byLang) {
  const shape = (d) =>
    JSON.stringify({
      topics: d.topics.map((t) => t.key),
      // Block by block (headings, paragraphs, list lengths, drawings) and the number of sources, so a translation
      // can't drop a section such as "If it doesn't feel good".
      readings: d.readings.map((r) => [
        r.slug,
        r.topic,
        r.order,
        r.blocks.map((b) => ("fig" in b ? `fig:${b.fig}` : "ul" in b ? `ul:${b.ul.length}` : "h" in b ? "h" : "p")),
        r.basedOn.length,
      ]),
    });
  const en = shape(byLang.en);
  for (const [lang, d] of Object.entries(byLang)) {
    for (const r of d.readings) if (!d.topics.some((t) => t.key === r.topic)) throw new Error(`readings/${lang}/${r.slug}: unknown topic "${r.topic}"`);
    if (shape(d) !== en) throw new Error(`content/${lang}/readings: readings, topics, order, structure or sources differ from content/en/readings`);
  }
}
