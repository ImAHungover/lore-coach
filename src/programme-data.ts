// The programmes (plan §1 slice C7, §6.5 slice R2a), built from content/<lang>/programmes/*.md by tools/build-content.mjs.
// Ticks are stored per day number only, so a ticked day shows the day's text as it is now. Wording fixes are fine;
// changing what a day asks while people run a programme needs a new id (and the old texts kept for it).
import data from "./generated/programme.json";
import type { Lang, MsgKey } from "./i18n";

export const DAYS_PER_WEEK = 7;

export type ProgrammeText = { welcome: string; weeks: { title: string; intro: string; reading?: string; tasks: string[] }[]; finished: string };
/** `catchups`: topic programmes (weeks with a reading) have a weekly catch-up (R2b); the start programme has none. */
export type Programme = { id: string; slug: string; weeks: number; days: number; name: MsgKey; short: MsgKey; catchups: boolean; text: (lang: Lang) => ProgrammeText };

/** Every programme, in the order they are offered. */
export const PROGRAMMES: Programme[] = data.programmes.map((p) => ({
  id: p.id,
  slug: p.slug,
  weeks: p.weeks,
  days: p.weeks * DAYS_PER_WEEK,
  name: `programme.name.${p.slug}` as MsgKey,
  short: `programme.short.${p.slug}` as MsgKey,
  catchups: (p.text as Record<Lang, ProgrammeText>).en.weeks.some((w) => w.reading),
  text: (lang: Lang) => (p.text as Record<Lang, ProgrammeText>)[lang],
}));
/** The 4-week start programme (C7). */
export const START = PROGRAMMES.find((p) => p.slug === "start-4w")!;
/** The longest programme in days: ticks are a bit mask of up to this many days. */
export const MAX_DAYS = Math.max(...PROGRAMMES.map((p) => p.days));

export const programmeById = (id: string): Programme | undefined => PROGRAMMES.find((p) => p.id === id);
export const programmeBySlug = (slug: string): Programme | undefined => PROGRAMMES.find((p) => p.slug === slug);

/** SHA-256 of each language's programme files (a test compares it with content/). */
export const PROGRAMME_SOURCE_SHA256: Record<Lang, string> = data.sourceSha256;

// Day d's bit, by arithmetic: masks go past 32 bits (42 days), where JavaScript's >>> and & would cut them.
export const dayBit = (d: number) => 2 ** (d - 1);
export const isDone = (mask: number, d: number) => Math.floor(mask / dayBit(d)) % 2 === 1;
export const countDone = (mask: number, days: number) => {
  let n = 0;
  for (let d = 1; d <= days; d++) if (isDone(mask, d)) n++;
  return n;
};

/** Days from a to b (YYYY-MM-DD), both as calendar dates. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/** Today's day number (1 = the start day). A start date in the future (time zone moved west) counts as day 1. */
export function dayOf(startedOn: string, today: string): number {
  return Math.max(1, daysBetween(startedOn, today) + 1);
}

/** The task text of day n in the page's language. */
export const taskOf = (p: Programme, lang: Lang, n: number): string =>
  p.text(lang).weeks[Math.floor((n - 1) / DAYS_PER_WEEK)]?.tasks[(n - 1) % DAYS_PER_WEEK] ?? "";
