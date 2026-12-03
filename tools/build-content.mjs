// Turns the owner-checked Markdown in content/<lang>/big5-suggestions.md into src/generated/suggestions.json
// (gitignored), so the texts stay easy to read and edit while the Worker gets checked, structured data.
// The parsing rules are in tools/suggestions-parser.mjs (strict: unexpected lines are errors). The output records a
// fingerprint of the Markdown; a test fails if the JSON was built from other texts than the ones in content/.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LANGS, parseSuggestions } from "./suggestions-parser.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const items = JSON.parse(readFileSync(join(root, "content/big5-items.json"), "utf8"));
const texts = Object.fromEntries(LANGS.map((l) => [l, readFileSync(join(root, `content/${l}/big5-suggestions.md`), "utf8")]));
const suggestions = Object.fromEntries(LANGS.map((l) => [l, parseSuggestions(texts[l], l, items.traits)]));
const sourceSha256 = Object.fromEntries(LANGS.map((l) => [l, createHash("sha256").update(texts[l], "utf8").digest("hex")]));

const file = join(root, "src/generated/suggestions.json");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify({ sourceSha256, suggestions }, null, 1) + "\n");
console.log("build-content: suggestions for", LANGS.join(", "), "→ src/generated/suggestions.json");
