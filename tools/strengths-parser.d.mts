// Types for tools/strengths-parser.mjs (used by the tests).
export const TRAITS: string[];
export const BANDS: string[];
export function parseStrengths(text: string, file: string): Record<string, Record<string, string>>;
