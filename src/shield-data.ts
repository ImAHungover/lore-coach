// The personal shield's pieces (plan §6.2, slice C14): Coach's own symbols, the heraldic colours, the strengths lines
// from content/<lang>/strengths.md, and the shield drawn as SVG, both inline in pages (the CSP stays as it is) and as
// a file to download. Pure: no database, no request.
import data from "./generated/strengths.json";
import { band, TRAITS, type Scores, type Trait } from "./big5";
import type { Lang } from "./i18n";

/** SHA-256 of each Markdown file the strengths were built from (a test compares it with content/). */
export const STRENGTHS_SOURCE_SHA256: Record<Lang, string> = data.sourceSha256;
const STRENGTHS = data.strengths as Record<Lang, Record<Trait, Record<"low" | "middle" | "high", string>>>;

/** One positive line per trait, in the test's trait order: both ends of each scale are worded as strengths. */
export function strengthLines(lang: Lang, scores: Scores): string[] {
  return TRAITS.map((t) => STRENGTHS[lang][t][band(scores[t])]);
}

/** The four parts, in the order they sit on the shield: top left, top right, bottom left, bottom right. */
export const PART_KEYS = ["values", "strengths", "quarter", "proud"] as const;
export type PartKey = (typeof PART_KEYS)[number];

export const MAX_MOTTO = 60;
export const MAX_PROUD = 160;
export const MAX_PROUD_LINES = 3;
/** The values part shows this many, by the person's own order. */
export const VALUES_SHOWN = 3;

// Coach's own symbols, drawn on a 24×24 grid in currentColor (Q10: our own set, in the repository).
const SYMBOL_PATHS = {
  heart: `<path d="M12 21s-7.5-4.6-9.6-9.3C.9 8 3.3 4 7 4c2.2 0 3.8 1.2 5 3 1.2-1.8 2.8-3 5-3 3.7 0 6.1 4 4.6 7.7C19.5 16.4 12 21 12 21z"/>`,
  star: `<path d="M12 2l2.9 6.5 7.1.7-5.4 4.8 1.6 7L12 17.3 5.8 21l1.6-7L2 9.2l7.1-.7z"/>`,
  sun: `<circle cx="12" cy="12" r="4.5"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2.1 2.1M17.3 17.3l2.1 2.1M4.6 19.4l2.1-2.1M17.3 6.7l2.1-2.1"/>`,
  moon: `<path d="M15.5 2.5A9.5 9.5 0 1 0 21.5 17 7.5 7.5 0 0 1 15.5 2.5z"/>`,
  mountain: `<path d="M1 21L9 7l4 6.5 3-4.5 7 12z"/>`,
  tree: `<circle cx="12" cy="9" r="7"/><path d="M10.8 14h2.4v8h-2.4z"/>`,
  book: `<path d="M2 5c3.5-1.5 7-1.2 9.2 1v14.5C9 18.6 5.5 18.3 2 19.6zM22 5c-3.5-1.5-7-1.2-9.2 1v14.5c2.2-1.9 5.7-2.2 9.2-.9z"/>`,
  key: `<path fill-rule="evenodd" d="M7.5 2.5a5.5 5.5 0 0 1 5.2 7.3l9.3 9.3V22h-3.5v-2h-2v-2h-2l-2.1-2.1A5.5 5.5 0 1 1 7.5 2.5zm-.5 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"/>`,
  flame: `<path d="M12 1.5c.8 4 6.5 6.3 6.5 12.5a6.5 6.5 0 0 1-13 0c0-3.2 1.8-5.3 3-7.3.2 2.1 1.1 3.4 2.3 3.6-.3-3.4.2-6 1.2-8.8z"/>`,
  tower: `<path d="M4 22V9h1.5V3.5h3V6h2V3.5h3V6h2V3.5h3V9H20v13h-5.5v-4.5a2.5 2.5 0 0 0-5 0V22z"/>`,
  anchor: `<g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="4.5" r="2.3"/><path d="M12 7v14.5M7 11h10M3.5 13.5a8.5 8.5 0 0 0 17 0"/></g>`,
  leaf: `<path d="M21 3C9.5 3 3.5 8.5 3.5 16c0 2 .8 4.5.8 4.5s1.9-1.2 2.9-3.4C8.3 12 12 9.2 16 8.2c-4 2-7 5.2-8 9.6 7 .4 13-5.4 13-14.8z"/>`,
  wave: `<path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M2 7c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0 3.5-2 5-1M2 13c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0 3.5-2 5-1M2 19c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0 3.5-2 5-1"/>`,
  bird: `<path d="M2 10.5c3.6-.6 6.6.6 8.6 3.2C11.8 8.4 16 4.6 22 4.5c-1.6 2.8-2.6 6.2-5.4 8.7l-1.8 5.3c-5.6.8-10.4-1.6-12.8-8z"/>`,
  compass: `<circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2.8l3 9.2-3 9.2-3-9.2z"/>`,
  hourglass: `<path d="M5 2h14v2.5c0 4-4.6 5.8-4.6 7.5s4.6 3.5 4.6 7.5V22H5v-2.5c0-4 4.6-5.8 4.6-7.5S5 8.5 5 4.5z"/>`,
} as const;
export type Sym = keyof typeof SYMBOL_PATHS;
export const SYMBOLS = Object.keys(SYMBOL_PATHS) as Sym[];
export const isSym = (s: unknown): s is Sym => typeof s === "string" && Object.hasOwn(SYMBOL_PATHS, s);

