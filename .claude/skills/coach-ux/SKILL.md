---
name: coach-ux
description: Lore Dungeon Coach's look and feel - layout, colours, buttons, forms, the crisis box, wording in EN/HU/DE, and how to show the user before-and-after pictures. Use for any change to a page, form, colour, text size, layout or wording a user reads, for "how would it look" questions, and whenever the user says a page is cramped, unclear or wants a different style.
---

# Pages and wording in Lore Dungeon Coach

Code changes still follow `coach-code` (check, document, review, commit on the user's word). This
skill holds what is repeatable about how Coach looks and reads.

## Ask with pictures first

A question about the look ("how would it look", "give me screenshots") gets pictures, not an edit
to the repository:

1. Make a throwaway copy of HEAD in the scratchpad and change it there:
   `git archive HEAD | tar -x -C "$COPY"`, then `npm ci` and copy `.dev.vars` into it (it stays in the
   scratchpad).
2. Run today's version and the trial one after the other on port 8789 (the `coach-dev` launch config
   for the repository; for the copy, `npx wrangler dev --port 8789` from the copy). Sign in with the
   dev stub (Dev Alice) and take the same pictures in the Browser pane: desktop width, then
   `resize_window` preset `mobile` (reset to `desktop` after), light and dark (`colorScheme`).
3. Look at them yourself, then send them with SendUserFile, left today, right the trial, and say what
   you noticed (fit, wrapping, contrast, what moves).
4. Ask before applying.

## Look

- One stylesheet, `src/static.ts`, served at `STYLESHEET_PATH`. **Bump the version in the path** with
  every CSS change (it is cached for a year).
- Colours are tokens on `:root` with a dark set under `prefers-color-scheme: dark`: `--bg`, `--fg`,
  `--muted`, `--accent`, `--accent-fg`, `--line`, `--warn-bg`, `--warn-line`, `--focus`. Add no raw
  colours in rules except the danger button and error text, which have their own light and dark pair.
- System font stack; no web fonts from other hosts (a font of our own would be served by the Worker,
  as Lore Online does).
- Text column max 44rem, 16px side padding; works from 320px wide with no sideways scroll.
- Buttons: `.button` (primary), `.button.secondary`, `.button.danger` (delete only), `.link` (a form
  button that looks like a link, e.g. Sign out). Focus is always visible (3px `--focus` outline).
- Contrast at least 4.5:1 for text and 3:1 for focus outlines and controls, in light and dark.

## Pages

- Every page goes through `Layout` in `src/layout.tsx`: `lang` on `<html>`, skip link, header with
  the language switch (and Settings / Sign out when signed in), footer with Help.
- **The crisis box** (`CrisisBox`, `crisis` prop) is on every journal, thought-record, check-in and
  results page and on Help. It is never hidden, collapsed or moved below long lists.
- Forms: a visible `<label>` for every field; errors as `role="alert"` near the top of the form and
  tied to the field with `aria-describedby` / `aria-invalid`; required tick boxes are never
  pre-ticked (consent, delete).
- Pages work without JavaScript. A first-party script may help (e.g. the time zone preselect), never
  be needed.
- Notices after a redirect use `?notice=` with a fixed list of keys, never text from the URL.

## Wording

- Plain, warm, short sentences; "you" (HU "te", DE "du"). No clinical labels, no promises of results.
- Coach is not therapy: say so where a page touches mood or mental health; never diagnose.
- Big Five results are positions on a scale, not percentiles or judgements; HU/DE test pages say the
  items are not scientifically validated.
- Every UI string exists in EN, HU and DE (`src/i18n.ts`; a test checks). Longer texts live in
  `content/` and are the owner's to approve.
- Personal data shown back (names, entries) goes through JSX, never as raw HTML.

## Check a look change

- Desktop and phone width (375px), light and dark, EN and the longest of HU/DE (often DE).
- Keyboard only: Tab through the page, the focus is always visible and in order.
- Untested in this kind of change until the user says otherwise: real phones, Safari, Firefox, a
  screen reader. Say so in the report.
