// Types for tools/programme-parser.mjs (used by the tests).
export const PROGRAMME_ID: string;
export const WEEKS: number;
export const DAYS_PER_WEEK: number;
export function parseProgramme(
  text: string,
  lang: "en" | "hu" | "de",
  file?: string,
): { welcome: string; weeks: { title: string; intro: string; tasks: string[] }[]; finished: string };
