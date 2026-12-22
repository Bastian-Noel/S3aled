import { t, tn } from "./i18n";
import { cloneElement, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactElement, type ReactNode } from "react";
import { PWA_INSTALL_PROMPT_DEFAULTS } from "@s3aled/contracts";
import { formatFinancialAmount, logout, type CreditStatus, type FinancialPresentation, type InterfaceConfig, type PublicUser } from "./upload-api";
import { announceAttention, loadAttention, type Attention } from "./oversee-api";
import { useI18n } from "./i18n";
import { GooeyBrandMark, GooeyDefs } from "./design/gooey";
import { GlobalContextMenu } from "./design/context-menu";
import { ShortcutLayer } from "./design/shortcuts";
import { Icon, iconMarkup } from "./components/icon";

export const appPalettes = ["herbier", "brume", "peche", "lilas"] as const;
export type AppPalette = (typeof appPalettes)[number];

export interface CursorInteraction {
  intent: "add" | "remove" | "delete" | "upload" | "send" | "navigate" | "open" | "select" | "success" | "text";
  label?: string;
  icon?: string;
  ring?: "free" | "target";
}

export function isAppPalette(value: unknown): value is AppPalette {
  return typeof value === "string" && appPalettes.includes(value as AppPalette);
}

export function applyAppPalette(value: AppPalette, persist = true) {
  document.documentElement.dataset.palette = value;
  if (persist) localStorage.setItem("s3aled-palette", value);
}

/** Adds cursor semantics without inserting a layout element around the child. */
export function CursorTarget(props: { interaction: CursorInteraction; children: ReactElement<Record<string, unknown>> }) {
  return cloneElement(props.children, {
    "data-cursor": props.interaction.intent,
    "data-cursor-label": props.interaction.label,
    "data-cursor-icon": props.interaction.icon,
    "data-cursor-ring": props.interaction.ring,
  });
}

interface AppHeaderProps {
  appName: string;
  user: PublicUser;
  config?: InterfaceConfig | null | undefined;
  credits?: CreditStatus | null | undefined;
  financial?: FinancialPresentation | null | undefined;
  onLogout?(): void;
  accessory?: ReactNode;
}

/** Unread alerts, for super administrators: a red dot on « Administration ». The last answer survives a page change. */
let lastUnread = 0;
function useUnreadAlerts(enabled: boolean) {
  const [unread, setUnread] = useState(lastUnread);
  useEffect(() => {
    if (!enabled) return;
    let checked = 0;
    const check = () => {
      if (document.hidden || Date.now() - checked < 15_000) return;
      checked = Date.now();
      // Silent on failure: the page itself says when the service does not answer.
      void loadAttention().then(announceAttention).catch(() => undefined);
    };
    const heard = (event: Event) => { lastUnread = (event as CustomEvent<Attention>).detail.unread; setUnread(lastUnread); };
    window.addEventListener("s3aled:attention", heard);
    window.addEventListener("focus", check);
    const timer = window.setInterval(check, 120_000);
    check();
    return () => { window.removeEventListener("s3aled:attention", heard); window.removeEventListener("focus", check); window.clearInterval(timer); };
  }, [enabled]);
  return enabled ? unread : 0;
}

