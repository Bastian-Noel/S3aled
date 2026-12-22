import { rich, t } from "../i18n";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../components/icon";
import { keyDigit, keyLetter } from "./keyboard";

/**
 * Keyboard layer of the whole app.
 *
 * - Nothing is shown until Alt: held, the keys stay while it is down; tapped, they stay until the next key or click.
 *   Every reachable control then shows its key, and that key activates it.
 * - Keys are chosen from what is really on screen (open dialog first, else sections → menu → tabs → the rest), with the
 *   first free letter of the label. The menu comes first, so its letters are the same on every page.
 * - A control with its own shortcut declares it with the standard `aria-keyshortcuts` attribute; the badge comes from it.
 * - "?" (outside a field) or Alt + H opens the panel listing everything.
 */
interface Hint { element: HTMLElement; key: string; text: string; label: string; own: boolean; left: number; top: number; shown: boolean }

/** Alt + D/E/F are taken by browsers (address bar, menus); Alt + H is the help panel. */
const RESERVED = new Set(["d", "e", "f", "h"]);
const LETTERS = [..."abcgijklmnopqrstuvwxyz"];
const SHOW_DELAY_MS = 110;
const TAP_MS = 450;
const SCOPE = "[aria-modal='true'], dialog[open], .qr-dialog, .ds-context-menu";
const SECTIONS = ".control-nav-list > button";
/** Most useful first: letters run out from the end of this list. */
const PRIORITY = [
  "header nav a, header nav button",
  "header .profile-button, header a:not(.brand), header button",
  "[role='tab'], .profile-section-tabs button",
  ".ds-button.primary, button.primary",
  "[role='group'] button, [role='radiogroup'] button, [role='radio']",
  "a[href]:not(.brand), button, input, select, textarea, [role='switch']",
];
const DESTRUCTIVE = ".danger, .is-danger, .danger-link, .remove-selection, [data-cursor='delete'], [data-cursor='remove']";
const KEY_NAMES: Record<string, string> = { Control: "Ctrl", Enter: t("Entrée"), Delete: t("Suppr"), Escape: t("Échap"), Shift: t("Maj") };
export const shortcutText = (value: string) => value.split("+").map((part) => KEY_NAMES[part] ?? part).join(" ");

const labelOf = (element: HTMLElement) => {
  const field = element as HTMLInputElement;
  const text = element.innerText ?? "";
  // A leading <b> is the title of a row; elsewhere it is only the value ("Expire dans 7 jours").
  const title = element.querySelector("b")?.innerText.trim();
  const own = element.getAttribute("aria-label") || field.labels?.[0]?.innerText || (title && text.trim().startsWith(title) ? title : text) || element.title;
  return (own ?? "").replace(/\s+/gu, " ").trim().slice(0, 60);
};

