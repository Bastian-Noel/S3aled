/**
 * Custom right-click menu for the whole site (design system).
 *
 * - One delegated listener. Ctrl (or ⌘) + right-click, and touch long-press, keep the browser's own menu.
 * - Items come from the zone under the pointer (components declare them with `useContextActions`) and from the
 *   element itself: selected text, editable fields (cut/copy/paste), links, images; then page navigation.
 * - Keyboard: the Menu key / Shift+F10 open it at the focused element; arrows, Enter, Escape.
 */
import { t } from "../i18n";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Icon, type IconName } from "../components/icon";
import { navigate } from "../router";

export interface ContextAction {
  id: string;
  label: string;
  icon?: IconName;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  /** For a toggle (e.g. a table column): shows a check. */
  checked?: boolean;
  /** Keeps the menu open after the action (toggles). */
  keepOpen?: boolean;
  run(): void;
}
export interface ContextGroup { title?: string; actions: ContextAction[] }
type Provider = (target: HTMLElement) => ContextGroup | ContextGroup[] | null;

const providers = new WeakMap<Element, Provider>();

/** Declares the context actions of a zone (the element behind `ref`, and everything inside it). */
export function useContextActions(ref: RefObject<HTMLElement | null>, provider: Provider) {
  const latest = useRef(provider);
  latest.current = provider;
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    providers.set(element, (target) => latest.current(target));
    return () => { providers.delete(element); };
  }, [ref]);
}

function editableOf(element: HTMLElement | null) {
  const field = element?.closest<HTMLElement>("input, textarea, [contenteditable='true']");
  if (!field) return null;
  if (field instanceof HTMLInputElement && ["checkbox", "radio", "button", "submit", "range", "color", "file"].includes(field.type)) return null;
  return field;
}

function builtInGroups(target: HTMLElement): ContextGroup[] {
  const groups: ContextGroup[] = [];
  const selection = window.getSelection()?.toString() ?? "";
  const field = editableOf(target);
  if (field) {
    const readOnly = (field as HTMLInputElement).readOnly || (field as HTMLInputElement).disabled;
    const focus = () => field.focus();
    groups.push({ title: t("Texte"), actions: [
      { id: "cut", label: t("Couper"), icon: "minus", hint: t("Ctrl X"), disabled: readOnly || !selection, run: () => { focus(); document.execCommand("cut"); } },
      { id: "copy", label: t("Copier"), icon: "copy", hint: t("Ctrl C"), disabled: !selection, run: () => { focus(); document.execCommand("copy"); } },
      { id: "paste", label: t("Coller"), icon: "file", hint: "Ctrl V", disabled: readOnly, run: () => {
        focus();
        void navigator.clipboard?.readText().then((text) => document.execCommand("insertText", false, text)).catch(() => undefined);
      } },
      { id: "select-all", label: t("Tout sélectionner"), icon: "check-square", hint: t("Ctrl A"), run: () => {
        focus();
        if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.select(); else document.execCommand("selectAll");
      } },
    ] });
  } else if (selection.trim()) {
    groups.push({ title: t("Sélection"), actions: [
      { id: "copy-selection", label: t("Copier"), icon: "copy", hint: t("Ctrl C"), run: () => void navigator.clipboard?.writeText(selection) },
    ] });
  }
  const link = target.closest<HTMLAnchorElement>("a[href]");
  if (link) {
    groups.push({ title: t("Lien"), actions: [
      { id: "open", label: t("Ouvrir"), icon: "arrow-right", run: () => {
        const url = new URL(link.href);
        if (url.origin === location.origin && !link.target) navigate(url.pathname + url.search + url.hash); else window.open(link.href, link.target || "_self");
      } },
      { id: "open-tab", label: t("Ouvrir dans un nouvel onglet"), icon: "arrow-up-right", run: () => window.open(link.href, "_blank", "noopener") },
      { id: "copy-link", label: t("Copier l’adresse du lien"), icon: "link", run: () => void navigator.clipboard?.writeText(link.href) },
    ] });
  }
  const image = target.closest("img");
  if (image instanceof HTMLImageElement && image.src) {
    groups.push({ title: t("Image"), actions: [
      { id: "copy-image", label: t("Copier l’adresse de l’image"), icon: "copy", run: () => void navigator.clipboard?.writeText(image.src) },
    ] });
  }
  groups.push({ title: t("Page"), actions: [
    { id: "back", label: t("Retour"), icon: "arrow-left", disabled: history.length < 2, run: () => history.back() },
    { id: "top", label: t("Haut de page"), icon: "arrow-up", disabled: window.scrollY < 40, run: () => window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }) },
    { id: "reload", label: t("Actualiser"), icon: "refresh", hint: "F5", run: () => location.reload() },
  ] });
  return groups;
}

