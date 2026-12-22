/** Which storage receives which upload: ordered rules, then a general distribution, and a check that sends nothing. */
import { listOf, t } from "./i18n";
import { useState } from "react";
import { saveStorageRouting, testStorageRouting, type StorageRule, type StorageRuleCondition, type StorageRuleField, type StorageSpread } from "./control-api";
import { FieldGroup, SelectField, SizeField, TextField } from "./control-fields";
import { SaveBar } from "./control-shell";
import { Icon } from "./components/icon";
import { ConfirmButton } from "./design/components";
import { move, nameIn, Picks, WordsField, type Named } from "./design/rule-parts";
import { orderedStorages, type StorageViewProps } from "./admin-storages";
import { friendlyApiError } from "./upload-api";
import { formatSize } from "./upload-model";

const SPREADS: Array<{ value: StorageSpread; label: string; hint: string }> = [
  { value: "ORDER", label: t("Par ordre"), hint: t("Le premier qui a de la place reçoit tout ; les suivants prennent le relais.") },
  { value: "LEAST_FILLED", label: t("Le moins rempli"), hint: t("Chaque envoi va sur celui qui contient le moins.") },
  { value: "PROPORTIONAL", label: t("Par parts"), hint: t("Chacun reçoit sa part de l’espace total.") },
];
const SOURCES: Record<string, string> = { ACCOUNT: t("Un compte"), GUEST_PASS: t("Un lien d’envoi invité"), FILE_REQUEST: t("Une demande de fichiers") };
const FIELDS: Record<StorageRuleField, string> = {
  SIZE: t("Taille du fichier"),
  FILE_TYPE: t("Type de fichier"),
  ENCRYPTED: t("Chiffrement"),
  SOURCE: t("Envoyé depuis"),
  PROFILE: t("Profil du compte"),
  ACCOUNT: t("Compte"),
  EMAIL_DOMAIN: t("Domaine e-mail du compte"),
  STORAGE_FILLED: t("Remplissage d’un stockage"),
};
const newCondition = (field: StorageRuleField, storageId: string): StorageRuleCondition =>
  field === "SIZE" ? { field, compare: "MIN", bytes: 1024 ** 3 } : field === "STORAGE_FILLED" ? { field, compare: "MIN", bytes: 100 * 1024 ** 3, values: [storageId] } : field === "ENCRYPTED" ? { field } : { field, values: [] };