/** Heraldic tinctures: two metals (gold, silver) and five colours. Fixed, so the shield looks the same in light and dark. */
const TINT_HEX = {
  or: "#d9a520",
  argent: "#e8ebee",
  gules: "#b3261e",
  azure: "#1f4f9a",
  vert: "#2b6e3f",
  purpure: "#6a3d8f",
  sable: "#262626",
} as const;
export type Tint = keyof typeof TINT_HEX;
export const TINTS = Object.keys(TINT_HEX) as Tint[];
export const isTint = (s: unknown): s is Tint => typeof s === "string" && Object.hasOwn(TINT_HEX, s);
export const tintHex = (t: Tint) => TINT_HEX[t];
/** The rule of tincture: a dark symbol on a metal, a light one on a colour, so it always stands out. */
export const symbolColour = (t: Tint) => (t === "or" || t === "argent" ? "#1d1d1d" : "#f6f4ee");

export type Part = { sym: Sym; tint: Tint };
export const DEFAULT_PARTS: Part[] = [
  { sym: "heart", tint: "azure" },
  { sym: "tower", tint: "or" },
  { sym: "mountain", tint: "vert" },
  { sym: "star", tint: "gules" },
];

/** Stored or sent parts back to four valid ones; anything unknown falls back to the default for that part. */
export function cleanParts(raw: unknown): Part[] {
  const list = Array.isArray(raw) ? raw : [];
  return DEFAULT_PARTS.map((d, i) => {
    const p = list[i] as { sym?: unknown; tint?: unknown } | undefined;
    return { sym: isSym(p?.sym) ? p.sym : d.sym, tint: isTint(p?.tint) ? p.tint : d.tint };
  });
}

/** Everything a shield shows. A kept copy stores exactly this, frozen in the language it was kept in. */
export type ShieldView = {
  quarter: string;
  parts: Part[];
  motto: string;
  values: string[];
  strengths: string[];
  goals: string[];
  proud: string[];
};

const strings = (v: unknown, max: number) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 300)).slice(0, max) : [];

/** A stored view (a kept copy) back into shape; anything odd becomes empty rather than breaking the page. */
export function cleanView(raw: unknown, quarter: string): ShieldView {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    quarter,
    parts: cleanParts(o.parts),
    motto: typeof o.motto === "string" ? o.motto.slice(0, MAX_MOTTO) : "",
    values: strings(o.values, 5),
    strengths: strings(o.strengths, TRAITS.length),
    goals: strings(o.goals, 5),
    proud: strings(o.proud, MAX_PROUD_LINES),
  };
}

/** Which parts have something to show, in PART_KEYS order. An empty part is drawn plain silver, without a symbol. */
export function filledParts(v: Pick<ShieldView, "values" | "strengths" | "goals" | "proud">): boolean[] {
  return [v.values.length > 0, v.strengths.length > 0, v.goals.length > 0, v.proud.length > 0];
}

