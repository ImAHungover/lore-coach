# Lore Dungeon Coach: plan (v1)

> Status: **draft, waiting for the owner's approval** (2026-11-29). Nothing is built yet.
> Sources: `CLAUDE.md`, wiki pages `projects/lore-dungeon-coach.md` and `decisions/one-lore-dungeon-account.md`,
> Lore Online's `docs/request-2026-11-29-lore-dungeon-account.md` (Lore Online has no account plan or contract
> for web sign-in yet, so §5 is Coach's proposal, for Lore Online to accept or change).

## 1. What v1 is
A free web app at **coach.loredungeon.com**, in **English, Hungarian and German**, signed in with the
**Lore Dungeon account** (Lore Online: Google, Discord). It has:

| Part | What the user does |
|---|---|
| **Big Five test** | 50 IPIP items (public domain), 5-point scale; results as five bars; history of past tests |
| **Suggestions** | Fixed texts per trait and result band (low / middle / high), with links to Coach exercises |
| **Gratitude journal** | One entry per day: up to three things, optional note |
| **Thought record** | The 7-column CBT form: situation, moods (name + 0–100), automatic thoughts, evidence for, evidence against, balanced thought, moods after |
| **Weekly check-in** | A short look back at the week (see open choice Q3) |
| **Reminders** | Daily gratitude, weekly check-in, Big Five retake every 3 months, own days and times; by email and as a calendar file (`.ics`) |
| **My data** | Consent on first use, export everything, delete Coach data |

Not in v1: AI suggestions, sharing with a coach (v2, opt-in), Apple sign-in, phone app, uploadable content.

## 2. Architecture
One Cloudflare Worker with its own D1 database, on the free plan, same tools as Lore Online so both repos
look alike.

```mermaid
C4Container
title Coach v1 (containers)
Person(user, "User", "Browser")
System_Ext(lo, "Lore Online", "Lore Dungeon account: sign-in, tokens, JWKS, delete webhook")
System_Ext(mail, "Email sender", "Reminder emails only (Q1)")
Container_Boundary(cf, "Cloudflare (free plan)") {
  Container(worker, "Coach Worker", "TypeScript, Hono, server-rendered HTML", "Pages, forms, scoring, reminders cron, export/delete")
  ContainerDb(d1, "Coach D1", "SQLite, EU jurisdiction", "Coach data only, keyed by account ID")
}
Rel(user, worker, "HTTPS", "coach.loredungeon.com")
Rel(user, lo, "Signs in", "redirect")
Rel(worker, lo, "Code for token; fetch JWKS", "HTTPS")
Rel(lo, worker, "Signed webhook: delete, revoke", "HTTPS")
Rel(worker, d1, "SQL")
Rel(worker, mail, "Send reminder", "HTTPS")
```

- **Stack:** TypeScript, Hono, `hono/jsx` server-rendered pages, plain forms that work without JavaScript; a small
  first-party script only where it helps (test progress, autosave draft). Vitest with `@cloudflare/vitest-plugin`,
  Wrangler, D1 migrations. `npm run check` (typecheck + tests) green before every commit.
- **D1 in the EU:** created with `--jurisdiction eu`, so the data stays in the EU.
- **No third parties on any page:** no CDN, no analytics, no fonts from elsewhere; strict CSP
  (`default-src 'self'`, no inline script, `frame-ancestors 'none'`), `Referrer-Policy: no-referrer`,
  `Cache-Control: no-store` on every signed-in page.
- **Logs:** Workers logs keep only method, path and status. No request bodies, no free text, no email addresses
  in logs; URLs never carry personal data (entries use random IDs).
- **Encryption of free text (Q2):** journal and thought-record text, check-in text and the email address stored
  with AES-GCM in the app, key from a Worker secret, one key per account derived with HKDF. D1 is already
  encrypted at rest by Cloudflare; this adds "a database export or console view shows only ciphertext".
  Scores, dates and settings stay plain so they can be queried.
- **Sessions:** after sign-in Coach sets its own cookie `__Host-coach` (random 32 bytes, stored as SHA-256 in
  D1; `HttpOnly; Secure; SameSite=Lax`); idle limit 7 days, absolute 30 days. Every POST checks `Origin` and a
  form token (CSRF).
- **Crisis pointers:** every journal, thought-record and check-in page, and the results page, has a short
  "Coach is not therapy" box with crisis lines for the user's language (texts in `content/`).
