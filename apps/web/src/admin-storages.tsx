/** Storages of the service: the list, how uploads are spread between them, and how much each may hold. */
import { t, tn } from "./i18n";
import { useEffect, useState } from "react";
import {
  deleteStorageConnector,
  loadStorages,
  saveStorageConnector,
  saveStorageRouting,
  testAdminStorage,
  type AdminState,
  type StorageItem,
  type StorageRouting,
  type StoragesOverview,
} from "./control-api";
import { FieldGroup, SectionTitle, SizeField, ToggleField } from "./control-fields";
import { SaveBar } from "./control-shell";
import { Icon } from "./components/icon";
import { ConfirmButton } from "./design/components";
import { PROVIDER_LABEL, StorageFields, useStorageForm } from "./admin-storage-form";
import { StorageRules } from "./admin-storage-rules";
import { friendlyApiError } from "./upload-api";
import { formatSize } from "./upload-model";

export type StorageView = "list" | "rules" | "limits";
const TITLES: Record<StorageView, { title: string; description: string }> = {
  list: { title: t("Stockages"), description: t("Où vont les fichiers. L’étoile marque le stockage principal : il reçoit ce qu’aucune règle n’envoie ailleurs, sauf s’il est plein.") },
  rules: { title: t("Répartition"), description: t("Quel fichier va sur quel stockage. Un changement ne concerne que les prochains envois : les fichiers déjà rangés ne bougent pas.") },
  limits: { title: t("Limites de stockage"), description: t("La place que le service peut occuper. L’espace de chaque compte se règle dans son profil.") },
};

export interface StorageViewProps {
  overview: StoragesOverview;
  state: AdminState;
  busy: boolean;
  /** Resolves true on success, so forms close only when the server accepted the change. */
  run(action: () => Promise<StoragesOverview>, done?: string): Promise<boolean>;
}

/** The storages in the order of the service: principal first. */
export const orderedStorages = ({ storages, routing }: StoragesOverview) => {
  const rank = (id: string) => (routing.order.includes(id) ? routing.order.indexOf(id) : Infinity);
  return [...storages].sort((left, right) => (rank(left.id) === rank(right.id) ? 0 : rank(left.id) - rank(right.id)));
};

/** What the rest of the administration shows about the principal storage. */
export function summaryOf(overview: StoragesOverview): NonNullable<AdminState["storage"]> {
  const main = orderedStorages(overview)[0];
  return { configured: main?.connected === true, kind: main?.kind ?? null, label: main?.label ?? null, provider: main?.provider ?? null, endpoint: main?.endpoint ?? null, bucket: main?.bucket ?? null };
}

