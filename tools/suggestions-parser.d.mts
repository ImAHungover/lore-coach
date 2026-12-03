// Types for tools/suggestions-parser.mjs (used by the tests).
export const LANGS: readonly ["en", "hu", "de"];
export function parseSuggestions(
  text: string,
  lang: "en" | "hu" | "de",
  traitNames: Record<string, Record<string, string>>,
  file?: string,
): Record<string, Record<string, unknown>>;