function collect(target: HTMLElement): ContextGroup[] {
  const zone: ContextGroup[] = [];
  for (let element: HTMLElement | null = target; element; element = element.parentElement) {
    const provider = providers.get(element);
    if (!provider) continue;
    const result = provider(target);
    if (result) zone.push(...(Array.isArray(result) ? result : [result]));
  }
  return [...zone, ...builtInGroups(target)].filter((group) => group.actions.length > 0);
}

interface OpenMenu { x: number; y: number; target: HTMLElement; groups: ContextGroup[] }

export function GlobalContextMenu() {
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [active, setActive] = useState(-1);
  const panel = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useEffect(() => {
    const open = (event: MouseEvent) => {
      if (event.ctrlKey || event.metaKey) return; // native menu on purpose
      if ((event as PointerEvent).pointerType === "touch") return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (!target || target.closest(".ds-context-menu")) { event.preventDefault(); return; }
      event.preventDefault();
      let { clientX: x, clientY: y } = event;
      // Keyboard (Menu key / Shift+F10): no pointer position, open next to the focused element.
      if (x === 0 && y === 0) {
        const rect = target.getBoundingClientRect();
        x = rect.left + Math.min(24, rect.width / 2);
        y = rect.top + Math.min(rect.height, 32);
      }
      setActive(-1);
      setMenu({ x, y, target, groups: collect(target) });
    };
    document.addEventListener("contextmenu", open);
    return () => document.removeEventListener("contextmenu", open);
  }, []);

  useLayoutEffect(() => {
    if (!menu || !panel.current) return;
    const rect = panel.current.getBoundingClientRect();
    setPosition({
      left: Math.max(8, Math.min(menu.x, window.innerWidth - rect.width - 8)),
      top: Math.max(8, menu.y + rect.height > window.innerHeight - 8 ? menu.y - rect.height : menu.y),
    });
    panel.current.focus({ preventScroll: true });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const outside = (event: PointerEvent) => { if (!panel.current?.contains(event.target as Node)) close(); };
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("scroll", close, { capture: true, passive: true });
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [menu]);

  if (!menu) return null;
  const flat = menu.groups.flatMap((group) => group.actions);
  const run = (action: ContextAction) => {
    if (action.disabled) return;
    action.run();
    if (action.keepOpen) {
      // Re-read the zone once React has applied the toggle, so checks show the new state.
      requestAnimationFrame(() => setMenu((current) => current && { ...current, groups: collect(current.target) }));
    } else setMenu(null);
  };
  const onKey = (event: React.KeyboardEvent) => {
    const enabled = flat.map((action, index) => (action.disabled ? -1 : index)).filter((index) => index >= 0);
    if (event.key === "Escape") { event.preventDefault(); setMenu(null); }
    else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const position = enabled.indexOf(active);
      const next = event.key === "ArrowDown" ? enabled[(position + 1) % enabled.length] : enabled[(position - 1 + enabled.length) % enabled.length];
      setActive(next ?? -1);
    } else if (event.key === "Enter" && flat[active]) { event.preventDefault(); run(flat[active]); }
  };
  let index = -1;
  return (
    <div
      aria-label={t("Menu contextuel")}
      className="ds-context-menu paper"
      onContextMenu={(event) => event.preventDefault()}
      // Keep the page selection (Copy) and the focus where they are.
      onMouseDown={(event) => event.preventDefault()}
      onKeyDown={onKey}
      ref={panel}
      role="menu"
      style={{ left: position.left, top: position.top }}
      tabIndex={-1}
    >
      {menu.groups.map((group, groupIndex) => (
        <div className="ds-context-group" key={`${group.title ?? ""}-${groupIndex}`} role="group">
          {group.title && <small>{group.title}</small>}
          {group.actions.map((action) => {
            index += 1;
            const itemIndex = index;
            return (
              <button
                aria-checked={action.checked}
                className={`${action.danger ? "is-danger" : ""} ${itemIndex === active ? "is-active" : ""}`}
                disabled={action.disabled}
                key={action.id}
                onClick={() => run(action)}
                onPointerEnter={() => setActive(itemIndex)}
                role={action.checked === undefined ? "menuitem" : "menuitemcheckbox"}
                type="button"
              >
                <i>{action.checked !== undefined ? (action.checked ? <Icon name="check" /> : null) : action.icon ? <Icon name={action.icon} /> : null}</i>
                <span>{action.label}</span>
                {action.hint && <kbd>{action.hint}</kbd>}
              </button>
            );
          })}
        </div>
      ))}
      <footer>{t("Ctrl + clic droit : menu du navigateur")}</footer>
    </div>
  );
}