- **Time:** the user's IANA time zone (taken from the browser on first use, changeable); reminders stored as
  local rules plus the next send time in UTC.
- **Reminder cron:** every 15 minutes, sends what is due (capped per run), then computes the next time.
  Free plan check before C7: Coach needs 1 cron trigger; Lore Online already uses 2 of the account's limit.

## 3. D1 schema (first migration)
All tables key on `account_id` (Lore Online's stable account ID, the token's `sub`). `ON DELETE CASCADE` from
`accounts`, so "delete Coach data" is one `DELETE FROM accounts WHERE account_id = ?` (plus a check that
nothing is left). `enc` = encrypted text (§2).

```sql
CREATE TABLE accounts (
  account_id      TEXT PRIMARY KEY,          -- token sub
  tag             TEXT NOT NULL,             -- e.g. Lore1#1664, shown in the header only
  lang            TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en','hu','de')),
  time_zone       TEXT NOT NULL DEFAULT 'Europe/Budapest',
  consent_version TEXT NOT NULL,             -- e.g. 'coach-consent-1'
  consent_at      INTEGER NOT NULL,          -- unix ms
  created_at      INTEGER NOT NULL,
  sessions_valid_after INTEGER NOT NULL DEFAULT 0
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
CREATE TABLE checkins (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL REFERENCES accounts ON DELETE CASCADE,
  week        TEXT NOT NULL,                 -- ISO week, e.g. 2026-W49
  mood        INTEGER CHECK (mood BETWEEN 1 AND 10),
  body_enc    TEXT NOT NULL,                 -- JSON {wentWell, wasHard, focus}
  created_at  INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  UNIQUE (account_id, week)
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
  kind         TEXT NOT NULL CHECK (kind IN ('gratitude','checkin','big5_retake','custom')),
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
CREATE TABLE webhook_events (               -- idempotency for Lore Online's webhook
  event_id TEXT PRIMARY KEY, received_at INTEGER NOT NULL
);
```

- Free plan fit: a user writes a few rows a day; 100,000 writes/day and 5 GB are far away.
- `webhook_events` holds only event IDs (no account ID) and is cleaned after 30 days.
- Emails carry no journal content, only "Time for your gratitude journal" and a link.

## 4. Scoring and suggestions
- 50 items, shown 10 per page, order as in the IPIP administration (E, A, C, ES, I in turn). Scale 1–5.
- Score per trait: sum of 10 items (reverse-keyed items as 6 − answer) → 10–50 → `round((sum − 10) / 40 × 100)`.
- Bands: **low 0–39, middle 40–60, high 61–100**. These are positions on the scale, **not percentiles**: there
  are no norms for our users, and the results page says so.
