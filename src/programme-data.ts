// The 4-week programme's texts (plan §1, slice C7), built from content/<lang>/programme.md by tools/build-content.mjs.
import data from "./generated/programme.json";
import type { Lang } from "./i18n";

// Ticks are stored per day number only, so a ticked day shows the day's text as it is now. Wording fixes are fine;
// changing what a day asks while people run the programme needs a new id (and the old texts kept for it).
export const PROGRAMME_ID = "start-4w@1";
export const WEEKS = 4;
export const DAYS_PER_WEEK = 7;
export const DAYS = WEEKS * DAYS_PER_WEEK;

export type ProgrammeText = { welcome: string; weeks: { title: string; intro: string; tasks: string[] }[]; finished: string };

const PROGRAMME = data.programme as Record<Lang, ProgrammeText>;
/** SHA-256 of each Markdown file the data was built from (a test compares it with content/). */
export const PROGRAMME_SOURCE_SHA256: Record<Lang, string> = data.sourceSha256;

export function programmeText(lang: Lang): ProgrammeText {
  return PROGRAMME[lang];
}
