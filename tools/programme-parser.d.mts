// Types for tools/programme-parser.mjs (used by the tests).
export const PROGRAMMES: { id: string; slug: string; weeks: number }[];
export const DAYS_PER_WEEK: number;
export function parseProgramme(
  text: string,
  lang: "en" | "hu" | "de",
  weeks: number,
  file: string,
): { welcome: string; weeks: { title: string; intro: string; reading?: string; tasks: string[] }[]; finished: string };
