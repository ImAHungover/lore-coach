---
name: coach-docs
description: Keep Lore Dungeon Coach's documentation true - docs/plan.md, CLAUDE.md, content/ notes, the skills, and Coach's part of the knowledge wiki. Use when the user says document, update the docs, update the plan, capture it or put it in the wiki, and after every Coach slice, decision, test result or deploy.
---

# Documenting Lore Dungeon Coach

Docs change in the same piece of work as the thing they describe. Write what is true now, and keep
**built, reviewed, committed, pushed, deployed** and **tested** apart (and say against what: tests,
the browser with the dev stub, Lore Online's local service, production).

## What to update

| When | Where |
|---|---|
| Architecture, schema, sign-in, slices, choices | `docs/plan.md` §2–§7 |
| A slice done, a review, a test result, a deploy | `docs/plan.md` §8 (dated status lines) |
| The current step, how sessions work here | `CLAUDE.md` and the skills in `.claude/skills/` |
| Texts for the owner to check | `content/` (draft notes at the top of each file) |
| Data protection assessment, privacy section | `docs/dpia.md`, the Coach section for Lore Online (C11) |
| Operations: deploy, secrets, rollback | `docs/operations.md` (C11) |
| State, decisions, known issues | the wiki (below) |

Find stale lines before finishing: search for the old value, name and slice.

```bash
git grep -n -I -F "OLD VALUE" -- CLAUDE.md docs content src .claude
```

Dated history (§8 status lines, the wiki log) stays as written. Add a new line instead.

## Style

- Plain, short English. Tables for choices and slices, bullets for lists.
- Dates as YYYY-MM-DD; name the slice or commit a claim rests on.
- A finished slice says when, what the review found and what was fixed or left, and what was not
  tested.
- No secrets, tokens, email addresses or personal details: the repository is public.

## The wiki (`~/Projects/knowledge`)

Its `CLAUDE.md` has the rules and comes first. For this project:

- Write Coach's knowledge: `wiki/projects/lore-dungeon-coach.md`, pages about Coach's own decisions,
  and the one index line or cross-link those need. Other projects' state is for their sessions.
- `git -C ~/Projects/knowledge status --short` first. Re-read each page right before a small edit.
  Never edit `raw/`. Append to `wiki/log.md` as
  `## [YYYY-MM-DD] update | Coach: ... (Coach session)`.
- Commit the paths you changed by name (`git -C ~/Projects/knowledge commit -m "Coach session: ..."
  -- PATHS`, after `git add` for a new page). Another session's uncommitted or untracked files stay
  as they are.
- The wiki has no remote: say "committed", not "pushed".

Commits and pushes in this repository still wait for the user's OK; the wiki's own rules already ask
for a commit after each batch.
