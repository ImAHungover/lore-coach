---
name: coach-release
description: Prepare, deploy and hand over a Lore Dungeon Coach release on Cloudflare (D1 in the EU, migrations, secrets, coach.loredungeon.com, Lore Online's client secret and privacy section). Use when the user says prepare the release, deploy, go live, ship it, publish Coach or set up production, and for questions about Coach's Cloudflare setup.
---

# Releasing Lore Dungeon Coach

"Prepare" and "deploy" are different requests. Preparing ends before anything changes on
Cloudflare. Deploy only when the user says to: it puts sensitive-data handling in front of real
people, and migrations on the production database cannot be cleanly undone.

The first deploy is slice C11 in `docs/plan.md`; until C11 is done, nothing of Coach is live and
loredungeon.com keeps saying "coming soon".

## Whose job is what

| Who | What |
|---|---|
| Coach session | code, migrations, Worker config, deploy commands, Coach's docs, the Coach privacy section text and `docs/dpia.md` |
| Lore Online session | the `coach` client and its secret, the production redirect and sign-out addresses, events to Coach, the one privacy policy |
| The user | the go-ahead, Cloudflare dashboard steps (route, D1 creation if asked, secrets typed in), checking `content/`, a real test sign-in |

Never type a production secret into chat, a file in the repository or a command line that is logged.
The user sets secrets (`npx wrangler secret put NAME --env production` prompts for the value).

## 1. Prepare

1. `git fetch origin`. On `main`, clean, level with `origin/main`.
2. List what changed since the last deploy (`docs/plan.md` §8 names its commit) and every migration
   not yet applied in production.
3. `.claude/skills/coach-code/scripts/check.sh`.
4. `coach-review` on everything since the last deploy. No deploy with an open blocker.
5. Check the go-live list:
   - `env.production` in `wrangler.jsonc`: the D1 id of the production database (created with
     `--jurisdiction eu`), `DEV_AUTH` empty, `LORE_ONLINE_URL` = `https://online.loredungeon.com`,
     the route `coach.loredungeon.com/*`, the one cron trigger.
   - Secrets listed (names only): `COACH_COOKIE_KEY`, `LORE_CLIENT_SECRET`, `COACH_DATA_KEY`.
     `npx wrangler secret list --env production`. `COACH_DATA_KEY` is set once and never changed without a planned
     re-encryption; the user keeps a copy somewhere safe (losing it makes every journal entry unreadable). After a
     deploy, many `decrypt failed` lines in Workers Logs mean the wrong key: roll back the secret, don't let users
     delete entries.
   - Workers Logs keep no headers, cookies or query strings (plan §2, C11 note); http goes to https.
   - Lore Online: production client `coach` with `https://coach.loredungeon.com/auth/callback`,
     `/auth/signed-out` and events to `/api/lore-events`; its secret handed to the user.
   - `content/` checked by the owner; HU/DE items marked not validated unless a validated version
     replaced them; crisis numbers checked against the official sites.
   - Privacy: Coach's section in Lore Online's policy is live; `docs/dpia.md` written.
6. Write the release notes into `docs/plan.md` §8: what is in it, migrations, what is untested.

Then tell the user and wait for the go-ahead: what goes live, the migrations, what is untested, the
review's verdict, and the steps that are theirs.

## 2. Deploy

On "deploy" (which covers the migration and deploy commands, not a push to GitHub):

```bash
npm run db:migrate:prod
```

```bash
npm run deploy
```

Only through `npm run deploy`: it rebuilds the texts from `content/` first. A bare `npx wrangler deploy` would ship
whatever `src/generated/` holds.

Then check, in this order, and stop at the first failure:

1. `curl -sI https://coach.loredungeon.com/` → 200, the CSP and HSTS headers, `no-store`.
2. `https://coach.loredungeon.com/health` → `{"ok":true}`.
3. `/dev/oauth/authorize` → 404 (the stub must be off).
4. The user signs in once with a real account (Google or Discord), gives consent, opens My data,
   downloads, signs out. Their own test data can be deleted with "Delete my Coach data".

If a step fails, roll back with `npx wrangler rollback --env production` (code only; a migration
stays) and tell the user what happened before trying again.

## 3. Hand over and record

- Tell the Lore Online session what is live (Worker version, the event address answering), quoting the
  user's go-ahead as a quote. Ask it to send a test `account.signed_out` for the user's test account if
  it can, and report back.
- `coach-docs`: plan §8 (deployed commit, date, what was verified), CLAUDE.md, the wiki.
- Report each check as verified or not, and the user's remaining steps.
