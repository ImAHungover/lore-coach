# Lore Dungeon Coach: plan (v1)

> Status: **approved by the owner 2026-11-29.** Building slice by slice (§6, status in §8).
> Sources: `CLAUDE.md`, wiki pages `projects/lore-dungeon-coach.md` and `decisions/one-lore-dungeon-account.md`,
> Lore Online's contract v1.5 §13 (approved 2026-11-29) and `docs/account-plan.md`.

## 1. What v1 is
A free web app at **coach.loredungeon.com**, in **English, Hungarian and German**, signed in with the
**Lore Dungeon account** (Lore Online: Google, Discord; Apple from contract v1.7). It has:

| Part | What the user does |
|---|---|
| **Big Five test** | 50 IPIP items (public domain), 5-point scale; each result as a place between two described ends (R4a); history of past tests |
| **Suggestions** | Fixed texts per trait for three parts of the scale, with links to Coach exercises |
| **Gratitude journal** | One entry per day: up to three things, optional note |
| **Thought record** | The 7-column CBT form: situation, moods (name + 0–100), automatic thoughts, evidence for, evidence against, balanced thought, moods after |
| **Weekly check-in** | A weekly reminder that opens a "your week" page: that week's journal and thought-record entries, read-only. Nothing new is stored (Q3) |
| **4-week programme** | Optional guided start: one theme per week (know yourself, gratitude, thoughts, putting it together), a short text and a small daily task; texts in `content/<lang>/programmes/start-4w.md` (Q5) |
| **Reminders** | Daily gratitude, weekly check-in, Big Five retake every 3 months, own days and times; by email and as a calendar file (`.ics`) |
| **My data** | Consent on first use, export everything, delete Coach data |

Not in v1: AI suggestions, sharing with a coach (v2, opt-in), phone app, uploadable content.

## 2. Architecture
One Cloudflare Worker with its own D1 database, on the free plan, same tools as Lore Online so both repos
look alike.

```mermaid
C4Container
title Coach v1 (containers)
Person(user, "User", "Browser")
System_Ext(lo, "Lore Online", "Lore Dungeon account: OAuth code flow, ES256 ID tokens, JWKS, signed events")
System_Ext(mail, "Cloudflare Email Sending", "Reminder emails only; Resend if our plan lacks it (Q1)")
Container_Boundary(cf, "Cloudflare (free plan)") {
  Container(worker, "Coach Worker", "TypeScript, Hono, server-rendered HTML", "Pages, forms, scoring, reminders cron, export/delete")
  ContainerDb(d1, "Coach D1", "SQLite, EU jurisdiction", "Coach data only, keyed by account ID")
}
Rel(user, worker, "HTTPS", "coach.loredungeon.com")
Rel(user, lo, "Signs in", "redirect")
Rel(worker, lo, "Code for token; fetch JWKS", "HTTPS")
Rel(lo, worker, "Signed events: delete, signed out", "HTTPS")
Rel(worker, d1, "SQL")
Rel(worker, mail, "Send reminder", "HTTPS")
```

- **Stack:** TypeScript, Hono, `hono/jsx` server-rendered pages, plain forms that work without JavaScript; a small
  first-party script only where it helps (test progress, autosave draft). Vitest with `@cloudflare/vitest-plugin`,
  Wrangler, D1 migrations. `npm run check` (typecheck + tests) green before every commit.
- **D1 in the EU:** created with `--jurisdiction eu`, so the data stays in the EU.
- **No third parties on any page:** no CDN, no analytics, no fonts from elsewhere; strict CSP
  (`default-src 'self'`, no inline script, `frame-ancestors 'none'`), `Referrer-Policy: same-origin` (no referrer to other sites; `no-referrer` makes browsers send `Origin: null` on form posts),
  `Cache-Control: no-store` on every signed-in page.
- **Logs:** Workers logs keep only method, path and status. No request bodies, no free text, no email addresses
  in logs; URLs never carry entry text (results use random IDs; journal pages carry only the date, e.g.
  `/journal/2026-12-03`, accepted in the C5 review).
- **Encryption of free text (Q2, decided yes):** journal and thought-record text and the email address stored
  with AES-GCM in the app, key from a Worker secret, one key per account derived with HKDF. D1 is already
  encrypted at rest by Cloudflare; this adds "a database export or console view shows only ciphertext".
  Scores, dates and settings stay plain so they can be queried.
- **Sessions:** after sign-in Coach sets its own cookie `__Host-coach` (random 32 bytes, stored as SHA-256 in
  D1; `HttpOnly; Secure; SameSite=Lax`); 1 day, then a silent re-sign-in (§5). Every POST checks `Origin` and a
  form token (CSRF).
- **Crisis pointers:** every journal, thought-record and check-in page, and the results page, has a short
  "Coach is not therapy" box with crisis lines for the user's language (texts in `content/`).
- **Time:** the user's IANA time zone (taken from the browser on first use, changeable); reminders stored as
  local rules plus the next send time in UTC.
- **Cron:** one trigger every 15 minutes: the clean-up once an hour (C2), reminders every run (C9), capped per run.
  Free plan check before C7: Coach needs 1 cron trigger; Lore Online already uses 2 of the account's limit.

## 3. D1 schema (first migration)
All tables key on `account_id` (Lore Online's stable account ID, the token's `sub`). `ON DELETE CASCADE` from
`accounts`, so "delete Coach data" is one `DELETE FROM accounts WHERE account_id = ?` (plus a check that
nothing is left). `enc` = encrypted text (§2).

```sql
CREATE TABLE accounts (
  account_id      TEXT PRIMARY KEY,          -- token sub (u_…, Coach's own per-app ID)
  name            TEXT NOT NULL,             -- display name from the token, display only
  lang            TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en','hu','de')),
  time_zone       TEXT NOT NULL DEFAULT 'Europe/Budapest',
  consent_version TEXT NOT NULL,             -- e.g. 'coach-consent-1'
  consent_at      INTEGER NOT NULL,          -- unix ms
  created_at      INTEGER NOT NULL,
  sva_s           INTEGER NOT NULL DEFAULT 0 -- Lore Online's sessions-valid-after (Unix SECONDS; all other times ms)
);
CREATE TABLE sessions (
  id_hash      TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL REFERENCES accounts ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE TABLE big5_results (
  id           TEXT PRIMARY KEY,             -- random
  account_id   TEXT NOT NULL REFERENCES accounts ON DELETE CASCADE,
  taken_at     INTEGER NOT NULL,
  lang         TEXT NOT NULL,                -- language the items were shown in
  item_set     TEXT NOT NULL,                -- 'ipip-bfm-50@1'
  answers      TEXT NOT NULL,                -- JSON array of 50 integers 1..5 (Q4)
  extraversion INTEGER NOT NULL, agreeableness INTEGER NOT NULL, conscientiousness INTEGER NOT NULL,
  emotional_stability INTEGER NOT NULL, intellect INTEGER NOT NULL   -- 0..100
);
CREATE INDEX big5_by_account ON big5_results (account_id, taken_at);
CREATE TABLE gratitude_entries (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL REFERENCES accounts ON DELETE CASCADE,
  entry_date  TEXT NOT NULL,                 -- local date YYYY-MM-DD
  body_enc    TEXT NOT NULL,                 -- JSON {items:[..3], note}
  created_at  INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  UNIQUE (account_id, entry_date)
);
CREATE TABLE thought_records (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL REFERENCES accounts ON DELETE CASCADE,
  body_enc    TEXT NOT NULL,                 -- JSON of the 7 columns
  mood_before INTEGER, mood_after INTEGER,   -- strongest mood 0..100, plain for a trend line
  created_at  INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX thought_by_account ON thought_records (account_id, created_at);
CREATE TABLE programmes (                  -- the 4-week programme (Q5); no text stored, only progress
  account_id  TEXT PRIMARY KEY REFERENCES accounts ON DELETE CASCADE,
  programme   TEXT NOT NULL DEFAULT 'start-4w@1',
  started_on  TEXT NOT NULL,                 -- local date YYYY-MM-DD; the week follows from it
  done_days   INTEGER NOT NULL DEFAULT 0,    -- bit mask of the 28 days' tasks ticked off
  finished_at INTEGER, stopped_at INTEGER
);
CREATE TABLE reminder_email (
  account_id   TEXT PRIMARY KEY REFERENCES accounts ON DELETE CASCADE,
  email_enc    TEXT NOT NULL,
  verified_at  INTEGER,                      -- null until the link in the confirm email is opened
  verify_hash  TEXT, verify_expires_at INTEGER,
  unsubscribe_hash TEXT NOT NULL             -- one-click unsubscribe link, no sign-in needed
);
CREATE TABLE reminders (
  id           TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL REFERENCES accounts ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('gratitude','checkin','big5_retake','programme','custom')),
  label        TEXT,                         -- custom only, short, shown in the email
  days         INTEGER NOT NULL DEFAULT 127, -- bit mask Mon..Sun (daily = 127)
  every_months INTEGER,                      -- big5_retake: 3
  time_local   TEXT NOT NULL,                -- 'HH:MM', 15-minute steps
  email        INTEGER NOT NULL DEFAULT 0,   -- 1 = send by email
  enabled      INTEGER NOT NULL DEFAULT 1,
  next_at      INTEGER,                      -- unix ms UTC, null when off
  last_sent_at INTEGER
);
CREATE INDEX reminders_due ON reminders (next_at) WHERE enabled = 1 AND email = 1;
CREATE TABLE lore_events (                  -- idempotency (eid) and replay guard (jti) for §5.7
  id TEXT PRIMARY KEY,                       -- 'eid:…' kept 30 days, 'jti:…' kept 10 minutes
  received_at INTEGER NOT NULL
);
```

- Free plan fit: a user writes a few rows a day; 100,000 writes/day and 5 GB are far away.
- `lore_events` holds only event and token IDs (no account ID) and is cleaned by the cron.
- Emails carry no journal content, only "Time for your gratitude journal" and a link.

## 4. Scoring and suggestions
- 50 items, shown 10 per page, order as in the IPIP administration (E, A, C, ES, I in turn). Scale 1–5.
- Score per trait: sum of 10 items (reverse-keyed items as 6 − answer) → 10–50 → `round((sum − 10) / 40 × 100)`.
- Bands: **low 0–39, middle 40–60, high 61–100**. These are positions on the scale, **not percentiles**: there
  are no norms for our users. Since R4a (§6.6) the bands only choose which text opens first; pages show a place between
  two described ends and never the words low / middle / high. A change since the last test in the same language and item
  set is named from 20 points (`realChange`, counted in answer steps).
- Traits named Extraversion, Agreeableness, Conscientiousness, Emotional stability, Intellect / imagination
  (IPIP's own names; "emotional stability" rather than "neuroticism").
- Suggestions: one text per trait and band (15 per language), each with strengths, growth ideas and a link to a
  Coach exercise. Drafts in `content/<lang>/big5-suggestions.md`, owner checks.
- HU and DE items: no published validated Hungarian or German version of the 50-item IPIP set was found
  (2026-11-29 search; for German see §6.6, finding 5 and Q21). They are Claude's translations, marked **"not scientifically validated"** on the test and
  results pages. Results from different languages are not compared.

## 5. Sign-in with the Lore Dungeon account (Lore Online contract v1.5 §13, approved 2026-11-29)
Lore Online owns the contract: `../lore-online/docs/protocol.md` §13 and `schemas/account/*.json`. Live since
2026-12-02 (Lore Online A1–A4 deployed); Coach's production client secret exists since 2026-12-03 (C10). Coach's side:

1. **Client `coach`, confidential.** Redirect `https://coach.loredungeon.com/auth/callback` (exact); events to
   `https://coach.loredungeon.com/api/lore-events`. The client secret comes from Lore Online later and is set by the
   owner as a Coach Worker secret (never in git, never in the browser).
2. **Sign-in:** Coach sends the browser to `GET https://online.loredungeon.com/v1/oauth/authorize` with
   `response_type=code`, `client_id=coach`, `redirect_uri`, `state`, `code_challenge` (S256), `lang`. Before the
   redirect, `state` and `code_verifier` go into a short-lived `HttpOnly; Secure; SameSite=Lax` cookie. The callback
   checks `iss`, compares `state` in constant time and uses it once, then POSTs (form) to `/v1/oauth/token` with
   `grant_type=authorization_code`, `code`, `redirect_uri`, `client_id`, `client_secret`, `code_verifier` →
   `{ id_token, token_type, expires_in }`.
3. **ID token checks, in the contract's order:** header exactly `alg ES256`, `typ JWT`, `kid` in the JWKS
   (`/.well-known/jwks.json`, cached 1 h, refetched at most once a minute on an unknown `kid`); signature;
   `iss` = `https://online.loredungeon.com`; `aud` = `coach`; no `event` claim; `iat − 60 ≤ now ≤ exp + 60`.
   Library: `jose`.
4. **What Coach gets:** `sub` (`u_…`, a per-app account ID: **all Coach data is keyed by it**), `name` (display only),
   `lang`, `idp`, `auth_time`, `sva`, `jti`. No tag, no email.
5. **Coach session:** 1 day (Lore Online's recommendation), then a silent `prompt=none` round trip; on
   `login_required` or `consent_required` Coach shows its sign-in page. Sessions started before the account's `sva`
   end.
6. **Sign-out:** Coach ends its session, then sends the browser to `/v1/oauth/logout?client_id=coach&post_logout_redirect_uri=…&state=…`
   (otherwise `prompt=none` would sign the next person on a shared computer back in).
7. **Events** (`POST /api/lore-events`, body a JWT with `typ lore-event+jwt`, `Content-Type: application/jwt`): same
   checks as the ID token, but with `typ lore-event+jwt` and an `event` claim present; seen `jti`s kept 10 minutes
   (replays refused); `eid` stored so repeats answer `2xx` at once.
   - `app.data_delete` and `account.deleted` → delete all Coach data for `sub` in one batch, then `2xx`.
   - `account.signed_out` → store `sva`, end Coach sessions started before it, `2xx`.
8. **Consent:** Lore Online's consent page covers the identity it hands over; Coach asks and stores its **own explicit
   consent** for the special-category data on first use. The DPIA (`docs/dpia.md`) and the Coach section for Lore
   Online's privacy policy (their A6) are Coach's to write (C11).

**Dev stub (until Lore Online is live):** with `DEV_AUTH=true` on a localhost host only, `/dev/oauth/authorize`
shows a "pick a test account" page and `/dev/oauth/token`, `/dev/jwks.json` and a "send test event" form issue
tokens and events in exactly the §13 format, signed with a local ES256 key. All checking code is the real code;
only the base URL and key differ. The stub refuses to start on any https host. When Lore Online has a local or
production endpoint, C10 switches to it.

## 6. Slices
Every slice: code + tests + docs, `npm run check` green, then an **independent review** by the `coach-reviewer`
agent (Opus, high effort, report-only; started by the `coach-review` skill in `.claude/`) against this plan, the
contract and the privacy rules; valid findings fixed in the slice, the review noted in §8. Commit, push and
deploy each wait for the owner's word (skills `coach-code`, `coach-ux`, `coach-review`, `coach-release`,
`coach-docs` in `.claude/skills/`, the same flow as Lore Bomber).

| Slice | Content | Needs |
|---|---|---|
| **C0** | Repo scaffold: Worker, Hono, D1 migration, layout, i18n (EN/HU/DE), CSP and headers, crisis box, `npm run check` | — |
| **C1** | Sign-in with the dev stub, token checks, sessions, sign out; first-use consent page; settings (language, time zone) | C0 |
| **C2** | My data: export (JSON + printable page) and delete Coach data; `/api/lore-events` (tested with stub-signed events); clean-up once an hour in the 15-minute cron (expired sessions, old `lore_events` rows) | C1 |
| **C3** | Big Five test, scoring, results page, history, "not validated" note for HU/DE | C1, items checked |
| **C4** | Suggestions on the results page, from `content/` (built by `tools/build-content.mjs`) | C3; the owner's check of the texts is a gate before C11, not before C4 (owner's choice) |
| **C5** | Gratitude journal (today, past days, edit, delete), encryption helper | C1 |
| **C6** | Thought record (7 columns, list, edit, delete, mood trend) | C5 |
| **C7** | "Your week" page (the check-in reminder's target) and the 4-week programme (start, today's task, tick off, stop), from `content/` | C3–C6, texts checked |
| **C8** | Reminders: settings page and `.ics` download | C1 |
| **C9** | Email reminders: confirm address, cron sender, one-click unsubscribe; programme day reminders | C8, email setup |
| **C10** | Real Lore Online sign-in and events (switch from the stub), client secret set | Lore Online A1–A4 live |
| **C10a** | Home, calendar, history and entry pages (§6.1): navigation, Today dashboard, month calendar, history with filters, read-only thought-record view with previous/next; nothing new stored | C10; added 2026-12-03 (owner) |
| **C11** | Go live: D1 `--jurisdiction eu`, `coach.loredungeon.com` route, secrets, `APP_ORIGIN` + http→https redirect, Workers Logs without headers, cookies or query strings (the callback URL carries `code`, email links carry tokens), `docs/operations.md`, `docs/dpia.md`, privacy section to Lore Online; owner test | C10, C10a |
| **C12** | Values (§6.2): pick 3–5 values from a list in `content/`, a line on what each means to you; a weekly "How much did I live by this?" 1–5 on the week page; Today and the weekly reminder lead to it | C11; `content/<lang>/values.md` checked; consent text v2 names values; **before deploy:** Lore Online publishes the updated Coach privacy section (v1-consent accounts: no notice needed, owner 2026-12-05); added 2026-12-05 (owner) |
| **C13** | Quarterly goals (§6.2): 1–3 goals a quarter, each tied to a value, with an if–then plan; a weekly progress check on the week page; an end-of-quarter review and carry-over; a new kind on Today, calendar and history | C12; added 2026-12-05 (owner) |
| **C14** | Personal shield (§6.2): a coat of arms built from your values, Big Five strengths, this quarter's goals and what you're proud of, with symbols, colours and your own motto; kept per quarter; print and SVG download | C12, C13, C3, C5; strengths texts checked; added 2026-12-05 (owner) |
| **R1** | Readings library (§6.4, §6.5): `/readings` by topic, one page per reading, a server-side search; signed in; the first articles; nothing new stored | C14; texts checked; added 2026-12-15 (owner) |
| **R2a** | Programmes engine (§6.5): several programmes at once, any length (6 weeks = 42 days), reminders that name their programme; the start programme moves over unchanged; nothing new about a person. Also the mindfulness programme's daily practices (moved from R2b while building: a real 42-day programme is needed to test the engine); before deploy: the owner checks those texts and the DPIA wording, Lore Online republishes the privacy line naming programmes in the plural | R1; added 2026-12-15 (owner) |
| **R2b** | Mindfulness in practice, 6 weeks (§6.5): the weekly catch-up (encrypted; the readings and practices came with R1 and R2a); privacy section and DPIA updated, Lore Online republishes before deploy | R2a; texts checked; added 2026-12-15 (owner) |
| **R3** | Boundaries with assertive communication, 6 weeks (§6.5): its readings and practices on the R2 engine and catch-up | R2b; texts checked; added 2026-12-15 (owner); **built 2026-12-17**, texts are drafts (§8) |
| **R4a** | Big Five results re-evaluated (§6.6): a place between two described ends instead of low / middle / high, all texts reachable, an honest comparison with the last test | Q18, Q20, Q21; pictures OK; planned 2026-12-22 (owner); **built 2026-12-22** (§8), German items kept as they are for now (Q21) |
| **R4b** | Know your Big Five, 6 weeks (§6.6): one trait a week, then putting it together; six readings, 42 practices | R4a; texts checked; planned 2026-12-22 (owner) |
| **R5** | Stress in everyday life, 6 weeks (§6.7): six readings, 42 practices on the R2 engine | R2b; Q22-Q25; texts checked; planned 2026-12-22 (owner) |
| **R6** | Emotions, name and handle them, 6 weeks (§6.8): six readings, 42 practices on the R2 engine | R2b; Q26-Q28; texts checked; planned and built 2026-12-22, reviewed, not deployed |
| **R7** | Focus and attention, 6 weeks (§6.9): six readings, 42 practices on the R2 engine | R2b; Q29-Q31; texts checked; planned 2026-12-23 (owner); **built and reviewed 2026-12-23, not deployed** |

