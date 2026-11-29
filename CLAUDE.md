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
**Plan written, waiting for the owner's approval** (2026-11-29): `docs/plan.md` (slices C0–C11, open
choices Q1–Q6, what Coach needs from Lore Online in §5). Content drafts for the owner to check: `content/`
(Big Five items EN/HU/DE, HU/DE marked not validated; suggestions; crisis pointers). Do not build before approval.
Start prompt: `~/Projects/knowledge/raw/lore-dungeon/Games/promts/10-coach-session-start.md`.

## Rules
- Coach data is sensitive (GDPR special category): it lives only in Coach's own D1 database, keyed by
  account ID. Never copy it into Lore Online or logs. No third-party tracking on journal pages.
- Coach is not therapy: journal pages show crisis pointers.
- Every slice gets an independent review before it counts as done.
