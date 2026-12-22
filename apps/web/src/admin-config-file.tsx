/** The whole configuration as a YAML file, and what the server decides by itself. Both live in Exploitation. */
import { intlLocale, rich, t, tn } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { FieldGroup, ToggleField } from "./control-fields";
import { ControlNotice } from "./control-shell";
import { Icon } from "./components/icon";
import { ConfirmButton } from "./design/components";
import { refreshEnvironment, SecretField, ServerValueNote, useEnvironment, useOwnValue } from "./design/server-value";
import { saveTextFile } from "./care-api";
import { CONFIG_SECTIONS, explainCode, exportConfig, importConfig, previewConfig, type ConfigPreview, type ConfigSection } from "./oversee-api";
import { friendlyApiError } from "./upload-api";

const IDS = Object.keys(CONFIG_SECTIONS) as ConfigSection[];
const toggled = (list: ConfigSection[], id: ConfigSection) => (list.includes(id) ? list.filter((item) => item !== id) : IDS.filter((item) => item === id || list.includes(item)));

export function ConfigFileAdmin(props: { onReload(): Promise<void>; onToast(message: string): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (task: () => Promise<void>) => { setBusy(true); setError(null); try { await task(); } catch (caught) { setError(friendlyApiError(caught)); } finally { setBusy(false); } };
  return <div className="config-file">
    {error && <ControlNotice title={t("Action impossible")} tone="danger">{error}</ControlNotice>}
    <ExportForm busy={busy} onToast={props.onToast} run={run} />
    <ImportForm busy={busy} onReload={props.onReload} onToast={props.onToast} run={run} />
  </div>;
}

type Run = (task: () => Promise<void>) => Promise<void>;

function SectionChoice(props: { ids: ConfigSection[]; chosen: ConfigSection[]; detail?(id: ConfigSection): string; onChange(ids: ConfigSection[]): void }) {
  return <div className="config-sections span-2">{props.ids.map((id) => {
    const on = props.chosen.includes(id);
    return <button aria-checked={on} className={on ? "is-on" : ""} key={id} onClick={() => props.onChange(toggled(props.chosen, id))} role="checkbox" type="button">
      <i aria-hidden="true">{on && <Icon name="check" />}</i><span><b>{CONFIG_SECTIONS[id].label}</b><small>{props.detail?.(id) ?? CONFIG_SECTIONS[id].hint}</small></span>
    </button>;
  })}</div>;
}

function ExportForm(props: { busy: boolean; run: Run; onToast(message: string): void }) {
  const [chosen, setChosen] = useState<ConfigSection[]>(IDS);
  const [secrets, setSecrets] = useState(false);
  const [password, setPassword] = useState("");
  const ready = chosen.length > 0 && (!secrets || password.length >= 12);
  return <FieldGroup description={t("Un fichier YAML lisible, pour garder vos réglages, les comparer ou les porter sur un autre serveur. Les comptes, les fichiers et les liens n’y sont pas : ils sont dans les sauvegardes.")} title={t("Exporter")}>
    <SectionChoice chosen={chosen} ids={IDS} onChange={setChosen} />
    <ToggleField checked={secrets} description={t("Mots de passe et clés des e-mails, des stockages et de l’OIDC, chiffrés avec un mot de passe que vous choisissez.")} label={t("Inclure les secrets")} onChange={setSecrets} />
    {secrets && <SecretField hint={t("Au moins 12 caractères. Sans lui, les secrets du fichier sont perdus.")} label={t("Mot de passe du fichier")} onChange={setPassword} value={password} />}
    <div className="field-action span-2">
      <button className="ds-button primary" disabled={props.busy || !ready} onClick={() => void props.run(async () => {
        const file = await exportConfig(chosen, secrets ? password : undefined);
        saveTextFile(file.fileName, file.content, "application/yaml");
        props.onToast(t("Configuration exportée."));
      })} type="button"><Icon name="download" />{t("Télécharger le fichier")}</button>
    </div>
  </FieldGroup>;
}

interface Opened { name: string; content: string; preview: ConfigPreview }
interface Done { applied: number; problems: Array<{ section: ConfigSection; label: string; code: string }>; before: string; sections: ConfigSection[] }

function ImportForm(props: { busy: boolean; run: Run; onReload(): Promise<void>; onToast(message: string): void }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<Opened | null>(null);
  const [chosen, setChosen] = useState<ConfigSection[]>([]);
  const [password, setPassword] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const read = (picked: File) => props.run(async () => {
    const content = await picked.text();
    const preview = await previewConfig(content);
    setDone(null);
    setPassword("");
    setFile({ name: picked.name, content, preview });
    setChosen(preview.sections.filter((item) => item.changes > 0).map((item) => item.id));
  });
  const apply = () => props.run(async () => {
    // Taken just before, so that the import can be undone.
    const before = (await exportConfig(chosen)).content;
    const result = await importConfig(file!.content, chosen, password || undefined);
    setDone({ ...result, before, sections: chosen });
    setFile(null);
    await props.onReload();
  });
  const undo = () => props.run(async () => {
    const result = await importConfig(done!.before, done!.sections);
    setDone(result.problems.length ? { ...done!, problems: result.problems } : null);
    await props.onReload();
    if (!result.problems.length) props.onToast(t("Import annulé."));
  });
  const sections = file?.preview.sections ?? [];
  const detail = (id: ConfigSection) => { const item = sections.find((section) => section.id === id); return !item?.changes ? t("Identique") : tn(item.changes, "{changes} différence || {changes} différences", { changes: item.changes }); };
  return <FieldGroup description={t("Rien ne change avant votre accord : vous voyez d’abord ce qui diffère. Un élément absent du fichier n’est pas supprimé.")} title={t("Importer")}>
    <input accept=".yaml,.yml,text/yaml,application/yaml" aria-label={t("Fichier de configuration")} hidden onChange={(event) => { const picked = event.target.files?.[0]; event.target.value = ""; if (picked) void read(picked); }} ref={input} type="file" />
    {!file && <div className="field-action span-2"><button className="ds-button secondary" disabled={props.busy} onClick={() => input.current?.click()} type="button"><Icon name="folder" />{t("Choisir un fichier YAML")}</button></div>}
    {file && <>
      <p className="config-file-name span-2"><b>{file.name}</b>{file.preview.exportedAt && t(" · exporté le {value}", { value: new Date(file.preview.exportedAt).toLocaleDateString(intlLocale(), { dateStyle: "long" }) })}</p>
      <SectionChoice chosen={chosen} detail={detail} ids={sections.map((item) => item.id)} onChange={setChosen} />
      {sections.some((item) => item.changes > 0) && <details className="config-differences span-2"><summary>{t("Voir ce qui diffère")}</summary><ul>{sections.filter((item) => item.changes > 0).map((item) => <li key={item.id}><b>{CONFIG_SECTIONS[item.id].label}</b><span>{item.names.map((name) => <code key={name}>{name}</code>)}{item.changes > item.names.length && t(" et {changes} de plus", { changes: item.changes - item.names.length })}</span></li>)}</ul></details>}
      {file.preview.hasSecrets && <SecretField hint={t("Laissez vide pour importer sans les secrets : ceux déjà enregistrés ici restent.")} label={t("Mot de passe du fichier")} onChange={setPassword} value={password} />}
      <div className="field-action span-2">
        <button className="ds-button primary" disabled={props.busy || !chosen.length} onClick={() => void apply()} type="button"><Icon name="check" />{props.busy ? t("Import…") : tn(chosen.length, "Importer {count} partie || Importer {count} parties", { count: chosen.length })}</button>
        <button className="ds-button secondary" disabled={props.busy} onClick={() => setFile(null)} type="button">{t("Annuler")}</button>
      </div>
    </>}
    {done && <div className="span-2 config-done">
      <ControlNotice title={done.problems.length ? t("Import incomplet") : t("Import terminé")} tone={done.problems.length ? "warning" : "success"}>{done.problems.length ? `${tn(done.applied, "{applied} élément appliqué. || {applied} éléments appliqués.", { applied: done.applied })} ${tn(done.problems.length, "{count} refusé. || {count} refusés.", { count: done.problems.length })}` : tn(done.applied, "{applied} élément appliqué. || {applied} éléments appliqués.", { applied: done.applied })}</ControlNotice>
      {done.problems.length > 0 && <ul>{done.problems.map((item, index) => <li key={index}><b>{CONFIG_SECTIONS[item.section].label} · {item.label}</b><small>{explainCode(item.code)}</small></li>)}</ul>}
      <p>{t("Annuler remet les réglages d’avant. Les profils ou stockages ajoutés et les secrets remplacés restent.")}</p>
      <ConfirmButton confirmLabel={t("Remettre les réglages d’avant")} disabled={props.busy} icon="refresh" label={t("Annuler cet import")} onConfirm={() => void undo()} />
    </div>}
  </FieldGroup>;
}

export function ServerValuesAdmin(props: { onToast(message: string): void }) {
  const view = useEnvironment();
  const { busy, change } = useOwnValue();
  useEffect(() => { void refreshEnvironment().catch((caught) => props.onToast(friendlyApiError(caught))); }, []);
  if (!view) return null;
  const locks = view.locks.filter((item, index, all) => all.findIndex((other) => other.lock === item.lock) === index);
  return <div className="config-file">
    {view.problems.length > 0 && <ControlNotice title={t("Variables ignorées")} tone="warning">{view.problems.map((item) => (item.reason === "UNKNOWN" ? t("{variable} (réglage inconnu)", { variable: item.variable }) : t("{variable} (valeur refusée)", { variable: item.variable }))).join(", ")}.</ControlNotice>}
    <FieldGroup columns={1} description={t("Écrits dans le fichier .env ou dans Docker, ils passent avant l’administration, sauf si vous choisissez votre propre valeur.")} title={t("Réglages donnés par le serveur")}>
      {locks.length ? <div className="server-locks">{locks.map((item) => <ServerValueNote busy={busy} key={item.lock} lock={item.lock === "smtp" ? { ...item, variable: "SMTP_*" } : item} onChange={(own) => void change(item.lock, own)} />)}</div>
        : <p className="tracking-empty">{rich(t("Aucun. Exemples : <0>SMTP_HOST</0>,"), [(text) => <code>{text}</code>])}{" "}<code>APP_NAME</code>, <code>CURRENCY</code>{rich(t(", <0>ALERT_EMAILS</0>, ou n’importe quel réglage avec <1>S3ALED__SECURITY__SESSION_TTL_HOURS=12</1>."), [(text) => <code>{text}</code>, (text) => <code>{text}</code>])}</p>}
    </FieldGroup>
    <FieldGroup columns={1} description={t("Ils demandent de modifier le serveur, puis de le redémarrer.")} title={t("Réglages propres au serveur")}>
      <dl className="server-list">{view.server.map((item, index) => <div key={`${item.variable}${index}`}><dt>{item.label}<code>{item.variable}</code></dt><dd>{item.secret ? (item.fromEnvironment ? <><Icon name="lock" />{t("Défini")}</> : t("Non défini")) : item.value ?? t("Non défini")}{!item.secret && !item.fromEnvironment && item.value !== null && <small>{t("par défaut")}</small>}</dd></div>)}</dl>
    </FieldGroup>
  </div>;
}
