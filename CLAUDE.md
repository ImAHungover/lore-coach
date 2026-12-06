# Lore Dungeon Coach

Self-development web app at coach.loredungeon.com: Big Five test, gratitude journal, 7-column thought
record, reminders. Cloudflare Workers + D1, signed in with the Lore Dungeon account (Lore Online).

## Shared knowledge (Lore Dungeon wiki)

The wiki's own rules come first: its schema and the "Several sessions write here" rules
(re-read before editing, small edits only, append-only log, commit after each batch).
@~/Projects/knowledge/CLAUDE.md
@~/Projects/knowledge/wiki/index.md
@~/Projects/knowledge/wiki/decisions/one-lore-dungeon-account.md
@~/Projects/knowledge/wiki/projects/lore-dungeon-coach.md
@~/Projects/knowledge/wiki/projects/lore-online.md

## Current step
**Plan approved 2026-11-29. C0–C10a done** (C10a: home dashboard, calendar, history and entry pages, plan §6.1; committed aa734cd); **C11 deployed 2026-12-04 (43a2fb2); owner's live test, content check and DPIA sign-off open** (go-live on Cloudflare: Workers Paid, D1 in the EU, coach.loredungeon.com, secrets, email sending; steps in `docs/operations.md`, DPIA draft `docs/dpia.md`): `docs/plan.md` (slices C0–C11 and C10a; **C12–C14 planned 2026-12-05** (values, quarterly goals, personal shield, §6.2, choices Q7–Q11): C12 pushed (9b80010, not deployed), C13 committed and pushed (not deployed), C14 committed and pushed (c6837bd, not deployed), its three review gaps closed and pushed 2026-12-06; Q8–Q11 decided and HU/DE goals, shield and strengths texts checked by the owner 2026-12-06; Lore Online published the privacy section 2026-12-06; pre-deploy review ready, its minors fixed and pushed; open
choices Q1–Q6, what Coach needs from Lore Online in §5). Content drafts for the owner to check: `content/`
(Big Five items EN/HU/DE, HU/DE marked not validated; suggestions; values; shield strengths; crisis pointers). Slices in order; each gets an independent review before it counts as done.
Start prompt: `~/Projects/knowledge/raw/lore-dungeon/Games/promts/10-coach-session-start.md`.

## How work is done here

Coach only: other projects have their own sessions. Slices in the order of `docs/plan.md` §6. Use the
project skills:
- `coach-code`: any change to Coach, and its checks.
- `coach-ux`: pages, forms, colours, layout and wording, and before-and-after pictures.
- `coach-review`: the independent review (`coach-reviewer`: Opus, high effort), at the end of every
  slice before it counts as done, and before every deploy.
- `coach-release`: preparing and deploying on Cloudflare; Lore Online's client and contract are its own.
- `coach-docs`: the docs and Coach's part of the wiki, with every change.

Commit, push and deploy each wait for the user's word.

## Rules
- Coach data is sensitive (GDPR special category): it lives only in Coach's own D1 database, keyed by
  account ID. Never copy it into Lore Online or logs. No third-party tracking on journal pages.
- Coach is not therapy: journal pages show crisis pointers.
- Every slice gets an independent review before it counts as done (`coach-review`, Opus at high effort).

## Repo
- `npm run check` (typecheck + Vitest in the Workers runtime) must be green before each commit.
- `npm run dev` serves on http://localhost:8789 with the dev sign-in stub (8787/8788 are Lore Online's). Needs
  `.dev.vars` (copy `.dev.vars.example`). `npm run dev:lore-online` signs in against Lore Online's local room service
  on 8787 instead (its own setup: its CLAUDE.md). Run `npx wrangler types` after changing `wrangler.jsonc`.
- GitHub: https://github.com/ImAHungover/lore-coach (public).
- `src/` Worker (Hono, `hono/jsx` pages), `migrations/` D1 schema, `content/` texts the owner checks, `test/`.
- `content/<lang>/big5-suggestions.md` and `programme.md` are built into `src/generated/*.json` (gitignored) by
  `npm run build:content`, which every npm script runs first; a test fails if the build is stale.
