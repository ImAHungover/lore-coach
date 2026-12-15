// Turns the owner-checked Markdown in content/<lang>/big5-suggestions.md, programmes/, readings/, values.md and strengths.md into src/generated/*.json
// (gitignored), so the texts stay easy to read and edit while the Worker gets checked, structured data.
// The parsing rules are in tools/suggestions-parser.mjs (strict: unexpected lines are errors). The output records a
// fingerprint of the Markdown; a test fails if the JSON was built from other texts than the ones in content/.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LANGS, parseSuggestions } from "./suggestions-parser.mjs";
import { parseProgramme, PROGRAMMES } from "./programme-parser.mjs";
import { parseValues } from "./values-parser.mjs";
import { parseStrengths } from "./strengths-parser.mjs";
import { checkReadings, parseReading, parseTopics } from "./readings-parser.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const items = JSON.parse(readFileSync(join(root, "content/big5-items.json"), "utf8"));
const texts = Object.fromEntries(LANGS.map((l) => [l, readFileSync(join(root, `content/${l}/big5-suggestions.md`), "utf8")]));
const suggestions = Object.fromEntries(LANGS.map((l) => [l, parseSuggestions(texts[l], l, items.traits)]));
const sourceSha256 = Object.fromEntries(LANGS.map((l) => [l, createHash("sha256").update(texts[l], "utf8").digest("hex")]));

const file = join(root, "src/generated/suggestions.json");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify({ sourceSha256, suggestions }, null, 1) + "\n");

// The values list (C12): every language has the same keys in the same order.
const valTexts = Object.fromEntries(LANGS.map((l) => [l, readFileSync(join(root, `content/${l}/values.md`), "utf8")]));
const values = Object.fromEntries(LANGS.map((l) => [l, parseValues(valTexts[l], `content/${l}/values.md`)]));
const keysOf = (l) => values[l].values.map((v) => v.key).join(",");
for (const l of LANGS) if (keysOf(l) !== keysOf("en")) throw new Error(`content/${l}/values.md: keys differ from content/en/values.md`);
const valSha = Object.fromEntries(LANGS.map((l) => [l, createHash("sha256").update(valTexts[l], "utf8").digest("hex")]));
writeFileSync(join(root, "src/generated/values.json"), JSON.stringify({ sourceSha256: valSha, values }, null, 1) + "\n");
// The shield's strengths (C14): a line for every Big Five trait and band.
const strTexts = Object.fromEntries(LANGS.map((l) => [l, readFileSync(join(root, `content/${l}/strengths.md`), "utf8")]));
const strengths = Object.fromEntries(LANGS.map((l) => [l, parseStrengths(strTexts[l], `content/${l}/strengths.md`)]));
const strSha = Object.fromEntries(LANGS.map((l) => [l, createHash("sha256").update(strTexts[l], "utf8").digest("hex")]));
writeFileSync(join(root, "src/generated/strengths.json"), JSON.stringify({ sourceSha256: strSha, strengths }, null, 1) + "\n");
// Readings (R1): topics.md and one file per reading; the fingerprint covers every file, in name order.
const readings = {};
const readSha = {};
for (const l of LANGS) {
  const dir = join(root, `content/${l}/readings`);
  const names = readdirSync(dir).filter((f) => f.endsWith(".md")).sort();
  const hash = createHash("sha256");
  const topicsText = readFileSync(join(dir, "topics.md"), "utf8");
  const list = [];
  for (const f of names) {
    const text = readFileSync(join(dir, f), "utf8");
    hash.update(`${f}\n${text}\n`, "utf8");
    if (f !== "topics.md") list.push(parseReading(text, `content/${l}/readings/${f}`, f.slice(0, -3)));
  }
  list.sort((a, b) => a.topic.localeCompare(b.topic) || a.order - b.order);
  readings[l] = { topics: parseTopics(topicsText, `content/${l}/readings/topics.md`), readings: list };
  readSha[l] = hash.digest("hex");
}
checkReadings(readings);
// Programmes (C7, R2a): one file per programme and language; a week's reading must exist in that language.
const progSha = {};
const programmes = PROGRAMMES.map((p) => ({ id: p.id, slug: p.slug, weeks: p.weeks, text: {} }));
for (const l of LANGS) {
  const hash = createHash("sha256");
  const slugs = new Set(readings[l].readings.map((r) => r.slug));
  PROGRAMMES.forEach((p, i) => {
    const f = `content/${l}/programmes/${p.slug}.md`;
    const text = readFileSync(join(root, f), "utf8");
    hash.update(`${p.slug}\n${text}\n`, "utf8");
    const parsed = parseProgramme(text, l, p.weeks, f);
    for (const w of parsed.weeks) if (w.reading && !slugs.has(w.reading)) throw new Error(`${f}: no reading "${w.reading}"`);
    programmes[i].text[l] = parsed;
  });
  progSha[l] = hash.digest("hex");
}
const readingsOf = (i, l) => programmes[i].text[l].weeks.map((w) => w.reading ?? "").join(",");
programmes.forEach((p, i) => {
  for (const l of LANGS) if (readingsOf(i, l) !== readingsOf(i, "en")) throw new Error(`content/${l}/programmes/${PROGRAMMES[i].slug}.md: readings differ from EN`);
});
writeFileSync(join(root, "src/generated/programme.json"), JSON.stringify({ sourceSha256: progSha, programmes }, null, 1) + "\n");
writeFileSync(join(root, "src/generated/readings.json"), JSON.stringify({ sourceSha256: readSha, readings }, null, 1) + "\n");
console.log("build-content: suggestions, programme, values, strengths and readings for", LANGS.join(", "), "→ src/generated/");