/** On screen and not covered: closed menus and content under the sticky header get no key. */
function reachable(element: HTMLElement): DOMRect | null {
  if (element.matches(":disabled, [aria-disabled='true'], [type='hidden'], [type='file'], .custom-cursor *")) return null;
  if (element.checkVisibility && !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
  const rect = element.getBoundingClientRect();
  if (rect.width < 6 || rect.height < 6 || rect.bottom <= 0 || rect.right <= 0 || rect.top >= innerHeight || rect.left >= innerWidth) return null;
  const x = Math.min(innerWidth - 1, Math.max(0, rect.left + rect.width / 2));
  const y = Math.min(innerHeight - 1, Math.max(0, rect.top + rect.height / 2));
  const top = document.elementFromPoint(x, y);
  const label = (element as HTMLInputElement).labels?.[0];
  if (!top || !(element.contains(top) || label?.contains(top))) return null;
  return rect;
}

/** `previous` keeps the letter of the controls already shown, so nothing changes under the eyes. */
function collectHints(previous: Hint[]): Hint[] {
  const scopes = [...document.querySelectorAll<HTMLElement>(SCOPE)].filter((item) => item.getClientRects().length > 0);
  const scope: ParentNode = scopes.at(-1) ?? document;
  const hints: Hint[] = [];
  const seen = new Set<HTMLElement>();
  const used = new Set<string>();
  const kept = new Map(previous.filter((hint) => hint.element.isConnected && /^[a-z]$/u.test(hint.key)).map((hint) => [hint.element, hint.key]));
  const keptKeys = new Set(kept.values());
  const add = (element: HTMLElement, key: string, text: string, own: boolean, rect: DOMRect, shown = true) => {
    seen.add(element);
    hints.push({ element, key, text, own, shown, label: labelOf(element), left: Math.min(innerWidth - 24, Math.max(4, rect.right - 14)), top: Math.max(4, rect.top - 7) });
  };
  // The search box draws its own "Ctrl K" inside the field.
  scope.querySelectorAll<HTMLElement>("[aria-keyshortcuts]").forEach((element) => {
    const rect = reachable(element);
    if (!rect) return;
    if (element.closest(".ds-setting-search")) { seen.add(element); return; }
    add(element, "", shortcutText(element.getAttribute("aria-keyshortcuts")!.split(" ")[0]!), true, rect);
  });
  if (scope === document) [...document.querySelectorAll<HTMLElement>(SECTIONS)].slice(0, 9).forEach((element, index) => {
    // Sections scrolled out of the sidebar keep their number, without a badge.
    if (element.getClientRects().length > 0) add(element, String(index + 1), String(index + 1), false, element.getBoundingClientRect(), reachable(element) !== null);
  });
  const selectors = scope === document ? PRIORITY : ["a[href], button, input, select, textarea, [role='switch'], [role='menuitem']"];
  for (const selector of selectors) for (const element of scope.querySelectorAll<HTMLElement>(selector)) {
    if (used.size === LETTERS.length) return hints;
    // A row that contains the control, or a control inside an already lettered one, would only repeat it.
    if (seen.has(element) || element.closest(DESTRUCTIVE) || [...seen].some((other) => other.contains(element))) continue;
    const rect = reachable(element);
    if (!rect) continue;
    const letters = [...labelOf(element).normalize("NFD").toLowerCase()].filter((letter) => /[a-z]/u.test(letter) && !RESERVED.has(letter));
    const key = kept.get(element) ?? [...letters, ...LETTERS].find((letter) => !used.has(letter) && !keptKeys.has(letter));
    if (!key) continue;
    used.add(key);
    add(element, key, key.toUpperCase(), false, rect);
  }
  return hints;
}

function activate(element: HTMLElement) {
  element.scrollIntoView({ block: "nearest" });
  element.focus({ preventScroll: true });
  const typed = element.matches("textarea, select, input:not([type='checkbox'], [type='radio'], [type='button'], [type='submit'])");
  if (typed) { if (element instanceof HTMLInputElement) element.select(); } else element.click();
}

/** Alt + ↑ / ↓: previous or next section of the sidebar. */
function moveSection(step: number): boolean {
  const sections = [...document.querySelectorAll<HTMLElement>(SECTIONS)].filter((item) => item.getClientRects().length > 0);
  const current = sections.findIndex((item) => item.matches(".active, [aria-current='page']"));
  const next = sections[current + step];
  if (next) activate(next);
  return sections.length > 0;
}

const isTyping = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest("input, textarea, select, [contenteditable='true']"));

