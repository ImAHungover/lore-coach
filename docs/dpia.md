# Data protection impact assessment: Lore Dungeon Coach

> **Signed off by the owner (controller) on 2026-12-15** ("sign off the DPIA Approved"). Written by the Coach session on 2026-12-04 for slice C11,
> from what the code does at that date. Lines marked ⚠ are facts to confirm at go-live. Not legal advice: if Coach
> grows (many users, minors, new data or processors), have it looked at by someone qualified.

## 1. Why a DPIA

Coach stores self-reflection that can reveal a person's mental well-being: personality test answers and scores,
gratitude entries, thought records with mood ratings, values (C12) such as "spirituality", quarterly goals with their reviews (C13), and the personal shield that brings these together (C14). These can be
**health data** or **religious or philosophical beliefs** (GDPR Art. 9). Processing special
category data with a new technology on a public website is a case where a DPIA is expected (Art. 35, and the
supervisory authorities' lists). It is written before go-live and reviewed with every change that adds data,
processors or purposes.

## 2. What Coach does

| | |
|---|---|
| Purpose | Let a person take a Big Five test, keep a gratitude journal and thought records, follow guided programmes (the 4-week start programme, and from R2a 6-week topic programmes such as mindfulness, boundaries, Big Five, stress, emotions and focus; several at once, with an optional weekly catch-up from R2b), name their values and rate weekly how they lived by them (C12), set quarterly goals, check them weekly and review them (C13), see them together on a personal shield and keep a copy each quarter (C14), and set reminders, for their own self-development. Nothing else: no profiling, ads, analytics, AI or sharing |
| Controller | the Lore Dungeon operator (the owner) ⚠ name and contact as in the Lore Dungeon privacy policy |
| Processors | Cloudflare (Workers, D1, Workers Logs, Email Sending). Lore Online (the owner's own service) provides sign-in and sends account events; it receives no Coach data |
| People | adults with a Lore Dungeon account who choose to use Coach ⚠ minimum age as in Lore Dungeon's terms |
| Legal basis | explicit consent (Art. 9(2)(a), Art. 6(1)(a)), asked on Coach's own page before anything is stored, never pre-ticked, withdrawn by deleting Coach data |

### Data

| Data | Table | Protection | Kept |
|---|---|---|---|
| Coach-only account id (pairwise, not the game id), display name, language, time zone, consent time and version | `accounts` | Cloudflare at-rest encryption | until deleted |
| Sign-in sessions (hash of a random id, times) | `sessions` | hash only | 1 day, removed within the next hour |
| Big Five answers, scores, date, language | `big5_results` | at rest | until deleted (the strengths lines frozen in a kept shield stay until that copy is deleted: C14) |
| Gratitude entries | `gratitude_entries` | **Coach's own encryption** (`COACH_DATA_KEY`) | until deleted (a line copied onto the shield, or into a kept shield, stays there until that is changed or deleted: C14) |
| Thought records (text encrypted; mood before/after as numbers) | `thought_records` | Coach's encryption for text | until deleted |
| Programme ticks (one row per programme, R2a) | `programmes` | at rest | until deleted |
| Weekly programme catch-ups: programme, run start date, week, three optional answers (R2b) | `programme_catchups` | answers encrypted (purpose `catchup`) | until deleted, or that catch-up is deleted |
| Reminders (times, labels) | `reminders` | labels encrypted | until deleted |
| Values: the list keys picked or own names, order, "what it means to me" (C12) | `value_choices` | notes and own names encrypted | until deleted; an own value's scores go when it is removed or renamed |
| Weekly values check: week, value, 1–5 (C12) | `value_checks` | at rest | until deleted |
| Quarterly goals: quarter, the values it serves (up to 3), what / why / if–then (C13); the review: outcome, next step, what helped | `goals` | texts encrypted; quarter, value keys, outcome and next step at rest | until deleted, or the goal is deleted (its title in a kept shield stays until that copy is deleted: C14) |
| Weekly goal check: goal, week, progress 0–100, an optional line (C13) | `goal_checks` | line encrypted | until deleted, or its goal is deleted |
| Shield: a symbol and colour per part, motto, up to 3 "proud" lines (C14) | `shield` | motto and lines encrypted; symbols and colours at rest | until deleted |
| Kept shields: one copy per quarter of what the shield showed (values, strengths lines, goal titles, motto, lines) (C14) | `shield_snapshots` | the whole copy encrypted | until deleted, or that copy is deleted |
| Reminder email address, confirmation state | `reminder_email` | address encrypted; tokens stored as hashes | until removed by the person or Coach data deleted; never confirmed: a day after the link expires |
| Confirmation emails sent (count for the sending limit) | `confirm_sends` | no address | 1 day |
| Event ids from Lore Online | `lore_events` (`eid:`) | no account data | 30 days |
| Token ids seen (replay guard) | `lore_events` (`jti:`) | no account data | 15 minutes, removed within the next hour |
| "Just deleted" marker | `lore_events` (`gone:` + SHA-256 of the account id) | hash only | 1 hour, removed within the next hour |

Coach never receives the person's email address from Lore Online, Google, Discord or Apple. Reminder emails contain no
entries.

## 3. Necessary and proportionate

- **Minimal:** only what the person types or picks. No IP addresses or device data stored (the sign-in limit uses an
  in-memory rate counter, not storage). No free text in logs.
- **Separate:** Coach data lives only in Coach's database, keyed by a Coach-only id, so it can't be joined with game
  data. Lore Online is never sent Coach data.
- **Under the person's control:** download everything (JSON, printable page) and delete everything at any time from
  My data or from the Lore Dungeon account page; deleting the Lore Dungeon account deletes Coach data too.
- **Storage limit:** data stays while used; accounts unused for 24 months are deleted by Lore Online, which tells
  Coach to delete.
- **Transparency:** Coach's section in the Lore Dungeon privacy policy (`docs/privacy-coach.md`), the consent page,
  and "Coach is not therapy" with crisis pointers on every journal, thought-record, programme, values, goals, shield and results page.

## 4. Risks and measures

| Risk to people | Likelihood / impact before measures | Measures | Left |
|---|---|---|---|
| Someone else reads a person's entries (stolen session, shared computer) | medium / high | 1-day sessions in `__Host-` cookies (Secure, HttpOnly, SameSite Lax); sign-out also signs out of Lore Online; "sign out everywhere" event ends sessions; CSRF: Origin check and form tokens; strict CSP, no third-party code | low |
| Database leak or operator access | low / high | EU database; Cloudflare at-rest encryption; Coach's own encryption of all free text and email with a key kept as a Worker secret; no admin page | low (scores, dates and mood numbers are not encrypted) |
| Data leaks into logs | medium / high | no invocation logs, query strings redacted, Coach logs only fixed texts and error names (C11 config, checked by `tools/predeploy.mjs`); paths may be attached by Cloudflare but carry no tokens (tokens are in query strings) | low |
| Data used for something else (tracking, ads, AI, games) | low / high | none of these exist; no third-party requests (CSP `default-src 'none'`); Coach-only id | low |
| Wrong conclusions about mental health (person relies on Coach in a crisis, reads Big Five as a diagnosis) | medium / high | "not therapy" wording; crisis pointers in EN/HU/DE; results as positions on a scale; HU/DE items marked not validated | medium: accepted, Coach is a self-help tool |
| Data lost (key lost, bad migration) | low / medium | key copy in the owner's password manager; D1 Time Travel 30 days; migrations reviewed and append-only | low |
| Deleted data comes back (restore from Time Travel) | low / medium | deletion repeated after any restore (`docs/operations.md`); deleted rows otherwise gone after 30 days | low |
| Email reveals Coach use to others reading the inbox | medium / low | reminder emails hold no entries; a programme's reminder has a neutral subject ("Coach: today's step", from 2026-12-24), but its text holds the day's task and the programme's name, which can hint at a topic such as stress or emotions; an inbox preview can show the task, while the name and the link stand further down (corrected 2026-12-24, confirmed by the owner the same day); email is optional; one-click unsubscribe | low |
| Sign-in abuse (code guessing, using up Lore Online's limits) | medium / low | contract §13 checks; codes checked for shape first; 10 exchanges a minute per visitor | low |

## 5. Outcome

With the measures above, the remaining risk is judged **low enough to go ahead** without consulting the supervisory
authority (Art. 36), with one accepted medium risk (people may rely on a self-help tool in a crisis), handled by the
crisis pointers and wording.

To confirm at go-live ⚠:
- the database was created with `--jurisdiction eu` (`npx wrangler d1 info coach --env production`);
- Workers Logs show no query strings, headers or cookies after the first requests (paths may appear);
- Coach's privacy section is live in the Lore Dungeon policy;
- crisis numbers checked against the official sites.

Review this DPIA when Coach adds data, a processor, a purpose, AI, sharing, or users under 18.

| Signed off by the owner | date |
|---|---|
| the owner | 2026-12-15 |

Changes since the draft: 2026-12-05, C12 values (two tables, same purpose and processors, notes encrypted; values
can say a lot about a person, e.g. "spirituality", so they are treated like the other entries). 2026-12-05, C13
quarterly goals (two tables, a "quarter review" reminder kind; same purpose and processors; goal texts, weekly lines
and reviews encrypted; the review wording avoids judging the person). 2026-12-05, C14 personal shield (two tables;
same purpose and processors; motto, lines and kept copies encrypted; the strengths lines word both ends of every
Big Five scale as a strength, and the page says it is not a test or a score; the SVG download is made by the Worker,
nothing is sent elsewhere).