export function AppHeader({ appName, user, config, credits, financial, onLogout, accessory }: AppHeaderProps) {
  const { messages } = useI18n();
  const unread = useUnreadAlerts(user.role === "SUPERADMIN");
  const unreadDot = unread > 0 && <span className="attention-dot"><span className="sr-only">{tn(unread, "{unread} alerte non lue || {unread} alertes non lues", { unread })}</span></span>;
  const [navOpen, setNavOpen] = useState(false);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [logoSrc, setLogoSrc] = useState<string | null>(() => localStorage.getItem("s3aled-logo-src"));
  const [palette, setPalette] = useState<AppPalette>(() => {
    const stored = localStorage.getItem("s3aled-palette");
    return isAppPalette(stored) ? stored : isAppPalette(user.preferences.theme) ? user.preferences.theme : "herbier";
  });
  const receiveCloseTimer = useRef<number | undefined>(undefined);
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  const initials = user.displayName.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  const presentation = config?.presentation;
  const navigation = presentation?.navigation ?? [
    { id: "UPLOAD" as const, visible: true },
    { id: "TRANSFERS" as const, visible: true },
    { id: "RECEIVE" as const, visible: true },
    { id: "ACCOUNT" as const, visible: true },
  ];
  const fp = financial ?? null;
  const showBalance = Boolean(
    fp?.capabilities.showInHeader &&
    fp.display.mode !== "HIDDEN",
  );
  const formatFin = (micros: number) => formatFinancialAmount(micros, fp);

  useEffect(() => {
    const local = localStorage.getItem("s3aled-palette");
    const preferred = user.preferences.theme;
    applyAppPalette(isAppPalette(local) ? local : isAppPalette(preferred) ? preferred : "herbier", false);
  }, [user.preferences.theme]);
  useEffect(() => () => window.clearTimeout(receiveCloseTimer.current), []);
  useEffect(() => { const sync = (event: Event) => setLogoSrc((event as CustomEvent<{ logo?: string | null }>).detail?.logo ?? null); window.addEventListener("s3aled:branding", sync); return () => window.removeEventListener("s3aled:branding", sync); }, []);
  const openReceive = () => { window.clearTimeout(receiveCloseTimer.current); setReceiveOpen(true); };
  const closeReceiveSoon = () => { window.clearTimeout(receiveCloseTimer.current); receiveCloseTimer.current = window.setTimeout(() => setReceiveOpen(false), 320); };
  const choosePalette = (value: AppPalette) => { setPalette(value); applyAppPalette(value); window.dispatchEvent(new CustomEvent("s3aled:palette", { detail: value })); };

  const samePage = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    const target = new URL(event.currentTarget.href);
    if (target.pathname === window.location.pathname) {
      event.preventDefault();
      window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      setNavOpen(false);
    }
  };
  const sameExactPage = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    const target = new URL(event.currentTarget.href);
    if (target.pathname === window.location.pathname && target.search === window.location.search) samePage(event);
  };
  const signOut = async () => {
    await logout();
    onLogout?.();
    if (!onLogout) window.location.assign("/");
  };
  const navLink = (href: string, label: ReactNode, active: boolean) => <CursorTarget interaction={{ intent: "navigate", icon: active ? "↑" : "→", label: active ? t("Haut de page") : t("Ouvrir") }}><a className={`header-nav-link${active ? " active" : ""}`} href={href} onClick={samePage}>{label}</a></CursorTarget>;

  return <header className="site-header" id="siteHeader">
    <CursorTarget interaction={{ intent: "navigate", icon: path === "/" ? "↑" : "→", label: path === "/" ? t("Haut de page") : t("Accueil") }}><a className="brand" href="/" onClick={samePage}>{logoSrc ? <img alt="" className="brand-logo" onError={() => setLogoSrc(null)} src={logoSrc} /> : <BrandMark />}<span>{appName}</span></a></CursorTarget>
    <nav aria-label={messages.shell.primaryNavigation} className={`header-nav ${navOpen ? "open" : ""}`}>
      {navigation.filter((item) => item.visible).map((item) => item.id === "UPLOAD" ? <span className="nav-order-item" key={item.id}>{navLink("/", messages.shell.upload, path === "/")}</span> : item.id === "TRANSFERS" ? <span className="nav-order-item" key={item.id}>{navLink("/transferts", messages.upload.navigation.transfers, path === "/transferts")}</span> : item.id === "ACCOUNT" ? <span className="nav-order-item" key={item.id}>{navLink("/compte", messages.upload.navigation.settings, path === "/compte")}</span> : <div className="nav-receive" key={item.id} onBlur={closeReceiveSoon} onFocus={(event) => { if (event.target.matches(":focus-visible")) openReceive(); }} onPointerEnter={(event) => { if (event.pointerType === "mouse") openReceive(); }} onPointerLeave={closeReceiveSoon}>
        <a className={`header-nav-link nav-receive-link${path === "/recevoir" ? " active" : ""}`} href="/recevoir" onClick={samePage}>{messages.upload.navigation.receive}</a>
        <CursorTarget interaction={{ intent: "open", icon: receiveOpen ? "↑" : "↓", label: receiveOpen ? t("Fermer") : t("Voir les options") }}><button aria-expanded={receiveOpen} className={path === "/recevoir" ? "active" : ""} onClick={() => setReceiveOpen((open) => !open)} type="button">{messages.upload.navigation.receive}<span aria-hidden="true" className="receive-chevron"><Icon name="chevron-down" /></span></button></CursorTarget>
        <div className={`receive-menu paper ${receiveOpen ? "open" : ""}`} onPointerLeave={closeReceiveSoon}>
          <CursorTarget interaction={{ intent: "navigate", icon: "→", label: t("Ouvrir") }}><a href="/recevoir?type=demandes" onClick={sameExactPage}><b>{messages.upload.navigation.fileRequests}</b><small>{messages.upload.navigation.fileRequestsHint}</small></a></CursorTarget>
          <CursorTarget interaction={{ intent: "navigate", icon: "→", label: t("Ouvrir") }}><a href="/recevoir?type=passes" onClick={sameExactPage}><b>{messages.upload.navigation.guestPasses}</b><small>{messages.upload.navigation.guestPassesHint}</small></a></CursorTarget>
        </div>
      </div>)}
      {user.role !== "USER" && navLink("/admin", <>{messages.common.administration}{unreadDot}</>, path === "/admin")}
      <div className="mobile-palette"><small>{t("THÈME DE L’APPLICATION")}</small><div>{appPalettes.map((value) => <CursorTarget interaction={{ intent: "select", icon: value === palette ? "✓" : "+", label: messages.upload.palette.names[value] }} key={value}><button aria-label={messages.upload.palette.names[value]} aria-pressed={value === palette} className={value === palette ? "selected" : ""} onClick={() => choosePalette(value)} type="button"><span className={`swatch ${value}`} /></button></CursorTarget>)}</div></div>
    </nav>
    <div className="header-actions">
      {accessory}
      {showBalance && fp && (
        <CursorTarget interaction={{ intent: "navigate", icon: "→", label: t("Finances") }}>
          <a
            aria-label={financialHeaderLabel(fp)}
            className="units-button"
            href="/compte?section=credits"
            onClick={sameExactPage}
          >
            <span className="units-symbol"><Icon name="wallet" /></span>
            <span>
              {/* formatFinancialAmount already carries the € sign or the token symbol. */}
              <b>{financialHeaderValue(fp, formatFin)}</b>
            </span>
          </a>
        </CursorTarget>
      )}
      <CursorTarget interaction={{ intent: "open", icon: profileOpen ? "↑" : "↓", label: t("Compte") }}><button aria-expanded={profileOpen} className="profile-button" onClick={() => setProfileOpen((open) => !open)} type="button"><span className="avatar">{initials}</span><span className="profile-copy"><b>{user.displayName.split(" ")[0]}</b><small>@{user.username}</small></span><span className="chevron"><Icon name="chevron-down" /></span></button></CursorTarget>
      <CursorTarget interaction={{ intent: "open", icon: navOpen ? "−" : "+", label: navOpen ? t("Fermer") : t("Menu") }}><button aria-expanded={navOpen} aria-label={messages.upload.navigation.openMenu} className="menu-button" onClick={() => setNavOpen((open) => !open)} type="button"><span /><span />{unreadDot}</button></CursorTarget>
    </div>
    <div className={`profile-menu paper ${profileOpen ? "open" : ""}`}><div className="profile-head"><span className="avatar large">{initials}</span><span><b>{user.displayName}</b><small>@{user.username}</small></span></div><CursorTarget interaction={{ intent: "navigate", icon: "→", label: t("Profil") }}><a href="/compte" onClick={samePage}>{messages.common.myAccount}</a></CursorTarget>{user.role !== "USER" && <CursorTarget interaction={{ intent: "navigate", icon: "→", label: t("Administration") }}><a href="/admin" onClick={samePage}>{messages.common.administration}{unreadDot}</a></CursorTarget>}<hr /><CursorTarget interaction={{ intent: "delete", icon: t("×"), label: t("Déconnexion") }}><button className="danger-link" onClick={() => void signOut()} type="button">{messages.common.signOut}</button></CursorTarget></div>
  </header>;
}

