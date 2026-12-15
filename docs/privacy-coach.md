# Coach section for the Lore Dungeon privacy policy

> Written by the Coach session, 2026-12-02, for Lore Online's shared policy (its slice A6). **Approved by the owner
> 2026-12-02**; **the owner said the privacy text is OK on 2026-12-15** (the full version, chosen over a short table version the same day); the ⚠ facts below still need confirming before the policy is published with them. Written from what Coach's code does today (slices C0–C3) and what the approved plan adds before Coach
> goes live (C5 encryption, C9 email reminders, C11 go-live). Lines marked ⚠ are facts the owner must confirm before
> publishing. Only the English text lives here; Lore Online translates to HU/DE and Coach checks the translations.

---

## Lore Dungeon Coach (coach.loredungeon.com)

Coach is a free self-development app: a Big Five personality test, a gratitude journal, a thought record, guided
programmes (4 and 6 weeks), your values, quarterly goals, a personal shield (a coat of arms of yourself) and reminders. You sign in with your Lore Dungeon account. Coach keeps its own data, separate from
the games and from your Lore Dungeon account.

### What Coach stores
Only after you agree on Coach's own consent page (see below), and only what you enter:
- **From your Lore Dungeon account:** a Coach-only ID (different from your game player ID, so Coach data can't be
  linked to your games), your display name, your language, and which of Google, Discord or Apple you signed in with
  (Coach doesn't keep the last one). Coach does not receive your email address or anything else from Google, Discord
  or Apple.
- **Your settings:** language, time zone, and when you gave consent (and to which version of the consent text).
- **Personality test:** your 50 answers, your five scores, the date and the language of each test.
- **Gratitude journal and thought records:** what you write, including mood ratings, with dates.
- **Programmes:** which programmes you started (for example the 4-week start programme or the 6-week mindfulness programme) and which of their days you have ticked off;
  and your weekly catch-up in a programme if you write one: up to three short answers (how the week's practice went,
  what helped, what you will try next), with the programme, the week and the date.
- **Values:** the 3 to 5 values you pick (from a list or in your own words), their order, what each means to you, and
  your weekly 1–5 rating of how much you lived by each.
- **Quarterly goals:** up to 3 goals a quarter in your own words (what, why, and an "if…, then I…" plan), which of your
  values each is for, your weekly progress (0–100 %) with an optional line, and your end-of-quarter review (how it went,
  what helped, and whether you keep it, change it or let it go).
- **Your shield:** the symbol and colour you pick for each of its four parts, your motto and up to 3 lines about what
  you're proud of (you can copy them from your gratitude journal), and the copies you choose to keep, one per quarter.
  A kept copy also holds what the shield showed then: your top values, the strengths lines from your latest test and
  that quarter's goal titles.
- **Reminders:** the days and times you choose, and an email address only if you add one for reminders (you confirm it
  by a link; every reminder email has a one-click unsubscribe). Reminder emails never contain your entries.
- **Sign-in:** a sign-in record for your browser (a scrambled code, when it started and was last used). It ends after
  one day and is deleted within the next hour.
- **Technical:** the IDs of messages Lore Online sends Coach (for example "delete this account's Coach data"), without
  any account data, kept for up to 30 days so a message is never acted on twice. Right after your Coach data is
  deleted, Coach keeps a scrambled form of your Coach ID for up to 2 hours, so a sign-in page opened before the deletion
  can't create your account again.

### Sensitive data and your consent
Test results, journal entries, thought records, your values and goals can say a lot about your mental well-being and your
beliefs. Under the GDPR they can be **health data** or **religious or philosophical beliefs**, special categories
(Art. 9). Coach therefore relies on your **explicit consent** (Art. 9(2)(a) and
Art. 6(1)(a)). Coach asks for it on its own page the first time you use it, separately from your Lore Dungeon account,
with a tick box that is never pre-ticked; nothing is stored before you agree. You can withdraw your consent at any time
by deleting your Coach data (below). Withdrawing does not affect what happened before.

### Where it is stored and who can read it
- In Coach's own database on **Cloudflare D1, stored in the EU** ⚠ (created with Cloudflare's EU jurisdiction at go-live).
- Cloudflare encrypts the database at rest. In addition, Coach **encrypts your journal entries, thought records, what
  your values mean to you and the values you name yourself, your goals, weekly goal lines and reviews, your weekly programme catch-ups, your shield's motto, lines and kept copies, the names of your
  own reminders and your reminder email address** itself, so they are not readable even in a database
  view. Test scores, mood ratings, which listed values you picked, the weekly value ratings, goal progress, how a goal went and
  what happens next, the shield's symbols and colours, and dates are not encrypted this way.
- **Only you** can see your Coach data in the app. Nobody reads your entries in normal operation. The operator can reach
  the database only for maintenance or when the law requires it.
- Coach's server logs keep only short notes that something went wrong and of what kind, possibly with the page
  address it happened on (without the part after "?"): no entries, no form contents, no email addresses, for 7 days
  (Cloudflare Workers Logs) ⚠ (check a real log line after go-live).

### Who else processes it
- **Cloudflare** (hosting, database, logs), as for the rest of Lore Dungeon.
- **For reminder emails only:** Cloudflare's email sending (Cloudflare Email Service), so no other company is
  involved (decided 2026-12-03). It receives your email address and the reminder text, never your entries.
- **No AI** is used on your answers or entries, there are **no ads, no analytics and no tracking**, and Coach pages load
  nothing from other websites.

### How long, download, delete
- Coach keeps your data while you use it, until you delete it.
- **Download:** Coach → Settings → My data gives you everything Coach stores about you, as a file (JSON) or a printable
  page.
- **Delete:** Coach → Settings → My data → "Delete my Coach data", or on your Lore Dungeon account page "Delete my data
  in Lore Dungeon Coach". Either one deletes all your Coach data at once; your Lore Dungeon account and games stay.
- **When your Lore Dungeon account is deleted** (by you, or after 24 months without signing in anywhere with
  it; signing in to Coach counts), Coach deletes all your Coach data too.
- Deleted data can stay in Cloudflare's database recovery history for up to 30 days before it is gone for good (D1
  Time Travel on the Workers Paid plan).

### Coach is not therapy
Coach is a self-help tool, not therapy or medical care, and it does not diagnose. Its journal, thought-record,
programme, values, goals, shield and results pages show where to get help in a crisis (in English, Hungarian and German).

### Data protection impact assessment
Coach processes special-category data, so it has its own data protection impact assessment (`docs/dpia.md`, drafted
2026-12-04 for go-live, to be signed off by the owner). It found the remaining risks low with the measures above; it
changed nothing in this section.
