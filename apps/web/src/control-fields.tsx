import { byteUnits, t } from "./i18n";
import {
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { Icon } from "./components/icon";

export function InfoTip(props: { label: string; children: ReactNode }) {
  /** Shifts the bubble so that it never leaves the screen: labels often sit against its edge. */
  const place = (event: { currentTarget: HTMLElement }) => {
    const tip = event.currentTarget.querySelector<HTMLElement>('[role="tooltip"]');
    if (!tip) return;
    const anchor = event.currentTarget.getBoundingClientRect();
    const half = tip.offsetWidth / 2;
    const middle = anchor.left + anchor.width / 2;
    const wanted = Math.min(Math.max(middle, half + 10), document.documentElement.clientWidth - half - 10);
    tip.style.setProperty("--tip-shift", `${Math.round(wanted - middle)}px`);
  };
  return (
    <span className="info-tip" onFocus={place} onPointerEnter={place}>
      <span
        aria-label={t("Informations : {label}", { label: props.label })}
        className="info-tip-trigger"
        role="img"
        tabIndex={0}
      >
        i
      </span>
      <span role="tooltip">{props.children}</span>
    </span>
  );
}

export function FieldLabel(props: { label: string; help?: ReactNode }) {
  return (
    <span className="field-label">
      <span>{props.label}</span>
      {props.help ? <InfoTip label={props.label}>{props.help}</InfoTip> : null}
    </span>
  );
}

export function FieldGroup(props: {
  title: string;
  description?: string | undefined;
  children: ReactNode;
  columns?: 1 | 2 | 3 | undefined;
}) {
  return (
    <section className="field-group">
      <header>
        <h3>{props.title}</h3>
        {props.description && <p>{props.description}</p>}
      </header>
      <div className={`field-grid columns-${props.columns ?? 2}`}>
        {props.children}
      </div>
    </section>
  );
}

export function TextField(
  props: {
    label: string;
    hint?: string | undefined;
    hideLabel?: boolean | undefined;
    /** Unit shown inside the field, on the right (Gio, €, jours…): never put it in the label. */
    unit?: string | undefined;
  } & InputHTMLAttributes<HTMLInputElement>,
) {
  const { label, hint, hideLabel = false, className, unit, ...input } = props;
  if (input.type === "password") {
    return (
      <div className={`control-field ${className ?? ""}`}>
        {!hideLabel && <FieldLabel help={hint} label={label} />}
        <PasswordInput aria-label={label} {...input} />
        {!hideLabel && hint && <small>{hint}</small>}
      </div>
    );
  }
  return (
    <label className={`control-field ${className ?? ""}`}>
      {!hideLabel && <FieldLabel help={hint} label={label} />}
      {unit ? (
        <span className="ds-input-unit">
          <input aria-label={hideLabel ? label : undefined} {...input} />
          <em aria-hidden="true">{unit}</em>
        </span>
      ) : (
        <input aria-label={hideLabel ? label : undefined} {...input} />
      )}
      {!hideLabel && hint && <small>{hint}</small>}
    </label>
  );
}

export function PasswordInput(
  props: Omit<InputHTMLAttributes<HTMLInputElement>, "type">,
) {
  const [visible, setVisible] = useState(false);
  return (
    <span className="password-input-shell">
      <input {...props} type={visible ? "text" : "password"} />
      <button
        aria-label={visible ? t("Masquer le secret") : t("Afficher le secret")}
        aria-pressed={visible}
        className="password-visibility-toggle"
        disabled={props.disabled}
        onClick={() => setVisible((current) => !current)}
        type="button"
      >
        <span aria-hidden="true"><Icon name={visible ? "eye-off" : "eye"} /></span>
        <span>{visible ? t("Masquer") : t("Afficher")}</span>
      </button>
    </span>
  );
}

export function TextAreaField(
  props: {
    label: string;
    hint?: string | undefined;
    hideLabel?: boolean | undefined;
  } & TextareaHTMLAttributes<HTMLTextAreaElement>,
) {
  const { label, hint, hideLabel = false, className, ...input } = props;
  return (
    <label className={`control-field ${className ?? ""}`}>
      {!hideLabel && <FieldLabel help={hint} label={label} />}
      <textarea aria-label={hideLabel ? label : undefined} {...input} />
      {!hideLabel && hint && <small>{hint}</small>}
    </label>
  );
}

export function SelectField(
  props: {
    label: string;
    hint?: string | undefined;
    hideLabel?: boolean | undefined;
    children: ReactNode;
  } & SelectHTMLAttributes<HTMLSelectElement>,
) {
  const { label, hint, hideLabel = false, children, className, ...input } =
    props;
  return (
    <label className={`control-field ${className ?? ""}`}>
      {!hideLabel && <FieldLabel help={hint} label={label} />}
      <select aria-label={hideLabel ? label : undefined} {...input}>
        {children}
      </select>
      {!hideLabel && hint && <small>{hint}</small>}
    </label>
  );
}

export function RoundedSwitch(
  props: {
    checked: boolean;
    label: string;
    onChange(checked: boolean): void;
  } & Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "aria-label" | "aria-pressed" | "children" | "onChange"
  >,
) {
  const { checked, label, className, disabled, onChange, ...buttonProps } =
    props;
  return (
    <button
      {...buttonProps}
      aria-label={label}
      aria-pressed={checked}
      className={`rounded-switch ${checked ? "on" : ""} ${className ?? ""}`}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      type="button"
    >
      {/* Knob + trailing drop, melted together by the shared gooey filter. */}
      <span aria-hidden="true" className="ds-switch-goo"><i /><i /></span>
    </button>
  );
}

export function ToggleField(props: {
  label: string;
  description: string;
  checked: boolean;
  compact?: boolean;
  disabled?: boolean;
  onLabel?: string;
  offLabel?: string;
  onChange(checked: boolean): void;
}) {
  const state = props.checked
    ? (props.onLabel ?? t("Activé"))
    : (props.offLabel ?? t("Désactivé"));
  return (
    <div
      className={`toggle-field ${props.compact ? "compact" : ""} ${props.disabled ? "disabled" : ""}`}
    >
      <span>
        {props.compact ? null : (
          <>
            <b>
              <span>{props.label}</span>
              {props.description ? (
                <InfoTip label={props.label}>{props.description}</InfoTip>
              ) : null}
            </b>
            <small>{props.description}</small>
          </>
        )}
        <em className={props.checked ? "on" : "off"}>{state}</em>
      </span>
      <RoundedSwitch
        checked={props.checked}
        disabled={props.disabled}
        label={`${props.label} — ${state}`}
        onChange={props.onChange}
      />
    </div>
  );
}

export function Metric(props: {
  label: string;
  value: ReactNode;
  detail?: ReactNode | undefined;
  tone?: "default" | "positive" | "warning" | undefined;
}) {
  return (
    <div className={`control-metric ${props.tone ?? "default"}`}>
      <small>{props.label}</small>
      <b>{props.value}</b>
      {props.detail && <span>{props.detail}</span>}
    </div>
  );
}

export function SectionTitle(props: {
  title: string;
  description?: string | undefined;
  action?: ReactNode | undefined;
}) {
  return (
    <header className="control-section-title">
      <div>
        <h2>{props.title}</h2>
        {props.description && <p>{props.description}</p>}
      </div>
      {props.action}
    </header>
  );
}

/* ---- Sizes: one field for every value that may be Mo, Go or To ----------------------------------- */
export const SIZE_UNITS = [
  { id: "Mo", bytes: 1024 ** 2 },
  { id: "Go", bytes: 1024 ** 3 },
  { id: "To", bytes: 1024 ** 4 },
] as const;
export type SizeUnit = (typeof SIZE_UNITS)[number]["id"];
const unitBytes = (unit: SizeUnit) => SIZE_UNITS.find((entry) => entry.id === unit)!.bytes;
const roundSize = (value: number) => Math.round(value * 1000) / 1000;

/** The unit a value reads best in: the largest one that keeps it at 1 or more. */
export function bestSizeUnit(bytes: number | null | undefined, fallback: SizeUnit = "Go"): SizeUnit {
  if (typeof bytes !== "number" || bytes <= 0) return fallback;
  for (const entry of [...SIZE_UNITS].reverse()) if (bytes >= entry.bytes) return entry.id;
  return "Mo";
}

/**
 * A size typed in Mo, Go or To. The unit inside the box is a menu: switching it keeps the same amount and rewrites the
 * number in the new unit. Leaving the field moves a number below 1 or of 1024 and more to the unit that fits it.
 * The value given and returned is always in bytes.
 */
export function SizeField(props: {
  label: string;
  value: number | null | undefined;
  onChange(bytes: number | null): void;
  hint?: string | undefined;
  hideLabel?: boolean | undefined;
  nullable?: boolean | undefined;
  placeholder?: string | undefined;
  disabled?: boolean | undefined;
  /** Smallest and largest accepted sizes, in bytes. */
  min?: number | undefined;
  max?: number | undefined;
  defaultUnit?: SizeUnit | undefined;
  className?: string | undefined;
  autoFocus?: boolean | undefined;
}) {
  const [unit, setUnit] = useState<SizeUnit>(() => bestSizeUnit(props.value, props.defaultUnit));
  const textFor = (bytes: number | null | undefined, inUnit: SizeUnit) =>
    typeof bytes === "number" ? String(roundSize(bytes / unitBytes(inUnit))) : "";
  const [text, setText] = useState(() => textFor(props.value, unit));
  const focused = useRef(false);
  // An outside change (reset, another tab of the form) rewrites the field, but never while the user is typing in it.
  useEffect(() => {
    if (focused.current) return;
    const nextUnit = typeof props.value === "number" && props.value > 0 ? bestSizeUnit(props.value, unit) : unit;
    setUnit(nextUnit);
    setText(textFor(props.value, nextUnit));
  }, [props.value]);
  const commit = (raw: string, inUnit: SizeUnit) => {
    if (raw.trim() === "") { props.onChange(props.nullable ? null : props.value ?? null); return; }
    const number = Number(raw.replace(",", "."));
    if (!Number.isFinite(number) || number < 0) return;
    let bytes = Math.round(number * unitBytes(inUnit));
    if (props.min !== undefined) bytes = Math.max(props.min, bytes);
    if (props.max !== undefined) bytes = Math.min(props.max, bytes);
    props.onChange(bytes);
  };
  const changeUnit = (next: SizeUnit) => {
    const number = Number(text.replace(",", "."));
    setUnit(next);
    if (text.trim() !== "" && Number.isFinite(number)) setText(String(roundSize((number * unitBytes(unit)) / unitBytes(next))));
  };
  const onBlur = () => {
    focused.current = false;
    const number = Number(text.replace(",", "."));
    if (text.trim() === "" || !Number.isFinite(number) || number <= 0) return;
    const typed = number * unitBytes(unit);
    // Show the value really kept: `commit` brings it back between min and max.
    const bytes = Math.min(props.max ?? Infinity, Math.max(props.min ?? 0, typed));
    const fitting = bestSizeUnit(bytes, unit);
    if (fitting !== unit || bytes !== typed) { setUnit(fitting); setText(String(roundSize(bytes / unitBytes(fitting)))); }
  };
  return (
    <label className={`control-field ${props.className ?? ""}`}>
      {!props.hideLabel && <FieldLabel help={props.hint} label={props.label} />}
      <span className="ds-input-unit ds-size-input">
        <input
          aria-label={props.hideLabel ? props.label : undefined}
          autoFocus={props.autoFocus}
          disabled={props.disabled}
          inputMode="decimal"
          min={0}
          onBlur={onBlur}
          onChange={(event) => { setText(event.target.value); commit(event.target.value, unit); }}
          onFocus={() => { focused.current = true; }}
          placeholder={props.placeholder}
          step="any"
          type="number"
          value={text}
        />
        <span className="ds-size-unit">
          <select aria-label={t("Unité : {label}", { label: props.label })} disabled={props.disabled} onChange={(event) => changeUnit(event.target.value as SizeUnit)} onClick={(event) => event.stopPropagation()} value={unit}>
            {SIZE_UNITS.map((entry, index) => <option key={entry.id} value={entry.id}>{byteUnits()[index + 2]}</option>)}
          </select>
          <Icon name="chevron-down" />
        </span>
      </span>
      {!props.hideLabel && props.hint && <small>{props.hint}</small>}
    </label>
  );
}
