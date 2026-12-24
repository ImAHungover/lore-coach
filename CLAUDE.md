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
**Plan approved 2026-11-29. C0–C10a done** (C10a: home dashboard, calendar, history and entry pages, plan §6.1; committed aa734cd); **C11 deployed 2026-12-04 (43a2fb2); owner's live test done 2026-12-13 (calendar import signed off; a real reminder email left), EN/HU content checked (German open), DPIA signed off, privacy text and `content/` OK by the owner 2026-12-15** (go-live on Cloudflare: Workers Paid, D1 in the EU, coach.loredungeon.com, secrets, email sending; steps in `docs/operations.md`, DPIA `docs/dpia.md`): `docs/plan.md` (slices C0–C11 and C10a; **C12–C14 planned 2026-12-05** (values, quarterly goals, personal shield, §6.2, choices Q7–Q11): **C12–C14 deployed 2026-12-06** (7744535, Worker f686fb9e), values as tags and button rows deployed 2026-12-06 (864f248, Worker 99dd8a18); owner tested them live and checked the EN/HU texts on 2026-12-13; German texts still open; **R1–R3 planned 2026-12-15, R1 (Readings library) committed and pushed 2026-12-15 (1fcc769, not deployed); R2a (programmes engine) committed and pushed 2026-12-15 (0579693, not deployed); R2b (weekly catch-ups) committed and pushed 2026-12-15 (242589b, not deployed); UX redesign of menus, Today and readings committed and pushed 2026-12-17 (bfa7a96); R1, R2a, R2b and the redesign deployed 2026-12-17 (Worker 481b928b, migrations 0007–0008); Readings list as a table of contents deployed 2026-12-17 (fb430dd, Worker 9974d1e4); Programmes menu and History in Calendar deployed 2026-12-17 (71415e6, Worker 1a4d8dc7); R3 (boundaries programme and readings) deployed 2026-12-18 (92531a4, Worker f6f91720; German revised by Gemini); German minutes fix and the Neon cycle deployed 2026-12-18 (08ea5a0, Worker 8048c35e); R4 planned 2026-12-22 (§6.6), R4a (Big Five results re-evaluated) deployed 2026-12-22 (9fead41, Worker 8c65f253); R4b (Know your Big Five) built, committed and pushed 2026-12-22, not deployed (owner: keep it in the repo, no release); its two drawings wait for Fable; R5 (Stress in everyday life, §6.7) built, committed and pushed 2026-12-22, not deployed; its two drawings wait for Fable too; R6 (Emotions, §6.8) built, committed and pushed 2026-12-22, not deployed; its two drawings wait for Fable too; R7 (Focus and attention, §6.9) built, committed and pushed 2026-12-23, not deployed; its two drawings wait for Fable too; pre-deploy review of R4b–R7 ready, neutral subject for programme reminder emails (ac06c45), texts OK by the owner 2026-12-24; the deploy waits for the owner's word** (Readings library, programmes engine, mindfulness and boundaries programmes, §6.4–§6.5, choices Q12–Q17); open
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

## Development cycle with Neon (second opinion)
Claude Code (Opus) orchestrates and owns every file change. Gemini 4 Neon is a read-only second opinion, called
through the Antigravity CLI with the user-level `ask-neon` skill (plan mode, never edits; medium for plan checks and
log reading, high only for the review gate). It sits next to the project skills above; it does not replace the
`coach-reviewer` review that every slice and deploy needs.

1. **Plan** (Opus): the slice in `docs/plan.md` §6, acceptance criteria, files.
2. **Plan check** (Neon medium): gaps, risks, missed callers; Opus decides what changes.
3. **Implement** (Opus; Sonnet for routine slices such as texts or wiring).
4. **Verify** (Opus runs `npm run check` and the browser flow; Neon medium may read heavy logs).
5. **Independent review**: `coach-reviewer` (Opus, high) and Neon high on the same diff; the findings are merged.
6. **Fix** validated findings (Opus); re-review in the same Neon thread (`-r <conversation_id>`), at most 3 rounds.
7. **Publish** (Opus): commit, push, draft PR or deploy, each only after the user's word.

**Review rule:** Neon findings are input, not orders. Validate each against the code and mark it confirmed,
plausible or rejected (one-line reason); fix only confirmed ones. A Neon call whose `denied_actions` is non-empty, whose
status is not SUCCESS, or that changed the working tree counts as failed. Neon gets no personal data: Coach code and
texts only (the repository is public), never production data or secrets; never point it at `.dev.vars`, `.wrangler/`
(the local database) or logs from a real account.

Neon review output schema (`--json-schema`):
`{"findings":[{"file":"string","line":0,"severity":"high|medium|low","summary":"string","failure_scenario":"string","suggested_fix":"string"}]}`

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
- `content/<lang>/big5-suggestions.md`, `programmes/*.md`, `readings/*.md`, `values.md` and `strengths.md` are built into `src/generated/*.json` (gitignored) by
  `npm run build:content`, which every npm script runs first; a test fails if the build is stale.
