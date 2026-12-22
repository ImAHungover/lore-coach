import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { TRAITS } from "../src/big5";
import { LANGS } from "../src/i18n";
import { SOURCE_SHA256, suggestion } from "../src/suggestions";
import items from "../content/big5-items.json";
import { parseSuggestions } from "../tools/suggestions-parser.mjs";
import enMd from "../content/en/big5-suggestions.md?raw";
import huMd from "../content/hu/big5-suggestions.md?raw";
import deMd from "../content/de/big5-suggestions.md?raw";
import { ALICE, Browser, firstSignIn } from "./helpers";

const db = env.DB;
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const BANDS = ["low", "middle", "high"] as const;

beforeEach(async () => {
  await db.prepare("DELETE FROM accounts").run();
});

describe("suggestion texts (built from content/)", () => {
  it("every language has every trait and band, each with its parts and a known exercise", () => {
    for (const l of LANGS) {
      for (const t of TRAITS) {
        for (const b of BANDS) {
          const s = suggestion(l, t, b);
          expect([l, t, b, !!s.summary, !!s.strengths, !!s.try]).toEqual([l, t, b, true, true, true]);
          expect(["gratitude", "thoughts", "reminders"]).toContain(s.exercise.kind);
        }
      }
    }
  });

  it("the three languages match block for block (same exercise kind, same extra notes count)", () => {
    for (const t of TRAITS) {
      for (const b of BANDS) {
        const en = suggestion("en", t, b);
        for (const l of ["hu", "de"] as const) {
          const x = suggestion(l, t, b);
          expect([t, b, l, x.exercise.kind, x.extra.length]).toEqual([t, b, l, en.exercise.kind, en.extra.length]);
        }
      }
    }
  });

  it("low emotional stability carries the 'talk to a doctor, not therapy' note", () => {
    expect(suggestion("en", "ES", "low").extra.join(" ")).toContain("Coach is not therapy");
    expect(suggestion("hu", "ES", "low").extra.join(" ")).toContain("A Coach nem terápia");
    expect(suggestion("de", "ES", "low").extra.join(" ")).toContain("Coach ist keine Therapie");
  });
});

describe("results page (C4)", () => {
  // E 10 low, A 45 middle, C 61 high, ES 39 low, I 100 high
  const insert = (lang = "en") =>
    db
      .prepare("INSERT INTO big5_results VALUES (?, ?, ?, ?, 'ipip-bfm-50@1', '[]', 10, 45, 61, 39, 100)")
      .bind("R".repeat(22), ALICE.sub, Date.now(), lang)
      .run();
  const expected = { E: "low", A: "middle", C: "high", ES: "low", I: "high" } as const;

  it("shows each trait's own suggestion first, and the other two only under Other descriptions", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await insert();
    const html = await (await b.fetch(`/results/${"R".repeat(22)}`)).text();
    for (const t of TRAITS) {
      const section = html.split(`aria-labelledby="trait-${t}"`)[1]!.split("</section>")[0]!;
      const [open, others] = section.split('<details class="others">') as [string, string];
      for (const band of BANDS) {
        const s = suggestion("en", t, band);
        const own = band === expected[t];
        for (const text of [s.summary, s.strengths, s.try, s.exercise.text]) expect(own ? open : others).toContain(esc(text));
        expect([t, band, (own ? others : open).includes(esc(s.summary))]).toEqual([t, band, false]);
      }
    }
    expect(html).toContain(esc(suggestion("en", "ES", "low").extra[0]!));
    expect(html).toContain("<dt>Strengths</dt>");
    expect(html).not.toContain("arrive in the next update");
    expect(html).toContain('class="crisis"');
  });

  it("the suggestions follow the page language, not the test's language", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await insert("en");
    await b.fetch("/lang/de?next=/");
    const html = await (await b.fetch(`/results/${"R".repeat(22)}`)).text();
    expect(html).toContain(esc(suggestion("de", "C", "high").summary));
    expect(html).toContain("<dt>Stärken</dt>");
    expect(html).not.toContain(esc(suggestion("en", "C", "high").summary));
  });
});