/** Characters XML doesn't allow (a pasted control character would break the downloaded file). */
export const stripControl = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
const esc = (s: string) => stripControl(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** A symbol as a nested SVG centred on (x, y). */
export function symbolSvg(sym: Sym, x: number, y: number, size: number, colour: string): string {
  return `<svg x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${colour}" color="${colour}" aria-hidden="true">${SYMBOL_PATHS[sym]}</svg>`;
}

/** A symbol on its own (the choice tiles): drawn in the text colour. */
export function symbolIcon(sym: Sym, size: number): string {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor" aria-hidden="true">${SYMBOL_PATHS[sym]}</svg>`;
}

/** A small square of a part's colour with its symbol (the cards' chips). */
export function chipSvg(p: Part, size = 24): string {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><rect width="24" height="24" rx="5" fill="${tintHex(p.tint)}"/>${symbolSvg(p.sym, 12, 12, 16, symbolColour(p.tint))}</svg>`;
}

export function swatchSvg(t: Tint): string {
  return `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><circle cx="10" cy="10" r="9.5" fill="${tintHex(t)}" stroke="currentColor" stroke-width="1"/></svg>`;
}

const SHIELD = "M8 8H192V118C192 182 146 222 100 242C54 222 8 182 8 118Z";
const BLANK: Part = { sym: "heart", tint: "argent" };

/** The motto in one or two lines, split at the space nearest the middle when long. */
export function mottoLines(motto: string): string[] {
  const m = motto.trim();
  if (m.length <= 24) return m ? [m] : [];
  const spaces = [...m.matchAll(/ /g)].map((x) => x.index ?? 0);
  if (!spaces.length) return [m];
  const mid = m.length / 2;
  const at = spaces.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a));
  return [m.slice(0, at), m.slice(at + 1)];
}

/**
 * The shield as SVG. `id` keeps the clip path apart when several shields are on one page. In a page the outline
 * follows the text colour (light and dark); as a file (`file: true`) it is dark and the SVG stands on its own.
 */
export function shieldSvg(
  v: Pick<ShieldView, "parts" | "motto" | "values" | "strengths" | "goals" | "proud">,
  opts: { id: string; label: string; file?: boolean; motto?: boolean; decorative?: boolean },
): string {
  const filled = filledParts(v);
  const parts = v.parts.map((p, i) => (filled[i] ? p : BLANK));
  const [a, b, c, d] = parts as [Part, Part, Part, Part];
  const sym = (p: Part, i: number, x: number, y: number) => (filled[i] ? symbolSvg(p.sym, x, y, 54, symbolColour(p.tint)) : "");
  const lines = opts.motto === false ? [] : mottoLines(v.motto);
  const longest = Math.max(1, ...lines.map((l) => l.length));
  const size = Math.min(13, Math.floor((148 / (0.58 * longest)) * 10) / 10);
  const rh = lines.length > 1 ? 44 : 30;
  const ribbon = lines.length
    ? `<path d="M2 ${250 + rh / 2}l22-${rh / 2 - 2}v${rh + 4}l-22-${rh / 2 + 2} 8-${rh / 4}z" fill="#d9c9a0" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>` +
      `<path d="M198 ${250 + rh / 2}l-22-${rh / 2 - 2}v${rh + 4}l22-${rh / 2 + 2}-8-${rh / 4}z" fill="#d9c9a0" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>` +
      `<rect x="20" y="250" width="160" height="${rh}" rx="2" fill="#f3ead2" stroke="currentColor" stroke-width="1.5"/>` +
      `<text x="100" y="${250 + (lines.length > 1 ? 18 : 20)}" text-anchor="middle" fill="#1d1d1d" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-style="italic" font-weight="600" font-size="${size}">` +
      lines.map((l, i) => `<tspan x="100" dy="${i === 0 ? 0 : size + 3}">${esc(l)}</tspan>`).join("") +
      `</text>`
    : "";
  const height = lines.length ? 250 + rh + 8 : 248;
  const clip = `shield-${opts.id.replace(/[^a-zA-Z0-9-]/g, "")}`;
  // role="img" hides the text inside from screen readers, so the motto goes into the label too.
  const label = lines.length ? `${opts.label}: ${lines.join(" ")}` : opts.label;
  const a11y = opts.decorative ? `aria-hidden="true"` : `role="img" aria-label="${esc(label)}"`;
  const head = opts.file
    ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 ${height}" width="400" height="${height * 2}" color="#1d1d1d" ${a11y}><title>${esc(label)}</title>`
    : `<svg class="shield-svg" viewBox="0 0 200 ${height}" ${a11y}>`;
  return (
    head +
    `<defs><clipPath id="${clip}"><path d="${SHIELD}"/></clipPath></defs>` +
    `<g clip-path="url(#${clip})">` +
    `<rect x="0" y="0" width="100" height="118" fill="${tintHex(a.tint)}"/><rect x="100" y="0" width="100" height="118" fill="${tintHex(b.tint)}"/>` +
    `<rect x="0" y="118" width="100" height="140" fill="${tintHex(c.tint)}"/><rect x="100" y="118" width="100" height="140" fill="${tintHex(d.tint)}"/>` +
    `<path d="M100 0V250M0 118H200" stroke="currentColor" stroke-width="2" stroke-opacity=".55"/>` +
    `</g>` +
    sym(a, 0, 54, 63) +
    sym(b, 1, 146, 63) +
    sym(c, 2, 62, 160) +
    sym(d, 3, 138, 160) +
    `<path d="${SHIELD}" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>` +
    ribbon +
    `</svg>`
  );
}
