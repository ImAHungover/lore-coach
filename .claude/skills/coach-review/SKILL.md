---
name: coach-review
description: Independent review of Lore Dungeon Coach changes by a subagent on Opus at high effort. Use when the user says review, independent reviewer, second opinion, check my change or is this ready, at the end of every Coach slice before it counts as done, and before every deploy.
---

# Reviewing Lore Dungeon Coach

The user wants reviews done by an independent reviewer on **Opus at high effort**, as in the other
Lore Dungeon projects. This skill is their standing request to start that one subagent. The author
of a change does not replace it by reviewing their own work. `CLAUDE.md`: every slice gets an
independent review before it counts as done.

## 1. Fix the range

- Uncommitted work (the usual case, a slice before its commit): `git diff HEAD`, plus untracked
  files from `git status --short`.
- Before a deploy: everything since the last deployed commit (named in `docs/plan.md` §8 once C11
  has run).
- Otherwise: the commits or files the user named.

Run `npm run check` first and let it finish: a failing change is not worth a review yet.

## 2. Start the reviewer

One Agent call with `subagent_type: "coach-reviewer"`. Its definition in
`.claude/agents/coach-reviewer.md` sets `model: opus` and `effort: high`, so add no weaker override.

If that type is not listed (sessions load agents when they start), use
`subagent_type: "general-purpose"`, `model: "opus"`, `effort: "high"`, and tell it to read and
follow `.claude/agents/coach-reviewer.md` first. Do not fall back to another model or effort
without asking the user.

The reviewer starts cold, so the prompt has:

- the repository path and the exact range, with the command that shows it;
- the slice and what it is meant to do (its row in `docs/plan.md` §6, the user's words where
  possible), and what must not change;
- the files touched and the two or three riskiest questions for this change;
- contract sections (Lore Online `docs/protocol.md` §13), if it touches sign-in, tokens or events;
- what was already tested (tests, browser check, against Lore Online's local service).

Give facts and questions, not your conclusion that it is fine. Do not edit the files under review
while it runs.

## 3. Handle the report

Findings are claims. Reproduce or trace each one, then mark it valid, not valid (with the reason)
or the user's call.

- Asked only to review: report and change nothing.
- Review as a step of a slice: fix valid defects inside that slice, run `npm run check` again, and
  have the same reviewer re-check any blocker or major fix (SendMessage keeps its context). Product,
  wording and privacy-policy choices go to the user.
- Outside Coach (Lore Online's contract or code): name it in a line for the Lore Online session.
- Write the review into the slice's status line in `docs/plan.md` §8: what was found, what was fixed,
  what was left and why.

## 4. Tell the user

The verdict, the range, and a short table of findings (severity, problem, what was done), then
what was not checked. Say that it ran on Opus at high effort, or exactly what differed.