export function ShortcutLayer() {
  const [hints, setHints] = useState<Hint[]>([]);
  const [help, setHelp] = useState<Hint[] | null>(null);
  const helpOpen = useRef(false);
  helpOpen.current = help !== null;
  useEffect(() => {
    let pressedAt = 0; let combined = false; let latched = false; let shown = false; let showTimer = 0; let frame = 0;
    let rescans: number[] = [];
    let current: Hint[] = [];
    const scan = () => { frame = 0; if (!shown) return; current = collectHints(current); setHints(current); };
    const show = () => { shown = true; document.body.classList.add("show-shortcuts"); scan(); };
    const hide = () => {
      pressedAt = 0; latched = false; shown = false; current = [];
      clearTimeout(showTimer); rescans.forEach(clearTimeout); cancelAnimationFrame(frame); frame = 0;
      document.body.classList.remove("show-shortcuts"); setHints([]);
    };
    const rescan = () => { if (shown && !frame) frame = requestAnimationFrame(scan); };
    // The page changes under the badges after an action: read it again once rendered, then once settled.
    const rescanSoon = () => { rescans.forEach(clearTimeout); rescans = [60, 350, 900].map((delay) => window.setTimeout(rescan, delay)); };
    const toggleHelp = () => {
      if (helpOpen.current) { setHelp(null); return; }
      const keys = collectHints(current);
      hide(); setHelp(keys);
    };
    /** Alt, or AltGr outside a field (inside one it types characters such as @ and €). */
    const isAlt = (event: KeyboardEvent) => event.key === "Alt" && !event.ctrlKey && !event.metaKey || event.key === "AltGraph" && !isTyping(event.target);
    const down = (event: KeyboardEvent) => {
      if (isAlt(event)) {
        // Keeps the browser from moving the focus to its own menu when Alt is released.
        event.preventDefault();
        if (event.repeat || helpOpen.current) return;
        if (latched) { hide(); combined = true; return; }
        pressedAt = performance.now(); combined = false;
        clearTimeout(showTimer); showTimer = window.setTimeout(show, SHOW_DELAY_MS);
        return;
      }
      if (["Control", "Shift", "Meta"].includes(event.key)) return;
      if (event.key === "?" && !event.altKey && !event.ctrlKey && !event.metaKey && !isTyping(event.target)) { event.preventDefault(); toggleHelp(); return; }
      const letter = keyLetter(event);
      const altGr = event.getModifierState("AltGraph");
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !altGr) {
        if (latched) hide();
        if (letter !== "s") return;
        const save = document.querySelector<HTMLButtonElement>(".control-savebar.visible .primary:not(:disabled)");
        if (save && !helpOpen.current) { event.preventDefault(); save.click(); }
        return;
      }
      if (!latched && !(event.altKey && !event.ctrlKey) && !(altGr && !isTyping(event.target))) return;
      combined = true;
      // In a field, Alt + numeric pad types a character by its code.
      const altCode = !latched && event.code.startsWith("Numpad") && isTyping(event.target);
      const key = altCode ? "" : keyDigit(event) || letter;
      if (key === "h") { event.preventDefault(); event.stopPropagation(); if (!event.repeat) toggleHelp(); return; }
      if (helpOpen.current) return;
      if ((event.key === "ArrowDown" || event.key === "ArrowUp") && (latched || !isTyping(event.target))) {
        if (moveSection(event.key === "ArrowDown" ? 1 : -1)) { event.preventDefault(); rescanSoon(); }
        return;
      }
      const hint = key ? (current.length ? current : collectHints([])).find((item) => item.key === key) : undefined;
      if (hint) {
        event.preventDefault(); event.stopPropagation();
        if (!event.repeat && hint.element.isConnected) activate(hint.element);
      } else if (latched && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); }
      if (latched) hide(); else rescanSoon();
    };
    const up = (event: KeyboardEvent) => {
      if (event.key !== "Alt" && event.key !== "AltGraph") return;
      const tapped = pressedAt > 0 && !combined && performance.now() - pressedAt < TAP_MS;
      if (pressedAt || combined) event.preventDefault();
      // A tap leaves the keys on screen: the next key needs no Alt. A longer press shows them only while held.
      if (tapped) { pressedAt = 0; clearTimeout(showTimer); latched = true; show(); } else hide();
    };
    const press = () => { if (latched) hide(); else combined = true; };
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", hide);
    window.addEventListener("resize", rescan);
    document.addEventListener("scroll", rescan, { capture: true, passive: true });
    return () => {
      hide();
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", hide);
      window.removeEventListener("resize", rescan);
      document.removeEventListener("scroll", rescan, true);
    };
  }, []);
  return <>
    {hints.length > 0 && <div aria-hidden="true" className="ds-key-layer">
      {hints.map((hint, index) => hint.shown && <kbd className={hint.own ? "is-own" : ""} key={index} style={{ left: hint.left, top: hint.top }}>{hint.text}</kbd>)}
      <p>{t("Une touche pour y aller")}<span />{rich(t("<0>H</0> tous les raccourcis"), [(text) => <kbd>{text}</kbd>])}</p>
    </div>}
    {help && <ShortcutHelp hints={help} onClose={() => setHelp(null)} />}
  </>;
}

