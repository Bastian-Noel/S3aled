import { t } from "../i18n";
import { useState } from "react";
import { Icon } from "../components/icon";

export function CopyButton(props: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return <button className="ds-button secondary" onClick={() => void navigator.clipboard.writeText(props.value).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1800); }).catch(() => undefined)} type="button"><Icon name={done ? "check" : "copy"} />{done ? t("Copié") : props.label}</button>;
}