/**
 * §13.1 — Valeur affichée dans l'indicateur de la barre supérieure.
 * - PREPAID : disponible dans le portefeuille.
 * - POSTPAID : estimation du mois (consommé sur la période).
 * - TRACK_ONLY : usage de la période.
 * Budget indicatif affiché si présent (mode budget / plafond).
 */
function financialHeaderValue(fp: FinancialPresentation, fmt: (m: number) => string): string {
  if (fp.fundingMode === "PREPAID" && fp.wallet) {
    return fmt(fp.wallet.availableDisplayMicros);
  }
  if (fp.budget) {
    return `${fmt(fp.budget.consumedDisplayMicros)} / ${fmt(fp.budget.limitDisplayMicros)}`;
  }
  // POSTPAID, TRACK_ONLY — usage de la période
  return fmt(fp.period.consumedDisplayMicros);
}

function financialHeaderLabel(fp: FinancialPresentation): string {
  if (fp.fundingMode === "PREPAID" && fp.wallet) return t("Disponible dans le portefeuille");
  if (fp.fundingMode === "POSTPAID") {
    if (fp.budget) return t("Estimation du mois sur budget");
    return t("Estimation de facturation du mois");
  }
  if (fp.budget) return t("Consommation sur le budget de la période");
  return t("Usage de la période");
}