function ShortcutHelp(props: { hints: Hint[]; onClose(): void }) {
  const close = useRef<HTMLButtonElement>(null);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); onClose.current(); }
      else if (event.key === "Tab") { event.preventDefault(); close.current?.focus(); }
      // The page behind keeps its shortcuts (send, remove…) to itself while the panel is open.
      if (event.key !== "Enter" && event.key !== " " || event.ctrlKey || event.metaKey) event.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("keydown", onKey, true); if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  const own = props.hints.filter((hint) => hint.own);
  const keyed = props.hints.filter((hint) => !hint.own && hint.label);
  const has = (selector: string) => document.querySelector(selector) !== null;
  const general: Array<[string, string]> = [
    ["Alt", t("Afficher les touches : un appui, ou maintenir")],
    [t("?  ou  Alt H"), t("Ouvrir ou fermer ce panneau")],
    ...(has(SECTIONS) ? [["Alt ↑  Alt ↓", t("Section précédente ou suivante")] as [string, string]] : []),
    ...(has(".ds-setting-search") ? [[t("Ctrl K  ou  /"), t("Rechercher un réglage")] as [string, string]] : []),
    ...(has(".control-savebar") ? [["Ctrl S", t("Enregistrer les modifications")] as [string, string]] : []),
    ...(has(".dropzone") ? [["Ctrl O", t("Ajouter des fichiers")], ["Ctrl V", t("Coller des fichiers")], [t("Suppr"), t("Retirer la sélection")], [t("Ctrl Entrée"), t("Envoyer")]] as Array<[string, string]> : []),
    [t("Échap"), t("Annuler ou fermer")],
  ];
  const listed = new Set(general.map(([keys]) => keys));
  const rows = [...general, ...own.filter((hint) => !listed.has(hint.text)).map((hint) => [hint.text, hint.label] as [string, string])];
  return <div className="ds-shortcut-backdrop" onClick={props.onClose} role="presentation">
    <section aria-labelledby="shortcut-help-title" aria-modal="true" className="ds-shortcut-help" onClick={(event) => event.stopPropagation()} role="dialog">
      <header><h2 id="shortcut-help-title">{t("Raccourcis clavier")}</h2><button aria-label={t("Fermer")} className="ds-icon-button" onClick={props.onClose} ref={close} type="button"><Icon name="close" /></button></header>
      <div>
        <ShortcutList rows={rows} title={t("Sur cette page")} />
        {keyed.length > 0 && <ShortcutList rows={keyed.map((hint) => [`Alt ${hint.text}`, hint.label])} title={t("Aller directement à")} />}
      </div>
    </section>
  </div>;
}

function ShortcutList(props: { title: string; rows: Array<[string, string]> }) {
  return <section><h3>{props.title}</h3><dl>{props.rows.map(([keys, label], index) => <div key={index}><dt>{keys.split(/\s+/u).map((part, position) => part === "ou" ? <span key={position}>{t("ou")}</span> : <kbd key={position}>{part}</kbd>)}</dt><dd>{label}</dd></div>)}</dl></section>;
}
