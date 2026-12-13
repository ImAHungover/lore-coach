# Running Lore Dungeon Coach

How Coach runs in production, and what to do when something goes wrong. Written for slice C11 (go-live, 2026-12-04)
before the first deploy; update it with every change to the setup (`coach-docs`).

## What runs where

| Part | Where | Notes |
|---|---|---|
| Worker `lore-dungeon-coach-production` | Cloudflare Workers (Workers Paid) | `wrangler.jsonc` → `env.production`; deployed only by `npm run deploy` |
| Address | `coach.loredungeon.com` (Worker custom domain) | no workers.dev or preview URLs; Lore Online accepts only this address |
| Database `coach` | Cloudflare D1, created with `--jurisdiction eu` | binding `DB`; migrations in `migrations/`; Time Travel keeps 30 days |
| Cron | `*/15 * * * *` | clean-up on the hour (`src/cron.ts`), reminder emails every run (`src/mail-cron.ts`, at most 100 a run) |
| Email | Cloudflare Email Sending, binding `EMAIL` | sender `coach@loredungeon.com` only; loredungeon.com onboarded 2026-12-04 (records on `cf-bounce.loredungeon.com`, the existing DMARC `p=reject` kept). New accounts start at **200 emails a day**, raised by Cloudflare over time; past it, the send fails and that reminder is skipped until its next time (`next_at` moves on before sending) |
| Sign-in | Lore Online (`https://online.loredungeon.com`), client `coach` | contract: Lore Online `docs/protocol.md` §13 |
| Sign-in limit | rate limit binding `SIGNIN_LIMIT` (namespace 26121, Coach's own; Lore Online uses none) | 10 code exchanges a minute per visitor |
| Logs | Workers Logs, 7 days | invocation logs **off**, query strings redacted, traces off: only Coach's own `console` lines (Cloudflare may attach the request path, without the query, to each line; check after go-live) |

### Secrets (names only; values never in git, chat or a logged command line)

| Name | What | If lost |
|---|---|---|
| `COACH_COOKIE_KEY` | seals sign-in cookies, form tokens and unsubscribe links | make a new one: sign-ins under way and open forms fail once, unsubscribe links in emails already sent stop working until the next email (the cron stores the new hash); sessions continue (they are random tokens, not signed) |
| `LORE_CLIENT_SECRET` | client `coach`'s secret from Lore Online | ask the Lore Online session for a new one |
| `COACH_DATA_KEY` | Coach's own encryption of journal text, thought records, reminder labels, values notes and own value names, goals and their weekly lines and reviews, the shield's motto, lines and kept copies, and email | **every encrypted entry becomes unreadable.** Keep a copy in the owner's password manager. Never change it without a planned re-encryption |

Set with `npx wrangler secret put NAME --env production` (it asks for the value). Check names with
`npx wrangler secret list --env production`.

## First go-live (C11)

Owner steps (Cloudflare dashboard or the owner's terminal):

1. Upgrade the account to **Workers Paid**.
2. **Email Sending:** onboard `loredungeon.com` (Cloudflare adds the SPF, DKIM and DMARC records). Confirm the
   sender `coach@loredungeon.com`.
3. Create the database in the EU: `npx wrangler d1 create coach --jurisdiction eu`. Give the database id to the Coach
   session (an id is not a secret); it goes into `env.production` in `wrangler.jsonc`.
4. Secrets:
   ```bash
   openssl rand -base64 32 | npx wrangler secret put COACH_COOKIE_KEY --env production
   ```
   ```bash
   npx wrangler secret put LORE_CLIENT_SECRET --env production < ~/.lore-online/coach-client-secret.txt
   ```
   then delete `~/.lore-online/coach-client-secret.txt`. For `COACH_DATA_KEY`, make the value with
   `openssl rand -base64 32`, save it in the password manager first, then `npx wrangler secret put COACH_DATA_KEY
   --env production` and paste it.
5. Zone `loredungeon.com`: **Always Use HTTPS** on; no Access, Bot Fight Mode, WAF challenge or rate rule on
   `coach.loredungeon.com/api/lore-events` (Lore Online counts a challenge or redirect as a failed event).
6. Check `content/` (Big Five items, suggestions, programme, crisis numbers against the official sites).

Coach session steps:

1. `node tools/predeploy.mjs` passes (it refuses the placeholder database id, `DEV_AUTH`, wrong origins, invocation
   logs on, a missing custom domain).
2. `coach-review` on everything going live; no open blocker.
3. On the owner's word, when the release has new migrations: note the restore point first,
   `npx wrangler d1 time-travel info DB --env production` (its bookmark goes into the plan §8 deploy line; D1 Time
   Travel can restore to it for 30 days, `npx wrangler d1 time-travel restore DB --env production --bookmark=…`). Then
   `npm run db:migrate:prod`, then `npm run deploy`. A code rollback after new migrations: see the plan §8 deploy line
   for what the older code doesn't know (e.g. new reminder kinds).
4. Checks, stop at the first failure:
   - `curl -sI https://coach.loredungeon.com/`: 200, CSP, HSTS, `cache-control: no-store`.
   - `curl -sI http://coach.loredungeon.com/`: 301 to https.
   - `https://coach.loredungeon.com/health`: `{"ok":true}`. It checks the database and that `COACH_DATA_KEY` and `COACH_COOKIE_KEY` can be used;
     `{"ok":false}` with status 500 means one of them is wrong; Workers Logs show `health failed` with the reason (for
     example "COACH_DATA_KEY is not base64"), never the value.
   - `https://coach.loredungeon.com/dev/oauth/authorize`: 404.
   - Workers Logs: no request URLs or headers appear, only Coach's own lines.
   - The owner signs in (Google, then Discord), gives consent, writes an entry, opens My data, downloads, signs out;
     then "Delete my Coach data".
   - Lore Online sends a test `account.signed_out`; Coach answers 200.
   - A reminder email with confirm link arrives (Gmail and Outlook), one-click unsubscribe works.
5. Tell the Lore Online session it is live; its privacy policy shows Coach's section (`docs/privacy-coach.md`).

## Everyday

- **Deploy:** `npm run deploy` only (it rebuilds `src/generated/` from `content/` and runs the predeploy check). A bare
  `npx wrangler deploy` would ship stale texts or the top-level dev config.
- **Migrations:** `npm run db:migrate:prod` before a deploy that needs them. Never edit an applied migration.
- **Logs:** dashboard → Workers & Pages → `lore-dungeon-coach-production` → Observability. Lines worth knowing:

| Line | Meaning | Do |
|---|---|---|
| `decrypt failed <purpose>` many at once | wrong `COACH_DATA_KEY` | put the right key back at once; tell no one to delete entries |
| `sign-in: Lore Online refused Coach's client ID or secret` | `LORE_CLIENT_SECRET` wrong or rotated | set the secret again from Lore Online |
| `sign-in: token exchange failed` / `id token rejected` | Lore Online down or clocks apart | check Lore Online's status |
| `mail send failed` / `reminders run failed` | Email Sending refused | check the sending domain's records and quota |
| `lore event rejected` / `lore event failed` | an event from Lore Online could not be checked or handled | Lore Online retries; ask its session if it keeps failing |
| `unhandled error <name>` | a bug | reproduce locally, fix, review, deploy |

## When something is wrong

- **Bad deploy:** `npx wrangler rollback --env production` (code only; a migration stays, so migrations must work with
  the previous code too).
- **Lost or broken data:** D1 Time Travel, up to 30 days back:
  `npx wrangler d1 time-travel info coach --env production`, then `restore` with a timestamp or bookmark. A restore
  also brings back data people deleted after that time: delete those accounts again (their `app.data_delete` /
  `account.deleted` events are in Lore Online's records) and note it in the incident log.
- **Personal data breach:** within 72 hours the controller tells the supervisory authority (Hungary: NAIH) unless
  the breach is unlikely to put people at risk; tell the people affected when the risk is high (GDPR Art. 33, 34).
  Note every breach, even unreported ones, with what happened, its effect and what was done.
- **Key leaked:** `COACH_COOKIE_KEY` → new value **and** end every session, because a leaked key can forge a
  sign-in: `npx wrangler d1 execute DB --env production --remote --command "DELETE FROM sessions"` (everyone signs in again). `LORE_CLIENT_SECRET` → Lore Online makes a new
  one. `COACH_DATA_KEY` → treat as a breach of every encrypted entry; a planned re-encryption with a new key.

## Requests from people

- **See / download / delete:** people do it themselves on My data. Nothing to do by hand.
- **A request by email:** check it comes from the account's owner (they sign in and do it on My data); Coach has no
  admin page and nobody reads entries.
