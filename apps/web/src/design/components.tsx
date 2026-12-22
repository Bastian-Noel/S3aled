/**
 * Shared components of the design system (docs/project/design.md).
 * Use these instead of re-creating a variant in a page.
 */
import { t } from "../i18n";
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { Icon, type IconName } from "../components/icon";
import { RoundedSwitch } from "../control-fields";
import { GooeyPill } from "./gooey";

/**
 * An on/off option shown as a card: icon, title, one line of explanation, optional info bubble, switch.
 * - The whole card toggles the option (not only the switch); the info button keeps its own action.
 * - A soft tint comes in from the right: green when on, red when off.
 * - When `lockedReason` is set the card cannot change and says why.
 */
export function SettingToggleCard(props: {
  id?: string;
  icon: ReactNode;
  title: string;
  description: string;
  info?: { title: string; text: string; cursorLabel?: string };
  checked: boolean;
  onLabel?: string;
  offLabel?: string;
  lockedReason?: string | null;
  onToggle(): void;
}) {
  const locked = Boolean(props.lockedReason);
  const stateLabel = props.checked ? (props.onLabel ?? t("Activé")) : (props.offLabel ?? t("Désactivé"));
  // Same cursor on the whole card and on its switch.
  const cursor = {
    "data-cursor": locked ? "disabled" : props.checked ? "remove" : "add",
    "data-cursor-icon": locked ? t("×") : props.checked ? "−" : "+",
    "data-cursor-label": locked ? (props.lockedReason ?? "") : props.checked ? t("Désactiver") : t("Activer"),
  };
  const toggleFromCard = (event: MouseEvent<HTMLDivElement>) => {
    // The switch and the info button handle their own clicks.
    if (locked || (event.target as HTMLElement).closest("button, a, input, label")) return;
    props.onToggle();
  };
  return (
    <div
      className={`state-row hover-wash ds-state ${locked ? "is-locked" : "is-clickable"}`}
      {...cursor}
      data-state={props.checked ? "on" : "off"}
      {...(props.id ? { id: props.id } : {})}
      onClick={toggleFromCard}
    >
      <div className="state-copy">
        {props.icon}
        <div>
          <b>{props.title}</b>
          <small>{props.lockedReason ?? props.description}</small>
        </div>
        {props.info && (
          <button
            aria-label={t("Informations : {title}", { title: props.info.title })}
            className="info-button"
            data-cursor="open"
            data-cursor-icon="i"
            data-cursor-label={props.info.cursorLabel ?? t("En savoir plus")}
            data-tooltip={props.info.text}
            data-tooltip-title={props.info.title}
            type="button"
          >
            i
          </button>
        )}
      </div>
      <div className="state-switch-control">
        <b>{stateLabel}</b>
        <RoundedSwitch
          {...cursor}
          checked={props.checked}
          disabled={locked}
          label={`${props.title} — ${stateLabel}`}
          onChange={props.onToggle}
        />
      </div>
    </div>
  );
}

/**
 * One choice among a few, each shown as a card (title, one line, tick) with a pill that slides to the selected one.
 * Pass only the choices the person may take; `note` says why when some are missing.
 */
export function ChoiceCards<T extends string>(props: {
  id?: string;
  icon: ReactNode;
  title: string;
  description: string;
  info: { text: string; cursorLabel?: string };
  note?: string | null;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; text: string; tone?: "positive" | "warning" | "danger" | "accent" }>;
  disabled?: boolean;
  onChange(value: T): void;
}) {
  return (
    <div className="choice-block" {...(props.id ? { id: props.id } : {})}>
      <div className="choice-title">
        <div>
          <span className="choice-title-heading">
            {props.icon}
            <b>{props.title}</b>
            <button
              aria-label={t("Informations : {title}", { title: props.title })}
              className="info-button"
              data-cursor="open"
              data-cursor-icon="i"
              data-cursor-label={props.info.cursorLabel ?? t("En savoir plus")}
              data-tooltip={props.info.text}
              data-tooltip-title={props.title}
              type="button"
            >
              i
            </button>
          </span>
          <small>{props.note ?? props.description}</small>
        </div>
      </div>
      <div aria-label={props.title} className="choice-cards" data-count={props.options.length} role="group">
        <GooeyPill variant="card" watch={props.value} />
        {props.options.map((option) => {
          const selected = option.value === props.value;
          return (
            <button
              aria-pressed={selected}
              className={selected ? "selected" : ""}
              data-cursor="select"
              data-cursor-icon={selected ? "✓" : "+"}
              data-cursor-label={t("Choisir {label}", { label: option.label })}
              data-tone={option.tone}
              disabled={props.disabled}
              key={option.value}
              onClick={() => props.onChange(option.value)}
              type="button"
            >
              <span className="choice-check">{selected ? <Icon name="check" /> : null}</span>
              <b>{option.label}</b>
              <small>{option.text}</small>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Empty state of a list: one icon, a short title, one line, one action. Used for "no item yet" and "no result".
 */
export function EmptyState(props: {
  icon: IconName;
  title: string;
  text?: string;
  action?: { label: string; href?: string; onClick?: () => void; icon?: IconName };
  tone?: "default" | "filtered";
}) {
  const action = props.action;
  const content = action ? (
    <>
      {action.icon && <Icon name={action.icon} />}
      {action.label}
    </>
  ) : null;
  return (
    <section className={`ds-empty ${props.tone === "filtered" ? "is-filtered" : ""}`}>
      <span className="ds-empty-icon" aria-hidden="true"><Icon name={props.icon} /></span>
      <h3>{props.title}</h3>
      {props.text && <p>{props.text}</p>}
      {action && (action.href ? (
        <a className={props.tone === "filtered" ? "ds-button secondary" : "ds-button primary"} data-cursor="navigate" href={action.href}>{content}</a>
      ) : (
        <button className={props.tone === "filtered" ? "ds-button secondary" : "ds-button primary"} onClick={action.onClick} type="button">{content}</button>
      ))}
    </section>
  );
}

/**
 * Action confirmed inside the button itself (no browser dialog): the first click arms it and shows the
 * consequence ("Révoquer ?", "Valider · 0,12 €"), the second click runs it. It disarms after 4 s, on Escape or
 * when the pointer leaves for long. With `iconOnly`, the button grows to show the confirmation text.
 */
export function ConfirmButton(props: {
  label: string;
  confirmLabel: string;
  icon?: IconName;
  iconOnly?: boolean;
  variant?: "primary" | "secondary" | "danger";
  disabled?: boolean;
  onConfirm(): void;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 4000);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setArmed(false); };
    window.addEventListener("keydown", onKey);
    return () => { window.clearTimeout(timer); window.removeEventListener("keydown", onKey); };
  }, [armed]);
  const variant = props.variant ?? "secondary";
  return (
    <button
      aria-label={props.iconOnly && !armed ? props.label : undefined}
      className={`ds-button ${variant} ds-confirm ${armed ? "is-armed" : ""} ${props.iconOnly ? "is-icon" : ""}`}
      data-cursor={variant === "danger" ? "delete" : "open"}
      data-cursor-label={armed ? t("Cliquer pour confirmer") : props.label}
      disabled={props.disabled}
      onClick={(event: MouseEvent) => {
        event.stopPropagation();
        if (armed) { setArmed(false); props.onConfirm(); } else setArmed(true);
      }}
      title={props.iconOnly ? props.label : undefined}
      type="button"
    >
      {props.icon && <Icon name={armed ? "check" : props.icon} />}
      {(!props.iconOnly || armed) && <span>{armed ? props.confirmLabel : props.label}</span>}
    </button>
  );
}