const needsValues = (item: StorageRuleCondition) => !["SIZE", "ENCRYPTED"].includes(item.field);
export function StorageRules({ overview, state, busy, run, onToast }: StorageViewProps & { onToast(message: string): void }) {
  const [routing, setRouting] = useState({ ...overview.routing, order: orderedStorages(overview).map((item) => item.id) });
  const [open, setOpen] = useState<string | null>(null);
  const initial = JSON.stringify({ ...overview.routing, order: orderedStorages(overview).map((item) => item.id) });
  const dirty = JSON.stringify(routing) !== initial;
  const storages: Named = routing.order.map((id) => ({ value: id, label: overview.storages.find((item) => item.id === id)!.label }));
  const profiles: Named = state.accountTypes.map((item) => ({ value: item.id, label: item.label }));
  const accounts: Named = state.users.filter((user) => user.status !== "DELETED").map((user) => ({ value: user.id, label: `${user.displayName} (@${user.username})` }));
  const setRules = (rules: StorageRule[]) => setRouting({ ...routing, rules });
  const incomplete = routing.rules.find((rule) => !rule.label.trim() || !rule.targets.length || rule.conditions.some((item) => needsValues(item) && !item.values?.length));
  const add = () => {
    const rule: StorageRule = { id: `rule_${globalThis.crypto.randomUUID()}`, label: t("Règle {count}", { count: routing.rules.length + 1 }), enabled: true, match: "ALL", conditions: [newCondition("SIZE", storages[0]!.value)], targets: [storages.at(-1)!.value], spread: "ORDER", fallback: "NEXT" };
    setRules([...routing.rules, rule]);
    setOpen(rule.id);
  };
  const save = () => {
    if (incomplete) { setOpen(incomplete.id); onToast(t("Complétez la règle « {label} » avant d’enregistrer.", { label: incomplete.label || t("sans nom") })); return; }
    void run(() => saveStorageRouting(routing), t("Répartition enregistrée."));
  };
  if (storages.length < 2) return <p className="storage-fleet-hint">{t("Avec un seul stockage, tous les fichiers y vont. Ajoutez-en un autre dans « Stockages » pour répartir les envois.")}</p>;
  return <>
    <section className="auto-editor">
      <header className="auto-editor-head">
        <span><b>{t("Règles")}</b><small>{t("Lues de haut en bas : la première qui correspond décide.")}</small></span>
        <button className="ds-button secondary" data-cursor="add" onClick={add} type="button"><Icon name="plus" />{t("Ajouter une règle")}</button>
      </header>
      {routing.rules.length === 0 && <p className="storage-fleet-hint">{t("Aucune règle : la répartition générale s’applique à tous les envois.")}</p>}
      <ol className="auto-rules">
        {routing.rules.map((rule, index) => (
          <RuleCard
            accounts={accounts}
            expanded={open === rule.id}
            first={index === 0}
            key={rule.id}
            last={index === routing.rules.length - 1}
            onChange={(next) => setRules(routing.rules.map((item) => (item.id === rule.id ? next : item)))}
            onMove={(delta) => setRules(move(routing.rules, index, delta))}
            onRemove={() => setRules(routing.rules.filter((item) => item.id !== rule.id))}
            onToggle={() => setOpen(open === rule.id ? null : rule.id)}
            profiles={profiles}
            rule={rule}
            storages={storages}
          />
        ))}
      </ol>
    </section>
    <FieldGroup title={t("Tous les autres envois")} description={t("Ce qui se passe quand aucune règle ne correspond.")}>
      <div className="span-2 storage-general">
        <SpreadChoice label={t("Répartition générale")} onChange={(spread) => setRouting({ ...routing, spread })} value={routing.spread} />
        <ol className="storage-order">
          {storages.map((item, index) => (
            <li key={item.value}>
              <span className="storage-rank">{index === 0 ? <Icon name="star" /> : index + 1}</span>
              <b>{item.label}</b>
              {routing.disabled.includes(item.value) && <span className="auto-badge">{t("En pause")}</span>}
              {routing.spread === "PROPORTIONAL" && (
                <TextField hideLabel label={t("Part de {label}", { label: item.label })} max={1000} min={1} onChange={(event) => { const share = Math.round(Number(event.target.value)); if (share >= 1 && share <= 1000) setRouting({ ...routing, weights: { ...routing.weights, [item.value]: share } }); }} type="number" unit={(routing.weights[item.value] ?? 1) > 1 ? t("parts") : t("part")} value={routing.weights[item.value] ?? 1} />
              )}
              <button aria-label={t("Monter {label}", { label: item.label })} className="ds-icon-button" disabled={index === 0} onClick={() => setRouting({ ...routing, order: move(routing.order, index, -1) })} type="button"><Icon name="arrow-up" /></button>
              <button aria-label={t("Descendre {label}", { label: item.label })} className="ds-icon-button" disabled={index === storages.length - 1} onClick={() => setRouting({ ...routing, order: move(routing.order, index, 1) })} type="button"><Icon name="arrow-down" /></button>
            </li>
          ))}
        </ol>
        <p className="storage-fleet-hint">{t("Le premier de la liste est le stockage principal.")}</p>
      </div>
    </FieldGroup>
    <RouteCheck accounts={accounts} dirty={dirty} storages={storages} />
    <SaveBar dirty={dirty} onReset={() => setRouting(JSON.parse(initial))} onSave={save} saving={busy} />
  </>;
}

