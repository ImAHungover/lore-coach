// The values list (plan §6.2, slice C12), built from content/<lang>/values.md by tools/build-content.mjs.
import data from "./generated/values.json";
import type { Lang } from "./i18n";

export type ValueText = { key: string; word: string; line: string };
export type ValuesText = { intro: string; question: string; values: ValueText[] };

const VALUES = data.values as Record<Lang, ValuesText>;
/** SHA-256 of each Markdown file the data was built from (a test compares it with content/). */
export const VALUES_SOURCE_SHA256: Record<Lang, string> = data.sourceSha256;

export function valuesText(lang: Lang): ValuesText {
  return VALUES[lang];
}

/** Every key of the list (the same in each language; the build checks). */
export const VALUE_KEYS: ReadonlySet<string> = new Set(VALUES.en.values.map((v) => v.key));
/** The slots for values of one's own (Q7: up to 2). */
export const OWN_SLOTS = ["own1", "own2"] as const;
export const isOwnSlot = (s: string): s is (typeof OWN_SLOTS)[number] => (OWN_SLOTS as readonly string[]).includes(s);
export const isSlot = (s: string) => VALUE_KEYS.has(s) || isOwnSlot(s);

export const MIN_VALUES = 3;
export const MAX_VALUES = 5;
export const MAX_NOTE = 200;
export const MAX_OWN_NAME = 40;
