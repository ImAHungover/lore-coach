// Readings (plan §6.5, slice R1), built from content/<lang>/readings/*.md by tools/build-content.mjs.
import data from "./generated/readings.json";
import type { Lang } from "./i18n";
import type { Reading, Topic } from "../tools/readings-parser.mjs";

export type { Block, Reading, Topic } from "../tools/readings-parser.mjs";
type LangReadings = { topics: Topic[]; readings: Reading[] };

const READINGS = data.readings as unknown as Record<Lang, LangReadings>;
/** SHA-256 over each language's reading files (a test compares it with content/). */
export const READINGS_SOURCE_SHA256: Record<Lang, string> = data.sourceSha256;

export const topicsOf = (lang: Lang): Topic[] => READINGS[lang].topics;
export const readingsOf = (lang: Lang): Reading[] => READINGS[lang].readings;
export const readingOf = (lang: Lang, slug: string): Reading | undefined => READINGS[lang].readings.find((r) => r.slug === slug);
export const topicOf = (lang: Lang, key: string): Topic | undefined => READINGS[lang].topics.find((t) => t.key === key);

export const MAX_QUERY = 100;
export const MAX_RESULTS = 50;

/** Lower case, accents and ß folded, so "legzes" finds "légzés" and "Fusse" finds "Füße". */
export const fold = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ß/g, "ss");

const bodyText = (r: Reading) =>
  r.blocks.map((b) => ("p" in b ? b.p : "h" in b ? b.h : "ul" in b ? b.ul.join(" ") : b.cap)).join(" ");

/**
 * Every word of the query must appear in the reading (title, summary or text); title hits rank first, then summary.
 * Shortcut: a scan over the built texts, fine for a few hundred readings; an index if it grows past that.
 */
export function searchReadings(lang: Lang, query: string): Reading[] {
  const words = fold(query.slice(0, MAX_QUERY)).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const scored: { r: Reading; score: number }[] = [];
  for (const r of readingsOf(lang)) {
    const [title, summary, body] = [fold(r.title), fold(r.summary), fold(bodyText(r))];
    let score = 0;
    for (const w of words) {
      if (title.includes(w)) score += 3;
      else if (summary.includes(w)) score += 2;
      else if (body.includes(w)) score += 1;
      else {
        score = -1;
        break;
      }
    }
    if (score > 0) scored.push({ r, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, MAX_RESULTS).map((s) => s.r);
}
