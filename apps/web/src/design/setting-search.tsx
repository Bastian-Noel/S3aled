import { intlLocale, t } from "../i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { SETTINGS_CATALOG, settingText, type SettingsScope } from "@s3aled/contracts";
import { Icon } from "../components/icon";
import { keyLetter } from "./keyboard";

/** One searchable destination: a parameter of the catalog or a whole section. */
export interface SettingSearchEntry {
  id: string;
  title: string;
  /** Where it lives, shown under the title ("Sécurité · Sessions"). */
  where: string;
  description?: string;
  /** Navigation id of the section that renders it. */
  nav: string;
  /** Stored path of the parameter: tells a page which of its tabs holds the field. */
  path?: string;
  /** Optional sub-tab inside that section (profile tabs). */
  tab?: string;
}

const normalize = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Section of the admin catalog → navigation id of the admin page. */
const ADMIN_SECTION_NAV: Record<string, string> = {
  identity: "branding",
  communications: "smtp",
  storage: "storage-limits",
  billing: "credits",
  security: "security",
  operations: "operations",
  retention: "retention",
};
/** Parameters shown on another page than the rest of their section. */
const ADMIN_PATH_NAV: Array<[RegExp, { nav: string; tab?: string }]> = [
  [/^pwa(\.|$)/u, { nav: "pwa" }],
  [/^retention\./u, { nav: "retention" }],
  [/^operations\./u, { nav: "operations" }],
  [/^security\.(guestClaim|maxConcurrentDownloads|uploadSession|publicMutation|downloadStart)/u, { nav: "operations" }],
  [/^featureFlags\.(?!passwordManagement)/u, { nav: "operations" }],
];
/** Tab of the user catalog → navigation id of the account page. */
const USER_TAB_NAV: Record<string, string> = {
  "user.account": "profile",
  "user.preferences": "appearance",
  "user.notifications": "notifications",
};

/**
 * Builds the search index from the settings catalog, so every parameter is findable without a
 * hand-kept list. Only parameters whose section is reachable from the given navigation are kept.
 */
export function buildSettingIndex(area: "admin" | "account", nav: Array<{ id: string; label: string; description?: string }>): SettingSearchEntry[] {
  const navIds = new Set(nav.map((item) => item.id));
  const navLabel = new Map(nav.map((item) => [item.id, item.label]));
  const scopes: SettingsScope[] = area === "admin" ? ["admin", "profile"] : ["user"];
  const entries: SettingSearchEntry[] = nav.map((item) => ({
    id: `nav:${item.id}`,
    title: item.label,
    where: t("Section"),
    ...(item.description ? { description: item.description } : {}),
    nav: item.id,
  }));
  const profilePaths = new Set(SETTINGS_CATALOG.parameters.filter((param) => param.scope === "profile").map((param) => param.path));
  for (const param of SETTINGS_CATALOG.parameters) {
    if (!scopes.includes(param.scope)) continue;
    // Not a field of its own: a whole section, a ceiling that mirrors the common limits, or a common value set with the profiles.
    if (param.type === "object" || param.type === "limits") continue;
    if (param.scope === "admin" && (param.path.startsWith("globalLimitCeilings.") || profilePaths.has(param.path.replace(/^customization\./u, "userCustomization.")))) continue;
    const group = SETTINGS_CATALOG.groups.find((candidate) => candidate.id === param.groupId);
    const tab = group ? SETTINGS_CATALOG.tabs.find((candidate) => candidate.id === group.tabId) : undefined;
    let target: { nav: string; tab?: string } | null = null;
    if (param.scope === "profile" && tab) target = { nav: "account-types", tab: tab.id.replace(/^profile\./u, "") };
    else if (param.scope === "admin") {
      const nav = ADMIN_SECTION_NAV[param.section];
      target = ADMIN_PATH_NAV.find(([path]) => path.test(param.path))?.[1] ?? (nav ? { nav } : null);
    } else if (param.scope === "user" && tab) {
      const nav = param.path === "password" ? "security" : USER_TAB_NAV[tab.id];
      if (nav) target = { nav };
    }
    if (!target || !navIds.has(target.nav)) continue;
    const text = param.text.fr;
    const where = [navLabel.get(target.nav), tab && param.scope === "profile" ? settingText(tab.label, "fr") : group ? settingText(group.label, "fr") : undefined]
      .filter(Boolean)
      .join(" · ");
    entries.push({
      id: `${param.scope}:${param.id}`,
      title: text.title,
      where,
      ...(text.description ? { description: text.description } : {}),
      path: param.path,
      ...target,
    });
  }
  return entries;
}

function score(entry: SettingSearchEntry, terms: string[]) {
  const title = normalize(entry.title);
  const rest = normalize(`${entry.where} ${entry.description ?? ""}`);
  let total = 0;
  for (const term of terms) {
    if (title.startsWith(term)) total += 6;
    else if (title.includes(term)) total += 4;
    else if (rest.includes(term)) total += 1;
    else return 0;
  }
  return total + (entry.id.startsWith("nav:") ? 1 : 0);
}

