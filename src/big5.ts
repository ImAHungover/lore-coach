// The Big Five test (plan §4): IPIP 50-item Big-Five Factor Markers, public domain. Items and texts in
// content/big5-items.json (HU/DE are drafts, not scientifically validated). Scoring is pure and tested.
import items from "../content/big5-items.json";
import type { Lang } from "./i18n";

export const ITEM_SET = "ipip-bfm-50@1";
export const TRAITS = ["E", "A", "C", "ES", "I"] as const;
export type Trait = (typeof TRAITS)[number];
export const PAGES = 5;
export const PER_PAGE = 10;

/** Column names in big5_results, in TRAITS order. */
export const TRAIT_COLUMNS: Record<Trait, string> = {
  E: "extraversion",
  A: "agreeableness",
  C: "conscientiousness",
  ES: "emotional_stability",
  I: "intellect",
};

export type Item = { n: number; trait: Trait; key: 1 | -1; text: Record<Lang, string> };

export const ITEMS: Item[] = items.items.map((i) => ({
  n: i.n,
  trait: i.trait as Trait,
  key: i.key as 1 | -1,
  text: { en: i.en, hu: i.hu, de: i.de },
}));

if (items.itemSet !== ITEM_SET || ITEMS.length !== PAGES * PER_PAGE) throw new Error("big5 item set mismatch");

export const SCALE: Record<Lang, string[]> = items.scale;
export const INSTRUCTIONS: Record<Lang, string> = items.instructions;
export const TRAIT_NAMES: Record<Trait, Record<Lang, string>> = items.traits;
export const VALIDATED: Record<Lang, boolean> = items.validated;
export const NOT_VALIDATED_NOTE: Partial<Record<Lang, string>> = items.notValidatedNote;

/** The items on page p (1-based). */
export function pageItems(p: number): Item[] {
  return ITEMS.slice((p - 1) * PER_PAGE, p * PER_PAGE);
}

export type Scores = Record<Trait, number>;

/** 50 answers 1..5 in item order → each trait 0..100: sum of 10 keyed items (10..50) mapped to 0..100. */
export function score(answers: readonly number[]): Scores {
  if (answers.length !== ITEMS.length || !answers.every((a) => Number.isInteger(a) && a >= 1 && a <= 5)) {
    throw new Error("answers must be 50 integers 1..5");
  }
  const sums: Record<Trait, number> = { E: 0, A: 0, C: 0, ES: 0, I: 0 };
  ITEMS.forEach((item, i) => {
    const a = answers[i]!;
    sums[item.trait] += item.key === 1 ? a : 6 - a;
  });
  const out = {} as Scores;
  for (const t of TRAITS) out[t] = Math.round(((sums[t] - 10) / 40) * 100);
  return out;
}

export type Band = "low" | "middle" | "high";

/** A change since the last test is named from 20 points (Q20): 8 answer steps of 2.5, counted in steps because the
 *  stored scores are rounded (38 to 57 is 8 steps). A compromise: a named change can still be noise (plan §6.6). */
const REAL_CHANGE_STEPS = 8;
export function realChange(diff: number): boolean {
  return Math.round(Math.abs(diff) / 2.5) >= REAL_CHANGE_STEPS;
}

/** Which text opens first (plan §4, Q6): low 0–39, middle 40–60, high 61–100. Never shown as words (Q18). Not percentiles. */
export function band(score: number): Band {
  return score <= 39 ? "low" : score <= 60 ? "middle" : "high";
}
