// Suggestions per trait and band (plan §4, slice C4), built from content/<lang>/big5-suggestions.md by
// tools/build-content.mjs (the owner checks the Markdown; the build checks its shape).
import data from "./generated/suggestions.json";
import type { Band, Trait } from "./big5";
import type { Lang } from "./i18n";

export type Suggestion = {
  summary: string;
  strengths: string;
  try: string;
  /** A Coach exercise; `kind` becomes a link once that page exists (C5 gratitude, C6 thoughts, C8 reminders). */
  exercise: { kind: "gratitude" | "thoughts" | "reminders"; label: string; text: string };
  extra: string[];
};

const SUGGESTIONS = data.suggestions as Record<Lang, Record<Trait, Record<Band, Suggestion>>>;

/** SHA-256 of each Markdown file the data was built from (a test compares it with content/). */
export const SOURCE_SHA256: Record<Lang, string> = data.sourceSha256;

export function suggestion(lang: Lang, trait: Trait, band: Band): Suggestion {
  return SUGGESTIONS[lang][trait][band];
}