/** Scrolls to the field whose visible title matches, once the section has rendered, and flashes it. */
/**
 * Brings a setting on screen. A field rendered from another catalog (SMTP provider forms) is found by its key
 * through `data-setting-key` (space-separated aliases); otherwise by its exact title text.
 */
export function revealSetting(title: string, key?: string) {
  const wanted = normalize(title.trim());
  const started = performance.now();
  const attempt = () => {
    const root = document.querySelector(".control-content");
    // Titles share their element with tooltips and units, so match the exact text node instead.
    let match: HTMLElement | null = null;
    const anchor = key && root ? root.querySelector<HTMLElement>(`[data-setting-key~="${CSS.escape(key)}"]`) : null;
    if (anchor) match = (anchor.firstElementChild as HTMLElement | null) ?? anchor;
    if (root && !match) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (normalize(node.nodeValue?.trim() ?? "") === wanted && node.parentElement && !node.parentElement.closest("[role=tooltip], .ds-tooltip")) {
          match = node.parentElement;
          break;
        }
      }
    }
    if (!match) {
      if (performance.now() - started < 1800) { window.setTimeout(attempt, 90); return; }
      // The field is hidden for now (it depends on another choice): point at the part of the page that decides.
      match = root?.querySelector<HTMLElement>("[data-setting-fallback], .field-group, section") ?? null;
      if (!match) return;
    }
    const container = match.closest<HTMLElement>(".profile-setting-row, .control-field, .ds-field, .toggle-field, .field-row, label, section") ?? match;
    container.scrollIntoView({ behavior: "auto", block: "center" });
    container.classList.remove("ds-search-hit");
    void container.offsetWidth;
    container.classList.add("ds-search-hit");
    window.setTimeout(() => container.classList.remove("ds-search-hit"), 2200);
    container.querySelector<HTMLElement>("input, select, textarea, button[role=switch]")?.focus({ preventScroll: true });
  };
  // After the section's own scroll-to-top has run.
  window.setTimeout(attempt, 420);
}

/** Search box for the sidebar of the admin and account pages. Ctrl+K or "/" focuses it. */
export function SettingSearch(props: { entries: SettingSearchEntry[]; onPick(entry: SettingSearchEntry): void }) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const results = useMemo(() => {
    const terms = normalize(query.trim()).split(/\s+/u).filter(Boolean);
    if (!terms.length) return [];
    return props.entries
      .map((entry) => ({ entry, value: score(entry, terms) }))
      .filter((item) => item.value > 0)
      .sort((left, right) => right.value - left.value || left.entry.title.localeCompare(right.entry.title, intlLocale()))
      .slice(0, 8)
      .map((item) => item.entry);
  }, [props.entries, query]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable=true]");
      if ((keyLetter(event) === "k" && (event.ctrlKey || event.metaKey) && !event.altKey && !event.defaultPrevented) || (event.key === "/" && !typing)) {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pick = (entry: SettingSearchEntry) => {
    props.onPick(entry);
    setQuery("");
    input.current?.blur();
  };

  return (
    <div className="ds-setting-search" role="search">
      <label>
        <Icon name="search" />
        <input
          aria-activedescendant={results[cursor] ? `setting-hit-${cursor}` : undefined}
          aria-autocomplete="list"
          aria-controls="setting-search-results"
          aria-expanded={results.length > 0}
          aria-keyshortcuts="Control+K"
          aria-label={t("Rechercher un réglage")}
          onChange={(event) => { setQuery(event.target.value); setCursor(0); }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") { event.preventDefault(); setCursor((value) => Math.min(results.length - 1, value + 1)); }
            else if (event.key === "ArrowUp") { event.preventDefault(); setCursor((value) => Math.max(0, value - 1)); }
            else if (event.key === "Enter" && results[cursor]) { event.preventDefault(); pick(results[cursor]); }
            else if (event.key === "Escape") { setQuery(""); input.current?.blur(); }
          }}
          placeholder={t("Rechercher un réglage")}
          ref={input}
          role="combobox"
          value={query}
        />
        {!query && <kbd>{t("Ctrl K")}</kbd>}
      </label>
      {query.trim() && (
        <ul className="ds-setting-search-results" id="setting-search-results" role="listbox">
          {results.length === 0 && <li className="is-empty">{t("Aucun réglage ne correspond.")}</li>}
          {results.map((entry, index) => (
            <li
              aria-selected={index === cursor}
              className={index === cursor ? "is-active" : ""}
              id={`setting-hit-${index}`}
              key={entry.id}
              onMouseDown={(event) => { event.preventDefault(); pick(entry); }}
              onMouseEnter={() => setCursor(index)}
              role="option"
            >
              <b>{entry.title}</b>
              <small>{entry.where}</small>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
