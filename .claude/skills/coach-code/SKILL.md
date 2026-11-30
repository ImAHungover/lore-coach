---
name: coach-code
description: How to change Lore Dungeon Coach's code, pages, database, sign-in, texts wiring or crons, and how to test it. Use for any request to build, fix, rework, apply or try a change in Coach, for working on the next slice of docs/plan.md, and before committing or pushing Coach changes.
---

# Coding in Lore Dungeon Coach

The order of work is code, check, document, review, then commit, push and deploy when the user
says so.

## Scope

- Work on Coach only. "Everything", "all sessions" or "the worktrees" mean this project's.
  Other projects have their own sessions: if one matters here, name it in a line and stop there.
- Lore Online's contract (`~/Projects/lore-dungeon/lore-online/docs/protocol.md` §13,
  `schemas/account/`) is read-only. Changes to it go through the Lore Online session (SendMessage).
  Never edit the lore-online repository; running its local room service from there is fine when the
  Lore Online session says how.
- `content/` is the owner's to approve. Draft and change texts there, but mark drafts as drafts and
  never present HU/DE Big Five items as validated.
- A question ("how would it look", "what would it store") gets an answer, not an edit. Try changes in
  a throwaway copy in the scratchpad, report, and ask before applying.
- Work in slices, in the order of `docs/plan.md` §6. A change outside the plan goes to the user first.

## Where a change goes

| Change | Place | Keep true |
|---|---|---|
| Pages and forms | `src/*.tsx` | `hono/jsx` escapes; looks follow `coach-ux`; every POST checks `sameOrigin` and the form token |
| Sign-in, tokens, events | `src/auth.tsx`, `src/session.ts`, `src/lore/` | contract §13 order of checks; `sva` is seconds, every other time ms |
| Data rights | `src/data.ts` | `ACCOUNT_TABLES` lists every table with `account_id` (a test checks); delete verifies before answering |
| Schema | `migrations/NNNN_*.sql` | never edit an applied migration; new tables key on `account_id` with `ON DELETE CASCADE` |
| Texts | `src/i18n.ts` (UI), `content/` (owner-checked) | EN/HU/DE for every key (a test checks) |
| Crons | `src/cron.ts`, `scheduled` in `src/index.ts` | one trigger (every 15 minutes); capped work per run |
| Config | `wrangler.jsonc`, then `npx wrangler types` | secrets only in `.dev.vars` / `wrangler secret`, never in git |

Mistakes that are easy to make here:

- **Personal data in logs or URLs:** log only error names and short reasons; ids in URLs are random.
- **Storing before consent:** nothing about a new account is written before `/consent` is agreed.
- **The crisis box:** every journal, thought-record, check-in and results page passes `crisis` to
  `Layout`.
- **Third parties:** no CDN, font, script or image from another host; the CSP is `default-src 'none'`.
- **Real browsers differ from tests:** `Origin: null`, cookies on http://localhost, Workers' `fetch`
  options (`redirect: "error"` throws). Click new flows through in the browser.
- **D1 free plan:** few writes per request (e.g. `last_seen_at` at most every 5 minutes).

## Check

```bash
.claude/skills/coach-code/scripts/check.sh
```

It regenerates the Worker types, runs the typecheck and every test (Vitest in the Workers runtime,
local D1), and refuses a tracked `.dev.vars`.

- A fix gets a test that would have failed before it.
- For anything a user sees or clicks: run it in the Browser pane and go through the flow.
  - `npm run dev` (launch config `coach-dev`): http://localhost:8789 with the dev sign-in stub
    (Dev Alice, Dev Bob; `/dev/events` sends test events). Needs `.dev.vars` (`.dev.vars.example`).
  - `npm run dev:lore-online` (launch config `coach-dev-lore-online`): signs in against Lore Online's
    local room service on 8787, which the Lore Online session tells you how to start.
  - Ports 8787 and 8788 belong to Lore Online; Coach uses 8789.
  - The local dev database holds only test accounts; deleting there is fine.

## Document and review

- Update the docs in the same change: `coach-docs`.
- Run `coach-review` at the end of every slice before it counts as done, and before every deploy.
  Docs-only and content-only changes can wait for the next slice's review.

## Commit and push

Commit, push and deploy are three separate go-aheads from the user. A yes to one is not a yes to
the next, and "apply it" or "start the next slice" is none of them.

- Work on `main` unless the user wants a worktree.
- Stage named files only (`git add PATH...`, never `-A` without checking `git status --short`).
  Subject in plain words saying what changes for the user, with a short body for risks and the
  review. End with the attribution line the session gives.
- Before pushing, confirm the outgoing commits are the approved ones (`git log origin/main..HEAD`).
  The GitHub repository `ImAHungover/lore-coach` is **public**: nothing private goes in.
- The shell is zsh. Use `git -C` for other folders instead of `cd`.

In the report, say what was tested and what was not (browser flow, against Lore Online's local
service, events from Lore Online itself, phone width, a real deploy).
