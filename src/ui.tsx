// Small pieces shared by the Today, Calendar, History and entry pages (C10a).
import { fill, type T } from "./i18n";
import { KIND_LABEL, KINDS, type Item, type Kind, type Planned } from "./activity";

export function Tag({ kind, t }: { kind: Kind; t: T }) {
  return <span class={`tag k-${kind}`}>{t(KIND_LABEL[kind])}</span>;
}

/** One done thing as a link: kind, title, a line under it, when. */
export function Row({ it, when, t }: { it: Item; when: string; t: T }) {
  return (
    <li>
      <a class="row" href={it.href}>
        <Tag kind={it.kind} t={t} />
        <span class="row-text">
          <span class="row-title">{it.title}</span>
          {it.meta ? <span class="row-meta">{it.meta}</span> : null}
        </span>
        <span class="row-when">{when}</span>
        <span class="chev" aria-hidden="true">
          ›
        </span>
      </a>
    </li>
  );
}

export function Rows({ items, when, t }: { items: Item[]; when: (it: Item) => string; t: T }) {
  return (
    <ul class="rows">
      {items.map((it) => (
        <Row it={it} when={when(it)} t={t} />
      ))}
    </ul>
  );
}

/** A dot per kind done (filled) and per kind planned (ring). Decorative: the link's label says it in words. */
export function Dots({ items, plans }: { items: Item[]; plans: Planned[] }) {
  const done = [...new Set(items.map((i) => i.kind))];
  const ahead = [...new Set(plans.filter((p) => !p.daily).map((p) => p.kind))].filter((k) => !done.includes(k));
  return (
    <span class="dots" aria-hidden="true">
      {done.map((k) => (
        <span class={`dot k-${k}`}></span>
      ))}
      {ahead.map((k) => (
        <span class={`dot ring k-${k}`}></span>
      ))}
    </span>
  );
}

/** "2 done, 1 planned" for a day link's label. */
export function dayWords(items: Item[], plans: Planned[], t: T): string {
  const ahead = plans.filter((p) => !p.daily).length;
  const parts = [items.length ? fill(t("day.done"), { n: String(items.length) }) : "", ahead ? fill(t("day.planned"), { n: String(ahead) }) : ""];
  return parts.filter(Boolean).join(", ") || t("day.nothing");
}

export function Legend({ t }: { t: T }) {
  return (
    <p class="legend note">
      {KINDS.map((k) => (
        <span>
          <span class={`dot k-${k}`} aria-hidden="true"></span>
          {t(KIND_LABEL[k])}
        </span>
      ))}
      <span>{t("legend.planned")}</span>
    </p>
  );
}

/** History › Thought records › 3 Dec: where an entry sits, with links back. */
export function Crumbs({ t, kind, label, typeKey }: { t: T; kind: Kind; label: string; typeKey: string }) {
  return (
    <nav aria-label={t("entry.here")} class="crumbs">
      <ol>
        <li>
          <a href="/history">{t("nav.history")}</a>
        </li>
        <li>
          <a href={`/history?type=${typeKey}`}>{t(KIND_LABEL[kind])}</a>
        </li>
        <li aria-current="page">{label}</li>
      </ol>
    </nav>
  );
}

export type Neighbour = { href: string; label: string } | null;

/** ‹ Older · 26 Nov   2 of 5   Newer ›  (a missing side is shown greyed, not as a link). */
export function PrevNext({ t, older, newer, position }: { t: T; older: Neighbour; newer: Neighbour; position?: { n: number; total: number } }) {
  return (
    <nav aria-label={t("entry.others")} class="prev-next">
      {older ? (
        <a class="pn" href={older.href} rel="prev">
          ‹ {t("entry.older")}
          <span class="note"> · {older.label}</span>
        </a>
      ) : (
        <span class="pn off">‹ {t("entry.older")}</span>
      )}
      {position ? <span class="note">{fill(t("entry.position"), { n: String(position.n), total: String(position.total) })}</span> : null}
      {newer ? (
        <a class="pn" href={newer.href} rel="next">
          {t("entry.newer")}
          <span class="note"> · {newer.label}</span> ›
        </a>
      ) : (
        <span class="pn off">{t("entry.newer")} ›</span>
      )}
    </nav>
  );
}

/** Month · Week · History: the same switcher on the calendar, the week look-back and history, so each can go back. */
export function ViewSwitch({ t, current }: { t: T; current: "month" | "week" | "list" }) {
  const views: ["month" | "week" | "list", string, "cal.month" | "cal.week" | "nav.history"][] = [
    ["month", "/calendar", "cal.month"],
    ["week", "/week", "cal.week"],
    ["list", "/history", "nav.history"],
  ];
  return (
    <nav class="switch" aria-label={t("cal.view")}>
      {views.map(([key, href, label]) => (
        <a href={href} aria-current={key === current ? "true" : undefined}>
          {t(label)}
        </a>
      ))}
    </nav>
  );
}

/** A tool's one-line "what it's for", under its page heading (the same text as its hint in the Tools menu). */
export function Purpose({ t, hint }: { t: T; hint: "journal" | "thoughts" | "programme" | "week" | "test" | "results" | "reminders" | "values" | "goals" | "shield" | "readings" }) {
  return <p class="purpose">{t(`hint.${hint}`)}</p>;
}

/** A place on a scale between two ends: a dot, not a filled bar, so no end reads as "more". */
export function Place({ value, label }: { value: number; label: string }) {
  return (
    <svg class="place" height="20" role="img" aria-label={label}>
      <line x1="0" y1="10" x2="100%" y2="10" />
      <rect x="40%" y="6" width="20%" height="8" rx="4" />
      <circle cx={`${value}%`} cy="10" r="8" />
    </svg>
  );
}