### 6.1 C10a: home, calendar, history and entry pages
Asked by the owner on 2026-12-03 after a UX review: today's home is a row of seven buttons, with nothing about
what is done, due or coming up, and entries can only be found through each tool's own list. Design agreed from a
working trial (scratchpad copy of 52c5add with sample data; Figma file "Lore Dungeon Coach: Home, calendar, history
(UX proposal)" for the first drafts). **Nothing new is stored** and there is no migration: every page reads the
tables that exist and decrypts in memory, as "Your week" does.

- **Navigation** (`Layout`): a top bar with Today · Calendar · History · Tools ▾ (journal, thought record,
  programme, Big Five test, results, your week, reminders), "+ New" ▾ and an account menu (Settings, Reminders,
  My data, Sign out). Menus are `<details>`, so they work without JavaScript; a small first-party script may close
  an open menu on a click outside or Esc. Below 720px: a tab bar at the bottom (Today, Calendar, New, History,
  More) and two plain pages, `/new` and `/more`; the language switch moves to `/more` on phones.
- **Activity data** (`src/activity.ts`): `activities(from, to, kinds?)` (gratitude entries, thought records, Big
  Five tests, ticked programme days, by local date in the account's time zone, newest first) and
  `planned(from, to)` (each enabled reminder's days and time; the retake on its date; programme reminders only
  while the programme runs). Read limits per query. Counts per type by `COUNT(*)`, without decrypting everything.
- **Today** (`/` signed in): greeting and date; a "Today" checklist (today's programme step, gratitude, a thought
  record written today, the Big Five test when never taken or the retake is due within 7 days) with "n of m done";
  start buttons; this week as a strip with a dot for each kind (filled: done, ring: planned; each day links to the
  calendar); recent entries (5); coming up (the next time of each reminder); the latest Big Five bars.
- **Calendar** (`/calendar?month=YYYY-MM&day=YYYY-MM-DD`): a month grid (a real `<table>`; labels on desktop, dots
  on phones; every day a link with its summary in words) and a panel for the chosen day: done, planned, "Write
  gratitude for this day" (past days and today), "New thought record". Daily reminders show only in the panel.
  Month · Week · List switch: Week is "Your week", List is History.
- **History** (`/history?type=&month=&to=`): filters by type with counts and by month (plain links, so they work
  without JS and can be bookmarked); grouped by month and day; the last 90 days, "Show older entries" for 90 more;
  "Download my data" links to My data.
- **Entry views:** `/thoughts/:id` becomes a read-only view: breadcrumb (History › Thought records › date), Older /
  Newer with "n of m" (paging key `created_at, id`, as the list), each feeling's strength before and after as bars
  (columns 2 and 7), the other columns as cards, Edit and Delete, the same day's other entries, the account's
  thought-record average. Editing moves to `/thoughts/:id/edit`; a save returns to the view; an interrupted save
  returns to the edit form. Gratitude days and Big Five results get the breadcrumb and Older / Newer too.
- **Rules kept:** the crisis box on Today, Calendar, History and every entry view (they show entry text); only ids,
  dates and the fixed filter keys in URLs; nothing new in logs; CSP unchanged (bar widths are classes in the
  stylesheet, not inline styles); EN/HU/DE for every new string, dates through `Intl` in the page's language;
  `STYLESHEET_PATH` bumped. New tokens `--surface`, `--accent-soft` and one colour per kind (journal, thought,
  test, programme, reminder) in light and dark, each at least 3:1 against the surface for dots and 4.5:1 where it
  is text.
- **Tests:** the activity loader across time zones and midnight, unreadable rows, another account's rows never
  shown, programme days after a stop; planned items for each reminder kind; each page signed out (sign-in
  redirect) and signed in, with the crisis box; filter and date parameters checked (bad values fall back);
  Older / Newer with two records in the same millisecond; the edit route move (save, interrupted save, delete).
- **Checks:** desktop and phone (375px), light and dark, EN and DE, keyboard only; the owner checks the HU/DE
  wording as with `content/`. Not in C10a: a week view of its own, filters on the calendar, search.

C0–C9 can be built before Lore Online's sign-in exists. The landing page at loredungeon.com stays "coming soon"
until C11.


### 6.2 C12–C14: values, quarterly goals and the personal shield
Asked by the owner on 2026-12-05 ("tooling for self-awareness"; "values and maybe goals and goal settings for a
quarter and track it"; the self-awareness coat of arms), after a comparison of options in the session. Planned, not
started. They build on each other: values give goals their reason, and the shield shows both.

Background, so the texts stay honest: the personal coat of arms is a widely used reflection exercise from values
clarification (schools, coaching, therapy worksheets), not a validated test. Goals that fit a person's own values,
combined with if–then plans ("implementation intentions"), made more progress in studies (Koestner et al. 2002);
fewer goals at once work better. Coach promises none of this to the user.

**Shared rules (all three):** every free-text field encrypted with `COACH_DATA_KEY`; every new table keyed by
`account_id` with `ON DELETE CASCADE`, in `ACCOUNT_TABLES`, in the export (JSON and printable) and the delete; a
migration per slice, append-only; the crisis box on every new page (they ask about one's life); fixed keys and ids
only in URLs; EN/HU/DE for every string, longer texts in `content/` for the owner; a `hint.*` line and a Tools-menu
entry for each tool; `docs/dpia.md` and `docs/privacy-coach.md` updated in the same slice (new data, same purpose,
no new processor); nothing goes to Lore Online, the game or logs. Wording: these are the person's own values and
goals; no "failed", no scores of a person's worth, no streak pressure.

**C12 Values**
- `content/<lang>/values.md`: about 30 values, each a word and one plain line (family, honesty, growth, freedom,
  health, kindness, courage, curiosity, security, creativity…), built into `src/generated/` like the suggestions.
- `/values`: pick 3–5 (tick boxes, order by "most important"), and for each an optional line "What it means to me"
  (up to 200 characters). Up to 2 values of one's own (name encrypted) (Q7). Change any time.
- Weekly check: "How much did I live by this lately?" 1–5 for each value, once per week (Monday-based, the
  account's time zone), on the week page and on `/values`; a small trend per value (last 12 weeks), no totals.
- Today: "Weekly values check" when not done this week. The existing weekly check-in reminder (Q3) opens the week
  page, which now holds the check; no new reminder kind.
- Tables (migration 0004): `value_choices` (account, slot = a list key or `own1`/`own2`, rank, encrypted JSON
  {note, name}, times) and `value_checks` (account, week = local Monday, slot, 1–5, time of the last save). Calendar and history: the weekly check as an entry of a new kind (one colour token).

**C13 Quarterly goals**
- Quarters are calendar quarters in the account's time zone (Q8); goals can be set any day of the quarter.
- `/goals`: this quarter's 1–3 goals (a hard cap) with progress bars; add, edit, delete. A goal has: what
  (up to 120 characters), the values it serves (up to 3 of the person's values, or none; one until 2026-12-13), why (optional), and an if–then
  plan in two fields "If…" / "then I…" (all encrypted). Progress is the person's own 0–100% in steps of 10 (Q9).
- Weekly check: progress and one optional line per goal, on the week page next to the values check; Today shows it
  when not done this week.
- Review: from 14 days before the quarter ends (and after it), Today and `/goals` offer "Review your quarter": for
  each goal, how it went (done / partly / not this time), what helped (optional), and keep, change or let go; "keep"
  and "change" copy the goal into the next quarter. Past quarters stay readable at `/goals?q=YYYY-Qn`.
- Reminders: a "quarter review" item in the reminders list (email and `.ics`), 7 days before the quarter ends.
- Tables: `goals` (id, account, quarter, values as slots separated by spaces, texts encrypted, outcome, review texts encrypted, times) and
  `goal_checks` (account, goal, week, progress, note encrypted). Calendar and history show checks and reviews.

**C14 Personal shield**
- `/shield`: a shield in four parts and a motto, filled from what exists, each part with a symbol and a colour
  the person picks:
  - **My values:** the top 3 values.
  - **My strengths:** one positive line for each Big Five trait from the latest test, from
    `content/<lang>/strengths.md`; both ends of each scale are worded as strengths (e.g. low extraversion:
    "You recharge in quiet and listen well"); never a judgement. Empty with a "Take the test" link if no test.
  - **This quarter:** the goals' titles.
  - **What I'm proud of:** up to 3 lines of one's own, with a "pick from my journal" list of this quarter's
    entries to copy from (Q11).
  - **Motto:** one's own words, up to 60 characters (encrypted).
- Symbols: a small set (about 30) of Coach's own SVG icons drawn in the repository, inline in the page (the CSP
  stays as it is), chosen with radio buttons, so it works without JavaScript (Q10). Colours: 5–6 heraldic tinctures
  as tokens, readable in light and dark.
- "Keep this quarter's shield" saves a frozen copy (encrypted JSON) so past shields can be looked back on; one per
  quarter, the latest kept wins.
- Print view and an SVG download made by the Worker (no canvas, no third-party fonts).
- The shield is never shown in Lore Online or the game (Coach data stays in Coach); a later link would be an
  opt-in of its own, with its own DPIA change.
- Tables: `shield` (account, symbols and colours, motto and proud lines encrypted, times) and `shield_snapshots`
  (account, quarter, data encrypted, time).

**Tests (each slice):** caps (5 values, 2 own, 3 goals) refused with a message; one check per week, the week in
the account's time zone across midnight and a time-zone change; another account's rows never shown; encrypted
columns hold no plain text; export and delete include the new tables (the `ACCOUNT_TABLES` test); every page signed
out and signed in, with the crisis box; quarter edges (31 March 23:30 local); carry-over copies only "keep" and
"change"; the shield with no test, no goals or no values; the SVG download escapes the person's text.

**Checks:** desktop and phone (375px), light and dark, EN and DE, keyboard only; pictures first for the shield
(`coach-ux`, a trial copy) before it is built.

### 6.3 Ideas for later (captured, not planned)

| Idea | From | What it would touch |
|---|---|---|
| **A goal tied to several values** (built 2026-12-13, see §8; was: one value or none) | owner, 2026-12-13: "the goal can connect to multiple values would be nice if we can bind more" | Built without a new table: `goals.value_slot` holds up to 3 slots separated by spaces (no migration; carry-over copies them). The goal form picks values as tags; removing or renaming an own value takes out only that slot. Shown on the goals page and the quarter review; the export lists `values`. Not shown on the values page or the shield (goal titles only, as before) |
| **Separate "What I'm proud of" from the shield edit** (option 1 built 2026-12-13, see §8) | owner, 2026-12-13: "separate the whole shield edit and what I am proud of" | Three options, from small to big. (1) Two edit pages: `/shield/edit` keeps symbols, colours and motto; a new page holds the 3 proud lines and the gratitude pick, with its own button on the shield's proud part. Same `shield` table, no migration, no privacy change. (2) Proud moments as a running, dated list of their own (like gratitude), with up to 3 picked for the shield each quarter: new table and migration, calendar and history, privacy section and DPIA updated, so Lore Online republishes the policy. (3) "Add to what I'm proud of" buttons on a gratitude entry, a goal's quarter review ("done") and the programme's last day; works with (1) or (2). Coach session's suggestion: (1) first, (3) later, (2) only if proud should become a habit of its own. Before-and-after pictures first (`coach-ux`) |
| **Next topic programmes** (picked 2026-12-18; Know your Big Five planned 2026-12-22 as R4, §6.6; Stress in everyday life planned the same day as R5, §6.7; Emotions planned the same day as R6, §6.8; Focus and attention planned 2026-12-23 as R7, §6.9) | owner, 2026-12-18, from a brainstorm: "Know your big five - is good", "Stress in everyday life - is good", "Emotion: Name handle: is good", "Focus and attention is also good capture it" | Each like R3: six readings EN/HU/DE (Claude drafts, owner checks), a 6-week programme with a small daily practice, the weekly catch-up. **Know your Big Five:** one week per trait, then putting it together (strengths, blind spots, situations that fit); links to the test results, suggestions and shield strengths; positions on a scale, never a diagnosis. **Stress in everyday life:** stress signals, the body (breath, movement), worry time, what you can control, rest, a personal stress plan; says it is not treatment for burnout or anxiety. **Emotions: name and handle them:** naming feelings, body signals, urges vs actions, anger, sadness, asking for support; links to the thought record's mood ratings; not treatment. **Focus and attention:** distraction, single-tasking, phone habits, deep-work blocks, breaks, review; pairs with mindfulness. Not picked from the brainstorm: thinking traps, gratitude that lasts, living your values, habits, self-compassion, sleep, communication, procrastination, resilience, and readings-only pieces (glossary, using Coach well, when to get professional help). Open: the order, and whether Big Five weeks follow the test's trait order. Replaces the §6.4 "Topics after these" list for now |
| **Readings: short articles on Coach's topics** (refined 2026-12-15, see §6.4) | owner, 2026-12-13: "add idea of contents or readings, how to store and search on the site readings and so many topics deserves more description and article" | **What:** a "Readings" library of short articles (for example what each Big Five trait means, why gratitude works, thinking traps and the thought record, values, if–then plans, habits), in EN/HU/DE, drafted by Claude and checked by the owner like the rest of `content/`. **Storage (suggested):** Markdown files in `content/<lang>/readings/*.md` with a small header (title, topics, summary, sources), built into `src/generated/` by `npm run build:content` like suggestions and programme: versioned in git, reviewed, no admin page, no database. A D1 table with an admin editor only if someone other than the owner should write. **Search (suggested):** on the server, over the built texts (title, topics, body) with a form that works without JavaScript; topic pages as lists. Enough for tens to a few hundred articles; Pagefind or similar only if it grows. **Links in:** "Read more" from Big Five suggestions, programme tasks, values, goals, the thought record and Help. **Privacy:** articles are not personal data; what someone reads or searches is not stored or logged (query strings are already redacted in logs); "save for later" or "read" marks would be personal data and need the privacy section. **Rules:** own texts, or sources with a licence that allows it, cited; "not therapy" stays; HU/DE follow the EN. Could later share texts with the Lore Dungeon book shop's planned workbooks. **First topics (owner, 2026-12-14):** "Mindfulness in practice" and "Boundaries: setting them with assertive communication in practice", with readings in both areas, sliced into a programme with a weekly catch-up on them (owner: "would be nice to have articles readings in these areas and can be sliced in program and catchup weekly on that"). Suggested shape, not decided: each topic as a series of short readings (one a week, each with one small practice for the week, e.g. a 3-minute breathing pause, or saying no once with an "I" sentence), offered as a guided programme like the 4-week one, and a weekly look-back ("Your week") that asks how the practice went. Care points: mindfulness texts say it is not a treatment and may not suit everyone (e.g. after trauma, stop if it distresses you; crisis box on those pages); boundaries texts stay about one's own words and limits, not about handling abuse (point to help for that). Open: which topics first beyond these two, article length, who writes, how many weeks per topic, whether a person can run a topic programme next to the 4-week one, and whether the weekly practice answers are stored (personal data, privacy section). |

### 6.4 Readings and topic programmes (refined 2026-12-15; slices in §6.5)

The owner's Q&A of 2026-12-15 (raw note `Coach.md`, "Q&A 2026-12-15"), from the §6.3 Readings idea and the owner's
2026-12-14 topics. Answers in the owner's choice; the "why" and "needs" are the Coach session's.

| Topic | Decision |
|---|---|
| Readings library | A Readings page with topics and a search, **signed in only** (after Coach consent); programmes link to the same articles |
| One reading | 3–5 minutes (about 500–800 words): one idea, an example, the practice |
| Topic programme shape | **6 weeks**; each week opens with a reading, a small practice each day (5–10 minutes), a catch-up at the end of the week |
| Programmes at once | **Several at once**: the 4-week start programme and topic programmes can run in parallel |
| Weekly catch-up | 2–3 short answers (how did the practice go, what helped, what next), **stored encrypted** like journal entries, in history and My data |
| First topics | Mindfulness in practice; boundaries set with assertive communication in practice |
| Topics after these | Big Five traits; gratitude and thinking traps; self-compassion and stress (values and habits not picked) |
| Writing | Claude drafts in EN, HU/DE from it, the owner checks, like the rest of `content/`; own texts with a short "Based on" list of sources, no copied text |
| Order | R1 Readings library and search with the first articles; R2 several programmes at once + mindfulness (6 weeks) + catch-ups; R3 boundaries |

**What it needs (checked against the code 2026-12-15):**
- **Programmes table:** `programmes` has `account_id` as its primary key, so one programme per person today. Several at
  once needs a migration (key `(account_id, programme)`), and every query in `src/programme.tsx`, Today, the calendar,
  My data and the export that assumes one row.
- **Day ticks:** `done_days` is a bit mask read with JavaScript's 32-bit `>>>`/`&`; 6 weeks is 42 days, past 32. Use
  two masks, a per-week column, or `BigInt` (the D1 integer holds 64 bits).
- **Programme texts:** `src/programme-data.ts` fixes `WEEKS = 4` and one `PROGRAMME_ID`; topic programmes need a
  per-programme length and texts (`content/<lang>/programmes/<id>.md`, built like today's file). The existing
  `start-4w@1` ticks stay valid.
- **Reminders:** the `programme` reminder kind does not say which programme; with several at once it needs to (a column
  or a kind per programme, so a migration that rebuilds `reminders` again, as C13 did).
- **Catch-ups:** a new table keyed by `account_id` (`ON DELETE CASCADE`), answers encrypted (new purpose), in
  `ACCOUNT_TABLES`, export, the printable page, delete, history and the calendar. New personal data: the privacy
  section and `docs/dpia.md` change, Lore Online republishes the policy before deploy (as for C12–C14).
- **Readings:** Markdown in `content/<lang>/readings/*.md` with a small header (title, topics, summary, minutes,
  "Based on"), built into `src/generated/` by `npm run build:content`; pages `/readings`, `/readings/<topic>`,
  `/readings/<slug>`; search on the server over the built texts of the reader's language (a GET form; query strings are
  already redacted in logs). What someone reads or searches is not stored. Signed in, so they sit behind the same
  session check as the tools.
- **Care:** the crisis box on reading, programme and catch-up pages. Mindfulness texts say it is not a treatment and
  may not suit everyone (after trauma, stop if it distresses you, talk to a professional); boundaries texts stay about
  one's own words and limits and point to help for abuse instead of handling it.

**Still open:** the six weekly themes of each topic; which articles R1 starts with (suggested: the six mindfulness
readings and a short "about Readings" page, so R2 only adds the daily practices); the exact catch-up questions; how
Today shows two programmes; whether a finished topic can be run again (a new run, old catch-ups kept); whether the
start programme's days link to readings; reading time per language (DE runs longer).

### 6.5 R1–R3: Readings, the programmes engine, mindfulness and boundaries (planned 2026-12-15)
Asked by the owner on 2026-12-15 ("Plan R1–R3"), from the decisions in §6.4. Planned, not started. The owner's order is
library, mindfulness, boundaries; R2 is split in two (R2a, R2b) because it is the largest change since C13: R2a
changes how programmes are stored without new personal data, R2b adds the catch-ups, which are new personal data and
need Lore Online's policy update. Each part is reviewed on its own.

**Shared rules (all):** the rules of §6.2 (encrypted free text, `account_id` keys with `ON DELETE CASCADE`,
`ACCOUNT_TABLES`, export and delete, a migration per slice, the crisis box, EN/HU/DE, fixed keys in URLs, nothing to
Lore Online or logs). Texts live in `content/`, drafted by Claude, checked by the owner before the slice's deploy, each
reading with a "Based on" list (own words, no copied text). Wording: practice, not performance; no streaks, no "you
missed"; a skipped day is fine.

**R1 Readings library**
- Content: `content/<lang>/readings/<slug>.md`, a header (title, topic, summary, minutes, based on) and the text;
  built into `src/generated/readings.json` by `npm run build:content`, with the source hash test like the other texts.
  Slugs are English and fixed once live; a reading's HU/DE files share its slug.
- Pages: `/readings` (topics, each with its readings and minutes), `/readings/topic/<topic>`, `/readings/<slug>`
  (text, "Based on", links to the topic's other readings), a Tools-menu entry and a `hint.readings` line.
- Search: a GET form on `/readings` (`?q=`), case-insensitive over title, summary and text of the reader's language,
  title hits first; works without JavaScript; at most 50 results. Query strings are already redacted in logs; the
  search is not stored. Fine for a few hundred readings; a real index only if it grows past that.
- Signed in and consented, like the tools; the crisis box on every reading page (they touch mood and stress).
- First articles (Q12): the six mindfulness readings and a short "About Readings" page (what they are, not therapy).
- Not stored: what someone opened or searched. No "read" marks or bookmarks (they would be personal data).
- No migration, no privacy change (no new data, same processor).

**R2a Programmes engine**
- Migration: rebuild `programmes` with the key `(account_id, programme)` (copy rows, keep `start-4w@1` runs and their
  ticks); add a nullable `programme` column to `reminders` (`ALTER TABLE ... ADD COLUMN`, so no rebuild), filled with
  `start-4w@1` for existing programme reminders.
- Day ticks: up to 42 days; read with arithmetic (`Math.floor(mask / 2 ** (day - 1)) % 2`), not JavaScript's 32-bit
  `>>>`/`&` (2^42 fits exactly in a JS number; SQLite's `|` and `&` are 64-bit). A test on day 33 and day 42.
- Texts: `content/<lang>/programmes/<id>.md` with its weeks and days, built like `programme.md` (which moves there as
  `start-4w`); `src/programme-data.ts` gives each programme its id, length and texts.
- Pages: `/programme` lists running and available programmes; `/programme/<id>` is today's page per programme (the
  start programme's address keeps working). Several at once; each can be stopped on its own.
- Today (Q14): one row per running programme ("Mindfulness, day 9: …"); calendar, history, "Your week", My data and the
  export show which programme a tick belongs to.
- Reminders: a programme reminder names its programme; the reminder form offers every programme (built: a reminder for a programme that isn't running stays silent, and the form says so); the cron
  and the `.ics` file name it.
- Run again (Q15): a finished or stopped programme can start again; the run's ticks reset (as today); R2b's catch-ups
  stay, dated.
- Nothing new about a person (which programme someone runs is already stored), so no privacy change; the DPIA line on
  programmes says "programmes" in the plural.

**R2b Mindfulness in practice, 6 weeks**
- Content: `content/<lang>/programmes/mindful-6w.md`: six weekly themes (Q16), each opening with its R1 reading and
  seven short daily practices (3–10 minutes). Care text at the start: not a treatment; if it brings up distress, stop
  and talk to someone; after trauma, with a professional.
- Weekly catch-up (Q13): at the end of each week, three optional short answers (how did the practice go, what helped,
  what to try next), each up to 500 characters. New table `programme_catchups` (`account_id`, `programme`, run start
  date, week, `body_enc`, times), key `(account_id, programme, run_started_on, week)`, encrypted (purpose
  `catchup`); edit and delete; in history, the calendar, "Your week", My data, the export and the delete.
- Privacy: new personal data, same purpose and processor. `docs/privacy-coach.md` and `docs/dpia.md` updated in the
  slice; Lore Online publishes the updated Coach section (EN from Coach, HU/DE checked by Coach) before deploy, as for
  C12–C14. Consent text: v2 accounts already agreed to journals and goals; whether catch-ups need a consent notice is
  the owner's call at review (C12's answer was no notice for the same purpose).

**R3 Boundaries with assertive communication, 6 weeks**
- Content only on the R2 engine: `content/<lang>/readings/` (six readings) and `content/<lang>/programmes/boundaries-6w.md`
  (Q16). Care text: about one's own words and limits with everyday people; if someone hurts, threatens or controls
  you, that is not a communication problem: links to help (the crisis box and Help). No new data, no privacy change.

**Size:** R1 about the size of C12 plus 7 readings × 3 languages; R2a the largest code change (14 files read or write
programmes today: `programme.tsx`, `activity.ts`, `today.tsx`, `calendar.tsx`, `week.tsx`, `reminders.tsx`,
`reminder-kinds.ts`, `schedule.ts`, `mail-cron.ts`, `data.ts`, `mydata.tsx`, `ui.tsx`, `programme-data.ts`, the build
tool); R2b like C13; R3 mostly text (6 readings and 42 practices × 3 languages).

### 6.6 R4: the Big Five results re-evaluated, and "Know your Big Five" (planned 2026-12-22; R4a built the same day)

Owner, 2026-12-22: "plan Know your Big Five and please reevaluate the results as there are not so many people we can
do that". Two slices: **R4a** changes how results are shown, **R4b** adds the programme that builds on it.

**What the re-evaluation found**

| # | Finding | Evidence |
|---|---|---|
| 1 | **Scoring looks right.** 10 items per trait, reverse-keyed items turned round, 0-100. All 50 keys match IPIP's own key (compared 2026-12-22) | `src/big5.ts`, `content/big5-items.json`; ipip.ori.org, "New IPIP 50-item scale" |
| 2 | **"low / middle / high" sounds like a comparison with other people, and it isn't one.** In the one published table found for this 50-item test, converted to our scale, the average is not 50: Extraversion 51, Agreeableness 66, Conscientiousness 60, Emotional stability 44, Intellect 63. With our limits about 67% would read "high" and 1% "low" on Agreeableness (Intellect 56% / 3%; Emotional stability 18% / 40%) | Zheng, Goldberg et al. 2008, table 6 (N = 633, internet sample in China, mean age 23). Shares assume a normal spread. Not a norm for our users: it only shows the pattern |
| 3 | **Norms are not the fix.** IPIP publishes none, calls ready-made norms often misleading, and advises showing the place on the whole scale instead of putting people in groups. We have too few users for norms of our own | ipip.ori.org, "Interpreting Individual IPIP Scale Scores" |
| 4 | **Small changes between two tests are noise.** One score is uncertain by about 4-9 points, so two tests must differ by about 11-25 (depending on the trait) before it says much. 20 is a compromise: a named change can still be noise. The reminder "see what has changed" promises too much | reliabilities .69-.87 in the same paper; own calculation |
| 5 | **German: a published translation exists.** IPIP hosts the 50 items in German (Ostendorf; Bielefeld group), and a study with 236 people reports nearly the same five factors as in the US. §4's "no published version found" is out of date for DE. Not yet known: whether that study used this exact text, and the terms for reusing it | ipip.ori.org German page and translations page; the study was seen only as a search summary, not read |
| 6 | **Hungarian: still nothing validated.** IPIP lists two Hungarian translation projects, neither with results | ipip.ori.org translations page |

**R4a: results re-evaluated** (code and texts; no migration, no new data, no privacy change)
- Each trait shows its place **between two described ends** instead of a verdict: for example "quiet and reserved" to
  "outgoing and talkative". The words low / middle / high go; the text under the bar says "nearer to ...", "in between"
  or "nearer to ...". Both ends worded kindly, as in the shield strengths.
- **Limits stay 39 / 60** (Q6). The texts describe what someone said about themselves, so a fixed place on the scale
  fits them. The limits only choose which text opens first.
- **"Other descriptions"** on each trait opens the two other texts, for anyone close to a limit or who doesn't
  recognise themselves.
- One line on Agreeableness and Intellect: in one study people on average placed themselves nearer to that end. Only these two:
  their averages are above 60 (66 and 63; Conscientiousness is at 60).
- **Compared with last time**, same language and item set only: under 20 points "about the same as last time"; from
  20 points "moved towards ...". The reminder and the results note stop promising change after three months.
- **Existing results** change by themselves: the text is chosen when the page opens, scores and answers stay as they
  are. Kept shields stay frozen.
- Places: results page and list, Today's bars, `results.*` and `reminders.what.big5_retake` texts, the note in
  `content/<lang>/big5-suggestions.md`, §4, `docs/dpia.md` where it describes the results. The export keeps its shape.
- **German items (Q21):** only if the terms and the study check out. Then the German set gets its own id
  (`ipip-bfm-50-de@2`) and old German results are not compared with new ones. DE stays "not validated" until the
  study has been read.

*Done when:* no page says low / middle / high for a trait; all 15 texts can be reached; the comparison is tested at
19 and 20 points, across languages and with one result only; a result stored before the change opens; EN/HU/DE, phone
and desktop, light and dark checked in the browser; before-and-after pictures shown to the owner first (`coach-ux`).

**R4b: Know your Big Five, 6 weeks** (content on the R2 engine, like R3; programme `bigfive-6w@1`, readings topic
`bigfive`)

| Week | Theme (Q19) | Reading | Practice idea |
|---|---|---|---|
| 1 | Extraversion: where your energy comes from | `big5-extraversion` | notice what charges and drains you; plan one of each |
| 2 | Agreeableness: you and other people's needs | `big5-agreeableness` | one kind yes, one kind no |
| 3 | Conscientiousness: order, plans and letting go | `big5-conscientiousness` | one small structure, or one "good enough" |
| 4 | Emotional stability: how strongly feelings land | `big5-stability` | early stress signals, what steadies you |
| 5 | Intellect / imagination: ideas and the practical | `big5-intellect` | one new thing, one question without a goal |
| 6 | Putting it together: your profile in real life | `big5-together` | strengths, a blind spot, situations that fit; one habit to keep |

- **Each reading:** 3-5 minutes; what the trait is and isn't, how both ends look on a good and a bad day, an example,
  a practice, "Based on" sources that are checked before use. Week 6 covers how one person acts differently in
  different situations. A drawing for weeks 1 and 6.
- **Same texts for everyone:** nothing is chosen from a person's scores, so no new personal data. Each week has a task
  "look at this trait in your results"; people without a result are pointed to the test in week 1.
- **Links (Q17):** each trait on the results page gets "Read more" to its reading; the last page of results offers the
  programme.
- **Care:** no trait is good or bad, never a diagnosis, never a reason to judge someone else or to pick people for a
  job. Week 4 says that long-lasting low mood or worry is a reason to talk to a doctor or psychologist. Crisis box on
  every page. The programme doesn't end with a new test: six weeks later mostly shows noise (finding 4).
- Needs: three lists (`PROGRAMMES`, `FIGURES`, `topics.md`), the three `programme.*` texts, 6 readings and 42 practices
  × 3 languages, the same tests as R3.

*Done when:* both ends of each trait get equal space and kind wording in all three languages; day 1 names its reading
and minutes; the owner has checked the texts; reviewed.

**Order:** R4a first, because the readings use its words for the two ends. R4a can go live alone. Size: R4a small to
medium, R4b like R3.

### 6.7 R5: Stress in everyday life (planned 2026-12-22)

Owner, 2026-12-22: "Everyday stress", picked from the three topics left in §6.3. Content on the R2 engine, like R3 and
R4b: programme `stress-6w@1`, readings topic `stress`, six readings and 42 practices in EN/HU/DE. No migration, no new
data, no privacy change.

| Week | Theme (Q22) | Reading | Practice idea | New compared with what Coach has |
|---|---|---|---|---|
| 1 | What stress is, and what sets it off | `stress-what` | a short stress log: what happened, what my body did, what I did next | Signs are already in `big5-stability`; this week is about triggers and load |
| 2 | Calming the body: breath and movement | `stress-body` | slower breathing for a few minutes; a short walk | Mindfulness notices the breath; here it is slowed on purpose, and moving is added |
| 3 | Worry time | `stress-worry` | write worries down, come back to them at a fixed time, choose one next step | Mindfulness lets thoughts pass; here they get a place and a step |
| 4 | What you can and can't change | `stress-control` | sort one problem into "I can act" and "I can't change this now"; one step, or one way to look after yourself | New |
| 5 | Breaks and real rest | `stress-rest` | short breaks; one evening hour without work; something you enjoy | New |
| 6 | People, and your own stress plan | `stress-plan` | ask one person for something small; write the plan: my signs, what helps, who I call | New; ends in something to keep |

- **Each reading:** about 3 minutes (4 at most), in the shape of the others: the idea, an example, a practice, "Based on".
- **Links:** every day opens the week's reading, except one day in week 3 (the thought record) and one in week 6 (a
  reminder for the habit to keep), Q23.
- **The stress plan (Q24)** is written on paper, or in week 6's catch-up, which is already encrypted, exported and
  deleted with the rest. No new form and no new table.
- **Care:** the welcome says that this is not treatment for burnout, anxiety or depression; the readings say "not therapy"
  (week 6: "a plan is not a treatment").
  Low, anxious or exhausted for more than two weeks, or daily life suffers: talk to a doctor or psychologist. Chest pain
  or trouble breathing is never "just stress": get medical help at once. Breathing exercises: stop if dizzy or
  uneasy, breathe normally; no breath holding. Movement: only what suits your health, and not through exhaustion or
  pain. Stress that comes from being hurt, threatened or overworked by others is
  not the reader's failure to relax: the texts say so and point to help, also in
  weeks 3 and 4: being hurt or threatened is not a worry to postpone or something to accept. Thoughts of harming
  yourself: 112 or the local emergency number, and findahelpline.com, in all three languages; crisis box on every page.
- **Drawings:** two, for week 1 and week 4, made with Fable when it has budget. The slice may ship without them (Q25).

- **Practices are everyday suggestions, not tested treatments.** The studies below support the ideas, not our exact
  exercises; no text says a practice was shown to work.

**What the sources say** (abstracts read 2026-12-22 unless noted; no full papers; the readings may not claim more than this)

| Week | Source | What it supports, and its limit |
|---|---|---|
| 1 | McEwen 2007, Physiol Rev 87(3), 873-904 (replaces McEwen 1998, which has no full abstract) | The stress response protects in the short run; chronic stress leads over time to wear and tear |
| 2 | Fincham et al. 2023, Scientific Reports 13, 432 | Breathing exercises went with less self-reported stress (12 trials, 785 people; small to medium). The authors warn about hype and study quality |
| 2 | Singh et al. 2023, Br J Sports Med 57(18), 1203-1209 | Physical activity eased distress, anxiety and low mood compared with usual care (97 reviews); most of those reviews were rated very low quality |
| 3 | McGowan & Behar 2013, Behavior Modification 37(1), 90-112 | Two weeks of a fixed 30-minute worry period: less worry, anxiety and insomnia, in 53 people who worry a lot |
| 3 | Versluis et al. 2016, Br J Health Psychol 21(2), 318-335 | **No effect** on worry or on health complaints in a larger online trial; people found postponing hard. So the reading says "the findings are mixed: it may suit you or not" |
| 4 | Cheng et al. 2014, Psychol Bull 140(6), 1582-1607 | People who fit their way of coping to the situation tend to do better (small to moderate link, not proof of cause) |
| 5 | Albulescu et al. 2022, PLoS ONE 17(8), e0272460 | Breaks of up to ten minutes: a little more energy, a little less tired; no clear gain in performance |
| 5 | Sonnentag & Fritz 2007, J Occup Health Psychol 12(3), 204-221 | Four kinds of recovery: switching off, relaxing, learning something, deciding for yourself |
| 6 | Cohen & Wills 1985, Psychol Bull 98(2), 310-357 | Belonging to a network goes with feeling better in general; knowing that help is there goes with coping better in hard times |
| 6 | WHO, ICD-11 page on burn-out, 2019 | Burn-out is about work and not classed as a medical condition; used so the text doesn't diagnose |

*Done when:* all texts exist in three languages with equal structure; no claim goes past the table; day 1 of each week
names its reading and minutes; the same tests as R4b, plus the two
tool days (Q23); checked in the browser (phone and desktop, light and dark);
reviewed. The owner checks the texts before any deploy.

**Deploy:** it lands on `main` on top of R4b, so a deploy ships both unless they are split first.
**Size:** like R4b, mostly text.

### 6.8 R6: Emotions, name and handle them (planned 2026-12-22)

Owner, 2026-12-22: "Plan Emotions". Content on the R2 engine, like R3-R5: programme `emotions-6w@1`, readings topic
`emotions`, six readings and 42 practices in EN/HU/DE. No migration, no new data, no privacy change.

| Week | Theme (Q26) | Reading | Practice idea | New compared with what Coach has |
|---|---|---|---|---|
| 1 | Finding the right word | `emo-name` | one exact word instead of "bad"; where it sits in the body; how strong, 0-100 | Naming is mentioned in `mindful-pause` and `big5-stability`; here it is practised, with a word list. Body signals (`mindful-body`, `bound-needs`, `stress-what`) get one part of this week, not a week |
| 2 | A feeling is not an order | `emo-urge` | notice the urge ("I want to ..."), wait, choose; let the feeling be there without judging it | `mindful-pause` has the pause; here: feeling, urge and action told apart |
| 3 | Anger | `emo-anger` | cool down first, then say what matters | Boundaries has the words to say; here: what to do before them |
| 4 | Sadness | `emo-sad` | make room for it for a while, and do one small good thing | New |
| 5 | Good feelings count too | `emo-good` | stay a moment longer with something good; tell someone | The gratitude journal collects them; here they are noticed and shared |
| 6 | Telling someone | `emo-share` | say one feeling to someone; ask "listen or help?"; listen to someone else | `stress-plan` asks for practical help; here it is about being heard |

- **Changed from the owner's outline (Q26):** §6.3 listed naming, body signals, urges and actions, anger, sadness,
  asking for support. Body signals would repeat three readings, so they join week 1; the free week goes to good feelings,
  so that the programme isn't only about hard ones.
- **Each reading:** about 3 minutes (4 at most), in the shape of the others.
- **Links (Q27):** every day opens the week's reading, except three: the thought record in week 3, the gratitude journal in
  week 5, reminders in week 6 (for the one habit to keep). The thought record already rates feelings 0-100; week 1 uses the same scale.
- **Nothing is kept about feelings** beyond what someone writes in the tools and catch-ups that exist. No mood tracker.
- **Care:**
  - Not treatment for depression, trauma or grief. Low, empty or anxious for more than two weeks, or daily life suffers:
    a doctor or psychologist. Grief has no timetable; when it stays unbearable, help is right.
  - **Week 2:** an urge to harm yourself or someone else is not one to sit out alone: 112 or the local emergency number, or
    findahelpline.com, now. **Week 4** says the same about thoughts of harming yourself.
  - **Week 3:** anger is allowed, hurting or frightening someone is not. Whoever is afraid of their own anger should get
    help; whoever is afraid of someone else's is not responsible for calming it, and finds help
    named (112 or the local number, findahelpline.com by country). The thought record is for one's own anger, not for
    doubting whether being hurt was all right.
  - **All weeks, said in the welcome:** if a feeling gets too strong, stop, look around the room, do something ordinary, or
    call someone. After trauma, practise with a professional's support.
  - **Weeks 5 and 6:** choose someone who is good to you; nobody has to tell everything. Every "tell someone" day also has a
    way to do it alone (write it down, or a helpline when it is heavy).
  - The same help sentences in all three languages; crisis box on every page.
- **Drawings (Q28):** two, for week 1 (a feeling with its finer words) and week 2 (feeling, urge, action), with Fable
  later. The slice may ship without them, so no text refers to a picture.
- **Word list (week 1):** each language gets its own natural feeling words, the same number, not a word-for-word
  translation.
- **No contradiction with R5:** its week 2 suggests moving for stress. For anger the review below found no benefit from
  raising the heart rate, so week 3 says: slow down first; a run is good for other reasons.
- **Practices are everyday suggestions, not tested treatments;** no text says one was shown to work.
  Studies are told as background, in their own paragraph, apart from the practice.

**What the sources say** (abstracts read 2026-12-22; no full papers; the readings may not claim more than this)

| Week | Source | What it supports, and its limit |
|---|---|---|
| 1 | Kashdan, Barrett & McKnight 2015, Curr Dir Psychol Sci 24(1), 10-16 | People who tell their feelings apart more finely less often react to strong distress in harmful ways. Mostly links, not proof of cause |
| 1 | Torre & Lieberman 2018, Emotion Review 10(2), 116-124 | Putting a feeling into words can weaken it, often without our noticing. How it works is open |
| 1 | Volynets et al. 2020, Emotion 20(7), 1127-1136 | 3,954 people from 101 countries coloured similar body maps for 13 emotions. Averages, not a key to one person |
| 2 | Ford et al. 2018, J Pers Soc Psychol 115(6), 1075-1092 | People who accept their feelings without judging them react less strongly to stress and feel better months later. About accepting feelings, **not situations** |
| 2 | Webb, Miles & Sheeran 2012, Psychol Bull 138(4), 775-808 | Trying not to feel, or not to think of it, didn't help on average; seeing the situation in another way helped somewhat, and so did distraction |
| 3 | Kjærvik & Bushman 2024, Clin Psychol Rev 109, 102414 | 154 studies: calming activities lowered anger; activities that raise arousal (hitting a bag, jogging) didn't on average |
| 4 | Stroebe & Schut 1999, Death Studies 23(3), 197-224 | A model of grief: moving between the loss and everyday life, with rest from both. A model, not a rule |
| 5 | Gable et al. 2004, J Pers Soc Psychol 87(2), 228-245 | Telling others about good events went with better days, beyond the effect of the event itself, and more so when the other person was glad too. A link, not proof of cause |
| 6 | Rimé 2009, Emotion Review 1(1), 60-85 | People tend to share emotions with others, for many reasons. The abstract doesn't say that sharing makes a feeling go away, so the reading doesn't either |

*Done when:* all texts exist in three languages with equal structure; no claim goes past the table; day 1 of each week names
its reading and minutes; the three tool days are tested; the same tests as R5; checked in the browser; reviewed by
`coach-reviewer` and by Neon (high). The owner checks the texts before any deploy.

**Size:** like R5. **Deploy:** on `main` after R4b and R5; a deploy ships all three unless they are split first.

### 6.9 R7: Focus and attention (planned 2026-12-23)

Owner, 2026-12-23: "Plan Focus". The last of the four topics picked on 2026-12-18. Content on the R2 engine, like R3-R6:
programme `focus-6w@1`, readings topic `focus`, six readings and 42 practices in EN/HU/DE. No migration, no new data, no
privacy change.

| Week | Theme (Q29) | Reading | Practice idea | New compared with what Coach has |
|---|---|---|---|---|
| 1 | Where your attention goes | `focus-where` | notice what pulls you away: from outside (a sound, a person) or from inside (a thought, boredom) | `mindful-breath` brings attention back to the breath; here people look at their own working day |
| 2 | One thing at a time | `focus-one` | one task for a short while; before switching, one line on where you stopped and what comes next | `mindful-6w` has it on one day; the note is new |
| 3 | You and your phone | `focus-phone` | try one change for a few days: phone out of reach, fewer alerts, one app moved; keep what helps | New |
| 4 | A focus block | `focus-block` | a time, one task, an end and a planned break | `stress-rest` has breaks as rest; here they are part of the plan |
| 5 | Getting started | `focus-start` | the first step made tiny; an if-then sentence; noticing the feeling that makes you put it off | `big5-conscientiousness` mentions the if-then plan in one paragraph |
| 6 | Other people, and what you keep | `focus-keep` | tell someone when you need quiet; choose one habit and give it an if-then sentence | Boundaries has the words for asking; here one use of them, then the look back |

- **Changed from the owner's outline (Q29):** §6.3 listed distraction, single-tasking, phone habits, deep-work blocks,
  breaks, review. Breaks already have a week in the stress programme, so they join the focus block (week 4). The free week
  goes to getting started, which no text covers properly. "Deep work" is a book title, so the texts say "focus block".
- **Not a productivity programme:** work, study, a hobby, a book or a talk with a child all count. No scores, no streaks, no
  "get more done" promise. Someone whose day is never quiet (small children, care, shift work) finds a five-minute way named in
  the task itself ("or five minutes, if that is what you have"). Every day can be done without having done another programme.
- **Each reading:** about 3 minutes (4 at most), in the shape of the others.
- **Links (Q30):** every day opens the week's reading, except two: day 25 opens reminders (a time for the focus block; a calendar
  entry or an email, so it works with alerts off) and day 32 the thought record (the thought that stops you from beginning).
- **Coach doesn't measure anything:** no timer, no phone tracking, no new form. A kitchen clock or the phone's own timer will do.
- **Care:**
  - Trouble concentrating has many causes: too little sleep, worry, low mood, pain, medicines, ADHD. The texts name them and
    never say which one someone has. If it has lasted more than two weeks, or has made life hard since childhood: a doctor or
    psychologist. "Not a lack of willpower." Nobody should stop or change a medicine because of these texts: ask a doctor or pharmacist.
  - **Sudden** confusion, trouble speaking or seeing, or weakness on one side is an emergency: 112 or the local emergency number.
  - **Week 3:** nobody has to be unreachable. Keep calls on for children, care, on-call work, and whenever the phone keeps you
    safe; leave health and emergency alerts on. If someone else checks or controls your phone, that is not a phone habit:
    change nothing on it in a hurry, and ask for help from a device that person can't see (findahelpline.com).
  - **Week 6:** ask for quiet only where that is safe. Too much work for one person is not a focus problem.
  - The welcome and every reading carry the same help sentence as R6 (danger, harming yourself or someone else), in all three
    languages; crisis box on every page.
- **Drawings (Q31):** two, for week 2 (switching and coming back) and week 4 (a block with its break), with Fable later. The
  slice may ship without them, so no text refers to a picture.
- **Practices are everyday suggestions, not tested treatments;** studies are told as background, apart from the practice.

**What the sources say** (abstracts read 2026-12-23; no full papers except Böttger; the readings may not claim more than this)

| Week | Source | What it supports, and its limit |
|---|---|---|
| 1 | Killingsworth & Gilbert 2010, Science 330(6006), 932 (already used in `mindful-breath`) | People think about something else almost as often as about what they are doing. So wandering is normal |
| 1 | Mark, Gudith & Klocke 2008, CHI 2008, 107-110 | Interrupted people finished faster with the same quality, but with more stress, frustration and effort. One experiment |
| 2 | Rubinstein, Meyer & Evans 2001, J Exp Psychol HPP 27(4), 763-797 | Switching between tasks costs time, more with complex rules. Laboratory tasks; no "40 percent" figure |
| 2 | van Zoonen & Scharp 2025, Int J Stress Manag 32(4), 395-407 | A short note on where you stopped went with fewer leftover thoughts about the task. Small: 50 people, 4 days |
| 3 | Stothart, Mitchum & Yehnert 2015, J Exp Psychol HPP 41(4), 893-897 | An alert alone disturbed an attention task, even when nobody picked up the phone |
| 3 | Dekker et al. 2024, Media Psychology 28(1), 162-188 | **Turning alerts off for a week changed neither checking nor screen time nor distraction** (205 people); people felt more that they were missing out, and checking felt less like a habit. So the reading offers it as a try, not as the answer |
| 3 | Böttger, Poschik & Zierer 2023, Behav Sci 13(9), 751; Roux, Parry & Feldman 2025, Cyberpsychology 19(4) | Using a phone or having it nearby: a small harm on average in one review, significant only for memory (**not** for attention; checked in the full paper). A phone on the desk: no clear effect in two school studies. **Mixed**, and the reading says so |
| 3 | Castelo et al. 2025, PNAS Nexus 4(2), pgaf017 | Two weeks without mobile internet: better attention and well-being on average. A big step; calls and texts stayed on |
| 4 | Biwer et al. 2023, Br J Educ Psychol 93(S2), 353-367 | Students with planned breaks were less tired and distracted than those who chose their own, and got about as much done. 87 students, one day. No magic number of minutes |
| 5, 6 | Sheeran, Listrom & Gollwitzer 2024, Eur Rev Soc Psychol 36(1), 162-194 | If-then plans help people do what they intend (642 tests), more when they really want it |
| 5 | Sirois & Pychyl 2013, Soc Personal Psychol Compass 7(2), 115-127 | Putting things off has much to do with getting away from an unpleasant feeling. A review that argues a view, not a test |

Week 6 uses Sheeran et al. 2024 for its if-then sentence for the habit to keep. Asking for quiet has no study behind it, and the
reading doesn't claim one.

*Done when:* all texts exist in three languages with equal structure; no claim goes past the table; day 1 of each week names
its reading and minutes; the two tool days are tested in all three languages; the same tests as R6; checked in the browser;
reviewed by `coach-reviewer` and by Neon (high). The owner checks the texts before any deploy.

**Size:** like R6. **Deploy:** on `main` after R4b, R5 and R6; a deploy ships all four unless they are split first.

## 7. Choices
| # | Choice | Answer |
|---|---|---|
| Q1 | Email sender for reminders | **Decided 2026-12-03 (owner):** Cloudflare Email Sending; it sends to any address only on Workers Paid ($5/month), so the owner upgrades before C11. No new processor (Resend not used) |
| Q2 | Encrypt free text in the app (§2) | **Decided:** yes |
| Q3 | Weekly check-in | **Decided:** reminder only; it opens the "your week" page, nothing new is stored |
| Q4 | Keep the 50 raw answers, or only the five scores | **Decided 2026-12-22 (owner: "Accept"):** keep the answers (lets us fix a scoring mistake; shown in the export) |
| Q5 | Default programme length | **Decided:** a guided 4-week programme in v1 |
| Q6 | Band limits 39 / 60 | **Decided 2026-12-22 (owner: "Accept"):** keep the limits (re-evaluated, §6.6), drop the words low / middle / high (Q18) |
| Q7 | Own values beyond the list (C12) | **Decided 2026-12-05 (owner: "Yes, keep them"):** yes, up to 2, the name encrypted |
| Q8 | What a "quarter" is (C13) | **Decided 2026-12-06 (owner: kept as built):** built this way in C13: calendar quarters (Jan–Mar…) in the account's time zone |
| Q9 | How goal progress is measured (C13) | **Decided 2026-12-06 (owner: kept as built):** built this way in C13: the person's own 0–100% in steps of 10; no numeric targets in the first version |
| Q10 | Shield symbols (C14) | **Decided 2026-12-06 (owner: kept as built):** built this way in C14: Coach's own 16 SVG symbols in `src/shield-data.ts` (not the ~30 first planned: the form already repeats the grid four times), 7 heraldic colours; a third-party icon set only with a licence that allows it, bundled, never loaded from elsewhere |
| Q11 | "What I'm proud of" on the shield (C14) | **Decided 2026-12-06 (owner: kept as built):** built this way in C14: up to 3 lines of one's own, with this quarter's gratitude journal lines offered to copy from (ticked, read again on the server) |
| Q12 | First readings in R1 | **Decided 2026-12-15 (owner: "Accept as proposed"):** the six mindfulness readings and "About Readings"; R2b then adds only the daily practices and catch-ups |
| Q13 | Weekly catch-up questions (R2b) | **Decided 2026-12-15 (owner: "Accept as proposed"):** three optional lines, up to 500 characters each: "How did this week's practice go?", "What helped?", "What will you try next week?" No score |
| Q14 | Today with several programmes (R2a) | **Decided 2026-12-15 (owner: "Accept as proposed"):** one row per running programme, with its name and day |
| Q15 | Run a programme again (R2a) | **Decided 2026-12-15 (owner: "Accept as proposed"):** yes; a new run resets its ticks, past catch-ups stay with their dates |
| Q16 | The six weekly themes (R2b, R3) | **Decided 2026-12-15 (owner: "Accept as proposed"):** drafts for the owner. Mindfulness: 1 attention and the breath; 2 the body (body scan); 3 thoughts are thoughts; 4 feelings and the pause (a 3-minute breathing space); 5 mindful everyday (eating, walking, listening); 6 kindness and keeping it going. Boundaries: 1 what a boundary is, and your own limits; 2 noticing your needs and feelings; 3 passive, aggressive, assertive; 4 "I" sentences and saying no; 5 asking for what you need and staying calm when pushed back; 6 boundaries with people close to you, and repair |
| Q17 | Links from the tools to readings | **Decided 2026-12-15 (owner: "Accept as proposed"):** from R1, the Tools menu and Help; "Read more" from Big Five results, the journal and the thought record once those topics' readings exist (later topics) |
| Q18 | How a trait result is shown (R4a) | **Decided 2026-12-22 (owner: "Accept"):** a place between two described ends, without low / middle / high; the other two texts one click away |
| Q19 | Weeks of Know your Big Five (R4b) | **Decided 2026-12-22 (owner: "Accept"):** the test's own order (E, A, C, ES, I), then putting it together |
| Q20 | When a change since the last test is shown (R4a) | **Decided 2026-12-22 (owner: "Accept"):** from 20 points, same language and item set only |
| Q21 | German items (R4a) | **Decided 2026-12-22 (owner: "Accept"):** move to the translation on IPIP's site if its terms and study check out; otherwise keep ours |
| Q22 | Weeks of the stress programme (R5) | **Decided 2026-12-22 (owner: "Accept and start"):** what sets it off; calming the body; worry time; what you can and can't change; breaks and rest; people and your own plan |
| Q23 | Days that open a tool instead of the reading (R5) | **Decided 2026-12-22 (owner: "Accept and start"):** two: the thought record in week 3, a reminder in week 6 |
| Q24 | Where the personal stress plan is kept (R5) | **Decided 2026-12-22 (owner: "Accept and start"):** on paper or in week 6's catch-up; no new form, no new data |
| Q25 | Drawings (R5) | **Decided 2026-12-22 (owner: "Accept and start"):** two, added later with Fable; the slice may ship without them |
| Q26 | Weeks of the emotions programme (R6) | **Decided 2026-12-22 (owner: "Accept and start"):** the right word (with body signals); a feeling is not an order; anger; sadness; good feelings; telling someone. Changes §6.3's outline: body signals join week 1, good feelings are new |
| Q27 | Days that open a tool instead of the reading (R6) | **Decided 2026-12-22 (owner: "Accept and start"):** three: the thought record in week 3, the gratitude journal in week 5, reminders in week 6 |
| Q28 | Drawings (R6) | **Decided 2026-12-22 (owner: "Accept and start"):** two, added later with Fable; the slice may ship without them |
| Q29 | Weeks of the focus programme (R7) | **Decided 2026-12-23 (owner: "Accept and start"):** where attention goes; one thing at a time; the phone; a focus block; getting started; other people and what you keep. Changes §6.3's outline: breaks join the focus block, getting started is new |
| Q30 | Days that open a tool instead of the reading (R7) | **Decided 2026-12-23 (owner: "Accept and start"):** two: reminders on day 25, the thought record on day 32 |
| Q31 | Drawings (R7) | **Decided 2026-12-23 (owner: "Accept and start"):** two, added later with Fable; the slice may ship without them |

Content for the owner to check (drafts in `content/`): the 50 items in HU and DE, scale labels, suggestion texts in
three languages, the 4-week programme texts, crisis pointers and the "not therapy" text.

## 8. Status
- 2026-11-29: repository created; plan and content drafts written. Waiting for approval.
- 2026-11-29: §5 replaced by Lore Online's approved contract v1.5 §13 (message from the Lore Online session).
- 2026-11-29: owner answered Q1 (Cloudflare first), Q2 (encrypt), Q3 (check-in is a reminder only), Q5 (4-week
  programme in v1); plan updated, programme texts drafted. Q4 and Q6 stay as proposed unless the owner changes them.
- 2026-11-29: **plan approved by the owner.** C0 started.
- Note (C1): the header's language links are GETs that also change a signed-in account's language. Accepted: they
  change only the language; everything else changes through POSTs with Origin and form-token checks.
- 2026-11-29: **C0 done** (scaffold: Worker, Hono JSX pages, EN/HU/DE, CSP and headers, crisis box, migration 0001,
  20 tests). Independent review (fresh agent): no blockers; fixed: light-mode focus contrast, unique indexes for the
  unsubscribe and verify hashes, `sva_s` named in seconds, cleanup indexes, `v1:` prefix rule for `*_enc`, real
  escaping / error-path / crisis-number tests, Accept-Language edge cases, HU/DE wording, skip-link focus.
  Carried to C11: check in the dashboard that Workers Logs stores no headers or cookies, else turn off invocation logs.
  Dev server port 8789 (8787/8788 belong to Lore Online).
- 2026-11-29: **C1 done** (sign-in against contract §13 with the localhost-only dev stub, ID token and event checks,
  JWKS cache, 1-day sessions with `sva`, sign-out through Lore Online's logout, Coach consent, settings; 64 tests).
  Independent review (fresh agent): nothing critical; fixed: a sign-in loop when Lore Online's clock is ahead of
  Coach's (`sva`), stale JWKS no longer trusted after 2 h and failed fetches throttled, `eid` as ULID and the name
  length in code points, no redirects followed on the token call, an earlier session ended on a new sign-in, an empty
  client secret fails clearly, `127.0.0.1` dropped from dev, many more tests (production path with a replaced fetch).
  Browser check found two more: `Referrer-Policy: no-referrer` made browsers send `Origin: null` (now `same-origin`
  plus a Sec-Fetch-Site fallback); Workers' fetch has no `redirect: "error"` (now `manual`). **Tested end to end
  against Lore Online's local A2** (`npm run dev:lore-online`): sign-in, consent, sign-out, silent sign-in after it.
  Lore Online's issuer is its base address (locally `http://localhost:8787`). Carried: hourly cleanup cron (C2),
  `APP_ORIGIN` and log settings (C11); the consent text promises export/delete (C2) and encryption (C5) before C11.
- 2026-11-30: **C2 done** (My data page: JSON download, printable page, delete Coach data; `/api/lore-events` for
  `app.data_delete`, `account.deleted`, `account.signed_out`; dev stub's "send test event" form; clean-up once an
  hour in the single 15-minute cron; migration 0002 index; 82 tests). Independent review: nothing serious; fixed:
  the export's decryption is now a required argument and the interim one refuses `v1:` ciphertext (C5 must pass the
  real one and test plaintext in the export), a test ties `ACCOUNT_TABLES` to every table with `account_id`, one cron
  trigger instead of two, event bodies need a Content-Length and are read as bytes, jtis kept 15 minutes, the export
  also has sva, next reminder time and confirm-link expiry, a11y of the delete confirmation, cron awaited, more tests
  (a failed delete answers 500 and is retried, chunked bodies, the cron wiring). Left for C5/C6: the printable page
  shows English field names, UTC times and day masks; it gets translated labels and local times when real content
  arrives. Events not yet tried against Lore Online (its A4 is not built).
- 2026-11-30: workflow taken over from Lore Bomber (owner's request): skills `coach-code`, `coach-ux`,
  `coach-review`, `coach-release`, `coach-docs`; commit, push and deploy wait for the owner's word. Review stage: `.claude/agents/coach-reviewer.md` (Opus,
  high effort, report-only) and `.claude/skills/coach-review/`. C0–C2 were reviewed by fresh general-purpose
  subagents on the session's model (Opus) at default effort, not yet with this definition.
- 2026-11-30: **C2 events tested against Lore Online's local A4** (`810dee2`, `npm run dev:lore-online`): a test account
  signed in through Lore Online, gave Coach consent, then was deleted on Lore Online's local admin page. Its
  `account.deleted` reached `/api/lore-events` on the first attempt (Lore Online: done, no error), Coach answered 200
  and kept no row for that account; other accounts untouched. The event went out with Lore Online's hourly job, not at
  the moment of the delete (reported; Lore Online fixed its admin delete to send at once, after `810dee2`). Not tried yet: `account.signed_out` (needs a game's "sign out
  everywhere") and `app.data_delete` (Lore Online's account page, A3).
- 2026-11-30: **C3 done** (Big Five test: intro, 5 pages of 10 items, nothing stored until the last page, one row
  per finished test; results page with five bars (no colour judging a score), bands and the "not a diagnosis" note;
  history with each result's language; HU/DE "not scientifically validated" on intro, test, results and history;
  crisis box on test, results and history; English dates as en-GB; 100 tests). Started with the HU/DE items as the
  owner's unchecked drafts (owner's choice). Review by `coach-reviewer` (Opus, high effort): fix first, then ready.
  Fixed: the history mixed HU/DE and EN results with no language or note (major); a double submit stored a test twice
  (now one id per test from a hidden `tid`); a language switch or a session end mid-test lost answers silently (now
  warned and explained); dark-mode contrast of unanswered items; screen-reader text per unanswered item; the history
  table keeps table semantics. Left (minor): a long chain of Back + resubmit can bring an old `tid` back and show the
  old result; a session renewed in another tab gives a plain 403 on the next test page (answers stay in the browser).
  For the owner: HU item 40 "Választékos, nehéz szavakat használok" shifts the meaning a little; the English
  instructions say "gender" where IPIP says "same sex". Not tested: real phones, Safari/Firefox, screen readers.
- 2026-11-30: **All three Lore Online events tested end to end** against Lore Online's local A3 (`a48a351`, its
  account page at http://localhost:8787/account): "Sign out everywhere" → `account.signed_out` with `sva`; Coach
  stored it, ended the session, the next page tried a silent sign-in, got `login_required` and showed "Please sign in
  again" (no loop); signing in again worked at once. "Delete my data in Lore Dungeon Coach" → `app.data_delete`;
  Coach kept no row for that account, other accounts untouched. Lore Online: every event done on its first attempt,
  no error.
- 2026-12-02: **Coach's privacy section drafted** for Lore Online's shared policy (its A6): `docs/privacy-coach.md`,
  sent to the Lore Online session; **approved by the owner 2026-12-02**. ⚠ lines wait for C5/C9/C11 facts. DPIA
  (`docs/dpia.md`) not started.
- 2026-12-03: **C4 done** (suggestions under each trait on the results page, in the page language: summary,
  strengths, something to try, a Coach exercise as text until C5/C6/C8 add the pages, and extra notes such as low
  emotional stability's "talk to a doctor… not therapy", shown as a notice; texts stay Markdown in `content/`, built
  into `src/generated/suggestions.json` by a strict parser with line-numbered errors and a fingerprint test against
  stale builds; 110 tests). Started with the owner's draft texts (owner's choice); two awkward phrases fixed (EN, DE).
  Also fixed a C2 cron test that used fixed dates. Review by `coach-reviewer` (Opus, high effort; resumed after a
  usage-limit stop): fix first. Fixed: the parser put wrapped or stray lines into the summary instead of failing
  (major), repeated labels and near-miss exercise names were accepted, the "talk to a doctor" note was the quietest
  line, a stale generated file could ship. Re-check: ready; its last minor gaps (a `*` bullet, a nested bullet, an
  indented `#` line) were closed too. Left for the owner: the German label "Probier" (in `src/i18n.ts` and the
  DE Markdown) may read better as "Probier mal" or "Zum Ausprobieren". Not tested: a fresh clone, real phones,
  Safari/Firefox, screen readers.
- 2026-12-03: **C5 done** (gratitude journal: one entry per day, today or earlier, up to three good things and a note,
  edit, clear, delete, previous/next day, a date picker, "older entries" paging; crisis box; linked from home and from
  the results page's gratitude exercise. Coach's own encryption in `src/crypt.ts`: HKDF per account from the secret
  `COACH_DATA_KEY`, AES-GCM-256, a fresh nonce per value, additional data `purpose|account`, stored `v1:…`; the export
  and printable page decrypt; 129 tests). Review by `coach-reviewer` (Opus, high effort): fix first, then ready.
  Fixed: one entry that didn't decrypt broke the journal and the whole export (major; now "can't be opened", deletable,
  `{unreadable:true}` in the export, a fixed log line `decrypt failed` to spot a wrong key); CRLF made notes at the
  browser's limit "too long"; past days had no way in; typed text was lost silently on an ended or renewed sign-in;
  a missing key now fails as a setup error; the printable page shows journal entries as entries; journal URLs carry
  the date (accepted, §2). Browser: Hungarian journal saved and stored as ciphertext, phone width light, day
  navigation. Not tested: real phones, Safari/Firefox, screen readers, the production key. The privacy section's ⚠
  on Coach's own encryption is now built; confirm it at C11 with the production key.
- 2026-12-03: **C6 done** (thought record: the 7 CBT columns with hints, up to three feelings rated 0–100 before and
  after, encrypted like the journal with only the strongest feeling before/after plain; list 30 per page with each
  record's "strongest feeling 85 → 40" and, from two rated records up, the average change; edit, delete; linked from
  home and the results page's thought-record exercise; printable page column by column in local time; journal helpers
  moved to `src/forms.ts`; 147 tests). Review by `coach-reviewer` (Opus, high effort): fix first, then ready. Fixed: a
  double save stored a record twice (now one record per form; a resubmit updates it only while never edited, else it
  becomes a new record); "eased by 0 points" (now "about the same"); editing a record deleted elsewhere lost the text
  (now offered as a new record); rating labels and hints for screen readers; paging could skip records of the same
  millisecond; print times in UTC; the stale-token note now names the signed-in account (journal too); HU rating label
  grammar; DE intro wording. Browser: a record saved, the list and trend, phone width light. Not tested: real phones,
  Safari/Firefox (back/forward cache), screen readers.
- 2026-12-03: **C7 done** (4-week programme: start from today, day and week from the calendar in the account's zone,
  today's task with the week's tool, tick today or earlier days, stop and start again, finished text after 28 days;
  only start date and a 28-bit mask stored. "Your week": Monday–Sunday in the account's zone, that week's journal,
  thought records, tests and programme days, plus three look-back questions; stores nothing (Q3). Texts from
  `content/<lang>/programmes/start-4w.md` (owner's drafts, owner's choice) built by a strict parser with a fingerprint test;
  168 tests). Review by `coach-reviewer` (Opus, high effort): fix first, then ready. Fixed: a double click or second
  tab could untick a day (major; ticks now set or clear, never toggle); impossible dates in `/week?start=` gave a 500;
  a start date in the future (time zone moved west) couldn't tick day 1; days after a stop counted as missed;
  aria-pressed and markup on the programme page. Week 4 tasks 3 and 7 reworded (EN/HU/DE): they promised a Reminders
  page and a retake reminder that "is set", neither of which exists; C8 may point task 3 at reminders again (owner's
  call). Left: "your week" caps thought records at 100 without a note. Not tested: real phones, Safari/Firefox,
  screen readers, a DST week.
- 2026-12-03: **C8 done** (Reminders page `/reminders`: daily gratitude, weekly check-in, Big Five again every 3
  months, own reminders with a label on chosen days; 15-minute times; at most 20 per account; kind fixed once made.
  Own labels encrypted (purpose `reminder`). Calendar file per reminder and for all (`.ics`, RFC 5545): one repeating
  event with an alarm each, in the account's zone, with a VTIMEZONE computed from Intl (yearly rules checked against
  last year and the next six, else the changes listed); the retake starts 3 months after the last test, or today.
  No `programme` reminders and no email yet: `email` stays 0 and `next_at` empty until C9 computes them. Printable
  My data shows reminders in words; 193 tests). Review by `coach-reviewer` (Opus, high effort): fix first (all minor),
  then ready. Fixed: resubmitting a new form dropped later changes; zone rules wrong in some future years for 9 zones
  (Jerusalem, Santiago, Nuuk, Cairo, Casablanca …; now 0 wrong hours in all 418 zones through 2032); the retake
  without a test; raw fields on the printable page; the `download` attribute (iPhone "Add to Calendar"); edit of a
  reminder deleted meanwhile; language switch on the new form. Left: a Back-and-resubmit of the new form can
  overwrite a later edit of that reminder (narrow, own data; the table has no `updated_at`); five zones with irregular
  changes (Cairo, Casablanca, El_Aaiun, Gaza, Hebron) are exact only for about six years per download; no SEQUENCE,
  so re-importing may add a copy (the page says so). C9: show email/enabled/next send on the printable page again;
  check the first `.ics` request's CPU on the free plan after deploy. Not tested: importing into real Google, Apple
  and Outlook calendars (Google uses its own default alerts on import), phones, Safari/Firefox, screen readers.
  Week 4 task 3 of the programme can point at reminders again (owner's call).
- 2026-12-03: **C9 done** (email reminders. An address per account, encrypted (purpose `email`), confirmed by a link
  (double opt-in: token SHA-256 stored, 24 hours, the link opens a page with a button); at most one confirmation email
  per 10 minutes and 5 a day (`confirm_sends`, migration 0003); never-confirmed addresses shown as expired, deleted a
  day after the link expired. "Also send by email" per reminder, only with a confirmed address; new kind `programme`
  (today's task at 08:00 while the programme runs, also in the `.ics`). The 15-minute cron sends what is due (claim by
  compare-and-set, nothing sent more than 3 hours late, at most 100 per run, 10 at a time); plain-text emails in the
  account's language with the Coach link, how to change reminders, the not-therapy line and a one-click unsubscribe
  (RFC 8058, an HMAC token; `List-Unsubscribe` headers only on https). Send times: `next_at` from the local rule and
  zone, recomputed after a reminder, the address, the zone or a test changes. Sent with Cloudflare Email Sending
  (`send_email` binding `EMAIL`, from `MAIL_FROM`); `APP_ORIGIN` is https in `wrangler.jsonc`, the npm dev scripts and
  tests set localhost, and nothing is sent from a non-https origin outside local development. Printable My data shows
  next/last email and confirmation sends; 224 tests). Review by `coach-reviewer` (Opus, high effort): fix first, then
  ready. Fixed: the confirmation limit reset by removing the address or by parallel requests (major); unsubscribe links
  broken after a `COACH_COOKIE_KEY` change (major; the cron now stores the current hash); a retake emailed twice on one
  day, or 3 months late when overdue; times in clock-change gaps west of UTC (checked over all 418 zones); "by email"
  lost when saving while a new address waits; one broken reminder stopping the cron run, and the clean-up depending on
  it; `APP_ORIGIN` defaulting to localhost; unconfirmed addresses kept forever; `last_sent_at` set on failed sends.
  Accepted: deleting Coach data also resets the confirmation counter (GDPR delete wins; a cycle needs a new sign-in
  and consent). Carried to C11: upgrade to Workers Paid and onboard loredungeon.com for Email Sending; confirm
  `MAIL_FROM`; logs must not keep query strings of `/email/confirm` and `/email/unsubscribe` (tokens) either; update
  Lore Online's staged privacy copy (processor line: Cloudflare Email Service only, as in `docs/privacy-coach.md`);
  check D1's per-invocation query limit against `MAX_PER_RUN`. Not tested: real sending through Cloudflare, Gmail and
  Outlook one-click unsubscribe, phones, Safari/Firefox, screen readers.
- 2026-12-03: **C10 done** (real Lore Online sign-in and events). Lore Online's A1–A4 have been live since 2026-12-02;
  the contract's later §13 edits (303 from `/authorize`, 429 `rate_limited`, bans raise `sva` without an event,
  redirects count as failed events) needed no Coach change. Tested with `npm run dev:lore-online` against Lore
  Online's current main on 8787 (fake providers): new account, name, Lore Online consent, Coach consent, journal
  entry; sign-out through `/v1/oauth/logout`, then silent sign-in → `login_required` → "Please sign in again";
  "Sign out everywhere" → `account.signed_out` → 200, sessions ended, data kept; "Delete my data in Coach" →
  `app.data_delete` → 200, every row gone, Lore Online shows "deleted" (`account.deleted` tested in C2). Production
  client secret made by the Lore Online session (hash in its `env.production`, Worker `b89297c9`; file
  `~/.lore-online/coach-client-secret.txt`, never printed); its live check: right secret → `invalid_grant`, wrong →
  `invalid_client`. Review by `coach-reviewer` (Opus, high effort): ready, minors fixed, re-checked ready, its last
  minors fixed too. Fixed: anyone could use up Lore Online's shared `/token` limit through Coach's callback (now
  10 exchanges a minute per visitor, IPv6 per /64, `ratelimits` binding `SIGNIN_LIMIT`, namespace_id 1001; on https
  a missing binding stops sign-in); a consent page opened before a deletion or "sign out everywhere" could still
  create the account (events now leave a 1-hour `gone:<sha256(sub)>` record, written before the work, that refuses
  such a consent; consent pages last 10 minutes; a session is dated from the sign-in, so a late sign-out event ends
  it); a missing `LORE_ONLINE_URL` fell back silently while the CSP dropped Lore Online (now fails closed); a
  missing client secret was found only after the round trip. `test/c10.test.ts`: the https production path with
  `DEV_AUTH` off (`__Host-` cookies, `sva` ahead, consent, CSP, events without redirects, replay 409, 429 from
  `/token`, missing config); 236 tests. Left: Lore Online's `/token` limit is per address (shared by Coach's
  Worker); asked the Lore Online session to key it by `client_id` for confidential clients (their call). Carried
  to C11:
  - Repeat `vars` and `ratelimits` in `env.production` (Wrangler doesn't inherit them); check `LORE_ONLINE_URL`,
    `DEV_AUTH` (empty), `APP_ORIGIN`, `MAIL_FROM`.
  - `wrangler secret put LORE_CLIENT_SECRET --env production < ~/.lore-online/coach-client-secret.txt` (owner), then
    delete the file.
  - Coach on a custom domain (`custom_domain: true`, like Lore Online) so its events arrive; `workers_dev: false`;
    no Access, Bot Fight Mode or challenge on `/api/lore-events` (a redirect or challenge counts as a failure).
  - Smoke test: a real sign-in with Discord and Google, an event arriving with `Content-Length`, and whether
    Worker-to-Worker calls share `cf-connecting-ip`.
  - DPIA "what stays after a delete": the `eid:` rows (30 days) and the `gone:` hash (1 hour).
  Not tested: production (only possible once Coach is deployed: Lore Online accepts only the exact
  coach.loredungeon.com addresses), real Discord and Google, phones.
- 2026-12-03: **C10a added** (owner): home, calendar, history and entry pages (§6.1), after a UX review of the
  signed-in pages. Design shown as Figma drafts and then as a working trial (throwaway copy, sample data, desktop
  and phone, light and dark); the owner chose to plan it as a slice before C11. Nothing new is stored. C11 now
  waits for C10a.
- 2026-12-03: **C10a done** (committed aa734cd, pushed): signed-in home is "Today" (today's list with a done count, start
  buttons, week strip, recent, coming up, Big Five); `/calendar` (month grid, day panel, planned reminders from today
  on); `/history` (90 days or a month, type and month filters, "show older"); read-only thought-record view at
  `/thoughts/:id` (form moved to `/thoughts/:id/edit`); breadcrumb and Older / Newer on thought records, gratitude days
  and results; top bar Today · Calendar · History · Tools, "+ New", account menu, phone tab bar, `/new` and `/more`.
  Read only: decrypts in memory, nothing new stored, no migration. 257 tests (c10a: 21). Checked in the browser as Dev
  Alice: desktop and phone width, light and dark, DE, keyboard in the menus. Review (coach-reviewer, Opus, high):
  ready after fixes; fixed: the thought view's tab title showed entry text (major), HU wording, today marked in the
  calendar, menu script globals, phone month filter, reads past the 500-row limit now stop at a whole day with the
  older link carrying on (also behind UTC), the first-entry date follows the type filter and the programme's first
  ticked day, the language switch keeps the page's filters, missing tests. **Known limit:** at about 250+ entries of
  one kind in one or two days, part of a day can be skipped by "show older" (a `(created_at, id)` cursor would fix
  it); past 500 entries of one kind in a calendar month view, the earliest cells show no marks (the day panel still
  lists them). Re-check by the same reviewer: ready. Owner follow-up the same day: My results moved into the top bar; Tools grouped as Write / Grow /
  Know yourself with Reminders on its own (also on the phone's More page); Tools no longer sits 6px above the other
  links (the page-wide `details` margin). HU/DE group names wait for the owner.
- 2026-12-03: **Lore Online contract v1.6** (their deploy 959a6460): the callback refuses codes that aren't 43
  base64url characters before calling /token; `error=temporarily_unavailable` (an account's 10 codes a minute / 200 a
  day), a 429 from /token and Coach's own sign-in limit show "Too many sign-in tries just now…" (429, Retry-After 60);
  a 401 invalid_client is logged as an error (wrong client ID or secret). Review (coach-reviewer, Opus, high): ready
  after a text fix (the first wording blamed "lots of people"), fixed. Not tested against the live Worker (waits for
  C11). HU/DE text waits for the owner. Not tested: Safari, Firefox, screen readers, real phones. HU/DE wording waits for the owner.
- 2026-12-04: **C11 prepared (not deployed).** `env.production` in `wrangler.jsonc`: custom domain
  `coach.loredungeon.com`, no workers.dev or preview URLs, every binding and var repeated (not inherited), sender
  restricted to `coach@loredungeon.com`, Workers Logs with **invocation logs off** (they carry URLs and headers), query
  strings redacted, traces off. http → https in the Worker too (GET/HEAD 301, other methods 400; loopback exempt;
  `test/c11.test.ts`). `tools/predeploy.mjs` runs before `npm run deploy` and `npm run db:migrate:prod` and refuses the
  placeholder database id, `DEV_AUTH`, wrong origins, invocation logs on or a missing custom domain (refuses today,
  as expected). `wrangler deploy --env production --dry-run` builds. New: `docs/operations.md` (setup, owner steps,
  checks, logs, rollback, Time Travel, breach steps), `docs/dpia.md` (draft for the owner's sign-off).
  `docs/privacy-coach.md`: log, encryption, Time Travel and DPIA lines now state the built facts (Lore Online's staged
  copy needs the same update). 261 tests. Waiting for the owner: Workers Paid, Email Sending onboarding, the EU
  database id, secrets, Always Use HTTPS, the `content/` check, DPIA sign-off; then the pre-deploy review and the word
  to deploy.
- 2026-12-04: **C11 owner steps done.** Workers Paid; Email Sending on loredungeon.com (enabled, DNS configured,
  `cf-bounce` records, one DMARC `p=reject`; quota 200 a day to start); D1 `coach` created with `--jurisdiction eu`
  (`wrangler d1 info`: jurisdiction eu), id in `env.production`; secrets `COACH_COOKIE_KEY`, `LORE_CLIENT_SECRET`,
  `COACH_DATA_KEY` set (owner keeps the data key in a password manager), the client secret file deleted; Always Use
  HTTPS on (checked: http → 301 https); no security rules, Bot Fight Mode and "I'm Under Attack" off; Zero Trust Access
  has two applications, both for Lore Online's Worker (its admin path and its workers.dev address); none covers
  coach.loredungeon.com.
  `wrangler secret put` created an empty Worker `lore-dungeon-coach-production` (no route, no code yet); `wrangler d1
  create` added a `remote` binding to the dev config, removed (it would have pointed local dev at production).
- 2026-12-04: **C11 pre-deploy review** (coach-reviewer, Opus, high) of everything going live (HEAD 00e5d59, new since
  af172c5): **ready after fixes**, no blocker or major; code and config needed no change. Fixed (all minor or nit): the
  privacy text claimed logs keep no page addresses, but Cloudflare may attach the path (without the query) to Coach's
  log lines (text now says so, ⚠ until a real log line is checked); the runbook said reminders over the 200-a-day email
  quota wait for the next run (they are skipped until their next time); the privacy text now names the `gone:` hash
  (up to 2 hours); DPIA retention rows match `src/cron.ts` (`confirm_sends` 1 day, unconfirmed address, `jti:`, `gone:`);
  the sign-in rate limit has Coach's own `namespace_id` 26121 instead of Cloudflare's example 1001 (Lore Online uses
  none, checked); `tools/predeploy.mjs` also checks preview URLs, query redaction, traces, the cron and the allowed
  sender, and stops on an unclosed comment instead of looping. Not checked: real Workers Logs content, Real-time Issues.
- 2026-12-04: **C11 deployed** (owner's word "Deploy now"; commit 43a2fb2; Worker `lore-dungeon-coach-production`
  version 97cfa63c). Migrations 0001–0003 applied to the EU database. Verified live: https `/` 200 with CSP, HSTS,
  `no-store`, `X-Frame-Options: DENY`; http → 301 https (query kept); `/health` `{"ok":true}`; `/dev/oauth/authorize`
  and `/dev/jwks.json` 404; `/api/lore-events` reaches Coach (bad token → 401 `invalid_token`, no challenge); sign-in
  → 302 to Lore Online's authorize with `client_id=coach`, the production callback and PKCE, `__Host-` cookie Secure
  HttpOnly; stylesheet 200; the workers.dev address 404. Lore Online session told. **Not yet verified:** what Workers
  Logs store (dashboard), a real sign-in with Google and Discord, consent, an entry, My data download, sign-out,
  delete, a Lore Online event for a real account, a real reminder email (Gmail, Outlook). The owner chose to go live
  before the `content/` check, the DPIA sign-off and the OK on the privacy text; those are still open.
- 2026-12-04: **Fix after go-live** (owner, on the live site): after switching the calendar to Week or List there was
  no way back (the switcher was only on /calendar). Month · Week · List is now a shared `ViewSwitch` on /calendar,
  /week and /history, the current view marked `aria-current="true"` (a view, not always this exact page); stylesheet
  v22. Review (coach-reviewer, Opus, high): ready; its one minor (`aria-current="page"` on links that go elsewhere when
  the URL has a query) applied. Checked locally at desktop and phone width; 262 tests. Deployed (bcc3175, version
  d01800ae).
- 2026-12-04: **Tool hints** (owner, relayed by the Lore Online session, placement chosen "A and B" after a trial
  with pictures): each tool says what it's for in one informal line, under its name in the Tools menu and on the
  phone's More page (A), and as a small label under the heading of its start page (B: /journal, /thoughts,
  /programme, /week, /test start only, /results, /reminders). Keys `hint.*` in EN/HU/DE (HU/DE wait for the owner);
  stylesheet v23. Review (coach-reviewer, Opus, high): ready; fixed: the results hint no longer suggests scores will
  change ("side by side over time"), HU thought-record hint "kiegyensúlyozottabban" (not "more realistically"), HU/DE
  polish (test, reminders, journal), a space between name and hint for readers without CSS, a test that the question
  pages have no label. Left to the owner: the label is a filled pill like the current-menu highlight; a plain line is
  possible if it looks tappable. 263 tests. Committed and pushed; not deployed yet (owner: "Commit and push no deploy").
- 2026-12-05: **C12–C14 planned** (owner: "Yes, plan all three"): values, quarterly goals with weekly tracking and
  an end-of-quarter review, and the personal shield (coat of arms), §6 and §6.2; open choices Q7–Q11. Not started;
  first step is drafting `content/<lang>/values.md` for the owner (drafted 2026-12-05: 30 values EN/HU/DE, intro and weekly-check question; owner to check). The tool hints (a16aa25) are still not deployed.
- 2026-12-05: **C12 values built** (owner: "Looks good, build C12"); committed and pushed 2026-12-05 (owner: "Commit and push"), not deployed. `/values` (choose 3–5 from
  `content/<lang>/values.md`, up to 2 own; notes; order; weekly 1–5 check; 12-week trend), the check also on the
  week page, Today's list, History's new kind "Values check", Tools menu with hint, export (JSON and printable) and
  delete; migration `0004_values.sql`; encryption purpose `value`; stylesheet v24; DPIA, privacy section and runbook
  updated. Review (coach-reviewer, Opus, high): **fix first**; fixed: the consent text did not name values (major:
  EN/HU/DE consent now names values, weekly ratings and beliefs as a special category, `CONSENT_VERSION`
  `coach-consent-2`); an own value that can't be opened was deleted by an unchanged save (now kept unless unticked,
  a new name typed over it is a new value without its scores); a notes form from an older tab wiped notes it did not
  show; a note on an unreadable own value blanked its name; past weeks with scores for removed values showed an empty
  list; labels now name their value for screen readers and the scale's meaning is tied to each group; docs. 288
  tests. Checked in the browser with the dev stub (DE dark desktop, EN light phone 375px). **Open before deploy:**
  Lore Online publishes the new privacy section; the owner decides whether accounts that consented to v1 see a
  notice or consent again; Q7 (own values) as built is the proposal, not yet confirmed.
  Re-check by the same reviewer: **ready**; its two new minors fixed (privacy section and DPIA now name values and
  beliefs as a special category; a past week's score for a value no longer on the list gets a neutral label).
- 2026-12-05: **C12 deploy gates, owner's answers.** Consent v1 accounts: "no old users and active users are there
  we can deploy without notification", so no notice and no new consent request. HU/DE wording of C12 (values list,
  hints, consent v2): "confirmed". Lore Online publishing the updated privacy section: "ok", still to happen before
  the deploy. Q7 (own values): "Yes, keep them", decided as built.
- 2026-12-05: **C13 quarterly goals built** (owner: "build C13"), not committed. `/goals` (this quarter's 1–3 goals:
  what, the value it serves, why, an if–then plan; the next quarter can be planned, past quarters read at
  `/goals?q=YYYY-Qn`), add, change, delete; the weekly progress check (0–100 % in steps of 10 and an optional line) on
  `/goals` and the week page; the review from 14 days before the quarter ends (how it went, what helped, keep / change /
  let go; kept and changed goals copied once into the next quarter, or today's when reviewed late, while it has room);
  Today's list (weekly goals check; the review, also for last quarter during the first 30 days); History's new kind
  "Goals" (checks and reviews); Tools menu (Grow) with hint; the "quarter review" reminder kind (7 days before each
  quarter ends; email, `.ics` with `BYMONTH=3,6,9,12;BYMONTHDAY=-8`, calendar); export (JSON and printable) and delete.
  Migration `0005_goals.sql` (tables `goals`, `goal_checks`; `reminders` rebuilt to allow the new kind, rows and order
  kept); encryption purpose `goal`; stylesheet v25. Consent text v2 now also names goals (v2 is not live yet, so no
  new version); privacy section, DPIA and runbook updated. Q8 and Q9 built as proposed, not yet confirmed. 311 tests.
  Checked in the browser with the dev stub: add, check, card (EN dark desktop), review page (DE dark), and at 375px in
  light: goals, new, review, week, Today, history, the reminder form with no sideways scroll. HU/DE texts are drafts.
  Review (coach-reviewer, Opus, high): **ready**, no blocker or major; six minors, fixed: review text typed for a goal
  without both answers was dropped (now shown again, the goal's choices marked); a copy made at a review came back after
  being deleted (now copied only on the first move to keep or change, and the page says a later change of mind means
  deleting the copy); a "new goal" form sent again after its quarter ended could change that quarter's goal (the update
  now matches the quarter); a week spanning two quarters hid last quarter's checks on the week page (now listed), and
  a check form sent after the quarter changed said "saved" (now says nothing was saved); wording (past-quarter review
  line, "from an earlier quarter", "Goals checked: n"). Left: the migration has no test with existing reminder rows
  (the reviewer ran it by hand on SQLite with rows and foreign keys on: rows, order, indexes and the CHECK kept); the
  review tests copy only "late" (the in-window copy is tested as a function); the goals words in the HU/DE consent
  text are new drafts for the owner. 315 tests.
- 2026-12-05: **C13 committed and pushed** to main (owner: "Commit and push"); not deployed. Before deploy: Lore
  Online publishes the privacy section that names goals, the owner checks the HU/DE goals texts, Q8/Q9 confirmed.
- 2026-12-05: **C14 mockups** (owner: "start C14 mockups"): 8 pictures from a throwaway copy (shield page desktop light
  and dark, kept shields, phone, new user; the change form desktop and phone). Owner: "Build it like this".
- 2026-12-05: **C14 personal shield built** (owner: "Build it like this"), not committed. `/shield`: a shield in four
  parts (my values: the top 3; my strengths: one line per Big Five trait and band from the latest test,
  `content/<lang>/strengths.md`, a new owner-checked draft; this quarter's goal titles; what I'm proud of: up to 3
  lines) and a motto on a ribbon. Parts with nothing to show are plain silver with a link to where they come from.
  `/shield/edit`: a symbol (16, Coach's own, Q10) and a colour (7 tinctures; the symbol is dark on gold and silver,
  light on the others) per part, the motto (60) and the lines (160 each), with this quarter's gratitude lines to tick
  (Q11; read again on the server by date and index, cut at a word to fit). "Keep this quarter's shield" saves an
  encrypted frozen copy (one per quarter, the latest wins), listed as thumbnails, viewable at `/shield?q=YYYY-Qn` and
  deletable. `/shield/print` and `/shield/shield.svg` (made by the Worker, escaped, an attachment), both also for a kept
  quarter. Migration 0006: `shield` (symbols and colours as keys, motto and lines encrypted, purpose "shield") and
  `shield_snapshots`. Export (JSON and printable), delete, Tools menu ("Know yourself"), EN/HU/DE texts, consent text
  (still coach-consent-2, not live) names the shield, privacy section, DPIA and operations updated. Stylesheet v29 (the
  mockup copy had used v26–v28 in the dev browser). 343 tests (28 new). Browser (dev stub): the page, the change
  form with a symbol, colour, motto, typed and picked lines saved, keep, the kept view, print, the SVG download
  headers; EN light and dark at desktop, DE dark at 375px with no sideways scroll; no console errors. Not tested:
  printing on paper, opening the SVG in other apps, real phones, Safari/Firefox, a screen reader.
- 2026-12-05: **C14 review** (`coach-reviewer`, Opus, high effort): ready after fixes, no blocker or major. Fixed:
  the motto is now in the shield's label (role="img" hid it from screen readers) and kept-shield thumbnails are
  hidden from them; the DPIA says goal titles, journal lines and strengths lines copied into a kept shield stay until
  that copy is deleted; a ticked journal line carries a short hash of its text, so one edited or deleted since the form
  was shown saves nothing and says so (it was dropped or swapped silently); control characters are taken out of the
  motto and lines (they made the SVG file invalid XML); "Keep" is not offered and refused while the motto and lines
  can't be opened (it would have replaced a good copy with an empty one); HU strengths "ES middle" reworded ("a jó és a
  nehéz időszakaidat", not only the low points). Tests added for each, and for the crisis box on the kept and print
  views. Left: no test of keeping at a quarter edge (keep uses the same quarterOf/todayIn as goals, tested in C13);
  delete is tested through the cascade (the c2 test checks ACCOUNT_TABLES against the schema); the goals delete help
  text doesn't mention kept shields (the privacy section does). 348 tests.
- 2026-12-06: **C14 committed and pushed** (owner: "Commit and push"), not deployed. Deploying C12–C14 still waits for
  Lore Online's published privacy section (goals and the shield), the owner's check of the HU/DE texts and the
  strengths lines, Q8–Q11, and the owner's word.
- 2026-12-06: **C14 review gaps closed** (owner: "fix the three small review gaps"), not committed. Tests: keeping
  at the edge of a quarter (fake clock at 2026-12-31 22:30 and 23:30 UTC: kept as 2026-Q4, then 2027-Q1 in Vienna
  time, each with its own quarter's goal titles); "Delete my Coach data" on the My data page removes the shield and
  kept copies. The goal delete help now says the title stays in kept shields (EN/HU/DE; HU/DE drafts). 350 tests.
  Not reviewed on its own: the review before the next deploy covers it.
- 2026-12-06: **C14 review gaps committed and pushed** (owner: "Commit and push"), not deployed.
- 2026-12-06: **Deploy walk-through with the owner.** Q8–Q11 decided (kept as built). HU/DE goals and shield texts and
  the strengths lines in EN/HU/DE checked by the owner ("Texts are OK"). Left before the C12–C14 deploy: Lore Online
  publishes the updated privacy section, the pre-deploy review, the owner's word.
- 2026-12-06: **Lore Online published the C12–C14 Coach privacy section** (EN/HU/DE, owner's approval in its session;
  lore-online 419a1d5, room service version c303cf28, policy date 2026-12-06; Coach checked the HU/DE wording, three
  fixes applied). Checked live from here: `/privacy` in EN/HU/DE shows 2026-12-06 and the goals and shield parts.
  Migration rehearsal: 0004–0006 applied locally to a database holding 0001–0003 with accounts and reminders; the
  `reminders` rebuild kept every row unchanged, both indexes are back, no foreign-key errors, a quarter_review
  reminder can be stored and deleting an account still cascades.
- 2026-12-06: **Pre-deploy review** (`coach-reviewer`, Opus, high effort) of bcc3175..78fde44 (tool hints, C12, C13,
  C14) plus the walk-through's doc changes: **ready**, no blocker or major. Fixed before the deploy (owner: "Fix first,
  then deploy"): (1) removing or renaming an own value now also unlinks goals that served that slot (a goal for
  "Faith" showed "Serves: Fitness" after own1 was renamed); (2) saving the shield form while the motto and lines can't
  be opened, with none typed, keeps them as stored and changes only symbols and colours (it wrote empty ones over them);
  (3) the runbook notes a D1 Time Travel bookmark before production migrations. A test for (1) and (2) each, failing
  without the fix. `content/*/values.md` headers say "confirmed by the owner 2026-12-05". 352 tests. Rollback note
  for this release: older code treats a `quarter_review` reminder as `custom` (moves `next_at` without sending) and its
  export leaves out the six new tables; delete still cascades. Not checked: the migrations on real D1 (rehearsed
  locally and by the reviewer on SQLite), browsers, phones, screen readers.
- 2026-12-06: **C12–C14 and the tool hints deployed** (owner: "Commit, push, deploy"): commit 7744535, Worker version
  f686fb9e-5a86-45a5-b960-56a4d4353477. Before migrating, D1 Time Travel bookmark
  `000000b3-00000000-00005139-c9e73a3a972ace31f98b9b71bff212da` (restorable for 30 days); production held 0 reminder
  rows. Migrations 0004_values, 0005_goals, 0006_shield applied; schema checked (value_*, goals, goal_checks, shield,
  shield_snapshots and the rebuilt reminders indexes present). Live checks: https 200 with CSP, HSTS and no-store;
  http 301 to https; /health ok; /dev/oauth/authorize 404; app.v29.css served; /values, /goals, /shield and the SVG
  download redirect to sign-in when signed out. Not checked: a real sign-in on the new pages (owner's step), Workers
  Logs content (config unchanged since C11's check), phones, Safari/Firefox, screen readers.
- 2026-12-06: **Button rows and values as tags** (owner: "the controls list is a bit odd", then "Yes, tags" after a
  mockup in the dev browser), committed and pushed as 9d67325. Button rows: a form in a `.buttons` row no longer keeps the browser's
  16px bottom margin (the shield's "Keep" button sat 8px higher), every `.button` has a 1px border (filled and outlined
  buttons are the same height) and rows centre their items (a button next to a link lines up). Values: the 30 values
  on "Choose your values" are tags (pills, a ✓ and the accent colour when chosen) instead of a long list; each is still
  a checkbox in its label, its one-line meaning stays for screen readers and as a tooltip, and "What each value means"
  opens all lines (new key `values.meanings`, HU/DE drafts). Stylesheet v33 (v30–v32 only ever in the dev browser).
  353 tests. Browser (dev stub): shield buttons same top and height; tags by click and keyboard (Tab, Space, visible
  focus ring); meanings list; dark desktop, light 375px with no sideways scroll. Not tested: real phones,
  Safari/Firefox, a screen reader.
- 2026-12-06: **Review of 9d67325** (`coach-reviewer`, Opus, high effort, before deploying it): **ready**, three minors,
  fixed before the deploy: the ✓ on a chosen tag has empty alternative text (it was read as part of the value's name);
  without `:has()` (old browsers) the checkboxes show again instead of tags with no visible state; tag borders use
  `--muted` (the `--line` border was about 1.4:1, now about 6.5:1 light, 7:1 dark). Stylesheet v34. Left: in HU/DE at
  375px a button whose label wraps is taller than its neighbours (cosmetic).
- 2026-12-06: **Values as tags and button rows deployed** (owner: "Commit, push, deploy"): commit 864f248, Worker
  version 99dd8a18-e390-4e52-9111-b82dba3c80c7, no migrations. Live: https 200 with CSP, HSTS and no-store; http 301;
  /health ok; dev stub 404; app.v34.css served with the tag rules; /values/choose redirects to sign-in when signed out.
  Not checked live: the signed-in pages (owner's step).
- 2026-12-09: **Contract v1.7 (Apple sign-in) built, not committed** (owner: "Yes, prepare it"). Lore Online's v1.7
  (approved by the owner) lets `idp` be `apple` and asks apps to accept any provider name. Coach now accepts any
  `idp` string of 1–64 characters (it never stores, logs or shows it); the home page's sign-in note no longer names
  providers; `docs/privacy-coach.md` and `docs/dpia.md` say Google, Discord or Apple (Lore Online publishes the policy
  wording in its AP4). Review (coach-reviewer, Opus, high): ready; two minors fixed (the shape check was stricter than
  the contract, now only a length check; this plan's provider lines). Lore Online's Apple web release (AP5) waits for
  this to be live. Not tested: a real Apple sign-in (exists only after AP5).
- 2026-12-09: **Contract v1.7 deployed** (owner: "Commit, push, deploy"): commit 6d801cf, Worker version
  0c7101e0-5d2b-4167-9a91-b007ef327ff8, no migrations. Live: https 200 with CSP, HSTS and no-store; http 301; /health
  ok; dev stub 404; the home note without provider names. Lore Online told it can go ahead with AP5. Not checked: a real
  Apple sign-in (after AP5). Same day, before it: COACH_DATA_KEY was unusable in production ("Coach is misconfigured."
  on the first values save; nothing had been encrypted yet); the owner set a new key, and values now save encrypted.
- 2026-12-13: **Programme gaps fixed, not committed** (owner: "fix the gaps in the programme"). Every day of the 4-week
  programme now has its own link to where the task is done (`DAY_TOOLS` in `src/programme.tsx`, was one tool per
  week). Reflection tasks say to write in today's journal note (week 1 day 3, week 4 day 2); week 1 day 5 ends by
  choosing values; week 4 now sets a reminder (day 3), makes the habit a quarterly goal tied to a value with a plan for
  hard moments (day 4, old days 4–5 merged), does the values check (day 5) and ends on the shield (day 7); the
  look-back days open "Your week". Same `start-4w@1` and 28 days, so running programmes keep their ticks. EN/HU/DE
  texts are drafts for the owner. Review (coach-reviewer, Opus, high): ready; minors fixed (day 25 says to pick values
  first if there are none; "hálanapló" / "Dankbarkeitstagebuch" instead of a bare "journal"; HU "heti értékelés" as in
  the UI; unused `programme.tool4` removed). Left: a ticked day shows today's task text, not the one ticked (no real
  programme reaches the changed days before 2026-12-29). Not checked in a browser.
- 2026-12-13: **Programme fix deployed** (owner: "Commit, push, deploy"): commit 9fa5d7b, Worker version
  08af810a-699e-4fd5-89b6-8aaba98071e4, no migrations. Live: https 200 with CSP, /health ok, dev stub 404, /programme
  redirects to sign-in when signed out. Not checked live: the signed-in programme page.
- 2026-12-13: **Owner's live tests and text check** (owner: "except 11 it was tested, it was also tested in HU/EN, only
  german is not review-ed and tested"). Tested by the owner in production: sign-in with Apple, Google and Discord,
  consent, entries, My data, sign-out, delete, values, goals, the shield and the programme. EN and HU texts reviewed
  and tested (suggestions, programme, interface); `content/` headers updated. Still open: a real reminder email with
  the one-click unsubscribe; the German texts and pages (not reviewed, not tested); **importing the `.ics` calendar
  files into Google, Apple and Outlook calendars: not tested, and important to the owner**. The HU/DE Big Five items stay marked
  "not scientifically validated" (the owner's check is not a validation).
- 2026-12-13: **Calendar files checked against RFC 5545** (owner: "Yes, check them"). Real files from the dev setup for
  all six reminder kinds (with a custom name holding commas, semicolon, backslash, emoji and accents), in six zones
  (Vienna, London, New York, Sydney, Kolkata, São Paulo), checked by a script: CRLF lines, at most 75 octets, no split
  UTF-8 character, balanced components, required properties, unique UIDs, the event's zone defined, each first date
  on its rule (weekly days, quarter review 7 days before quarter end), and the VTIMEZONE giving tzdata's offset for
  every hour from 2025-06 to 2032. No problems; nothing changed. Still for the owner: importing into Google, Apple
  and Outlook (alarms, re-import, times).
- 2026-12-13: **Data key fixes built, not committed** (owner: "do the two small fixes 10 and 11"). `/health` also
  checks that `COACH_DATA_KEY` can be used (500 and `{"ok":false}` if not, without saying why); spaces and line breaks
  around the key are ignored; a `MisconfiguredError` logs its fixed message naming the setting (for example
  "COACH_DATA_KEY is not base64"), never the value. Tests for each. Review (coach-reviewer, Opus, high): ready; its
  three minors fixed (a failing /health now logs `health failed` with the reason; the reminder cron logs the same way
  through one `logReason` helper; a database error in /health also answers `{"ok":false}`). Left as a follow-up for
  the owner: `COACH_COOKIE_KEY` has the same weak point (not trimmed, not checked by /health).
- 2026-12-13: **Calendar import signed off by the owner** ("calendar works well signed off"): the `.ics` files from
  production, imported into the owner's calendar apps, work as expected. Still open from the live tests: a real
  reminder email with the one-click unsubscribe.
- 2026-12-13: **Data key fixes deployed** (owner: "Commit, push, deploy"): commit 32411d5, Worker version
  4719ae01-2ae4-451c-b010-1ac10f584a16, no migrations. Live: https 200 with HSTS, http 301, dev stub 404, and
  `/health` `{"ok":true}` 200, which now also confirms the production `COACH_DATA_KEY` is usable.
- 2026-12-13: **Cookie key fix built, not committed** (owner: "Yes, cookie key too"). `COACH_COOKIE_KEY` now gets
  the same treatment as the data key through one shared `secretBytes` check in `src/crypto.ts`: spaces and line
  breaks around it are ignored (existing cookies and unsubscribe links stay valid), `/health` checks it, and a missing
  or bad value is a `MisconfiguredError` naming the setting ("Coach is misconfigured." page, log line), never the value.
  Review (coach-reviewer, Opus, high): ready, no defect in the change; it found an older untruth in
  `docs/operations.md` (a new cookie key does not sign anyone out: sessions are random tokens), fixed: the leaked-key
  step now also deletes all sessions, since a leaked key could forge a sign-in.
- **2026-12-13, reminder form fixes (built, not committed):** the owner found "Also send by email" not working: it was
  disabled without a confirmed address, which looked broken. Now the form shows that checkbox only with a confirmed
  address; otherwise a short offer ("Want this reminder by email too?") with a button to the email section, or, while
  a link is on its way, a note to click it. HU/DE texts are drafts for the owner. Found while checking: a new reminder
  opened with no days ticked (an import cycle left `ALL_DAYS` undefined in the kinds' defaults, since C10a aa734cd, live
  since go-live 2026-12-04; only gratitude and own reminders, nothing stored was wrong);
  `ALL_DAYS` now lives in `src/reminder-kinds.ts`. Tests for both; checked in the browser (dev stub, DE, phone width).
- **2026-12-13, review of the reminder form fixes** (coach-reviewer, Opus, high): code ready; four minors, fixed: the
  plan line's dating (the days bug came with C10a, not C13); an expired link gets its own line, and the pending and
  expired panels link to the email section too; "saved either way" became "you can save this reminder now and add
  email later" (the link leaves an unsaved form); HU uses "hivatkozás" as the other email texts. Wrong days never
  reached stored reminders (the form always sends its days), so nothing to repair.
- **2026-12-13, a goal tied to several values and the small issues (built, not committed; owner: "A goal tied to
  several values solve with Known small issues together"):** a goal serves up to 3 of the person's values (tags as on
  the values page; a fourth is refused with the picks kept). Stored in the same `goals.value_slot` column as slots
  separated by spaces (slots never contain one), so no migration and a carried-over goal copies them; removing or
  renaming an own value takes out only that slot. Shown as "For: Health, Honesty" on the goals page and the review;
  the export's `value` became `values` (a list), the printable page lists them. Button rows: buttons in a `.buttons`
  row share its height, so a wrapped HU/DE label no longer leaves one taller (stylesheet v35; checked in DE at 375px on
  values and shield). Programme: a ticked day shows the day's text as it is now; no fix in code: production has no
  programme, and the rule (wording fixes fine, a changed task needs a new programme id) is now a comment at
  `PROGRAMME_ID`. "Show older" skipping part of a day stays a known limit: only thought records can reach 250 in a
  day or two. Tests for each; checked in the browser (dev stub, DE, phone width): two values saved and shown.
- **2026-12-13, review of the goal values and small fixes** (coach-reviewer, Opus, high): fix first, one major and two
  minors, all fixed: plain links in a button row ("Back to values") were stretched with their text 12px above the
  button label, now centred (`.buttons>:not(.button):not(form)`, with a test); the "up to 3" limit counted values the
  person no longer has, now counted after dropping them; plan §6.2 and §6.3, the DPIA and the export comment now say
  several values. Checked fine: the SQL that removes one slot (start, middle, end, alone, `care` vs `self-care`), no
  other reader compares `value_slot` to one slot, the reminder fixes. Not checked: Lore Online's published privacy
  text (still fine: goals store only value keys, the same kind of data). Re-check by the same reviewer:
  ready (link level with the button label again, measured in headless Chromium).
- **2026-12-13: cookie key fix and reminder/goal changes deployed** (owner: "deploy it"): a424306 and dbc3f8d, Worker
  version 6819c1b5, no migration. Pre-deploy review of 32411d5..dbc3f8d (coach-reviewer, Opus, high): ready; two
  minors noted, nothing to change: a rollback to 4719ae01 would show multi-value goals as "a value no longer on the
  list" and an edit there would drop their values; Lore Online's HU/DE privacy line on goals is singular (EN already
  covers several), a wording tweak for its next policy update. Checked live: https 200 with CSP, HSTS and no-store,
  http 301, `/health` ok (both keys), `/dev/oauth/authorize` 404, stylesheet v35. Not checked live: the reminder form
  and goal pages signed in (the owner's account), a real reminder email.
- **2026-12-13, "What I'm proud of" on its own page (built, not committed; owner: "idea 12 please deliver it", the
  §6.3 suggestion (1)):** `/shield/proud` holds the 3 lines and the pick from this quarter's gratitude journal (moved
  from `/shield/edit`, same checks: picks read again on the server, at most 3 lines, control characters out). The
  change page keeps the four parts' symbols and colours and the motto, and links to the proud page; the shield's proud
  card links there too ("Write what I'm proud of" when empty, "Change what I'm proud of" when filled). Same `shield`
  table and encrypted body: each page keeps what the other holds; no migration, no privacy change. New texts in
  HU/DE are drafts. Tests (c14 adapted, 3 new); checked in the browser (dev stub, EN): a pick added a third line.
  Review (coach-reviewer, Opus, high): ready, four minors, fixed: the motto-too-long text no longer names lines; with
  a motto and lines that can't be opened, each page says that saving it also clears the other half (same data result
  as before the split, now said); the edit page's link to the proud page moved after the form (it dropped unsaved
  choices); "this quarter" moved to the journal picks (the lines aren't tied to a quarter), HU link "Módosítom, amire
  büszke vagyok"; two tests added (an empty proud save keeps an unreadable body; a proud save after the session ended
  goes back to the proud page).
- **2026-12-13: "What I'm proud of" page deployed** (owner: "Commit, push, deploy"): b0e708d, Worker version
  1c15bace, no migration; the slice review above was the only change since the last deploy. Checked live: https 200
  with CSP, HSTS and no-store, http 301, `/health` ok, `/dev/oauth/authorize` 404, `/shield/proud` sends a signed-out
  visit to sign-in. Not checked live signed in (the owner's account).
- **2026-12-15: owner's sign-offs.** DPIA approved ("sign off the DPIA Approved"; `docs/dpia.md` dated), the privacy
  text OK ("Privacy text is also ok"), the `content/` texts OK ("7 is also ok"; `content/safety.md` marked checked), and
  the HU drafts of the 2026-12-13 changes (email offer, goals with up to 3 values, the proud page) good ("2 is good too
  except german, I did not check it"). Still open: every German text and page, Q4 and Q6, a real reminder email, phones,
  Safari and Firefox, what Workers Logs store. HU/DE Big Five items stay marked not validated.
- **2026-12-15: owner's live tests.** Coach on a phone "worked well" (which phone and browser not said); the "What I'm
  proud of" page tried live, signed in: "really good". Still not tested: Safari and Firefox on a computer, a screen
  reader, a real reminder email, what Workers Logs store.
- **2026-12-15: Workers Logs checked by the owner** (dashboard, Observability, last 7 days, 2026-12-09 to 2026-12-15):
  no events, 0 success and 0 errors. So no request logs are kept (invocation logs off, as set) and Coach wrote no error
  line in that week, although people used it (the owner's tests of 2026-12-13 and 2026-12-15). Not seen yet: what one
  of Coach's own error lines looks like in production (none happened); `/health` failures and decrypt errors would be
  the first.
- **2026-12-15: a real reminder email tested by the owner:** "tested fine" (confirm link, reminder and one-click
  unsubscribe; which mail apps not said).
- **2026-12-15: Firefox and WebKit tested by the Coach session** (owner: "try it if you can do that"; Playwright's
  Firefox 162 and WebKit 27.2, the engine inside Safari but not Safari itself; local dev with the stub, Dev Alice;
  375 px phone and 1280 px desktop). All 15 main pages and the German proud page load signed in, a journal line saves,
  no page scrolls sideways, the crisis box is on every journal, tool and results page, no script errors (WebKit's CSP
  "refused stylesheet" lines came from Playwright's own screenshot style, one per screenshot, none without), focus
  outline 3px. WebKit's Tab skips links, as Safari does unless "Press Tab to highlight each item" is on (Option+Tab).
  **Found:** the reminder email box (`input[type=email]` on `/reminders`) has no Coach style in any browser: 13 px in
  Firefox, 11 px in WebKit, small and narrow; an iPhone zooms in on fields under 16 px. **Fixed** (owner: "Yes, fix
  it"): `input[type=email]` joins the text-box rule, stylesheet v36; after the fix 343 px wide, 44 px tall, 16 px in
  both engines. Review (coach-reviewer, Opus, high): ready; its one minor (this line said "not fixed yet") fixed.
  Not tested: real Safari, a screen reader.
- **2026-12-15: Readings and topic programmes refined** with the owner (Q&A, three rounds): §6.4. Not planned as slices
  yet; nothing built.
- **2026-12-15: R1–R3 planned** (owner: "Plan R1–R3"): §6 table, §6.5, choices Q12–Q17 proposed. R2 split into R2a
  (programmes engine, no new personal data) and R2b (mindfulness and the encrypted catch-ups, privacy update). Nothing
  built.
- **2026-12-15: Q12–Q17 decided** (owner: "Accept as proposed"). The Q16 weekly themes are the outline for the
  drafts; the texts themselves are still checked by the owner before each slice's deploy.
- **2026-12-15: R1 Readings library built** (owner: "Start R1"; mid-slice "please also add drawings and diagrams if
  needed"), not committed. `/readings` (topics, search), `/readings/topic/<key>`, `/readings/<slug>`; signed in, the
  way back from sign-in drops the search words; a "Learn" group in the Tools menu, a line on Help when signed in.
  Texts `content/<lang>/readings/` (topics, "About Readings" and the six mindfulness readings, EN/HU/DE drafts for the
  owner), built into `src/generated/readings.json` by `tools/readings-parser.mjs` (strict; same slugs, topics, block
  structure and sources count in every language; slugs checked). Five drawings as inline SVG without words
  (`src/readings-figures.tsx`; captions translated, the drawing hidden from screen readers, colours by class, dark mode).
  Search folds case and accents, needs every word, ranks title hits first; nothing stored. Stylesheet v37
  (`input[type=search]` joins the text-box rule). No migration, no privacy change. 372 tests. Checked in Firefox and
  WebKit (Playwright) on local dev: desktop and 375 px, light and dark, no sideways scroll.
  Review (coach-reviewer, Opus, high): **ready**, minors fixed: the research line on Goyal et al. 2014 now says "not
  found better than other active approaches" (was "about as much as"); an ACT source added to "Thoughts are thoughts"
  (leaves on a stream); "About Readings" says what Coach keeps truthfully (what you write or choose, with account
  details); "After six weeks" reworded (no programme yet); the build checks slugs and block structure across languages;
  a test pins that the search word appears only in the search box. Left for the owner: the readings are about 350–430
  words (shown as 2 minutes; HU "About" 1), shorter than §6.4's 3–5 minutes; lengthen them, or change §6.4.
  **Then (owner: "Yes, lengthen them"; "also have better drawings use fable model if needed"):** each mindfulness
  reading got "An example" (three paragraphs with a fictional person) in EN/HU/DE, so all six build as 3 minutes
  ("About Readings" stays 1–2, an info page). The five drawings were redrawn by an agent on Fable (after the owner
  added Fable credits): one set with a seated neutral person, hills, a stream, an hourglass and three coloured circles
  with a heart; colours from theme tokens with `color-mix()`, no words, no style attributes; stylesheet v38. Re-check by
  the same reviewer: **ready**; its two minors fixed (Lena's example no longer implies anxious thoughts are usually
  wrong; an unused `.fig-white` class removed). 372 tests. Seen in WebKit, light and dark, desktop; one drawing at
  375 px. Known: in the body-scan drawing the foot looks a bit like a small post.
- **2026-12-15: R2a programmes engine built** (owner: "go for next"), not committed. `/programme` lists every programme
  (status, "Running"); `/programme/<slug>` is one programme's page (`start-4w`, `mindful-6w`), with start, tick and stop
  per programme, "About this programme" (its care text) one click away while it runs, a link to set a reminder for it.
  Several run at once. Migration 0007: `programmes` keyed `(account_id, programme)` (rows and ticks kept), `reminders.programme`
  (existing programme reminders get `start-4w@1`). Day bits up to 42 read by arithmetic. Texts moved to
  `content/<lang>/programmes/`; the parser takes any number of weeks and an optional `- reading: <slug>` per week (the
  build checks it exists in every language). **Mindfulness 6-week practices drafted in R2a** (EN/HU/DE, for the owner),
  not R2b, because the engine needs a real 42-day programme to test; R2b keeps the catch-ups. Today one row per running
  programme; Your week, history, calendar, reminders, the `.ics` file and emails name the programme; export version 2
  (`programmes` array, reminders' `programme`). Stylesheet v39. 383 tests (new `test/r2a.test.ts`: two at once, days 33
  and 42, 404s, export, reminders, .ics and email per programme). Migration tried with sqlite3 on a copy at 0006 with
  old rows, and on the local dev database (Dev Alice's 4-week run kept on day 13); browser check with the dev stub.
  Review (coach-reviewer, Opus, high): **fix first, minors only**: a programme reminder with no programme (written by
  pre-R2a code between migrate and deploy) now counts as the start programme everywhere (test added); the plan says the
  reminder form offers every programme; stale `programme.md` paths fixed. **Deploy note:** 0007 doesn't work with the
  previous code (its start query's `ON CONFLICT (account_id)` fails, its tick and stop touch every programme): run the
  migration and the deploy right after each other, and a rollback past R2a needs a D1 Time Travel restore. **Before
  deploy (the owner's call):** check the mindfulness texts and the DPIA/privacy wording ("programmes", plural; the DPIA
  was edited after its sign-off), and Lore Online republishes the privacy line; or deploy R2a together with R2b.
  Not tested: a real deploy, phone layout beyond screenshots, Safari.
- **2026-12-15: R2b weekly catch-ups built** (owner: "go for R2b"), not committed. In topic programmes (those whose weeks
  have a reading: mindfulness now, boundaries later; the start programme has none), each week has an optional catch-up:
  the three Q13 questions, up to 500 characters each, encrypted (purpose `catchup`), no score; edit and delete on its
  page `/programme/<slug>/catchup/<run start date>/<week>`, with the crisis box. The programme page offers it as a card
  on a week's last day and as a link on other days and for past weeks. New catch-ups only for the current run and weeks
  it has reached (a stopped run: up to its stop day); an earlier run's catch-ups stay and can be edited (Q15). Stopping
  and starting again on the same day keeps the same run date, so that run's catch-ups stay with it (accepted edge).
  Shown in History, the calendar and Your week; in the export (`programmeCatchups`), the printable My data page (with
  date) and Delete. Migration 0008 (`programme_catchups`, keyed by account, programme, run start date, week). Privacy
  text and DPIA name the catch-ups and their encryption; the programme page says catch-ups are stored. 390 tests (new
  `test/r2b.test.ts`); browser check with the dev stub (card on day 7, save, History). Review (coach-reviewer, Opus,
  high): **fix first, minors only, all fixed**: the encryption list in the privacy text; "only your progress is stored";
  catch-ups limited to topic programmes; a delete after the session ended no longer says "text not saved" (and that
  page answers 200); a stopped run counts weeks to its stop day; dates on the print page; HU/DE wording; tests for the
  sign-in redirects, an unreadable catch-up and old or stopped runs. **Before deploy:** the owner checks the catch-up
  texts and the privacy/DPIA wording; Lore Online republishes Coach's privacy section (programmes plural, catch-ups,
  their encryption). Not tested: phone width, HU/DE pages in the browser.
- **2026-12-17: privacy and DPIA wording for R2a and R2b approved by the owner** ("yes, approved"): programmes in the
  plural, the 6-week mindfulness programme, weekly catch-ups and their encryption (`docs/privacy-coach.md`,
  `docs/dpia.md` as of 242589b). Sent to Lore Online to republish Coach's section (EN verbatim, HU/DE checked by the
  Coach session, then the owner's OK on their version).
- **2026-12-17: Lore Online published Coach's updated privacy section** (EN verbatim; HU/DE checked by the Coach
  session, three fixes; the owner: "looks good"): `/privacy` dated 2026-12-17 in EN/HU/DE, checked live by the Coach
  session (Lore Online Worker b5c29143, commit 4643805). R2a/R2b no longer wait on Lore Online; they still wait for the
  owner's check of the mindfulness practices and catch-up texts, the pre-deploy review and the owner's word.
- **2026-12-17: the owner checked the R1 readings: "readings are ok"** (texts). The owner wants to rethink the UX
  design of the layout next (open).
- **2026-12-17: the owner checked the mindfulness programme texts: "mindfulness texts are ok too"** (EN/HU practices,
  care text, catch-up questions). R1, R2a and R2b now wait only for the pre-deploy review and the owner's word
  (German texts still unchecked, as for the rest of Coach).
- **2026-12-17: UX review of navigation, menus, Today and readings** (owner's request; independent reviewer, Opus,
  high; desktop, 721px and 375px, DE/HU, dark). Findings: the Tools menu is taller than the screen (hints under every
  item); the top bar overflows between 721 and ~1000px; "+ New" shows twice on phones (bug); Reminders twice on More;
  programme rows on Today carry the whole task (two lines, cut off); readings have a long "More on this topic" list and
  separate topic pages. **Owner's choices:** My results into Tools, Readings into the main bar; on phones Readings
  replaces History in the bottom bar; hint lines only on the phone's More page (desktop Tools menu names only); remove
  the topic pages (previous / next within a topic, one "← Readings" link). Open: Today rows option A (short name and
  day) or B (plus the task on one line). Not built yet.
- **2026-12-17: UX redesign built** (owner: "Yes, apply it", after before/after pictures of a trial copy and one
  change: My results back under the Big Five test), not committed. Top bar Today · Calendar · History · Readings ·
  Tools; My results sits in Tools under Personality test (↳), and the test page links to it; desktop Tools menu names
  only, short hints on the phone's More page and as each tool's start-page line (shortened EN/HU/DE); phone tab bar
  Today · Calendar · + · Readings · More, History first on More; phone layout below 1000px (the bar overflowed at
  721–1000px), one "+ New" on phones (bug), Reminders no longer twice; Today's programme rows show the short name and
  day (option A: "Mindfulness · day 9", `programme.short.*`); readings: one "← Readings" link, previous / next within
  the topic, a link to the programme week; topic pages removed (301 to the list's anchor, unknown 404). Stylesheet v42.
  390 tests; browser check (desktop HU, phone 375px, 950px). Review (coach-reviewer, Opus, high): **fix first**: one
  major (the readings nav reused `.prev-next` and broke the Older/Newer bar on entry pages) and minors (one-column
  layouts at the same 1000px, a silent "↳", the nav's own label and hidden arrows, wording: "Starter programme",
  DE "Vorheriges"/"{name}, Woche {n}", HU "Eredményeid időrendben", shorter readings hint; even tab columns); all
  fixed. Not tested: light mode, keyboard only, 320px, Safari, a screen reader.
- **2026-12-17: UX redesign re-checked by the reviewer: ready.** The major fix was reproduced in WebKit (the
  Older/Newer bar matches v39 again). Left from that check and then fixed: tab labels were cut on both sides at
  320px (now one label span with an ellipsis, "Olvasmá…" at 320px in HU), and the unused `readings.more` text was
  removed. Stylesheet v42 (v40 and v41 never shipped).
- **2026-12-17: release prepared** (not deployed). In it, since b0e708d (Worker 1c15bace): f077a7b (email box),
  1fcc769 (R1 Readings), 0579693 (R2a programmes, migration 0007), 242589b (R2b catch-ups, migration 0008), bfa7a96
  (UX redesign, stylesheet v42). Production has 0001–0006; `npm run db:migrate:prod` then `npm run deploy`, back to
  back. 390 tests; predeploy guard and a dry-run bundle pass, no new bindings. Privacy section live on Lore Online
  (2026-12-17). Pre-deploy review (coach-reviewer, Opus, high): **ready**, no blocker or major. Accepted minors: in
  the seconds between migrate and deploy the old code can't start a programme (500); a programme tab opened before
  the deploy gets a 404 on its old buttons (reload fixes it); no test yet for a programme reminder with
  `programme = NULL` (only the old code writes one, and the new code reads it as the start programme). Rollback after
  0007 is the old Worker plus D1 Time Travel, not a Worker rollback alone. Not tested: a real programme reminder email,
  Safari, a screen reader, light mode on the new pages, the German texts.
- **2026-12-17: deployed** on the owner's "Deploy now": migrations 0007 and 0008 on the EU database, then bfa7a96
  as Worker 481b928b (R1, R2a, R2b, the UX redesign and f077a7b). Checked live: https 200 with CSP, HSTS and
  `no-store`; `/health` ok; the dev stub 404; `app.v42.css` served; http goes to https; `/readings`, a reading and
  `/week` send signed-out visitors to sign-in (one request right after the upload still met the old version and got a
  404). Not yet verified live: the owner's sign-in, a programme, a catch-up, readings, a programme reminder email.
- **2026-12-17: Readings list as a table of contents** (owner: "Yes, apply it", after before/after pictures), not
  committed: each topic is a numbered list, one line per reading (title, dotted leader, "3 min"), no summaries (search
  results and the reading page keep them), and a link to the topic's programme under it. Stylesheet v43. Review
  (coach-reviewer, Opus, high): ready; three minors fixed (`role="list"` for Safari, spaces between title and minutes
  for screen readers, `t(prog.name)`), plus a test that a topic without a programme gets no link. 390 tests; browser:
  HU desktop and 375px dark, DE 320px light, no sideways scroll. Not tested: keyboard only, a screen reader.
- **2026-12-17: Readings table of contents deployed** on the owner's "Review, then deploy": fb430dd as Worker
  9974d1e4, no migration. Pre-deploy review (coach-reviewer, Opus, high) of bfa7a96..fb430dd: ready; one cosmetic
  minor left for later (Safari before 17.4 and Firefox before 128 drop the `content: … / ""` line, so the reading
  numbers don't show there; a plain `content:counter(toc)` before it would fix that). Checked live: https 200 with
  CSP, `/health` ok, dev stub 404, `app.v43.css` served, `/readings` sends signed-out visitors to sign-in.
- **2026-12-17: Programmes menu, History in Calendar** (owner: "programs out from tools … deserve a new whole menu",
  "as we have many programs and will have", "history should be part of the calendar"; "Yes, apply it" after
  before/after pictures), not committed. Top bar Today · Calendar · Readings · Programmes ▾ · Tools ▾: the
  Programmes menu lists every programme by short name, then "All programmes"; Programmes left Tools. The phone's More
  page starts with Programmes (with their length). History is Calendar's third view (Month · Week · History) and
  marks Calendar; the History box on More is gone. Older Safari/Firefox keep the reading numbers. Stylesheet v44.
  This replaces the top bar and switch described in the earlier 2026-12-17 lines. Review (coach-reviewer, Opus,
  high): ready; a stale comment fixed (its note that `hint.programme` was unused was wrong: it is the Programmes page's purpose line). Left as is: "Your week" stays in Tools and is
  also Calendar's Week view; the menu has no height cap (fine for about 10 programmes). 390 tests; browser: HU desktop
  and phone, DE at 1001px. Not tested: light mode, keyboard only, a screen reader.
- **2026-12-17: Programmes menu and History in Calendar deployed** on the owner's "Review, then deploy": 71415e6 (the
  line above says "not committed"; it was committed and pushed as 71415e6) as Worker 1a4d8dc7, no migration.
  Pre-deploy review (coach-reviewer, Opus, high) of fb430dd..71415e6: ready, only that docs wording. Checked live:
  https 200, `/health` ok, dev stub 404, `app.v44.css` served, `/programme` and `/history` send signed-out visitors
  to sign-in.
- **2026-12-17: R3 built** (owner: "Start R3"): the boundaries programme `boundaries-6w@1` (6 weeks, menu name
  "Boundaries" / "Határok" / "Grenzen") on the R2 engine, with weekly catch-ups like mindfulness; a third Readings topic
  `boundaries` with six readings (`bound-what`, `bound-needs`, `bound-styles`, `bound-no`, `bound-ask`, `bound-close`,
  about 3 minutes each, two sources each) in EN/HU/DE; two new drawings (`fence-gate`, `three-styles`). Texts: the
  English readings drafted by Claude (Opus), then revised, with the programme and the Hungarian texts, by Claude on
  Fable (owner: "please do with Fable model"); Fable's monthly limit stopped it before German, so the German readings
  and programme are by Opus (owner: "Opus writes German"); the drawings are Fable's. Every reading ends with the care
  text (if someone hurts, threatens or controls you, that is not a communication problem; 112 and findahelpline.com, see below). No
  migration, no new data, no privacy change. All texts are drafts for the owner. 391 tests; browser: the readings
  with both drawings (EN, dark), the Readings list and the Programmes menu (EN, HU), the programme page (DE). Not
  tested: light mode, phone width, a full 42-day run.
  Review (coach-reviewer, Opus, high): ready after fixes. Fixed: DEAR's third step is "Assert" (as in Linehan), not
  "Ask"; week 6 day 6 no longer asks for a reminder (topic days link to the week's reading); the HU week 3 day 1 says
  2 minutes like the built reading time; a test renders every reading in every language (no style attributes, the
  crisis box, only digits in drawings); a test that every programme has its name, short name and line in EN/HU/DE.
  The care text sent people facing control or abuse to "the help lines below or on the Help page", which list only
  112 and suicide or crisis lines; the owner chose "Reword texts instead": every boundaries reading and the programme
  welcome now say to call 112 (EN: or the local emergency number) if in danger, and to find a free abuse service at
  findahelpline.com; `content/safety.md` and Help are unchanged. 392 tests.
- **2026-12-18: R3 committed and pushed** (owner: "commit and push"), not deployed. A Fable pass over the German texts
  stopped at once on Fable's monthly spend limit, so the German readings and programme stay Opus drafts; suggested
  next: one Fable pass over all of Coach's German, then the owner's German check. The drawings were seen in dark mode
  at desktop width only.
- **2026-12-18: R3 German texts revised by Gemini** (owner: "instead of fable please try something from Gemini"):
  Gemini 4 Neon (High) through Antigravity's command line, on a scratch copy of the files (sandboxed), German only.
  Changes: idiomatic wording instead of calques, a few new titles (synced to the programme's day 1), shorter
  sentences, gender-neutral "dein Gegenüber"; the care sections now repeat "kein Kommunikationsproblem und nicht deine
  Schuld" with 112 and findahelpline.com. Checked here: structure, care text, DEAR, week 6 day 6, build and 392 tests.
  Still a draft for the owner's German check.
- **2026-12-18: R3 deployed** on the owner's "Review, then deploy": 92531a4 as Worker f6f91720, no migration.
  Pre-deploy review (coach-reviewer, Opus, high) of 71415e6..92531a4: ready after fixes, nothing unsafe; its one
  minor (four German readings grew to 4 minutes after the Gemini pass while day 1 said "etwa 3 Minuten") fixed after
  the deploy, with a test that each topic programme's day 1 names its reading's built minutes; not committed or
  deployed yet. Checked live: https 200 with CSP, HSTS and no-store, `/health` ok, dev stub 404,
  `/readings/bound-what` and `/programme/boundaries-6w` send signed-out visitors to sign-in.
- **2026-12-18: development cycle with Neon set up** (owner's request): CLAUDE.md describes the 7 phases; Gemini 4
  Neon (through Antigravity's `agy`, the user-level `ask-neon` skill, plan mode, read only) gives plan checks
  (medium) and a second review next to `coach-reviewer` (high). Dry run on a throwaway branch (deleted, never pushed):
  plan check 102 s, review 115 s, `denied_actions` empty; a first review try failed on a refused read outside the repo,
  as designed. Neon gets Coach's public code and texts only.
- **2026-12-18: German minutes fix and the Neon cycle deployed** (08ea5a0, Worker 8048c35e, no migrations). Pre-deploy
  review of 92531a4..08ea5a0 by `coach-reviewer` (Opus, high) and Neon (high), merged: ready. Findings: stale status
  lines in CLAUDE.md and this plan (confirmed, fixed here); the minutes test matches any ` N ` in day 1, not only the
  reading time (confirmed, minor; all 36 day-1 tasks checked by hand, left as is); Neon could read `.dev.vars` or the
  local database inside the repo (plausible; CLAUDE.md now names them as off limits). Live: 200 with CSP, HSTS and
  no-store, `/health` ok, `/dev/oauth/authorize` 404, reading and programme pages redirect to sign-in.
- **2026-12-22: R4 planned** (owner's request, §6.6): the Big Five results re-evaluated against published data and IPIP's
  own advice, and the Know your Big Five programme. Choices Q4, Q6 and Q18-Q21 accepted by the owner the same day. Nothing built.
  The Neon plan check did not run (account out of credits, HTTP 429); try again before R4a starts.
- **2026-12-22: R4a built** (owner saw before-and-after pictures: "Yes, apply it"), committed and pushed the same day (owner: "commit and push"), not deployed. Results page: a dot
  between two described ends (an inline SVG, `Place` in `src/ui.tsx`) instead of a filled bar, "Nearer to: ..." or "In
  between", a line comparing with the last test, the other two texts under "Other descriptions"; the Today card shows the
  same dots. The number stays in the history table, the export and the screen-reader text. Existing results change by
  themselves; no migration, no new data, no privacy change. New texts EN/HU/DE (the ends, the note, the retake reminder)
  are drafts for the owner. Stylesheet v45. **German items unchanged (Q21):** the study on the German version could not
  be opened (HTTP 403), so neither its item text nor the reuse terms are confirmed; still open.
  Checked in WebKit with the dev stub: EN/HU/DE, 1100, 375 and 320 px, light and dark; no sideways scroll. Not checked:
  a screen reader, a real phone.
  **Review** by `coach-reviewer` (Opus, high): fix first; one major and nine minors. Fixed: the Hungarian line said "jobb
  fel" (right half, but also "better half"), so all three languages now name the end and cite one study; 38 to 57 was
  counted as 19 points because stored scores are rounded (now counted in answer steps); Hungarian "Legutóbb óta";
  German "ruhig" used for two different ends (now "still und zurückhaltend"); the 20-point limit described as the
  compromise it is; stale plan lines; tests for account scope, equal times, HU/DE and every score pair. Not changed: the
  Today card shows no ends (the owner saw that picture with this note and accepted it). The Neon review did not run (no
  credits). 397 tests. Re-review by the same reviewer: **ready**; its two optional wordings taken (the study line says where
  the study comes from and "on average"; Hungarian "Az előző teszt óta").
- **2026-12-22: R4a deployed** (owner: "Review, then deploy"): `9fead41`, Worker `8c65f253`, no migration. Pre-deploy
  review by `coach-reviewer` (Opus, high): **ready**, two minor wording points left for later: "last time" means the last
  test in the same language, so for someone who switches languages it may not be the newest one; and the study line sits
  close to "not a comparison with other people". Neon did not run (no credits). Checked live: headers, `/health`, the dev
  sign-in off, sign-in redirects, stylesheet v45 (one page load still came from the old version during the rollout, then
  30 of 30 new). Not checked live: a results page of a real account. Rollback: Worker `8048c35e`; new CSS after a rollback
  must be v46.
- **2026-12-22: R4b built** (owner: "Start R4b"; "Opus texts, Fable art"), committed and pushed the same day (owner: "Commit and push"), not deployed. Programme `bigfive-6w@1` (six
  weeks, 42 practices), topic `bigfive` with six readings, EN/HU/DE, written by Opus because Fable had reached its spend
  limit; every text is a draft for the owner. Results page: "Read more" per trait and the programme at the end, the same
  for everyone (nothing chosen from scores). Day 2 of weeks 1-5 opens the results. Also the two wording points from R4a's
  pre-deploy review ("your previous test in the same language", "For context:"). No migration, no new data, no privacy
  change. The 11 cited papers were looked up in Crossref / Europe PMC; claims rest on their abstracts, not the full papers.
  **Missing: the two drawings** (`two-ends` in week 1, `one-person` in week 6), waiting for Fable.
  **Review** by `coach-reviewer` (Opus, high): fix first; one major, nine minors, all wording, all fixed. Major: the
  study on naming feelings was about feelings shown in pictures, not one's own. Others: reliability was credited to one
  end only; a frightening paper title was replaced; HU and DE corrections; HU and DE now also name the local emergency
  number (boundaries texts still only say 112: owner's choice). Found in the browser: the previous / next boxes of a reading
  overflowed at 320 px in German; fixed (stylesheet v46). Neon not run (no credits). Re-review by the same reviewer: **ready**; six more small points
  (HU and DE wording), all taken. 399 tests. Not checked: a native reader, a screen reader, a real phone.
- **2026-12-22: R5 planned** (owner: "Everyday stress"): §6 table, §6.7, choices Q22-Q25 proposed, not yet accepted. R4b
  stays in the repository without a release (owner: "keep it in repo no release"). Nothing of R5 is built. Plan check
  by Neon (medium): eight points. Taken: care texts in weeks 3 and 4 and for thoughts of self-harm, a caution for movement,
  practices not presented as tested. Rejected: a privacy change (thought records and catch-ups already hold such notes
  under the same consent), missing links and drawings (readings are open to every user; a text without a drawing shows
  nothing in its place). Open, the owner's call: a check by a psychologist before release.
- **2026-12-22: R5 built** (owner: "Accept and start"), committed and pushed the same day (owner: "Commit and push"), not deployed. Programme `stress-6w@1` (six weeks, 42 practices),
  topic `stress` with six readings, EN/HU/DE, all drafts for the owner. Day 18 opens a thought record, day 40 the
  reminders. McEwen 2007 replaces McEwen 1998 as a source; the larger worry-time trial found no effect on worry either,
  and the reading says so. No migration, no new data, no privacy change; stylesheet still v46 (not deployed yet).
  **Review** by `coach-reviewer` (Opus, high): fix first; one major, eleven minors, all fixed. Major: the worry
  reading named 112 only for self-harm, not for danger from others. Minors: four claims softened to what the studies
  show, German and Hungarian idioms, the longer worry week announced, days 24 and 25 readable on their own, docs.
  Re-review by the same reviewer: **ready**; its last wording points all taken. 401 tests.
  Missing: two drawings (Q25), waiting for Fable. Not checked: a native reader, a screen reader, a real phone. Open, the owner's call: a check by a psychologist before release.
- **2026-12-22: R6 planned** (owner: "Plan Emotions"): §6 table, §6.8, choices Q26-Q28 proposed, not yet accepted. Nothing
  built. Plan check by Neon (medium): eight points. Taken: 112 in the sadness week too, a trauma note for all weeks, a way
  to do "tell someone" alone, own feeling words per language, and a depression-treatment study dropped as a source for
  everyday sadness. Known already: one deploy ships R4b, R5 and R6 together. Open, the owner's call: a check by a psychologist.
- **2026-12-22: R6 built** (owner: "Accept and start"): programme `emotions-6w@1`, six readings and 42 practices in EN/HU/DE;
  tool days 18 (thought record), 32 (gratitude journal), 40 (reminders). No migration, no new data, no privacy change.
  - **Review (`coach-reviewer`, Opus, high): ready after fixes; 5 major, 19 minor, all fixed.** Major: an urge to harm someone
    else had "go to where other people are" as an option; the welcome and week 3 did not mention being hurt or frightened by
    someone; days 13 and 18 could make someone in an abusive relationship doubt themselves; two wrong Hungarian wordings.
    Re-check: all resolved, four small wording points left, fixed after it and not reviewed again.
  - **Neon (high): the gate did not run** (credits ran out). Six German wording hints in the part that arrived were checked
    and taken. Still to run on R4b, R5 and R6 before a release.
  - **Tested:** `check.sh` green (403 tests); WebKit with the dev stub: all six readings at 320 px in EN/HU/DE without
    sideways scroll; programme, list and reading pages looked at in EN and DE, light and dark.
  - **Not tested:** a native HU/DE reader, a screen reader, a real phone. The texts are drafts for the owner; two drawings wait
    for Fable. The reviewer recommends a psychologist's check before deploy.
- **2026-12-23: R7 planned** (owner: "Plan Focus"): §6 table, §6.9, choices Q29-Q31 proposed, not yet accepted. Nothing
  built. Plan check by Neon (medium): eight points. Taken: what to do when someone controls the phone, health alerts stay on,
  no change to medicines, more emergency signs, the tool days named, a real source for week 6. Known already: abstracts only,
  one deploy for R4b-R7, the owner accepts the plan before any text is written, a psychologist's check is the owner's call.
- **2026-12-23: R7 built** (owner: "Accept and start"): programme `focus-6w@1`, six readings and 42 practices in EN/HU/DE;
  day 25 opens reminders, day 32 the thought record; the tool days of the stress, emotions and focus programmes now sit in
  one table (`TOOL_DAYS` in `src/programme.tsx`). No migration, no new data, no privacy change. **Review**
  (`coach-reviewer`, Opus, high): ready after fixes; 23 points, one major (Böttger 2023 was told as a finding about
  attention; its effect was significant only for memory), all fixed. Its re-check found that the new wording for alerts
  could silence a health alarm, plus three small points; fixed, not re-reviewed. **Neon** (high): the first run timed out
  and does not count; the second, in four parts, gave 24 hints: 22 taken, two not (Hungarian reading minutes follow the word
  count; "Miért?" would change the question). **Tested:** `npm run check` (405 tests); WebKit at 320 px in three languages.
  **Not tested:** a native HU/DE reader, a psychologist, a screen reader, a real phone. Texts are drafts for the owner; the
  two drawings (weeks 2 and 4) wait for Fable. Committed and pushed 2026-12-23, not deployed.
- **2026-12-23: Pre-deploy review of R4b-R7** (owner: "do the reviews please"; range `9fead41..1915c50`). **`coach-reviewer`**
  (Opus, high): ready after fixes; 11 points, one major: the Stress tasks of days 17, 18 and 26 didn't leave out being hurt
  or threatened, and reminder emails carry only the task. All fixed; its re-check says **ready for a deploy**, with four small
  leftovers, fixed and not reviewed again. Also fixed: 112 for chest pain, the same help sentence in all four welcomes, fear in
  Big Five week 2, and the live Mindfulness programme's days 20 and 41 now open the thought record and the reminders.
  **Neon** (high): Stress and Emotions texts, 48 hints, 46 taken. **Did not run** (out of credits): Know your Big Five and the
  code. **Tested:** `npm run check` (409 tests). **For the owner:** the DPIA row on reminder emails (corrected: they name the
  programme and the day's task); whether the email subject should be neutral; a psychologist's check, Stress and Emotions
  first; „azt érzem, hogy …” in the live Hungarian Boundaries texts. Rollback to 8c65f253: rows of the new programmes stay
  but are hidden, and their reminders show as the 4-week programme. Not deployed.
- **2026-12-24: Neutral subject for programme reminder emails** (owner: "Neutral subject"): "Coach: today's step" (HU "a mai
  lépés", DE "der heutige Schritt", drafts for the owner) for every programme, so a name such as "Emotions" doesn't show in
  the inbox list. The programme's name and link now stand in the text, below the task and the "You get this
  email because" line, as inbox previews show the first lines. The other reminders keep their subjects; the
  calendar files still name the programme. DPIA row updated. **Review** (`coach-reviewer`, Opus, high; with the four leftovers
  of 595c9d2, all resolved): **ready for a deploy**; one minor (the name could show in the preview after a short task), fixed by
  that order, not re-reviewed; capital letter in the subject left as is. 409 tests. No real email sent with it. Not deployed.
- **2026-12-24: DPIA row on reminder emails confirmed by the owner** ("Yes, confirmed"), as pushed in ac06c45.
- **2026-12-24: No psychologist's check before the release of R4b-R7** (owner: "Release without it"; the reviewer and Claude had
  recommended one for Stress and Emotions). Still open before the deploy: the owner's text check and the deploy go-ahead.
- **2026-12-24: Texts of R4b-R7 OK for the release** (owner: "Texts are OK", asked about the four new programmes, EN/HU/DE).
  Left before the deploy: the owner's go-ahead. No migration in this release. The DRAFT notes in `content/` stay as history.
- **2026-12-24: The eight missing drawings (R4b-R7) made** (owner: check the drawings before the deploy; Fable stopped at the
  monthly spend limit, then "can we try with Opus high ro xhigh based on same pattern"): `two-ends`, `one-person`, `stress-log`,
  `two-sides`, `finer-words`, `feeling-urge-action`, `come-back`, `focus-block`, by one Opus agent (xhigh) in the style of the
  seven existing ones; captions in EN/HU/DE by Opus. No new CSS class, no words in the drawings. The owner saw all eight and
  approved them. **Review** (`coach-reviewer`, Opus, high): **ready for a deploy**; the old seven are unchanged, no harmful
  misreading; the email order of ac06c45 re-checked: resolved. Three minors: two Hungarian captions now use their reading's words
  (fixed, not re-reviewed), stale status lines (fixed), and left for later: the hearts and the scarf differ from the shirt by hue
  only (the captions carry the meaning; an outline needs a stylesheet change). Not tested: a real phone, a screen reader.
- **2026-12-24: R4b, R5, R6 and R7 deployed** (owner: "Commit, push, deploy"): `2f1d588`, Worker 345b944d (before: 8c65f253),
  no migration. Four six-week programmes (Know your Big Five, Stress in everyday life, Emotions, Focus and attention) with 24
  readings and eight drawings, the neutral subject of programme reminder emails, Mindfulness days 20 and 41. **Checked live:** headers,
  https redirect, `/health`, the dev stub off, the events endpoint, the sign-in redirect, new pages ask for sign-in, stylesheet
  v46. **Not checked live:** the new pages signed in, a real reminder email. Rollback to 8c65f253: rows of the new programmes stay but are
  hidden, their reminders show as the 4-week programme.
- **2026-12-24: Two leftovers fixed** (owner: "fix the Hungarian Boundaries phrase and the outlines"). The „én-üzenet” in the live
  Hungarian Boundaries texts (`bound-no`, week 4 day 2) no longer says „azt érzem, hogy …”, which invites a thought, but
  „… érzem magam”, as in Emotions. The hearts on shirts and the scarf have an outline in the surface colour (`.fig-edge`, stylesheet
  v47), so they show without colour too. Seen in WebKit, light, dark and grey. **Review** (`coach-reviewer`, Opus, high):
  **ready for a deploy**, no defect; its wording idea for the task taken (what goes into each gap; not re-reviewed). The two
  Hungarian captions of 2f1d588 re-checked: resolved. Noted, already live: the HU/DE Boundaries texts give 112 without "or your local
  emergency number" (14 files; the owner's call). After a rollback to 345b944d the next CSS change must be v48. 409 tests.
- **2026-12-24: Both fixes deployed** (owner: "Release as it is", so without the local-number addition in the HU/DE Boundaries
  texts): `3ff83ad`, Worker 3beb1875 (before: 345b944d), no migration. Checked live: headers, `/health`, the dev stub off, the sign-in
  redirect, stylesheet v47 with the outline. Not checked live: the pages signed in.
