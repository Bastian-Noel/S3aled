import { intlLocale, t } from "./i18n";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { GooeyBrandMark } from "./design/gooey";
import type { CreditStatus, FinancialPresentation, InterfaceConfig, PublicUser } from "./upload-api";
import { useI18n } from "./i18n";
import { AppHeader, CursorTarget } from "./app-shell";
import { GlyphIcon, Icon } from "./components/icon";
import { SettingSearch, buildSettingIndex, revealSetting } from "./design/setting-search";

export interface ControlNavItem {
  id: string;
  label: string;
  description: string;
  /** Heading the entry is listed under. Entries of one group must follow each other. */
  group?: string;
  badge?: string | number | undefined;
  /** Something unread waits there: red dot on the entry and on its group. */
  alert?: boolean | undefined;
}

export function ControlShell(props: {
  appName: string;
  user: PublicUser;
  config?: InterfaceConfig | null | undefined;
  credits?: CreditStatus | null | undefined;
  financial?: FinancialPresentation | null | undefined;
  area: "account" | "admin";
  title: string;
  introduction: string;
  items: ControlNavItem[];
  /** One line per group, shown under its name above its pages. */
  groupHints?: Record<string, string>;
  active: string;
  onActive(id: string): void;
  children: ReactNode;
  hideSidebar?: boolean;
  status?: ReactNode;
}) {
  const { messages } = useI18n();
  return <>
    <ControlScene />
    <AppHeader appName={props.appName} config={props.config} credits={props.credits} financial={props.financial} user={props.user} />
    <main className="control-page">
      <header className="control-heading">
        <div><span className="eyebrow mono">{props.area === "admin" ? messages.shell.adminEyebrow : messages.shell.accountEyebrow}</span><h1>{props.title}</h1><p>{props.introduction}</p></div>
        {props.status}
      </header>
      {!props.hideSidebar && props.items.some((item) => item.group) && <GroupBar active={props.active} area={props.area} items={props.items} label={messages.shell.sections} onActive={props.onActive} />}
      <div className={`control-layout${props.hideSidebar ? " no-sidebar" : ""}`}>
        {!props.hideSidebar && <SectionNav active={props.active} area={props.area} hints={props.groupHints} items={props.items} label={messages.shell.sections} onActive={props.onActive} />}
        <div className="control-content">{props.children}</div>
      </div>
    </main>
  </>;
}

/** First level: the groups, on one line with the setting search. Picking one opens the page last seen in it. */
function GroupBar(props: { area: "account" | "admin"; active: string; items: ControlNavItem[]; label: string; onActive(id: string): void }) {
  const seen = useRef<Record<string, string>>({});
  const groups = [...new Set(props.items.flatMap((item) => item.group ?? []))];
  const current = props.items.find((item) => item.id === props.active)?.group;
  if (current) seen.current[current] = props.active;
  return <nav aria-label={props.label} className="control-groups">
    <div>
      {groups.map((group) => <CursorTarget interaction={{ intent: "navigate", icon: "→", label: t("Ouvrir") }} key={group}>
        <button aria-current={group === current ? "true" : undefined} onClick={() => {
          const target = seen.current[group] ?? props.items.find((item) => item.group === group)?.id;
          if (target) props.onActive(target);
        }} type="button">{group}{props.items.some((item) => item.group === group && item.alert) && <span className="attention-dot"><span className="sr-only">{t("À voir")}</span></span>}</button>
      </CursorTarget>)}
    </div>
    <SidebarSearch area={props.area} items={props.items} onActive={props.onActive} />
  </nav>;
}

/**
 * Second level: the pages of the current group, never enough to scroll.
 * On a phone, one button names the current page and unfolds every group.
 */
