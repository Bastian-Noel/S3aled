/**
 * A list typed as blocks: space, comma, semicolon, Enter or leaving the field turns the text into a block.
 * Double click, or Enter on a block, puts it back in edition. Used for addresses, extensions and every other list.
 */
import { t } from "../i18n";
import { useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { InfoTip } from "../control-fields";
import { Icon } from "../components/icon";

const SEPARATORS = /[\s,;]+/u;

export function ChipsField(props: {
  label: string;
  values: readonly string[];
  onChange(values: string[]): void;
  hint?: string | undefined;
  hideLabel?: boolean | undefined;
  placeholder?: string | undefined;
  max?: number | undefined;
  disabled?: boolean | undefined;
  inputMode?: "email" | "numeric" | "text" | undefined;
  /** How a typed text is kept (lower case, leading dot…). */
  normalize?: ((text: string) => string) | undefined;
  /** What is wrong with a block, shown on it; it stays so that it can be corrected. */
  problemOf?: ((value: string) => string | null) | undefined;
}) {
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  const clean = (raw: string) => raw.split(SEPARATORS).map((item) => (props.normalize ? props.normalize(item.trim()) : item.trim())).filter(Boolean);
  const keep = (values: string[]) => { const unique = [...new Set(values)]; props.onChange(props.max ? unique.slice(0, props.max) : unique); };
  const add = (raw: string) => { const items = clean(raw); if (items.length) keep([...props.values, ...items]); setText(""); };
  const remove = (index: number) => { keep(props.values.filter((_, position) => position !== index)); input.current?.focus(); };
  const full = props.max !== undefined && props.values.length >= props.max;

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if ((event.key === "Enter" || event.key === " " || event.key === "," || event.key === ";") && text.trim()) { event.preventDefault(); add(text); }
    else if (event.key === " " || event.key === "," || event.key === ";") event.preventDefault();
    else if (event.key === "Backspace" && !text && props.values.length) {
      event.preventDefault();
      box.current?.querySelectorAll<HTMLElement>("[data-chip]")[props.values.length - 1]?.focus();
    }
  };
  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text");
    if (!SEPARATORS.test(pasted.trim())) return;
    event.preventDefault();
    add(`${text} ${pasted}`);
  };
  const onChipKey = (event: KeyboardEvent<HTMLElement>, index: number) => {
    const chips = [...(box.current?.querySelectorAll<HTMLElement>("[data-chip]") ?? [])];
    if (event.key === "Enter" || event.key === "F2") { event.preventDefault(); setEditing(index); }
    else if (event.key === "Backspace" || event.key === "Delete") { event.preventDefault(); remove(index); }
    else if (event.key === "ArrowLeft") chips[index - 1]?.focus();
    else if (event.key === "ArrowRight") (chips[index + 1] ?? input.current)?.focus();
  };

  return (
    <div className={`control-field ds-chips-field ${props.disabled ? "is-disabled" : ""}`}>
      {!props.hideLabel && <span className="field-label"><span>{props.label}</span>{props.hint ? <InfoTip label={props.label}>{props.hint}</InfoTip> : null}</span>}
      <span className="ds-chips" onMouseDown={(event) => { if (event.target === event.currentTarget) { event.preventDefault(); input.current?.focus(); } }} ref={box}>
        {props.values.map((value, index) => {
          const problem = props.problemOf?.(value) ?? null;
          if (editing === index) return <ChipEditor key={`edit-${index}`} label={props.label} onCancel={() => { setEditing(null); input.current?.focus(); }} onDone={(raw) => { setEditing(null); keep([...props.values.slice(0, index), ...clean(raw), ...props.values.slice(index + 1)]); }} value={value} />;
          return <span aria-label={problem ? `${value}. ${problem}` : value} className={`ds-chip ${problem ? "is-wrong" : ""}`} data-chip="" data-tooltip={problem ?? undefined} key={value} onDoubleClick={() => !props.disabled && setEditing(index)} onKeyDown={(event) => onChipKey(event, index)} role="button" tabIndex={props.disabled ? -1 : 0}>
            <span>{value}</span>
            {!props.disabled && <button aria-label={t("Retirer {value}", { value })} onClick={() => remove(index)} tabIndex={-1} type="button"><Icon name="close" /></button>}
          </span>;
        })}
        <input aria-label={props.label} disabled={props.disabled || full} inputMode={props.inputMode} onBlur={() => add(text)} onChange={(event) => setText(event.target.value)} onKeyDown={onKeyDown} onPaste={onPaste} placeholder={props.values.length ? "" : props.placeholder} ref={input} spellCheck={false} autoCapitalize="none" autoComplete="off" value={text} />
      </span>
      {!props.hideLabel && props.hint && <small>{props.hint}</small>}
    </div>
  );
}

function ChipEditor(props: { value: string; label: string; onDone(raw: string): void; onCancel(): void }) {
  const [text, setText] = useState(props.value);
  const closed = useRef(false);
  const finish = (save: boolean) => { if (closed.current) return; closed.current = true; if (save) props.onDone(text); else props.onCancel(); };
  return <input aria-label={t("Modifier : {label}", { label: props.label })} autoCapitalize="none" autoFocus className="ds-chip-editor" onBlur={() => finish(true)} onChange={(event) => setText(event.target.value)} onFocus={(event) => event.target.select()} onKeyDown={(event) => {
    if (event.key === "Enter" || event.key === "," || event.key === ";" || event.key === " ") { event.preventDefault(); finish(true); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish(false); }
  }} size={Math.max(6, text.length + 1)} spellCheck={false} value={text} />;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
export const splitAddresses = (text: string) => [...new Set(text.split(SEPARATORS).map((item) => item.trim().replace(/^[<"']+|[>"']+$/gu, "").toLowerCase()).filter(Boolean))];

/** Addresses, one block each. */
export function AddressesField(props: { label?: string; values: readonly string[]; onChange(values: string[]): void; hint?: string; max?: number; disabled?: boolean; placeholder?: string }) {
  return <ChipsField disabled={props.disabled} hint={props.hint} inputMode="email" label={props.label ?? t("Adresses e-mail")} max={props.max} normalize={(text) => text.replace(/^[<"']+|[>"']+$/gu, "").toLowerCase()} onChange={props.onChange} placeholder={props.placeholder ?? t("claire@exemple.fr")} problemOf={(value) => (EMAIL.test(value) ? null : t("Adresse incomplète. Double-cliquez pour la corriger."))} values={props.values} />;
}
