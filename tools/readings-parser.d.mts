// Types for tools/readings-parser.mjs (used by the tests).
export const FIGURES: string[];
export type Block = { h: string } | { p: string } | { ul: string[] } | { fig: string; cap: string };
export type Topic = { key: string; name: string; line: string };
export type Reading = { slug: string; topic: string; order: number; title: string; summary: string; minutes: number; blocks: Block[]; basedOn: string[] };
export function parseTopics(text: string, file: string): Topic[];
export function parseReading(text: string, file: string, slug: string): Reading;
export function checkReadings(byLang: Record<string, { topics: Topic[]; readings: Reading[] }>): void;