function BrandMark() {
  return <GooeyBrandMark />;
}

export function GlobalInteractionLayer() {
  return <><GooeyDefs /><GlobalContextMenu /><ShortcutLayer /><GlobalTooltip /><GlobalCursor /><PointerGlow /><PwaInstallPrompt /></>;
}

/**
 * Pointer-following light for `.dropzone` and `.hover-wash`.
 * One delegated listener; the element rect is measured once on enter (and after scroll/resize),
 * and each frame only writes two custom properties consumed by the composited `translate` property.
 */
function PointerGlow() {
  useEffect(() => {
    if (!matchMedia("(pointer:fine) and (prefers-reduced-motion:no-preference)").matches) return;
    let element: HTMLElement | null = null; let rect: DOMRect | null = null; let frame = 0; let x = 0; let y = 0;
    const write = () => { frame = 0; if (!element) return; rect ??= element.getBoundingClientRect(); element.style.setProperty("--glow-x", `${(x - rect.left - rect.width / 2).toFixed(1)}px`); element.style.setProperty("--glow-y", `${(y - rect.top - rect.height / 2).toFixed(1)}px`); };
    const move = (event: PointerEvent) => {
      if (event.pointerType && event.pointerType !== "mouse") return;
      const next = event.target instanceof Element ? event.target.closest<HTMLElement>(".dropzone, .hover-wash") : null;
      if (next !== element) { element = next; rect = null; }
      if (!element) return;
      x = event.clientX; y = event.clientY;
      if (!frame) frame = requestAnimationFrame(write);
    };
    const invalidate = () => { rect = null; };
    document.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("resize", invalidate, { passive: true });
    document.addEventListener("scroll", invalidate, { passive: true, capture: true });
    return () => { document.removeEventListener("pointermove", move); window.removeEventListener("resize", invalidate); document.removeEventListener("scroll", invalidate, true); cancelAnimationFrame(frame); };
  }, []);
  return null;
}

interface BeforeInstallPromptEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> }
function PwaInstallPrompt() {
  const [config, setConfig] = useState(PWA_INSTALL_PROMPT_DEFAULTS);
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  useEffect(() => {
    const onConfig = (event: Event) => setConfig((event as CustomEvent<typeof config>).detail);
    const onPrompt = (event: Event) => { event.preventDefault(); setPromptEvent(event as BeforeInstallPromptEvent); };
    window.addEventListener("s3aled:pwa-config", onConfig); window.addEventListener("beforeinstallprompt", onPrompt);
    return () => { window.removeEventListener("s3aled:pwa-config", onConfig); window.removeEventListener("beforeinstallprompt", onPrompt); };
  }, []);
  if (!config.enabled || !config.installPromptEnabled || !promptEvent) return null;
  const install = async () => { await promptEvent.prompt(); await promptEvent.userChoice; setPromptEvent(null); };
  return <CursorTarget interaction={{ intent: "success", icon: "↓", label: t("Installer") }}><button className="pwa-install-prompt" onClick={() => void install()} type="button">{t("Installer {appName}", { appName: config.appName })}<span aria-hidden="true"><Icon name="arrow-down" /></span></button></CursorTarget>;
}

