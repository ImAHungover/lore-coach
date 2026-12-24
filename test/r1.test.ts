// R1: the Readings library (plan §6.5): built from content/, signed in only, topics, a reading with its drawing and
// sources, the search, and that nothing about reading or searching is stored.
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { fold, readingsOf, READINGS_SOURCE_SHA256, searchReadings, topicsOf } from "../src/readings-data";
import { FIGURE_NAMES } from "../src/readings-figures";
import { checkReadings, FIGURES, parseReading, parseTopics } from "../tools/readings-parser.mjs";
import { ALICE, Browser, firstSignIn, loc } from "./helpers";

const db = env.DB;
const files = import.meta.glob("../content/*/readings/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

it("a reading that names 112 or findahelpline.com in English names it in Hungarian and German too", () => {
  const care = (text: string) => ["112", "findahelpline.com"].filter((w) => text.includes(w));
  const en = Object.keys(files).filter((f) => f.includes("/en/"));
  for (const f of en) for (const l of ["hu", "de"]) expect([f, l, care(files[f.replace("/en/", `/${l}/`)]!)]).toEqual([f, l, care(files[f]!)]);
  for (const f of en.filter((f) => /\/(emo|focus|bound)-|stress-(what|worry|control|plan|body)|big5-(agreeableness|stability)/.test(f))) expect([f, care(files[f]!)]).toEqual([f, expect.arrayContaining(["112"])]);
});

beforeEach(async () => {
  await db.prepare("DELETE FROM accounts").run();
});

const signedIn = async () => {
  const b = new Browser();
  await firstSignIn(b, ALICE.sub);
  return b;
};
const sha = async (t: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");

describe("readings content (built from content/)", () => {
  it("the built data comes from exactly the Markdown in content/<lang>/readings", async () => {
    for (const lang of ["en", "hu", "de"] as const) {
      const mine = Object.entries(files)
        .filter(([p]) => p.includes(`/content/${lang}/readings/`))
        .map(([p, text]) => [p.split("/").pop()!, text] as const)
        .sort(([a], [b]) => (a < b ? -1 : 1));
      expect(READINGS_SOURCE_SHA256[lang], lang).toBe(await sha(mine.map(([f, text]) => `${f}\n${text}\n`).join("")));
    }
  });

  it("every language has the same readings, topics and drawings; each drawing exists; texts carry sources", () => {
    expect([...FIGURE_NAMES].sort()).toEqual([...FIGURES].sort());
    const shape = (lang: "en" | "hu" | "de") => readingsOf(lang).map((r) => `${r.topic}/${r.order}/${r.slug}`);
    expect(shape("hu")).toEqual(shape("en"));
    expect(shape("de")).toEqual(shape("en"));
    expect(shape("en")).toContain("mindfulness/1/mindful-breath");
    expect(readingsOf("en")).toHaveLength(37);
    expect(topicsOf("de").map((t) => t.key)).toEqual(["coach", "mindfulness", "boundaries", "bigfive", "stress", "emotions", "focus"]);
    for (const r of readingsOf("en")) expect(r.basedOn.length, r.slug).toBeGreaterThan(0);
    const figs = readingsOf("en").flatMap((r) => r.blocks.filter((b) => "fig" in b));
    expect(figs).toHaveLength(15);
  });

  it("the parser refuses what it doesn't know", () => {
    const ok = "# T\n- topic: mindfulness\n- order: 1\n- summary: S\n## Text\nA line.\n## Based on\n- A source\n";
    expect(parseReading(ok, "f", "s").minutes).toBe(1);
    expect(() => parseReading(ok.replace("## Based on\n- A source\n", ""), "f", "s")).toThrow(/Based on/);
    expect(() => parseReading(ok.replace("A line.", "::figure dragon | x"), "f", "s")).toThrow(/unknown figure/);
    expect(() => parseReading(ok.replace("- order: 1", "- order: x"), "f", "s")).toThrow(/order/);
    expect(() => parseTopics("## Topics\n- Bad Key | a | b\n", "t")).toThrow(/expected/);
    expect(() => parseReading(ok, "f", "Mindful Breath")).toThrow(/file name/);
    const one = (text: string) => ({ topics: [{ key: "mindfulness", name: "M", line: "L" }], readings: [parseReading(text, "f", "s")] });
    expect(() => checkReadings({ en: one(ok.replace("A line.", "A line.\n### Care\nStop if it hurts.")), hu: one(ok) })).toThrow(/structure/);
  });

  it("search folds accents and case, needs every word, and ranks title hits first", () => {
    expect(fold("Légzés FÜSSE Füße")).toBe("legzes fusse fusse");
    expect(searchReadings("hu", "legzes").map((r) => r.slug)[0]).toBe("mindful-breath");
    expect(searchReadings("en", "breath").map((r) => r.slug)[0]).toBe("mindful-breath");
    expect(searchReadings("en", "breath zebra")).toEqual([]);
    expect(searchReadings("en", "   ")).toEqual([]);
  });
});

describe("readings pages", () => {
  it("are signed in only, and the way back to them drops the search words", async () => {
    const b = new Browser();
    let res = await b.fetch("/readings?q=panic");
    expect(res.status).toBe(303);
    expect(loc(res)).toBe("/auth/sign-in?next=%2Freadings");
    res = await b.fetch("/readings/mindful-breath");
    expect(loc(res)).toBe("/auth/sign-in?next=%2Freadings%2Fmindful-breath");
  });

  it("list topics and readings, show one with its drawing, sources and the crisis box, and 404 unknown ones", async () => {
    const b = await signedIn();
    const list = await (await b.fetch("/readings")).text();
    expect(list).toContain("Mindfulness in practice");
    expect(list).toContain('href="/readings/mindful-breath"');
    expect(list).toContain('class="crisis"');
    // A table of contents per topic: title and minutes on one line, no summaries; the topic's programme under it.
    expect(list).toContain('<ol class="toc" role="list"><li><a href="/readings/mindful-breath"><span class="toc-t">Attention and the breath</span> <span class="toc-lead" aria-hidden="true"></span> <span class="toc-min">3 min</span></a></li>');
    expect(list).not.toContain("Mindfulness starts with noticing");
    expect(list).toContain('<a href="/programme/mindful-6w">Mindfulness in practice, 6 weeks<span aria-hidden="true"> →</span></a>');
    expect(list.split('<ol class="toc"')).toHaveLength(8); // seven topics
    expect(list.split('id="topic-coach"')[1]!.split('</section>')[0]).not.toContain('href="/programme/'); // no programme for this topic
    const page = await (await b.fetch("/readings/mindful-pause")).text();
    expect(page).toContain("<h1>Feelings and the pause</h1>");
    expect(page).toMatch(/<figure class="reading-fig"><svg viewBox="0 0 320 160" class="fig-svg" aria-hidden="true"/);
    expect(page).toContain("<figcaption>The three-minute breathing space has the shape of an hourglass");
    expect(page).toContain("Based on");
    expect(page).toContain("Segal, Z. V.");
    expect(page).toContain('class="crisis"');
    expect(page).not.toMatch(/\sstyle=/);
    // Every reading in every language renders: no style attributes, the crisis box, and only digits inside drawings.
    for (const lang of ["en", "hu", "de"] as const) {
      await b.fetch(`/lang/${lang}?next=%2F`);
      for (const r of readingsOf(lang)) {
        const res = await b.fetch(`/readings/${r.slug}`);
        const html = await res.text();
        expect([lang, r.slug, res.status]).toEqual([lang, r.slug, 200]);
        expect(html).toContain(`<h1>${r.title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")}</h1>`); // the page really is in this language
        expect([lang, r.slug, /\sstyle=/.test(html), html.includes('class="crisis"')]).toEqual([lang, r.slug, false, true]);
        for (const svg of html.match(/<svg[\s\S]*?<\/svg>/g) ?? [])
          for (const [, inner] of svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)) expect([r.slug, inner]).toEqual([r.slug, expect.stringMatching(/^[1-3]$/)]);
      }
    }
    await b.fetch("/lang/en?next=%2F");
    // Topic pages were folded into the list: old links land on the topic there.
    const topic = await b.fetch("/readings/topic/mindfulness");
    expect([topic.status, topic.headers.get("location")]).toEqual([301, "/readings#topic-mindfulness"]);
    // Previous / next within the topic, and the programme week this reading opens.
    expect(page).toMatch(/<nav class="read-nav" aria-label="Previous and next readings"><a href="\/readings\/mindful-thoughts" rel="prev">[\s\S]*?<a href="\/readings\/mindful-everyday" rel="next"/);
    expect(page).toContain('<a href="/programme/mindful-6w">Week 4 of Mindfulness</a>');
    expect(page).not.toContain("More on this topic</h2>");
    expect((await b.fetch("/readings/nope")).status).toBe(404);
    expect((await b.fetch("/readings/topic/nope")).status).toBe(404);
  });

  it("search shows results in the reader's language and stores nothing", async () => {
    const b = await signedIn();
    const before = await db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table'").first<{ n: number }>();
    const rows = async () => {
      let n = 0;
      for (const { name } of (await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%'").all<{ name: string }>()).results)
        n += (await db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).first<{ n: number }>())!.n;
      return n;
    };
    const n0 = await rows();
    const html = await (await b.fetch("/readings?q=breath")).text();
    expect(html).toContain("Found:");
    expect(html).toContain('href="/readings/mindful-breath"');
    expect(html).toContain('value="breath"');
    // The search word is only in the box: not in the language links or anywhere else on the page.
    const odd = await (await b.fetch("/readings?q=zqxj")).text();
    expect(odd.split("zqxj")).toHaveLength(2);
    expect(odd).toContain('value="zqxj"');
    expect(odd).toMatch(/href="\/lang\/hu\?next=%2Freadings"/);
    expect(await (await b.fetch("/readings?q=zzzz")).text()).toContain("Nothing found.");
    await b.fetch("/readings/mindful-body");
    expect(await rows()).toBe(n0);
    expect((await db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table'").first<{ n: number }>())!.n).toBe(before!.n);
  });

  it("is in the Tools menu and on Help for signed-in people", async () => {
    const b = await signedIn();
    const today = await (await b.fetch("/")).text();
    expect(today).toContain('href="/readings"');
    expect(await (await b.fetch("/help")).text()).toContain('href="/readings"');
    expect(await (await new Browser().fetch("/help")).text()).not.toContain('href="/readings"');
  });
});