function SpreadChoice(props: { label: string; value: StorageSpread; onChange(value: StorageSpread): void }) {
  return (
    <div className="storage-spread">
      <div aria-label={props.label} className="ds-segmented" role="radiogroup">
        {SPREADS.map((item) => <button aria-checked={props.value === item.value} className={props.value === item.value ? "active" : ""} key={item.value} onClick={() => props.onChange(item.value)} role="radio" type="button">{item.label}</button>)}
      </div>
      <small>{SPREADS.find((item) => item.value === props.value)!.hint}</small>
    </div>
  );
}

/** The rule in one sentence, as the list shows it. */
function describe(rule: StorageRule, names: { storages: Named; profiles: Named; accounts: Named }) {
  const list = (values: string[], from?: Named) => values.map((value) => (from ? nameIn(from, value) : value)).join(", ") || t("à compléter");
  const text = (item: StorageRuleCondition) => {
    const values = item.values ?? [];
    const side = item.compare === "MAX" ? t("au plus") : t("au moins");
    const size = formatSize(item.bytes ?? 0);
    const said = {
      SIZE: t("fichier d’{side} {size}", { side, size }),
      FILE_TYPE: t("type {values}", { values: list(values) }),
      ENCRYPTED: t("envoi chiffré"),
      SOURCE: t("envoyé depuis {values}", { values: values.map((value) => SOURCES[value]?.toLowerCase()).join(", ") || t("à compléter") }),
      PROFILE: t("profil {values}", { values: list(values, names.profiles) }),
      ACCOUNT: t("compte {values}", { values: list(values, names.accounts) }),
      EMAIL_DOMAIN: t("adresse en {values}", { values: list(values) }),
      STORAGE_FILLED: t("{values} contient {side} {size}", { values: list(values.slice(0, 1), names.storages), side, size }),
    }[item.field];
    return item.not ? t("sauf {said}", { said }) : said;
  };
  const when = listOf(rule.conditions.map(text), rule.match === "ANY" ? "or" : "and");
  return when ? `${when[0]!.toUpperCase() + when.slice(1)} → ${list(rule.targets, names.storages)}` : t("Tous les envois → {targets}", { targets: list(rule.targets, names.storages) });
}

