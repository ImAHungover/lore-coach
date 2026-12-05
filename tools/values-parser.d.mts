// Types for tools/values-parser.mjs (used by the tests).
export const SECTIONS: string[];
export function parseValues(text: string, file: string): { intro: string; question: string; values: { key: string; word: string; line: string }[] };
