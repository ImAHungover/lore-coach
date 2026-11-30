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
  "settings.mydata": "My data: download or delete",
  "home.notice.deleted": "Your Coach data has been deleted.",
  "mydata.title": "My data",
  "mydata.intro": "Everything Coach stores about you, and your right to take it with you or delete it.",
  "mydata.export.title": "Download your data",
  "mydata.export.body": "A file with everything Coach stores about you (JSON, machine-readable), or a page you can print or save as PDF.",
  "mydata.export.json": "Download (JSON)",
  "mydata.export.print": "Printable page",
  "mydata.delete.title": "Delete your Coach data",
  "mydata.delete.body": "This deletes everything Coach stores about you at once: test results, journal entries, thought records, programme, reminders and settings. It can't be undone. Your Lore Dungeon account and your games are not affected; to delete your whole Lore Dungeon account, use the account page at Lore Online.",
  "mydata.delete.check": "I understand that my Coach data will be deleted for good.",
  "mydata.delete.button": "Delete my Coach data",
  "mydata.delete.required": "Please tick the box to confirm.",
  "print.title": "My Coach data",
  "print.exported": "Exported at",
  "print.account": "Account",
  "print.big5": "Personality tests",
  "print.gratitude": "Gratitude journal",
  "print.thoughts": "Thought records",
  "print.programme": "Programme",
  "print.reminders": "Reminders",
  "print.email": "Reminder email",
  "print.sessions": "Sign-ins",
  "print.none": "Nothing yet.",
  "home.hello": "Hello, {name}",
  "home.signedin.intro": "Coach is being built. The personality test, journals and the 4-week programme arrive soon; for now you can change your settings.",
  "home.settings": "Settings",
  "home.notice.cancelled": "Sign-in was cancelled. Nothing was stored.",
  "home.notice.declined": "Nothing was stored. You can come back any time.",
  "home.notice.silent": "Please sign in again.",
  "auth.signout": "Sign out",
  "auth.failed.title": "Sign-in didn't work",
  "auth.failed.body": "Please try again. If it keeps happening, try again a little later.",
  "auth.retry": "Try again",
  "auth.signedout.title": "You're signed out",
  "auth.signedout.body": "You are signed out of Coach and of your Lore Dungeon account in this browser.",
  "consent.title": "Before you start: your consent",
  "consent.intro": "Coach stores personal things about you. Please read what and why before you agree.",
  "consent.what.title": "What Coach stores",
  "consent.what": "Your display name and a Coach-only account ID from your Lore Dungeon account; your personality test answers and results; your journal entries, thought records and programme progress; your reminders, time zone and language; and an email address only if you add one for reminders.",
  "consent.special.title": "Why this is sensitive",
  "consent.special": "Test results and journal entries can say a lot about your mental well-being. Under the GDPR this can count as health data, a special category, so Coach needs your explicit consent to store it.",
  "consent.how.title": "How it is protected",
  "consent.how": "Your data stays in Coach's own database in the EU (Cloudflare). Journal text is encrypted. Only you can see it; nobody reads it in normal operation. No ads, no tracking, no AI, and Coach data is never shared with the games or anyone else.",
  "consent.rights.title": "Your rights",
  "consent.rights": "You can export all your Coach data and delete it any time in Settings. Withdrawing your consent means deleting your Coach data. Coach is not therapy.",
  "consent.check": "I agree that Coach stores and processes the data above, including test results and journal entries about my well-being, for my own use.",
  "consent.tz": "Your time zone (for reminders)",
  "consent.agree": "Agree and start",
  "consent.decline": "No thanks",
  "consent.required": "Please tick the box to agree, or choose No thanks.",
  "settings.title": "Settings",
  "settings.account": "Signed in as {name}",
  "settings.lang": "Language",
  "settings.tz": "Time zone",
  "settings.save": "Save",
  "settings.saved": "Saved.",
  "form.invalid": "Something in the form wasn't valid. Please try again.",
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
  "settings.mydata": "Adataim: letöltés vagy törlés",
  "home.notice.deleted": "A Coach-adataidat töröltük.",
  "mydata.title": "Adataim",
  "mydata.intro": "Minden, amit a Coach rólad tárol, és a jogod, hogy elvidd vagy töröld.",
  "mydata.export.title": "Adataid letöltése",
  "mydata.export.body": "Egy fájl mindennel, amit a Coach rólad tárol (JSON, gépi feldolgozásra), vagy egy oldal, amit kinyomtathatsz vagy PDF-be menthetsz.",
  "mydata.export.json": "Letöltés (JSON)",
  "mydata.export.print": "Nyomtatható oldal",
  "mydata.delete.title": "Coach-adataid törlése",
  "mydata.delete.body": "Ez egyszerre töröl mindent, amit a Coach rólad tárol: teszteredményeket, naplóbejegyzéseket, gondolatnaplókat, programot, emlékeztetőket és beállításokat. Nem vonható vissza. A Lore Dungeon fiókodat és a játékaidat nem érinti; a teljes Lore Dungeon fiókod törléséhez használd a Lore Online fiókoldalát.",
  "mydata.delete.check": "Tudomásul veszem, hogy a Coach-adataim véglegesen törlődnek.",
  "mydata.delete.button": "Coach-adataim törlése",
  "mydata.delete.required": "Kérlek, a megerősítéshez jelöld be a négyzetet.",
  "print.title": "Coach-adataim",
  "print.exported": "Letöltve",
  "print.account": "Fiók",
  "print.big5": "Személyiségtesztek",
  "print.gratitude": "Hálanapló",
  "print.thoughts": "Gondolatnaplók",
  "print.programme": "Program",
  "print.reminders": "Emlékeztetők",
  "print.email": "E-mail az emlékeztetőkhöz",
  "print.sessions": "Belépések",
  "print.none": "Még nincs semmi.",
  "home.hello": "Szia, {name}!",
  "home.signedin.intro": "A Coach most készül. A személyiségteszt, a naplók és a 4 hetes program hamarosan érkezik; addig a beállításaidat módosíthatod.",
  "home.settings": "Beállítások",
  "home.notice.cancelled": "A belépés megszakadt. Semmit nem tároltunk.",
  "home.notice.declined": "Semmit nem tároltunk. Bármikor visszajöhetsz.",
  "home.notice.silent": "Kérlek, lépj be újra.",
  "auth.signout": "Kilépés",
  "auth.failed.title": "A belépés nem sikerült",
  "auth.failed.body": "Kérlek, próbáld újra. Ha többször is előfordul, próbáld meg kicsit később.",
  "auth.retry": "Újra",
  "auth.signedout.title": "Kiléptél",
  "auth.signedout.body": "Ebben a böngészőben kiléptél a Coachból és a Lore Dungeon fiókodból is.",
  "consent.title": "Mielőtt elkezded: a hozzájárulásod",
  "consent.intro": "A Coach személyes dolgokat tárol rólad. Kérlek, olvasd el, mit és miért, mielőtt hozzájárulsz.",
  "consent.what.title": "Mit tárol a Coach",
  "consent.what": "A Lore Dungeon fiókodból a megjelenített nevedet és egy csak a Coachhoz tartozó azonosítót; a személyiségteszt válaszaidat és eredményeidet; a naplóbejegyzéseidet, gondolatnaplóidat és a programban való haladásodat; az emlékeztetőidet, az időzónádat és a nyelvedet; e-mail-címet pedig csak akkor, ha megadsz egyet az emlékeztetőkhöz.",
  "consent.special.title": "Miért érzékeny ez",
  "consent.special": "A teszteredmények és a naplóbejegyzések sokat elárulhatnak a lelki jóllétedről. A GDPR szerint ez egészségügyi adatnak, különleges kategóriának számíthat, ezért a Coachnak a kifejezett hozzájárulásodra van szüksége a tárolásukhoz.",
  "consent.how.title": "Hogyan védjük",
  "consent.how": "Az adataid a Coach saját adatbázisában maradnak az EU-ban (Cloudflare). A naplók szövege titkosított. Csak te látod; normál működés közben senki nem olvassa. Nincs reklám, nincs követés, nincs MI, és a Coach-adatokat soha nem osztjuk meg a játékokkal vagy bárki mással.",
  "consent.rights.title": "A jogaid",
  "consent.rights": "A Beállításokban bármikor letöltheted és törölheted az összes Coach-adatodat. A hozzájárulás visszavonása a Coach-adataid törlését jelenti. A Coach nem terápia.",
  "consent.check": "Hozzájárulok, hogy a Coach a fenti adatokat, köztük a lelki jóllétemről szóló teszteredményeket és naplóbejegyzéseket, a saját használatomra tárolja és kezelje.",
  "consent.tz": "Az időzónád (az emlékeztetőkhöz)",
  "consent.agree": "Hozzájárulok, kezdjük",
  "consent.decline": "Köszönöm, nem",
  "consent.required": "Kérlek, jelöld be a négyzetet, vagy válaszd a „Köszönöm, nem” gombot.",
  "settings.title": "Beállítások",
  "settings.account": "Belépve mint {name}",
  "settings.lang": "Nyelv",
  "settings.tz": "Időzóna",
  "settings.save": "Mentés",
  "settings.saved": "Elmentve.",
  "form.invalid": "Valami nem volt rendben az űrlapon. Kérlek, próbáld újra.",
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
  "settings.mydata": "Meine Daten: herunterladen oder löschen",
  "home.notice.deleted": "Deine Coach-Daten wurden gelöscht.",
  "mydata.title": "Meine Daten",
  "mydata.intro": "Alles, was Coach über dich speichert, und dein Recht, es mitzunehmen oder zu löschen.",
  "mydata.export.title": "Deine Daten herunterladen",
  "mydata.export.body": "Eine Datei mit allem, was Coach über dich speichert (JSON, maschinenlesbar), oder eine Seite zum Drucken oder Speichern als PDF.",
  "mydata.export.json": "Herunterladen (JSON)",
  "mydata.export.print": "Druckansicht",
  "mydata.delete.title": "Deine Coach-Daten löschen",
  "mydata.delete.body": "Damit wird alles, was Coach über dich speichert, auf einmal gelöscht: Testergebnisse, Tagebucheinträge, Gedankenprotokolle, Programm, Erinnerungen und Einstellungen. Das lässt sich nicht rückgängig machen. Dein Lore-Dungeon-Konto und deine Spiele sind nicht betroffen; um dein ganzes Lore-Dungeon-Konto zu löschen, nutze die Kontoseite bei Lore Online.",
  "mydata.delete.check": "Mir ist klar, dass meine Coach-Daten endgültig gelöscht werden.",
  "mydata.delete.button": "Meine Coach-Daten löschen",
  "mydata.delete.required": "Bitte setz zur Bestätigung das Häkchen.",
  "print.title": "Meine Coach-Daten",
  "print.exported": "Exportiert am",
  "print.account": "Konto",
  "print.big5": "Persönlichkeitstests",
  "print.gratitude": "Dankbarkeitstagebuch",
  "print.thoughts": "Gedankenprotokolle",
  "print.programme": "Programm",
  "print.reminders": "Erinnerungen",
  "print.email": "E-Mail für Erinnerungen",
  "print.sessions": "Anmeldungen",
  "print.none": "Noch nichts.",
  "home.hello": "Hallo, {name}",
  "home.signedin.intro": "Coach wird gerade gebaut. Persönlichkeitstest, Tagebücher und das 4-Wochen-Programm kommen bald; bis dahin kannst du deine Einstellungen ändern.",
  "home.settings": "Einstellungen",
  "home.notice.cancelled": "Die Anmeldung wurde abgebrochen. Es wurde nichts gespeichert.",
  "home.notice.declined": "Es wurde nichts gespeichert. Du kannst jederzeit wiederkommen.",
  "home.notice.silent": "Bitte melde dich erneut an.",
  "auth.signout": "Abmelden",
  "auth.failed.title": "Die Anmeldung hat nicht geklappt",
  "auth.failed.body": "Bitte versuch es noch einmal. Wenn es immer wieder passiert, versuch es etwas später.",
  "auth.retry": "Noch einmal",
  "auth.signedout.title": "Du bist abgemeldet",
  "auth.signedout.body": "Du bist in diesem Browser von Coach und von deinem Lore-Dungeon-Konto abgemeldet.",
  "consent.title": "Bevor du beginnst: deine Einwilligung",
  "consent.intro": "Coach speichert Persönliches über dich. Bitte lies, was und warum, bevor du zustimmst.",
  "consent.what.title": "Was Coach speichert",
  "consent.what": "Aus deinem Lore-Dungeon-Konto deinen Anzeigenamen und eine nur für Coach gültige Konto-ID; deine Antworten und Ergebnisse im Persönlichkeitstest; deine Tagebucheinträge, Gedankenprotokolle und deinen Fortschritt im Programm; deine Erinnerungen, Zeitzone und Sprache; und eine E-Mail-Adresse nur, wenn du eine für Erinnerungen angibst.",
  "consent.special.title": "Warum das sensibel ist",
  "consent.special": "Testergebnisse und Tagebucheinträge können viel über dein seelisches Wohlbefinden aussagen. Nach der DSGVO können sie als Gesundheitsdaten gelten, eine besondere Kategorie. Deshalb braucht Coach deine ausdrückliche Einwilligung, um sie zu speichern.",
  "consent.how.title": "Wie sie geschützt sind",
  "consent.how": "Deine Daten bleiben in der eigenen Datenbank von Coach in der EU (Cloudflare). Tagebuchtexte werden verschlüsselt. Nur du siehst sie; im normalen Betrieb liest sie niemand. Keine Werbung, kein Tracking, keine KI, und Coach-Daten werden nie mit den Spielen oder anderen geteilt.",
  "consent.rights.title": "Deine Rechte",
  "consent.rights": "In den Einstellungen kannst du alle deine Coach-Daten jederzeit exportieren und löschen. Die Einwilligung zu widerrufen heißt, deine Coach-Daten zu löschen. Coach ist keine Therapie.",
  "consent.check": "Ich willige ein, dass Coach die oben genannten Daten, auch Testergebnisse und Tagebucheinträge über mein Wohlbefinden, für meine eigene Nutzung speichert und verarbeitet.",
  "consent.tz": "Deine Zeitzone (für Erinnerungen)",
  "consent.agree": "Zustimmen und starten",
  "consent.decline": "Nein, danke",
  "consent.required": "Bitte setz das Häkchen zum Zustimmen oder wähle „Nein, danke“.",
  "settings.title": "Einstellungen",
  "settings.account": "Angemeldet als {name}",
  "settings.lang": "Sprache",
  "settings.tz": "Zeitzone",
  "settings.save": "Speichern",
  "settings.saved": "Gespeichert.",
  "form.invalid": "Etwas im Formular war nicht gültig. Bitte versuch es noch einmal.",
};

const MESSAGES: Record<Lang, Messages> = { en, hu, de };

export type T = (key: MsgKey) => string;

export function translator(lang: Lang): T {
  const m = MESSAGES[lang];
  return (key) => m[key];
}

/** Fills {name}-style placeholders. */
export function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => values[k] ?? m);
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