export function StorageAdmin(props: { view: StorageView; state: AdminState; onState(state: AdminState): void; onToast(message: string): void }) {
  const [overview, setOverview] = useState<StoragesOverview | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    loadStorages().then((value) => alive && setOverview(value)).catch((caught) => props.onToast(friendlyApiError(caught)));
    return () => { alive = false; };
  }, []);
  const run: StorageViewProps["run"] = async (action, done) => {
    setBusy(true);
    try {
      const next = await action();
      setOverview(next);
      props.onState({ ...props.state, storage: summaryOf(next) });
      if (done) props.onToast(done);
      return true;
    } catch (caught) {
      props.onToast(friendlyApiError(caught));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const shared = overview && { overview, state: props.state, busy, run };
  return (
    <div className="control-section storage-page">
      <SectionTitle {...TITLES[props.view]} />
      {!shared && <section aria-busy="true" className="storage-fleet is-loading" />}
      {shared && props.view === "list" && <StorageList {...shared} onToast={props.onToast} />}
      {shared && props.view === "rules" && <StorageRules key={JSON.stringify(shared.overview.routing)} {...shared} onToast={props.onToast} />}
      {shared && props.view === "limits" && <StorageLimits key={JSON.stringify(shared.overview.routing)} {...shared} />}
    </div>
  );
}

const slug = (label: string) =>
  label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "stockage";
/** Free id for a new storage. "main" is the first one ever connected; ids are at least two characters long. */
export function newStorageId(label: string, taken: string[]) {
  if (!taken.length) return "main";
  const base = slug(label).padEnd(2, "0");
  let id = base;
  for (let index = 2; taken.includes(id) || id === "main"; index += 1) id = `${base}-${index}`;
  return id;
}

function StorageList({ overview, busy, run, onToast }: StorageViewProps & { onToast(message: string): void }) {
  const { storages, routing } = overview;
  const ordered = orderedStorages(overview);
  const several = storages.length > 1;
  // One form open at a time: a storage id, or "" for a new one.
  const [editing, setEditing] = useState<string | null>(storages.length ? null : "");
  const [testing, setTesting] = useState<string | null>(null);
  const route = (patch: Partial<StorageRouting>, done: string) => run(() => saveStorageRouting({ ...routing, order: ordered.map((item) => item.id), ...patch }), done);
  const test = async (item: StorageItem) => {
    setTesting(item.id);
    try { onToast(t("{label} répond en {latencyMs} ms.", { label: item.label, latencyMs: (await testAdminStorage(item.id)).latencyMs })); } catch (caught) { onToast(friendlyApiError(caught)); } finally { setTesting(null); }
  };
  return (
    <ul className="storage-cards">
      {ordered.map((item, index) => {
        const principal = index === 0;
        const accepting = !routing.disabled.includes(item.id);
        const open = editing === item.id;
        const kept = principal && several ? t("Mettez d’abord l’étoile sur un autre stockage") : !several ? t("Il faut garder au moins un stockage") : item.files || item.uploads ? t("Ce stockage contient encore des fichiers") : null;
        return (
          <li className={`storage-item${open ? " is-open" : ""}${accepting ? "" : " is-paused"}${item.connected ? "" : " is-down"}`} key={item.id}>
            <div className="storage-card">
              <button
                aria-label={principal ? t("{label} est le stockage principal", { label: item.label }) : t("Faire de {label} le stockage principal", { label: item.label })}
                aria-pressed={principal}
                className="storage-star"
                disabled={busy || principal}
                onClick={() => void route({ order: [item.id, ...ordered.filter((other) => other.id !== item.id).map((other) => other.id)] }, t("{label} est maintenant le stockage principal.", { label: item.label }))}
                title={principal ? t("Stockage principal") : t("Définir comme principal")}
                type="button"
              ><Icon name="star" /></button>
              <span className="storage-card-main">
                <b>{item.label}{principal && <em>{t("Principal")}</em>}{!accepting && <em>{t("En pause")}</em>}</b>
                <small>
                  {item.kind === "LOCAL" ? t("Disque du serveur") : [item.provider ? PROVIDER_LABEL[item.provider] : "S3", item.bucket !== item.label && item.bucket].filter(Boolean).join(" · ")}
                  {" · "}
                  {item.connected ? tn(item.files, "{bytes}, {files} fichier || {bytes}, {files} fichiers", { bytes: formatSize(item.bytes), files: item.files }) : t("non connecté")}
                  {typeof item.freeBytes === "number" && t(" · {freeBytes} libres", { freeBytes: formatSize(item.freeBytes) })}
                </small>
              </span>
              <span className="storage-card-actions">
                {several && (
                  <ToggleField
                    checked={accepting}
                    compact
                    description=""
                    disabled={busy}
                    label={t("Nouveaux envois sur {label}", { label: item.label })}
                    offLabel={t("En pause")}
                    onChange={(checked) => void route({ disabled: checked ? routing.disabled.filter((id) => id !== item.id) : [...routing.disabled, item.id] }, checked ? t("{label} accepte de nouveau les envois.", { label: item.label }) : `${item.label} est en pause : ses fichiers restent disponibles.`)}
                    onLabel={t("Actif")}
                  />
                )}
                <button className="ds-button secondary" disabled={testing !== null || !item.connected} onClick={() => void test(item)} type="button">{testing === item.id ? t("Test…") : t("Tester")}</button>
                <button aria-expanded={open} aria-label={open ? t("Fermer {label}", { label: item.label }) : t("Modifier {label}", { label: item.label })} className="ds-icon-button" onClick={() => setEditing(open ? null : item.id)} title={open ? t("Fermer") : t("Modifier")} type="button"><Icon name={open ? "chevron-up" : "pencil"} /></button>
                <span title={kept ?? undefined}>
                  <ConfirmButton confirmLabel={t("Retirer ?")} disabled={busy || kept !== null} icon="trash" iconOnly label={t("Retirer {label}", { label: item.label })} onConfirm={() => void run(() => deleteStorageConnector(item.id), t("{label} retiré.", { label: item.label }))} variant="danger" />
                </span>
              </span>
            </div>
            {open && <StorageEditor busy={busy} initial={item} locations={overview.locations} onCancel={() => setEditing(null)} run={run} taken={[]} />}
          </li>
        );
      })}
      <li className={`storage-item${editing === "" ? " is-open" : ""}`}>
        {editing === "" ? (
          <StorageEditor busy={busy} locations={overview.locations} onCancel={storages.length ? () => setEditing(null) : undefined} run={run} taken={storages.map((item) => item.id)} />
        ) : (
          <button className="storage-card storage-card-add" data-cursor="add" data-cursor-label={t("Ajouter un stockage")} onClick={() => setEditing("")} type="button">
            <Icon name="plus" />
            <span><b>{t("Ajouter un stockage")}</b><small>{t("Un bucket S3 ou le disque du serveur")}</small></span>
          </button>
        )}
      </li>
    </ul>
  );
}

function StorageEditor(props: { busy: boolean; locations: StoragesOverview["locations"]; initial?: StorageItem; taken: string[]; onCancel?: (() => void) | undefined; run: StorageViewProps["run"] }) {
  const { initial } = props;
  const form = useStorageForm(initial);
  const save = async () => {
    const id = initial?.id ?? newStorageId(form.input.label, props.taken);
    // Saved, then read once: a wrong key shows now, not at the first upload.
    const saved = await props.run(() => saveStorageConnector(id, form.input), initial ? t("{label} mis à jour.", { label: form.input.label }) : undefined);
    if (!saved) return;
    props.onCancel?.();
    await props.run(async () => { await testAdminStorage(id); return loadStorages(); }, t("{label} est connecté.", { label: form.input.label }));
  };
  return (
    <form className="storage-editor" onSubmit={(event) => { event.preventDefault(); if (form.complete && form.dirty) void save(); }}>
      <StorageFields form={form} initial={initial} locations={props.locations} />
      <div className="storage-new-actions">
        {props.onCancel && <button className="ds-button secondary" onClick={props.onCancel} type="button">{t("Annuler")}</button>}
        <button className="ds-button primary" disabled={props.busy || !form.complete || !form.dirty} type="submit">{props.busy ? t("Connexion…") : initial ? t("Enregistrer et tester") : t("Connecter et tester")}</button>
      </div>
    </form>
  );
}

function StorageLimits({ overview, busy, run }: StorageViewProps) {
  const { storages, routing } = overview;
  const [total, setTotal] = useState(routing.totalCapacityBytes);
  const [capacities, setCapacities] = useState(routing.capacities);
  const used = storages.reduce((sum, item) => sum + item.bytes, 0);
  const dirty = total !== routing.totalCapacityBytes || JSON.stringify(capacities) !== JSON.stringify(routing.capacities);
  const set = (id: string, bytes: number | null) => setCapacities(({ [id]: _old, ...rest }) => (bytes ? { ...rest, [id]: bytes } : rest));
  const reset = () => { setTotal(routing.totalCapacityBytes); setCapacities(routing.capacities); };
  return <>
    <FieldGroup title={t("Tout le service")} description={t("Une fois cette place atteinte, les nouveaux envois sont refusés.")}>
      <SizeField label={t("Place totale")} min={1024 ** 2} nullable onChange={(bytes) => setTotal(bytes || null)} placeholder={t("Sans limite")} value={total} />
      <StorageGauge limit={total} used={used} />
    </FieldGroup>
    <FieldGroup title={t("Chaque stockage")} description={t("Un stockage plein est ignoré : l’envoi va sur le suivant.")}>
      {orderedStorages(overview).map((item) => (
        <div className="storage-limit span-2" key={item.id}>
          <SizeField label={item.label} min={1024 ** 2} nullable onChange={(bytes) => set(item.id, bytes)} placeholder={t("Sans limite")} value={capacities[item.id] ?? null} />
          <span><StorageGauge limit={capacities[item.id] ?? null} used={item.bytes} />{typeof item.freeBytes === "number" && <small className="storage-disk-note">{t("{freeBytes} encore libres sur le disque.", { freeBytes: formatSize(item.freeBytes) })}</small>}</span>
        </div>
      ))}
    </FieldGroup>
    <SaveBar dirty={dirty} onReset={reset} onSave={() => void run(() => saveStorageRouting({ ...routing, totalCapacityBytes: total, capacities }), t("Limites enregistrées."))} saving={busy} />
  </>;
}

function StorageGauge({ used, limit }: { used: number; limit: number | null }) {
  const share = limit ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <span className={`storage-gauge${share >= 90 ? " is-high" : ""}`}>
      {limit !== null && <i aria-hidden="true"><b style={{ width: `${share}%` }} /></i>}
      <small>{t("{used} utilisés{limit}", { used: formatSize(used), limit: limit !== null && t(" sur {limit} ({used} %)", { limit: formatSize(limit), used: Math.round((used / limit) * 100) }) })}</small>
    </span>
  );
}
