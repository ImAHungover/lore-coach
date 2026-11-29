// IANA time zones for the user's reminders (plan §2). The browser's zone is preselected by /static/tz.v1.js.
import type { Lang } from "./i18n";

const FALLBACK = ["Europe/Budapest", "Europe/Berlin", "Europe/Vienna", "Europe/Zurich", "Europe/London", "UTC"];

let cached: string[] | undefined;
export function timeZones(): string[] {
  if (!cached) {
    const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
    let list: string[] = [];
    try {
      list = intl.supportedValuesOf?.("timeZone") ?? [];
    } catch {
      list = [];
    }
    cached = [...new Set([...list, ...FALLBACK])].sort();
  }
  return cached;
}

export function isTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length > 64 || !timeZones().includes(tz)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function defaultTimeZone(lang: Lang): string {
  return lang === "de" ? "Europe/Berlin" : lang === "en" ? "Europe/London" : "Europe/Budapest";
}

/** Preselects the browser's own zone in a <select data-tz-auto>; the page works the same without it. */
export const TZ_SCRIPT_PATH = "/static/tz.v1.js";
export const TZ_SCRIPT = `(function(){var s=document.querySelector("select[data-tz-auto]");if(!s)return;try{var z=Intl.DateTimeFormat().resolvedOptions().timeZone;for(var i=0;i<s.options.length;i++){if(s.options[i].value===z){s.value=z;break}}}catch(e){}})();`;