function GlobalTooltip() {
  const tooltipRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const tooltip = tooltipRef.current; const title = titleRef.current; const text = textRef.current;
    if (!tooltip || !title || !text) return;
    let target: HTMLElement | null = null; let frame = 0;
    const position = () => { frame = 0; if (!target?.isConnected || !tooltip.classList.contains("show")) return; const rect = target.getBoundingClientRect(); const width = tooltip.offsetWidth || 280; const height = tooltip.offsetHeight || 72; tooltip.style.left = `${Math.min(innerWidth - width - 12, Math.max(12, rect.left + rect.width / 2 - width / 2))}px`; tooltip.style.top = `${Math.max(12, rect.top > height + 18 ? rect.top - height - 10 : Math.min(innerHeight - height - 12, rect.bottom + 10))}px`; };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(position); };
    const show = (element: HTMLElement) => { if (!element.dataset.tooltip) return; target = element; title.textContent = element.dataset.tooltipTitle ?? ""; text.textContent = element.dataset.tooltip; tooltip.classList.add("show"); schedule(); };
    const hide = () => { target = null; tooltip.classList.remove("show"); };
    const over = (event: PointerEvent) => { const element = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-tooltip]"); if (element && element !== target) show(element); };
    const out = (event: PointerEvent) => { if (target && !(event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) && (event.target as HTMLElement | null)?.closest("[data-tooltip]") === target) hide(); };
    const focus = (event: FocusEvent) => { const element = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-tooltip]"); if (element) show(element); };
    document.addEventListener("pointerover", over); document.addEventListener("pointerout", out); document.addEventListener("focusin", focus); document.addEventListener("focusout", hide); window.addEventListener("resize", schedule, { passive: true }); document.addEventListener("scroll", schedule, { passive: true, capture: true });
    return () => { document.removeEventListener("pointerover", over); document.removeEventListener("pointerout", out); document.removeEventListener("focusin", focus); document.removeEventListener("focusout", hide); window.removeEventListener("resize", schedule); document.removeEventListener("scroll", schedule, true); cancelAnimationFrame(frame); };
  }, []);
  return <div className="tooltip paper" ref={tooltipRef} role="tooltip"><b ref={titleRef} /><p ref={textRef} /></div>;
}

/**
 * Contextual cursor. Performance rules (see docs/project/design.md):
 * - per frame we only write `transform` (compositor-only), never left/top, and never read layout;
 * - the hovered element comes from the pointer event target, not from a per-frame elementFromPoint();
 * - the target rectangle and radius are measured only when the target changes, resizes or scrolls.
 */