- Traits named Extraversion, Agreeableness, Conscientiousness, Emotional stability, Intellect / imagination
  (IPIP's own names; "emotional stability" rather than "neuroticism").
- Suggestions: one text per trait and band (15 per language), each with strengths, growth ideas and a link to a
  Coach exercise. Drafts in `content/<lang>/big5-suggestions.md`, owner checks.
- HU and DE items: no published validated Hungarian or German version of the 50-item IPIP set was found
  (2026-11-29 search). They are Claude's translations, marked **"not scientifically validated"** on the test and
  results pages. Results from different languages are not compared.

## 5. What Coach needs from Lore Online (proposal)
Lore Online owns the contract; this is Coach's request, to be handed to the Lore Online session after approval.

1. **Web sign-in, authorization code + PKCE.** Coach sends the browser to
   `GET https://online.loredungeon.com/v1/account/authorize?client_id=coach&redirect_uri=https://coach.loredungeon.com/auth/callback&state=…&nonce=…&code_challenge=…&code_challenge_method=S256&lang=…`.
   Lore Online signs the user in (Google / Discord, or the existing session), says "Sign in to Lore Dungeon
   Coach as Lore1#1664", and redirects back with `code` and `state`. Redirect URIs are an exact allow-list
   (plus `http://localhost:8788/auth/callback` for the dev client only).
2. **Token endpoint.** `POST /v1/account/token` with `code`, `code_verifier`, `client_id`, `redirect_uri` and a
   client secret (Coach is a server) → `{ id_token }`. Code single-use, valid 60 s.
3. **Token format:** a JWT, **ES256** (or EdDSA), header `kid`. Claims:
   `iss` = `https://online.loredungeon.com`, `aud` = `coach`, `sub` = stable opaque account ID (never reused, not
   the tag), `tag` (`Lore1#1664`), `name` (display name), `lang`, `nonce`, `iat`, `exp` (≤ 5 minutes), `jti`.
   No email, no provider IDs.
4. **JWKS:** `GET /.well-known/jwks.json`, cacheable; key rotation by `kid` with the old key kept for a day.
5. **Webhook to Coach:** `POST https://coach.loredungeon.com/hooks/lore-online`, body a JWS signed with the same
   keys (`aud` = `coach-hook`) carrying `{ eventId, event, sub, at }`, events:
   `account.deleted` and `app.data_delete` (delete all Coach data), `account.sessions_revoked` (ban or sign out
   everywhere: Coach ends its sessions). Retried with backoff until `2xx`; Coach handles repeats.
6. **Apps used / consent:** Lore Online can record "uses Coach" when it issues a `coach` token. Coach keeps its own
   consent record (the GDPR special-category consent is Coach's).
7. **Account page link:** "Delete Coach data only" on Lore Online's account page sends `app.data_delete`. Coach also
   has its own delete button, which needs no call to Lore Online.
8. **Privacy policy:** Coach writes the Coach section text and a short data-protection assessment
   (`docs/dpia.md`); Lore Online puts the section into the one policy.

**Until this is live (dev stub):** with `DEV_AUTH=true` and a localhost host only, `/dev/authorize` shows a
"pick a test account" page and `/dev/token` issues an `id_token` in exactly the format above, signed with a local
ES256 key, with its own local JWKS. All checking code (signature, `iss`, `aud`, `exp`, `nonce`, `state`, PKCE) is
the real code. The stub refuses to run on any https host.

## 6. Slices
Every slice: code + tests + docs, `npm run check` green, then an **independent review** (a fresh Opus subagent,
high effort, that did not write it) against this plan and the privacy rules; findings fixed or answered, noted in
§8, then commit.

| Slice | Content | Needs |
|---|---|---|
| **C0** | Repo scaffold: Worker, Hono, D1 migration, layout, i18n (EN/HU/DE), CSP and headers, crisis box, `npm run check` | — |
| **C1** | Sign-in with the dev stub, token checks, sessions, sign out; first-use consent page; settings (language, time zone) | C0 |
| **C2** | My data: export (JSON + printable page) and delete Coach data; webhook endpoint (tested with stub-signed events) | C1 |
| **C3** | Big Five test, scoring, results page, history, "not validated" note for HU/DE | C1, items checked |
| **C4** | Suggestions on the results page, from `content/` | C3, texts checked |
| **C5** | Gratitude journal (today, past days, edit, delete), encryption helper | C1 |
| **C6** | Thought record (7 columns, list, edit, delete, mood trend) | C5 |
| **C7** | Weekly check-in | C5, Q3 |
| **C8** | Reminders: settings page and `.ics` download | C1 |
| **C9** | Email reminders: confirm address, cron sender, one-click unsubscribe | C8, Q1, email setup |
| **C10** | Real Lore Online sign-in and webhook (switch from the stub) | Lore Online's web sign-in |
| **C11** | Go live: D1 `--jurisdiction eu`, `coach.loredungeon.com` route, secrets, `docs/operations.md`, `docs/dpia.md`, privacy section to Lore Online; owner test | C10 |

C0–C9 can be built before Lore Online's sign-in exists. The landing page at loredungeon.com stays "coming soon"
until C11.

## 7. Open choices (owner)
| # | Choice | Recommendation |
|---|---|---|
| Q1 | Email sender for reminders | Cloudflare's own Email Sending if it works on our plan (everything stays on Cloudflare); else Resend's free tier (3,000/month) |
| Q2 | Encrypt free text in the app (§2) | Yes |
| Q3 | Weekly check-in | A short form: mood 1–10, what went well, what was hard, one focus for next week |
| Q4 | Keep the 50 raw answers, or only the five scores | Keep the answers (lets us fix a scoring mistake; shown in the export) |
| Q5 | Default programme length (wiki "still open") | Not in v1: reminders are the programme; a guided 4-week programme in v1.1 |
| Q6 | Band limits 39 / 60 | Keep; easy to change in one place |

Content for the owner to check (drafts in `content/`): the 50 items in HU and DE, scale labels, suggestion texts in
three languages, crisis pointers and the "not therapy" text.

## 8. Status
- 2026-11-29: repository created; plan and content drafts written. Waiting for approval.