describe("the suggestions build (C4 review)", () => {
  const parse = (text: string) => parseSuggestions(text, "en", items.traits);
  const err = (text: string) => {
    try {
      parse(text);
      return "no error";
    } catch (e) {
      return (e as Error).message;
    }
  };
  /** Replace one exact piece of the real English file. */
  const edit = (from: string, to: string) => {
    expect(enMd).toContain(from);
    return enMd.replace(from, to);
  };
  const tryLine = "- **Try:** plan one social contact a week that you choose; give yourself quiet time after busy days without guilt.";

  it("the built data comes from exactly the Markdown in content/ (not a stale build)", async () => {
    const sha = async (t: string) =>
      [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    expect(SOURCE_SHA256).toEqual({ en: await sha(enMd), hu: await sha(huMd), de: await sha(deMd) });
  });

  it("parses the real files", () => {
    for (const [l, t] of [["en", enMd], ["hu", huMd], ["de", deMd]] as const) {
      expect(Object.keys(parseSuggestions(t, l, items.traits))).toEqual(["E", "A", "C", "ES", "I"]);
    }
  });

  it("an indented continuation line joins the bullet above it, nothing moves into the summary", () => {
    const out = parse(edit(tryLine, "- **Try:** plan one social contact a week that you choose; give yourself quiet time\n  after busy days without guilt.")) as Record<string, Record<string, { summary: string; try: string }>>;
    expect(out.E!.low!.try).toBe("plan one social contact a week that you choose; give yourself quiet time after busy days without guilt.");
    expect(out.E!.low!.summary).toBe(suggestion("en", "E", "low").summary);
  });

  it("fails loudly on everything that would put text in the wrong place", () => {
    const cases: [string, string, RegExp][] = [
      ["unindented wrap of a bullet", edit(tryLine, "- **Try:** plan one social contact a week\nafter busy days without guilt."), /belongs nowhere/],
      ["stray line after the bullets", edit("### middle\nYou can enjoy", "TODO check with psychologist\n### middle\nYou can enjoy"), /belongs nowhere/],
      ["second Strengths line", edit(tryLine, tryLine + "\n- **Strengths:** again"), /second "Strengths"/],
      ["quote line inside the traits", edit(tryLine, tryLine + "\n> note"), /unexpected/],
      ["near-miss exercise name", enMd.replace("- → Thought record:", "- → Thought recorder:"), /unknown exercise/],
      ["label typo", edit("- **Strengths:** listening", "- **Strengths**: listening"), /bold label/],
      ["unknown label", edit("- **Strengths:** listening", "- **Strong:** listening"), /unknown label/],
      ["missing band", edit("### middle\nYou can enjoy company and also time alone, depending on the day.\n", "").replace(/- \*\*Strengths:\*\* you adapt[^\n]*\n- \*\*Try:\*\* notice when[^\n]*\n- → [^\n]*\n/, ""), /middle|bands|expected/],
      ["renamed trait heading", enMd.replace("## Agreeableness", "## Agreeable"), /expected "## Agreeableness"/],
      ["indented line before any bullet", edit("### middle\nYou can enjoy", "### middle\n  indented\nYou can enjoy"), /continues nothing/],
      ["bullet with * in the summary", edit("### middle\nYou can enjoy", "### middle\n* **Strengths:** x\nYou can enjoy"), /must start with "- "/],
      ["nested bullet in the summary", edit("### middle\nYou can enjoy", "### middle\nYou can enjoy\n  - nested"), /must start with "- "/],
      ["indented heading after the bullets", edit(tryLine, tryLine + "\n  ## Agreeableness"), /unexpected/],
    ];
    for (const [name, text, want] of cases) {
      expect([name, err(text)]).toEqual([name, expect.stringMatching(want)]);
    }
    expect(err(enMd)).toBe("no error");
  });

  it("the 'talk to a doctor' note stands out on the results page", async () => {
    const b = new Browser();
    await firstSignIn(b);
    await db
      .prepare("INSERT INTO big5_results VALUES (?, ?, ?, 'en', 'ipip-bfm-50@1', '[]', 50, 50, 50, 10, 50)")
      .bind("N".repeat(22), ALICE.sub, Date.now())
      .run();
    const html = await (await b.fetch(`/results/${"N".repeat(22)}`)).text();
    expect(html).toContain(`<p class="notice">${esc(suggestion("en", "ES", "low").extra[0]!)}</p>`);
  });
});
