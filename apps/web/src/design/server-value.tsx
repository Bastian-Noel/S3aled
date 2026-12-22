/**
 * Settings written on the server (.env) and secrets already saved: both show a locked, greyed field that says where the
 * value comes from, with one button to put another value instead.
 */
import { rich, t } from "../i18n";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Icon } from "../components/icon";
import { FieldLabel, PasswordInput } from "../control-fields";
import { loadEnvironment, setOwnValue, type EnvironmentLock, type EnvironmentView } from "../oversee-api";
import { friendlyApiError } from "../upload-api";

let view: EnvironmentView | null = null;
const listeners = new Set<() => void>();
const publish = (next: EnvironmentView) => { view = next; for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useEnvironment = () => useSyncExternalStore(subscribe, () => view);
export const refreshEnvironment = () => loadEnvironment().then(publish);

/** Changes who decides, then hands the resulting settings to the administration. */
export function useOwnValue() {
  const [busy, setBusy] = useState(false);
  const change = async (lock: string, own: boolean) => {
    setBusy(true);
    try {
      const { settings, ...next } = await setOwnValue(lock, own);
      window.dispatchEvent(new CustomEvent("s3aled:admin-settings", { detail: { settings } }));
      publish(next);
    } catch (caught) {
      window.dispatchEvent(new CustomEvent("s3aled:admin-settings", { detail: { error: friendlyApiError(caught) } }));
    } finally { setBusy(false); }
  };
  return { busy, change };
}

/** Wraps the field of one setting. Nothing changes when the server says nothing about it. */
export function ServerValue(props: { path: string; children: ReactNode }) {
  const lock = useEnvironment()?.locks.find((item) => item.path === props.path);
  const { busy, change } = useOwnValue();
  if (!lock) return props.children;
  return <div className={`server-value${lock.own ? " is-own" : ""}`}>
    <fieldset disabled={!lock.own}>{props.children}</fieldset>
    <ServerValueNote busy={busy} lock={lock} onChange={(own) => void change(lock.lock, own)} />
  </div>;
}

export function ServerValueNote(props: { lock: EnvironmentLock; busy: boolean; onChange(own: boolean): void }) {
  const { lock } = props;
  return <p className="server-value-note">
    <Icon name="lock" />
    <span>{lock.own ? <>{rich(t("Remplace <0>{variable}</0>, défini sur le serveur", { variable: lock.variable }), [(text) => <code>{text}</code>])}</> : <>{rich(t("Défini sur le serveur par <0>{variable}</0>", { variable: lock.variable }), [(text) => <code>{text}</code>])}</>}</span>
    <button disabled={props.busy} onClick={() => props.onChange(!lock.own)} type="button">{lock.own ? t("Reprendre celle du serveur") : t("Mettre ma valeur")}</button>
  </p>;
}

/** A secret is never sent back to the browser: once saved, the field is locked until one asks to replace it. */
export function SecretField(props: {
  label: string; value: string; onChange(value: string): void;
  /** A value is already saved. */
  stored?: boolean | undefined;
  /** Where the saved one comes from, when it is not this form. */
  origin?: string | undefined;
  hint?: string | undefined; multiline?: boolean; placeholder?: string | undefined; hidden?: boolean;
}) {
  const [replacing, setReplacing] = useState(false);
  if (props.stored && !replacing && !props.value) return <div className="control-field secret-field">
    <FieldLabel help={props.hint} label={props.label} />
    <span className="secret-saved">
      <Icon name="lock" />
      <span><b aria-hidden="true">••••••••••</b><small>{props.origin ?? t("Enregistré et chiffré")}</small></span>
      <button aria-label={t("Remplacer : {label}", { label: props.label })} onClick={() => setReplacing(true)} type="button">{t("Remplacer")}</button>
    </span>
  </div>;
  const keep = props.stored && <button className="secret-keep" onClick={() => { setReplacing(false); props.onChange(""); }} type="button">{t("Garder la valeur enregistrée")}</button>;
  return <div className="control-field secret-field">
    <FieldLabel help={props.hint} label={props.label} />
    {props.multiline
      ? <textarea aria-label={props.label} autoComplete="off" autoFocus={replacing} onChange={(event) => props.onChange(event.target.value)} placeholder={props.placeholder} value={props.value} />
      : <PasswordInput aria-label={props.label} autoComplete="new-password" autoFocus={replacing} onChange={(event) => props.onChange(event.target.value)} placeholder={props.placeholder} value={props.value} />}
    {keep}
  </div>;
}