function SectionNav(props: { area: "account" | "admin"; active: string; hints?: Record<string, string> | undefined; items: ControlNavItem[]; label: string; onActive(id: string): void }) {
  const [open, setOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const current = props.items.find((item) => item.id === props.active);
  const pick = (id: string) => { setOpen(false); props.onActive(id); };
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !nav.current?.contains(event.target)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  return <aside aria-label={props.label} className={`control-sidebar paper${open ? " is-open" : ""}`} ref={nav}>
    <button aria-expanded={open} className="control-nav-toggle" onClick={() => setOpen((value) => !value)} type="button">
      <span>{current?.group && <small>{current.group}</small>}<b>{current?.label ?? props.label}</b></span>
      <Icon name="chevron-down" />
    </button>
    {current?.group && <header className="control-nav-head"><h2>{current.group}</h2>{props.hints?.[current.group] && <p>{props.hints[current.group]}</p>}</header>}
    <div className="control-nav-list">
      {current?.group && <SidebarSearch area={props.area} items={props.items} onActive={pick} />}
      {props.items.map((item, index) => {
        const elsewhere = item.group !== current?.group ? " is-elsewhere" : "";
        return <Fragment key={item.id}>
          {item.group && item.group !== props.items[index - 1]?.group && <h2 className="control-nav-group">{item.group}</h2>}
          <CursorTarget interaction={{ intent: "navigate", icon: props.active === item.id ? "↑" : "→", label: props.active === item.id ? t("Haut de section") : t("Ouvrir") }}><button aria-current={props.active === item.id ? "page" : undefined} className={`${props.active === item.id ? "active" : ""}${elsewhere}`} onClick={() => pick(item.id)} type="button"><span><b>{item.label}{item.alert && <span className="attention-dot"><span className="sr-only">{t("À voir")}</span></span>}</b><small>{item.description}</small></span>{Boolean(item.badge) && <i>{item.badge}</i>}</button></CursorTarget>
        </Fragment>;
      })}
    </div>
  </aside>;
}

/** Setting search at the top of the sidebar: opens the section, the sub-tab, then scrolls to the field. */
function SidebarSearch(props: { area: "account" | "admin"; items: ControlNavItem[]; onActive(id: string): void }) {
  const signature = props.items.map((item) => item.id).join(",");
  const entries = useMemo(() => buildSettingIndex(props.area, props.items), [props.area, signature]);
  return <SettingSearch entries={entries} onPick={(entry) => {
    props.onActive(entry.nav);
    const tab = entry.tab;
    // Always announced (detail may be empty) so a page with sub-tabs can show the part holding the field.
    if (!entry.id.startsWith("nav:")) window.setTimeout(() => window.dispatchEvent(new CustomEvent("s3aled:settings-tab", { detail: tab ?? "" })), 30);
    if (!entry.id.startsWith("nav:")) window.setTimeout(() => window.dispatchEvent(new CustomEvent("s3aled:reveal-field", { detail: entry.path ?? "" })), 60);
    if (!entry.id.startsWith("nav:")) revealSetting(entry.title, entry.path?.split(".").pop());
  }} />;
}

export function ControlScene() {
  return <><div aria-hidden="true" className="scene"><div className="wash wash-a" /><div className="wash wash-b" /><div className="wash wash-c" /></div><div aria-hidden="true" className="grain" /></>;
}

export function PageLoader({ label }: { label?: string }) {
  const { messages } = useI18n();
  return <div className="control-loading" role="status"><GooeyBrandMark size={16} /><b>{label ?? messages.shell.loading}</b><small>{messages.shell.loadingDetail}</small></div>;
}

export function ControlNotice(props: { tone?: "info" | "success" | "warning" | "danger"; title: string; children: ReactNode }) {
  return <div className={`control-notice ${props.tone ?? "info"}`}><i aria-hidden="true"><GlyphIcon glyph={props.tone === "success" ? "✓" : props.tone === "danger" ? "!" : props.tone === "warning" ? "△" : "i"} /></i><span><b>{props.title}</b><small>{props.children}</small></span></div>;
}

export function SaveBar(props: { dirty: boolean; saving: boolean; label?: string; onSave(): void; onReset?(): void }) {
  const { messages } = useI18n();
  return <div className={`control-savebar ${props.dirty ? "visible" : ""}`} aria-live="polite"><span><b>{props.dirty ? messages.shell.unsaved : messages.shell.saved}</b><small>{messages.shell.serverValidation}</small></span>{props.onReset && <button disabled={props.saving} onClick={props.onReset} type="button">{messages.common.cancel}</button>}<button aria-keyshortcuts="Control+S" className="primary" disabled={!props.dirty || props.saving} onClick={props.onSave} type="button">{props.saving ? messages.common.saving : props.label ?? messages.common.save}</button></div>;
}

export function formatDate(value?: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(intlLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
