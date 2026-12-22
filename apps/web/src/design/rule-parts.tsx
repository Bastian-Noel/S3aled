/** Small parts shared by the rule editors (storages, domains): reorder, chosen names as chips, a list typed as words. */
import { t } from "../i18n";
import { useState } from "react";
import { SelectField, TextField } from "../control-fields";
import { Icon } from "../components/icon";

export type Named = Array<{ value: string; label: string }>;
export const nameIn = (names: Named, value: string) => names.find((item) => item.value === value)?.label ?? t("élément supprimé");
export const move = <T,>(list: T[], index: number, delta: number) => {
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(index + delta, 0, item!);
  return next;
};

/** Words separated by commas: the text stays as typed, the list follows. `phrases` keeps the spaces inside a value. */
export function WordsField(props: { label: string; placeholder: string; values: string[]; phrases?: boolean; onChange(values: string[]): void }) {
  const [text, setText] = useState(props.values.join(", "));
  return <TextField hideLabel label={props.label} onChange={(event) => { setText(event.target.value); props.onChange(event.target.value.split(props.phrases ? /[,;\n]+/u : /[\s,;]+/u).map((word) => word.trim().replace(/^@/u, "")).filter(Boolean)); }} placeholder={props.placeholder} value={text} />;
}

/** Several choices among known names: the chosen ones as chips, the others in a menu. */
export function Picks(props: { add: string; names: Named; values: string[]; numbered?: boolean; onChange(values: string[]): void }) {
  const left = props.names.filter((item) => !props.values.includes(item.value));
  return (
    <span className="storage-picks">
      {props.values.map((value, index) => (
        <button aria-label={t("Retirer {names}", { names: nameIn(props.names, value) })} key={value} onClick={() => props.onChange(props.values.filter((item) => item !== value))} type="button">
          {props.numbered && props.values.length > 1 && `${index + 1}. `}{nameIn(props.names, value)}<Icon name="close" />
        </button>
      ))}
      {left.length > 0 && (
        <SelectField hideLabel label={props.add} onChange={(event) => event.target.value && props.onChange([...props.values, event.target.value])} value="">
          <option value="">{props.add}</option>
          {left.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </SelectField>
      )}
    </span>
  );
}
