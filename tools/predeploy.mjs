// Refuses `npm run deploy` while wrangler.jsonc's env.production is not ready for real people (C11).
// Checks only the config file; secrets, the route and Lore Online's side are on the release checklist (docs/operations.md).
import { readFileSync } from "node:fs";

/** JSONC to JSON: drops // and /* *\/ comments outside strings, and trailing commas. */
function stripJsonc(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (ch === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (ch === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) throw new Error("wrangler.jsonc: unclosed /* comment");
      i = end + 1;
    } else out += ch;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

const config = JSON.parse(stripJsonc(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8")));
const prod = config.env?.production;
const problems = [];
if (!prod) problems.push("no env.production");
else {
  const db = prod.d1_databases?.find((d) => d.binding === "DB");
  if (!db || /^0{8}-/.test(db.database_id ?? "")) problems.push("env.production DB id is still the placeholder (create the EU database first)");
  const v = prod.vars ?? {};
  if (v.DEV_AUTH) problems.push("DEV_AUTH must be empty in production");
  if (v.LORE_ONLINE_URL !== "https://online.loredungeon.com") problems.push("LORE_ONLINE_URL must be https://online.loredungeon.com");
  if (v.APP_ORIGIN !== "https://coach.loredungeon.com") problems.push("APP_ORIGIN must be https://coach.loredungeon.com");
  if (!/@loredungeon\.com$/.test(v.MAIL_FROM ?? "")) problems.push("MAIL_FROM must be an address on loredungeon.com");
  if (!prod.ratelimits?.some((r) => r.name === "SIGNIN_LIMIT")) problems.push("SIGNIN_LIMIT rate limit missing");
  if (!prod.send_email?.some((s) => s.name === "EMAIL")) problems.push("EMAIL binding missing");
  if (!prod.send_email?.some((s) => s.allowed_sender_addresses?.includes(v.MAIL_FROM))) problems.push("MAIL_FROM must be in the EMAIL binding's allowed_sender_addresses");
  if (prod.workers_dev !== false) problems.push("workers_dev must be false");
  if (prod.preview_urls !== false) problems.push("preview_urls must be false");
  const obs = prod.observability ?? {};
  if (obs.logs?.invocation_logs !== false) problems.push("invocation logs must be off (they keep URLs and headers)");
  if (obs.redact_query_string !== true) problems.push("observability.redact_query_string must be true");
  if (obs.traces?.enabled !== false) problems.push("traces must be off");
  if (!prod.triggers?.crons?.includes("*/15 * * * *")) problems.push("the 15-minute cron is missing");
  if (!prod.routes?.some((r) => r.pattern === "coach.loredungeon.com" && r.custom_domain)) problems.push("custom domain coach.loredungeon.com missing");
}

if (problems.length) {
  console.error("Not deploying:\n- " + problems.join("\n- "));
  process.exit(1);
}
console.log("predeploy: env.production looks ready");
