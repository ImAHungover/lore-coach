// UI texts in EN / HU / DE (plan §1). Every language must have every key (checked by the type below).
// Longer content (test items, suggestions, programme) lives in content/ and is loaded by later slices.

export const LANGS = ["en", "hu", "de"] as const;
export type Lang = (typeof LANGS)[number];

export function isLang(v: unknown): v is Lang {
  return typeof v === "string" && (LANGS as readonly string[]).includes(v);
}

const en = {
  "lang.name": "English",
  "site.name": "Lore Dungeon Coach",
  "site.tagline": "Get to know yourself and grow, a few minutes a day.",
  "nav.skip": "Skip to content",
  "nav.language": "Language",
  "nav.help": "Help and crisis lines",
  "home.title": "Lore Dungeon Coach",
  "home.intro":
    "A free self-development app: a Big Five personality test with suggestions, a gratitude journal, a thought record, a 4-week start programme and reminders.",
  "home.private":
    "Private by design: your entries stay in Coach's own database, only you can see them, and you can export or delete them any time.",
  "home.signin": "Sign in with your Lore Dungeon account",
  "home.signin.note": "Google or Discord. Coach asks for your consent before it stores anything.",
  "safety.title": "Coach is not therapy",
  "safety.body":
    "Coach is a self-help tool, not therapy or medical care. If you are in danger or thinking about harming yourself, call 112 (EU emergency number) or your local emergency number now.",
  "safety.lines": "Find a free helpline in your country: findahelpline.com. UK: Samaritans 116 123. US: 988 Suicide & Crisis Lifeline.",
  "help.title": "Help and crisis lines",
  "help.intro": "If things feel too heavy, you don't have to manage alone. These services are free and confidential.",
  "notfound.title": "Page not found",
  "notfound.body": "This page doesn't exist.",
  "notfound.home": "Back to the start page",
  "error.title": "Something went wrong",
  "error.body": "Please try again in a moment.",
  "footer.privacy": "Your Coach data stays in Coach. No tracking.",
} as const;

export type MsgKey = keyof typeof en;
type Messages = Record<MsgKey, string>;

const hu: Messages = {
  "lang.name": "Magyar",
  "site.name": "Lore Dungeon Coach",
  "site.tagline": "Ismerd meg magad és fejlődj, napi néhány percben.",
  "nav.skip": "Ugrás a tartalomra",
  "nav.language": "Nyelv",
  "nav.help": "Segítség és lelki elsősegély",
  "home.title": "Lore Dungeon Coach",
  "home.intro":
    "Ingyenes önfejlesztő alkalmazás: Big Five személyiségteszt javaslatokkal, hálanapló, gondolatnapló, 4 hetes kezdő program és emlékeztetők.",
  "home.private":
    "Eleve privát: a bejegyzéseid a Coach saját adatbázisában maradnak, csak te látod őket, és bármikor letöltheted vagy törölheted őket.",
  "home.signin": "Belépés a Lore Dungeon fiókoddal",
  "home.signin.note": "Google vagy Discord. A Coach a hozzájárulásodat kéri, mielőtt bármit eltárol.",
  "safety.title": "A Coach nem terápia",
  "safety.body":
    "A Coach önsegítő eszköz, nem terápia és nem orvosi ellátás. Ha veszélyben vagy, vagy azon gondolkodsz, hogy ártasz magadnak, hívd most a 112-t.",
  "safety.lines":
    "Lelki Elsősegély Telefonszolgálat: 116-123 (ingyenes, éjjel-nappal). Gyerekeknek és fiataloknak: Kék Vonal 116-111.",
  "help.title": "Segítség és lelki elsősegély",
  "help.intro": "Ha túl nehéz, nem kell egyedül megbirkóznod vele. Ezek a szolgáltatások ingyenesek és bizalmasak.",
  "notfound.title": "Az oldal nem található",
  "notfound.body": "Ez az oldal nem létezik.",
  "notfound.home": "Vissza a kezdőlapra",
  "error.title": "Hiba történt",
  "error.body": "Kérlek, próbáld újra egy kis idő múlva.",
  "footer.privacy": "A Coach-adataid a Coachban maradnak. Nincs követés.",
};

const de: Messages = {
  "lang.name": "Deutsch",
  "site.name": "Lore Dungeon Coach",
  "site.tagline": "Lerne dich selbst kennen und wachse, ein paar Minuten am Tag.",
  "nav.skip": "Zum Inhalt springen",
  "nav.language": "Sprache",
  "nav.help": "Hilfe und Krisentelefone",
  "home.title": "Lore Dungeon Coach",
  "home.intro":
    "Eine kostenlose App zur Selbstentwicklung: Big-Five-Persönlichkeitstest mit Vorschlägen, Dankbarkeitstagebuch, Gedankenprotokoll, ein 4-Wochen-Startprogramm und Erinnerungen.",
  "home.private":
    "Privat von Anfang an: Deine Einträge bleiben in der eigenen Datenbank von Coach, nur du siehst sie, und du kannst sie jederzeit exportieren oder löschen.",
  "home.signin": "Mit deinem Lore-Dungeon-Konto anmelden",
  "home.signin.note": "Google oder Discord. Coach fragt nach deiner Einwilligung, bevor etwas gespeichert wird.",
  "safety.title": "Coach ist keine Therapie",
  "safety.body":
    "Coach ist ein Werkzeug zur Selbsthilfe, keine Therapie und keine medizinische Behandlung. Wenn du in Gefahr bist oder daran denkst, dir etwas anzutun, ruf jetzt die 112 an.",
  "safety.lines":
    "TelefonSeelsorge (Deutschland, kostenlos, rund um die Uhr): 0800 111 0 111, 0800 111 0 222 oder 116 123. Österreich: Telefonseelsorge 142. Schweiz: Die Dargebotene Hand 143.",
  "help.title": "Hilfe und Krisentelefone",
  "help.intro": "Wenn es zu schwer wird, musst du es nicht allein schaffen. Diese Angebote sind kostenlos und vertraulich.",
  "notfound.title": "Seite nicht gefunden",
  "notfound.body": "Diese Seite gibt es nicht.",
  "notfound.home": "Zurück zur Startseite",
  "error.title": "Etwas ist schiefgelaufen",
  "error.body": "Bitte versuch es gleich noch einmal.",
  "footer.privacy": "Deine Coach-Daten bleiben bei Coach. Kein Tracking.",
};

const MESSAGES: Record<Lang, Messages> = { en, hu, de };

export type T = (key: MsgKey) => string;

export function translator(lang: Lang): T {
  const m = MESSAGES[lang];
  return (key) => m[key];
}

export function messages(lang: Lang): Messages {
  return MESSAGES[lang];
}

/** Picks a language from an Accept-Language header (q-values respected), default English. */
export function langFromAcceptLanguage(header: string | undefined | null): Lang {
  if (!header) return "en";
  let best: { lang: Lang; q: number } | undefined;
  for (const part of header.split(",").slice(0, 20)) {
    const [tag = "", ...params] = part.trim().split(";");
    const base = tag.trim().toLowerCase().split(/[-_]/)[0];
    if (!isLang(base)) continue;
    let q = 1;
    for (const p of params) {
      const m = /^\s*q\s*=\s*([0-9.]+)\s*$/.exec(p);
      if (m) q = Number(m[1]);
    }
    if (!Number.isFinite(q) || q <= 0) continue;
    q = Math.min(q, 1);
    if (!best || q > best.q) best = { lang: base, q };
  }
  return best?.lang ?? "en";
}
