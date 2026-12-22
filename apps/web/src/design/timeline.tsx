/**
 * Dated list shared by the admin journal and the account's operations: one heading per day, similar neighbours folded
 * into one line, details in plain words.
 */
import { intlLocale, t } from "../i18n";
import { useState, type ReactNode } from "react";
import { Icon, type IconName } from "../components/icon";

export interface TimelineEntry {
  id: string;
  at: string;
  icon: IconName;
  title: string;
  subtitle?: string | undefined;
  /** Shown on the right (an amount, a state). */
  value?: ReactNode;
  tone?: "positive" | "danger" | undefined;
  facts?: Array<{ label: string; value: string }>;
  /** Entries folded under this one. */
  children?: TimelineEntry[];
}

const locale = () => intlLocale();
const dayKey = (at: string) => new Date(at).toLocaleDateString("fr-CA");
function dayLabel(at: string): string {
  const today = new Date();
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
  if (dayKey(at) === dayKey(today.toISOString())) return t("Aujourd’hui");
  if (dayKey(at) === dayKey(yesterday.toISOString())) return "Hier";
  const date = new Date(at);
  return date.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long", ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) });
}
const timeLabel = (at: string) => new Date(at).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });

/** Folds neighbours of the same day that `same` puts together. */
export function foldNeighbours<T extends { createdAt: string }>(items: T[], same: (left: T, right: T) => boolean): T[][] {
  const groups: T[][] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last && dayKey(last[0]!.createdAt) === dayKey(item.createdAt) && same(last.at(-1)!, item)) last.push(item);
    else groups.push([item]);
  }
  return groups;
}

export function Timeline(props: { entries: TimelineEntry[]; label: string }) {
  const days: Array<{ key: string; label: string; entries: TimelineEntry[] }> = [];
  for (const entry of props.entries) {
    const key = dayKey(entry.at);
    if (days.at(-1)?.key !== key) days.push({ key, label: dayLabel(entry.at), entries: [] });
    days.at(-1)!.entries.push(entry);
  }
  return <div aria-label={props.label} className="timeline" role="group">
    {days.map((day) => <section key={day.key}>
      <h4>{day.label}</h4>
      <ul>{day.entries.map((entry) => <TimelineRow entry={entry} key={entry.id} />)}</ul>
    </section>)}
  </div>;
}

function TimelineRow({ entry }: { entry: TimelineEntry }) {
  const [open, setOpen] = useState(false);
  const expandable = Boolean(entry.facts?.length || entry.children?.length);
  const body = <>
    <span aria-hidden="true" className={`timeline-icon ${entry.tone ? `is-${entry.tone}` : ""}`}><Icon name={entry.icon} /></span>
    <span className="timeline-text"><b>{entry.title}</b>{entry.subtitle && <small>{entry.subtitle}</small>}</span>
    {entry.value !== undefined && <span className={`timeline-value ${entry.tone ? `is-${entry.tone}` : ""}`}>{entry.value}</span>}
    <time dateTime={entry.at}>{timeLabel(entry.at)}</time>
    <span aria-hidden="true" className="timeline-chevron">{expandable && <Icon name={open ? "chevron-up" : "chevron-down"} />}</span>
  </>;
  return <li>
    {expandable
      ? <button aria-expanded={open} className="timeline-row" data-cursor="open" onClick={() => setOpen(!open)} type="button">{body}</button>
      : <div className="timeline-row">{body}</div>}
    {open && <div className="timeline-detail">
      {entry.facts && entry.facts.length > 0 && <dl>{entry.facts.map((fact) => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>}
      {entry.children && <ul>{entry.children.map((child) => <li key={child.id}><time dateTime={child.at}>{timeLabel(child.at)}</time><span>{[child.subtitle, ...(child.facts ?? []).map((fact) => `${fact.label.toLowerCase()} : ${fact.value}`)].filter(Boolean).join(" · ") || child.title}</span>{child.value !== undefined && <b>{child.value}</b>}</li>)}</ul>}
    </div>}
  </li>;
}