function RuleCard(props: { rule: StorageRule; expanded: boolean; first: boolean; last: boolean; storages: Named; profiles: Named; accounts: Named; onToggle(): void; onChange(rule: StorageRule): void; onMove(delta: number): void; onRemove(): void }) {
  const { rule } = props;
  const change = (patch: Partial<StorageRule>) => props.onChange({ ...rule, ...patch });
  const setCondition = (index: number, next: StorageRuleCondition) => change({ conditions: rule.conditions.map((item, itemIndex) => (itemIndex === index ? next : item)) });
  return (
    <li className={`auto-rule${rule.enabled ? "" : " is-off"}${props.expanded ? " is-open" : ""}`}>
      <div className="auto-rule-head">
        <button aria-checked={rule.enabled} aria-label={t("Règle {label}", { label: rule.label })} className="auto-switch" onClick={() => change({ enabled: !rule.enabled })} role="switch" type="button"><i /></button>
        <button aria-expanded={props.expanded} className="auto-rule-summary" data-cursor="open" onClick={props.onToggle} type="button">
          <b>{rule.label || t("Règle sans nom")}</b>
          <small>{describe(rule, props)}</small>
        </button>
        <span className="auto-rule-tools">
          <button aria-label={t("Monter")} className="ds-icon-button" disabled={props.first} onClick={() => props.onMove(-1)} type="button"><Icon name="arrow-up" /></button>
          <button aria-label={t("Descendre")} className="ds-icon-button" disabled={props.last} onClick={() => props.onMove(1)} type="button"><Icon name="arrow-down" /></button>
          <ConfirmButton confirmLabel={t("Supprimer")} icon="trash" iconOnly label={t("Supprimer la règle")} onConfirm={props.onRemove} variant="danger" />
          <button aria-label={props.expanded ? t("Replier") : t("Modifier")} className="ds-icon-button" onClick={props.onToggle} type="button"><Icon name={props.expanded ? "chevron-up" : "chevron-down"} /></button>
        </span>
      </div>
      {props.expanded && (
        <div className="auto-rule-body">
          <TextField label={t("Nom de la règle")} maxLength={120} onChange={(event) => change({ label: event.target.value })} value={rule.label} />
          <section className="auto-block">
            <h5>{t("Quand")}</h5>
            {rule.conditions.length === 0 && <p className="storage-fleet-hint">{t("Sans condition, la règle prend tous les envois.")}</p>}
            {rule.conditions.map((condition, index) => (
              <div className="auto-line-wrap" key={index}>
                {index > 0 && <button className="auto-joiner" onClick={() => change({ match: rule.match === "ALL" ? "ANY" : "ALL" })} title={t("Basculer entre « et » et « ou »")} type="button">{rule.match === "ALL" ? t("et") : t("ou")}</button>}
                <div className="auto-line">
                  <SelectField hideLabel label={t("Condition")} onChange={(event) => setCondition(index, newCondition(event.target.value as StorageRuleField, props.storages[0]!.value))} value={condition.field}>
                    {Object.entries(FIELDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </SelectField>
                  <ConditionValue {...props} condition={condition} onChange={(next) => setCondition(index, next)} />
                  <button aria-label={t("Retirer la condition")} className="ds-icon-button" onClick={() => change({ conditions: rule.conditions.filter((_, itemIndex) => itemIndex !== index) })} type="button"><Icon name="close" /></button>
                </div>
              </div>
            ))}
            <button className="auto-add-line" onClick={() => change({ conditions: [...rule.conditions, newCondition("FILE_TYPE", props.storages[0]!.value)] })} type="button"><Icon name="plus" />{t("Ajouter une condition")}</button>
          </section>
          <section className="auto-block">
            <h5>{t("Alors, ranger sur")}</h5>
            <Picks add={t("Ajouter un stockage…")} names={props.storages} numbered={rule.spread === "ORDER"} onChange={(targets) => change({ targets })} values={rule.targets} />
            {rule.targets.length > 1 && <SpreadChoice label={t("Répartition de la règle")} onChange={(spread) => change({ spread })} value={rule.spread} />}
          </section>
          <SelectField label={t("Si aucun de ces stockages n’est disponible")} onChange={(event) => change({ fallback: event.target.value as StorageRule["fallback"] })} value={rule.fallback}>
            <option value="NEXT">{t("Continuer avec les règles suivantes")}</option>
            <option value="REFUSE">{t("Refuser l’envoi")}</option>
          </SelectField>
        </div>
      )}
    </li>
  );
}

function ConditionValue(props: { condition: StorageRuleCondition; storages: Named; profiles: Named; accounts: Named; onChange(condition: StorageRuleCondition): void }) {
  const { condition } = props;
  const set = (patch: Partial<StorageRuleCondition>) => props.onChange({ ...condition, ...patch });
  const sized = condition.field === "SIZE" || condition.field === "STORAGE_FILLED";
  const names: Named | null = condition.field === "PROFILE" ? props.profiles : condition.field === "ACCOUNT" ? props.accounts : condition.field === "SOURCE" ? Object.entries(SOURCES).map(([value, label]) => ({ value, label })) : null;
  return <>
    {condition.field === "STORAGE_FILLED" && (
      <SelectField hideLabel label={t("Stockage surveillé")} onChange={(event) => set({ values: [event.target.value] })} value={condition.values?.[0]}>
        {props.storages.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
      </SelectField>
    )}
    {sized ? <>
      <SelectField hideLabel label={t("Comparaison")} onChange={(event) => set({ compare: event.target.value as "MIN" | "MAX" })} value={condition.compare}>
        <option value="MIN">{t("au moins")}</option>
        <option value="MAX">{t("au plus")}</option>
      </SelectField>
      <SizeField hideLabel label={t("Taille")} onChange={(bytes) => set({ bytes: bytes ?? 0 })} value={condition.bytes} />
    </> : (
      <SelectField hideLabel label={t("Sens")} onChange={(event) => { const { not: _not, ...rest } = condition; props.onChange(event.target.value ? { ...rest, not: true } : rest); }} value={condition.not ? "1" : ""}>
        <option value="">{condition.field === "ENCRYPTED" ? t("chiffré") : t("est")}</option>
        <option value="1">{condition.field === "ENCRYPTED" ? t("non chiffré") : t("n’est pas")}</option>
      </SelectField>
    )}
    {names && <Picks add={t("Choisir…")} names={names} onChange={(values) => set({ values })} values={condition.values ?? []} />}
    {(condition.field === "FILE_TYPE" || condition.field === "EMAIL_DOMAIN") && <WordsField label={FIELDS[condition.field]} onChange={(values) => set({ values })} placeholder={condition.field === "FILE_TYPE" ? "video, image, .zip" : "entreprise.fr, filiale.com"} values={condition.values ?? []} />}
  </>;
}

/** Asks the server where a file would go. Nothing is sent. */
function RouteCheck(props: { accounts: Named; dirty: boolean; storages: Named }) {
  const [file, setFile] = useState({ userId: props.accounts[0]?.value ?? "", sizeBytes: 100 * 1024 ** 2, fileName: "video.mp4", encrypted: false, source: "ACCOUNT" });
  const [answer, setAnswer] = useState<{ text: string; failed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof file>) => { setFile({ ...file, ...patch }); setAnswer(null); };
  const check = async () => {
    setBusy(true);
    try {
      const { storageId, rule } = await testStorageRouting({ ...file, mimeType: guessType(file.fileName) });
      setAnswer({ failed: false, text: rule ? t("Ce fichier irait sur « {storages} », par la règle « {label} ».", { storages: nameIn(props.storages, storageId), label: rule.label }) : t("Ce fichier irait sur « {storages} », par la répartition générale.", { storages: nameIn(props.storages, storageId) }) });
    } catch (caught) { setAnswer({ failed: true, text: friendlyApiError(caught) }); } finally { setBusy(false); }
  };
  return (
    <FieldGroup title={t("Où irait ce fichier ?")} description={t("Une vérification avec les règles enregistrées. Rien n’est envoyé.")}>
      <SelectField label={t("Compte")} onChange={(event) => set({ userId: event.target.value })} value={file.userId}>{props.accounts.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</SelectField>
      <SelectField label={t("Envoyé depuis")} onChange={(event) => set({ source: event.target.value })} value={file.source}>{Object.entries(SOURCES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SelectField>
      <TextField label={t("Nom du fichier")} onChange={(event) => set({ fileName: event.target.value })} value={file.fileName} />
      <SizeField label={t("Taille")} onChange={(bytes) => set({ sizeBytes: bytes ?? 0 })} value={file.sizeBytes} />
      <SelectField label={t("Chiffrement")} onChange={(event) => set({ encrypted: event.target.value === "1" })} value={file.encrypted ? "1" : ""}><option value="">{t("Non chiffré")}</option><option value="1">{t("Chiffré")}</option></SelectField>
      <div className="storage-check span-2">
        <button className="ds-button secondary" disabled={busy || props.dirty || !file.fileName.trim() || !file.userId} onClick={() => void check()} type="button"><Icon name="search" />{busy ? t("Vérification…") : t("Vérifier")}</button>
        <p className={answer?.failed ? "is-failed" : ""} role="status">{props.dirty ? t("Enregistrez vos changements pour les vérifier.") : answer?.text}</p>
      </div>
    </FieldGroup>
  );
}

const TYPES: Record<string, string> = { mp4: "video/mp4", mov: "video/quicktime", mkv: "video/x-matroska", webm: "video/webm", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", mp3: "audio/mpeg", wav: "audio/wav", pdf: "application/pdf", zip: "application/zip", txt: "text/plain" };
const guessType = (name: string) => TYPES[name.split(".").at(-1)?.toLowerCase() ?? ""] ?? "application/octet-stream";