function GlobalCursor() {
  const cursorRef = useRef<HTMLDivElement>(null); const ringRef = useRef<HTMLSpanElement>(null); const coreRef = useRef<HTMLSpanElement>(null); const iconRef = useRef<HTMLElement>(null); const bubbleRef = useRef<HTMLSpanElement>(null);
  const { messages } = useI18n();
  useEffect(() => {
    if (!matchMedia("(pointer:fine) and (prefers-reduced-motion:no-preference)").matches) return;
    const cursor = cursorRef.current; const ring = ringRef.current; const core = coreRef.current; const icon = iconRef.current; const bubble = bubbleRef.current;
    if (!cursor || !ring || !core || !icon || !bubble) return;
    const classes = ["add", "remove", "delete", "upload", "send", "navigate", "open", "select", "success", "text", "disabled"];
    const interactive = "[data-cursor],[data-cursor-text],a,button,input,select,textarea,[role='button']";
    type Descriptor = { mode: string; label: string; icon: string; ring: string };
    let x = -100; let y = -100; let hovered: Element | null = null; let target: HTMLElement | null = null; let current: Descriptor | null = null;
    let locked: { left: number; top: number; width: number; height: number; radius: number } | null = null;
    let timer = 0; let frame = 0; let measureFrame = 0; let visible = false;
    let observer: ResizeObserver | null = null; let attributeObserver: MutationObserver | null = null;
    const descriptor = (element: HTMLElement | null): Descriptor | null => { if (!element) return null; if (element.hasAttribute("data-cursor-text") || element.matches("input, textarea")) return { mode: "text", label: "", icon: "I", ring: "free" }; const disabled = element.matches(":disabled,[aria-disabled='true']"); const link = element.matches("a"); const destructive = element.classList.contains("danger-link"); return { mode: disabled ? "disabled" : element.dataset.cursor || (destructive ? "delete" : link ? "navigate" : "open"), label: disabled ? messages.upload.cursor.unavailable : element.dataset.cursorLabel || "", icon: disabled ? t("×") : element.dataset.cursorIcon || (link ? "→" : ""), ring: element.dataset.cursorRing || "target" }; };
    const setRingBox = (width: number, height: number, radius: number) => { ring.style.width = `${width}px`; ring.style.height = `${height}px`; ring.style.borderRadius = `${radius}px`; };
    const placeRing = () => { ring.style.transform = locked ? `translate3d(${locked.left}px,${locked.top}px,0)` : `translate3d(${x - 17}px,${y - 17}px,0)`; };
    const measure = () => {
      measureFrame = 0;
      if (!target || current?.ring !== "target") return;
      // The target was re-rendered away (click → new button): find what is under the pointer now and glide to it.
      if (!target.isConnected) { hovered = document.elementFromPoint(x, y); render(); return; }
      const rect = target.getBoundingClientRect();
      const radius = Math.max(8, Number.parseFloat(getComputedStyle(target).borderTopLeftRadius) || 0) + 4;
      locked = { left: rect.left - 3, top: rect.top - 3, width: rect.width + 6, height: rect.height + 6, radius };
      ring.classList.remove("returning"); ring.classList.add("target");
      setRingBox(locked.width, locked.height, radius); placeRing();
    };
    const scheduleMeasure = () => { if (!measureFrame) measureFrame = requestAnimationFrame(measure); };
    const release = (animate = true) => { clearTimeout(timer); locked = null; ring.classList.remove("target"); ring.classList.toggle("returning", animate); setRingBox(34, 34, 17); placeRing(); if (animate) timer = window.setTimeout(() => ring.classList.remove("returning"), 130); };
    let morphTimer = 0;
    const apply = (value: Descriptor | null, previous: Descriptor | null = null) => {
      // Same element, new state (Activer → Désactiver): morph the icon in place instead of a hard swap.
      if (previous && value && (previous.icon !== value.icon || previous.label !== value.label)) {
        core.classList.remove("morph"); void core.offsetWidth; core.classList.add("morph");
        clearTimeout(morphTimer); morphTimer = window.setTimeout(() => core.classList.remove("morph"), 260);
      }
      classes.forEach((name) => cursor.classList.remove(name)); if (value) cursor.classList.add(value.mode);
      core.classList.toggle("contextual", Boolean(value && (value.icon || value.label || value.mode === "text")));
      // Glyph attributes ("→", "✓", "trash"…) are drawn with the shared SVG icon set; anything else stays text.
      const markup = value?.icon ? iconMarkup(value.icon) : null;
      if (markup) icon.innerHTML = markup; else icon.textContent = value?.icon ?? "";
      bubble.textContent = value?.label ?? ""; bubble.classList.toggle("show", Boolean(value?.label));
    };
    /** Re-reads the descriptor only when the element (or one of its cursor attributes) changed. */
    let sameElement = false;
    const refresh = () => {
      const next = descriptor(target);
      const changed = JSON.stringify(next) !== JSON.stringify(current);
      const previous = current;
      current = next;
      if (changed) apply(next, sameElement ? previous : null);
      sameElement = true;
      if (next?.ring === "target" && target) scheduleMeasure();
      else if (locked || changed) release(locked !== null);
    };
    const setTarget = (element: HTMLElement | null) => {
      if (element === target) return;
      // Keep the previous box (locked) until the new target is measured: clearing it here placed the ring at the
      // free pointer position for one frame with the old size, which read as a teleport on every click.
      target = element; sameElement = false;
      observer?.disconnect(); attributeObserver?.disconnect(); observer = null; attributeObserver = null;
      if (element) {
        observer = new ResizeObserver(scheduleMeasure); observer.observe(element);
        attributeObserver = new MutationObserver(refresh);
        attributeObserver.observe(element, { attributes: true, attributeFilter: ["class", "disabled", "aria-disabled", "aria-pressed", "data-cursor", "data-cursor-icon", "data-cursor-label", "data-cursor-ring"] });
      }
      refresh();
    };
    const render = () => {
      frame = 0;
      if (!visible) { visible = true; cursor.classList.add("visible"); }
      const pointer = `translate3d(${x}px,${y}px,0)`;
      core.style.transform = `${pointer} translate(-50%,-50%)`;
      bubble.style.transform = `translate3d(${x + 20}px,${y}px,0) translateY(-50%)`;
      const candidate = hovered?.closest<HTMLElement>(interactive) ?? null;
      // A control nested in the current target that shows the same cursor (e.g. a card's own switch) keeps the
      // outer target: no ring jump from the card outline to the switch outline.
      const sameInside = candidate && target && candidate !== target && target.contains(candidate)
        && JSON.stringify(descriptor(candidate)) === JSON.stringify(descriptor(target));
      if (!sameInside) setTarget(candidate);
      if (!locked) placeRing();
    };
    const move = (event: PointerEvent) => { if (event.pointerType && event.pointerType !== "mouse") return; x = event.clientX; y = event.clientY; hovered = event.target instanceof Element ? event.target : null; if (!frame) frame = requestAnimationFrame(render); };
    // A click often changes what sits under a still pointer (panel opens, button swaps): hit-test again so the ring
    // glides to the new element instead of staying on a stale one and jumping at the next move.
    const refreshAfterInteraction = () => requestAnimationFrame(() => { if (visible) { hovered = document.elementFromPoint(x, y); render(); } refresh(); });
    const leave = () => { visible = false; cursor.classList.remove("visible"); };
    // Scrolling moves content under a still pointer without any pointermove: hit-test once per scroll frame.
    let scrollFrame = 0;
    const onViewportChange = () => {
      if (scrollFrame) return;
      scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; if (visible) { hovered = document.elementFromPoint(x, y); render(); } if (locked) measure(); });
    };
    release(false);
    // Press feedback: the core squeezes while pressed, and a ring splashes out where the click lands.
    const press = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      cursor.classList.add("is-pressed");
      const splash = document.createElement("span");
      splash.className = "cursor-splash";
      splash.style.setProperty("--x", `${event.clientX}px`);
      splash.style.setProperty("--y", `${event.clientY}px`);
      splash.addEventListener("animationend", () => splash.remove(), { once: true });
      document.body.appendChild(splash);
    };
    const unpress = () => cursor.classList.remove("is-pressed");
    document.addEventListener("pointerdown", press, { passive: true });
    document.addEventListener("pointerup", unpress, { passive: true });
    document.addEventListener("pointercancel", unpress, { passive: true });
    document.body.classList.add("cursor-ready"); document.addEventListener("pointermove", move, { passive: true }); document.addEventListener("click", refreshAfterInteraction, true); document.addEventListener("change", refreshAfterInteraction, true); document.documentElement.addEventListener("mouseleave", leave); window.addEventListener("resize", onViewportChange, { passive: true }); document.addEventListener("scroll", onViewportChange, { passive: true, capture: true });
    return () => { document.removeEventListener("pointerdown", press); document.removeEventListener("pointerup", unpress); document.removeEventListener("pointercancel", unpress); document.body.classList.remove("cursor-ready"); document.removeEventListener("pointermove", move); document.removeEventListener("click", refreshAfterInteraction, true); document.removeEventListener("change", refreshAfterInteraction, true); document.documentElement.removeEventListener("mouseleave", leave); window.removeEventListener("resize", onViewportChange); document.removeEventListener("scroll", onViewportChange, true); observer?.disconnect(); attributeObserver?.disconnect(); clearTimeout(timer); cancelAnimationFrame(frame); cancelAnimationFrame(measureFrame); cancelAnimationFrame(scrollFrame); };
  }, [messages.upload.cursor.unavailable]);
  return <div aria-hidden="true" className="custom-cursor" ref={cursorRef}><span className="cursor-ring" ref={ringRef} /><span className="cursor-core" ref={coreRef}><i ref={iconRef} /></span><span className="cursor-bubble" ref={bubbleRef} /></div>;
}
