/** The one form of a storage: the installation, a new storage and any later change all use it, for S3 and for the server disk. */
import { rich, t } from "./i18n";
import { useState } from "react";
import type { LocalFolders, StorageInput, StorageItem, StorageProvider, StorageSummary } from "./control-api";
import { FieldGroup, SelectField, SizeField, TextField, ToggleField } from "./control-fields";
import { ControlNotice } from "./control-shell";
import { SecretField } from "./design/server-value";
import { formatSize } from "./upload-model";

export const PROVIDER_LABEL: Record<StorageProvider, string> = {
  CLOUDFLARE_R2: "Cloudflare R2",
  AWS_S3: "Amazon S3",
  MINIO: "MinIO",
  BACKBLAZE_B2: "Backblaze B2",
  WASABI: "Wasabi",
  CUSTOM: t("Compatible S3"),
};
type Place = StorageProvider | "LOCAL";
const PLACES: Array<{ id: Place; label: string }> = [...Object.entries(PROVIDER_LABEL).map(([id, label]) => ({ id: id as Place, label })), { id: "LOCAL", label: t("Disque du serveur") }];
const PRESETS: Record<StorageProvider, { endpoint?: string; region?: string; forcePathStyle?: boolean }> = {
  CLOUDFLARE_R2: { region: "auto", forcePathStyle: false },
  AWS_S3: { endpoint: "https://s3.amazonaws.com", region: "eu-west-3", forcePathStyle: false },
  MINIO: { endpoint: "http://localhost:9000", region: "us-east-1", forcePathStyle: true },
  BACKBLAZE_B2: { region: "us-west-004", forcePathStyle: false },
  WASABI: { endpoint: "https://s3.eu-west-2.wasabisys.com", region: "eu-west-2", forcePathStyle: false },
  CUSTOM: {},
};

const FOLDERS: Record<LocalFolders, { label: string; example: string }> = {
  ACCOUNT: { label: t("Un dossier par compte"), example: t("usr_7f3a…/fichier") },
  USERNAME: { label: t("Un dossier par nom d’utilisateur"), example: "claire/fichier" },
  PROFILE: { label: t("Par profil, puis par utilisateur"), example: "standard/claire/fichier" },
  MONTH: { label: t("Par mois, puis par compte"), example: t("2026-12/usr_7f3a…/fichier") },
};

export function useStorageForm(initial?: StorageItem) {
  const [draft, setDraft] = useState({
    label: initial?.label ?? "",
    place: (initial?.kind === "LOCAL" ? "LOCAL" : initial?.provider ?? "CLOUDFLARE_R2") as Place,
    endpoint: initial?.endpoint ?? "",
    region: initial?.region ?? "auto",
    bucket: initial?.bucket ?? "",
    forcePathStyle: initial?.forcePathStyle ?? false,
    accessKeyId: "",
    secretAccessKey: "",
    location: initial?.location ?? "default",
    folder: initial?.kind === "LOCAL" ? initial.folder ?? "" : "",
    folders: initial?.folders ?? "ACCOUNT" as LocalFolders,
    keepFreeBytes: initial?.keepFreeBytes ?? 0,
  });
  const local = draft.place === "LOCAL";
  // Stored keys are kept when both fields stay empty.
  const keysOk = initial?.credentialsConfigured && initial.kind === "S3" ? Boolean(draft.accessKeyId) === Boolean(draft.secretAccessKey) : Boolean(draft.accessKeyId && draft.secretAccessKey);
  const complete = local || Boolean(draft.endpoint && draft.bucket && draft.region && keysOk);
  const label = draft.label.trim() || (local ? t("Disque du serveur") : draft.bucket);
  const input: StorageInput = draft.place === "LOCAL" ? { kind: "LOCAL", label, location: draft.location, ...(draft.folder.trim() ? { folder: draft.folder.trim() } : {}), folders: draft.folders, keepFreeBytes: draft.keepFreeBytes } : {
    kind: "S3", label, provider: draft.place, endpoint: draft.endpoint, region: draft.region, bucket: draft.bucket, forcePathStyle: draft.forcePathStyle,
    ...(draft.accessKeyId ? { accessKeyId: draft.accessKeyId, secretAccessKey: draft.secretAccessKey } : {}),
  };
  const dirty = !initial || label !== initial.label || input.kind !== initial.kind || (input.kind === "S3" && (
    input.provider !== initial.provider || input.endpoint !== initial.endpoint || input.region !== initial.region || input.bucket !== initial.bucket || input.forcePathStyle !== initial.forcePathStyle || Boolean(input.accessKeyId))) || (input.kind === "LOCAL" && (input.location !== (initial.location ?? "default") || (input.folder ?? initial.folder) !== initial.folder || input.folders !== (initial.folders ?? "ACCOUNT") || input.keepFreeBytes !== (initial.keepFreeBytes ?? 0)));
  return { draft, setDraft, complete, dirty, input };
}

export function StorageFields({ form, initial, locations }: { locations: Array<{ id: string; path: string }>; form: ReturnType<typeof useStorageForm>; initial?: StorageItem | undefined }) {
  const { draft, setDraft } = form;
  const holdsFiles = Boolean(initial && (initial.files || initial.uploads));
  const choose = (place: Place) => setDraft((current) => ({ ...current, place, ...(place === "LOCAL" ? {} : PRESETS[place]) }));
  const stored = initial?.kind === "S3" && initial.credentialsConfigured;
  const origin = initial?.fromEnvironment ? t("Défini sur le serveur") : undefined;
  const base = locations.find((item) => item.id === draft.location)?.path ?? "";
  return <>
    {initial?.fromEnvironment && <ControlNotice title={t("Réglé sur le serveur")}>{rich(t("Ce stockage vient des variables <0>S3_*</0> du serveur. Enregistrer ici met vos valeurs à leur place."), [(text) => <code>{text}</code>])}</ControlNotice>}
    <FieldGroup title={t("Où sont les fichiers")} description={holdsFiles ? t("Ce stockage contient des fichiers : son emplacement ne change plus.") : t("Le choix prépare les valeurs généralement attendues.")}>
      <div className="storage-provider-grid span-2">
        {PLACES.map((place) => <button aria-pressed={draft.place === place.id} className={draft.place === place.id ? "selected" : ""} disabled={holdsFiles && (place.id === "LOCAL") !== (initial?.kind === "LOCAL")} key={place.id} onClick={() => choose(place.id)} type="button">
          <b>{place.label}</b>
          <small>{place.id === "LOCAL" ? t("Sans fournisseur") : draft.place === place.id ? t("Sélectionné") : t("Bucket S3")}</small>
        </button>)}
      </div>
      <TextField hint={t("Pour le reconnaître dans la liste et dans les règles.")} label={t("Nom")} maxLength={80} onChange={(event) => setDraft({ ...draft, label: event.target.value })} placeholder={form.input.label || t("Archive Europe")} value={draft.label} />
      <StorageGuide provider={draft.place} />
    </FieldGroup>
    {draft.place === "LOCAL" && <FieldGroup title={t("Sur le disque")} description={initial?.path ? (typeof initial.freeBytes === "number" ? t("{path} · {freeBytes} libres", { path: initial.path, freeBytes: formatSize(initial.freeBytes) }) : initial.path) : undefined}>
      <SelectField disabled={holdsFiles || locations.length < 2} hint={locations.length < 2 ? t("Pour en proposer d’autres, le serveur doit les autoriser avec LOCAL_STORAGE_LOCATIONS.") : t("Autorisés par le serveur.")} label={t("Emplacement")} onChange={(event) => setDraft({ ...draft, location: event.target.value })} value={draft.location}>
        {locations.map((item) => <option key={item.id} value={item.id}>{item.id === "default" ? t("Par défaut") : item.id} ({item.path})</option>)}
      </SelectField>
      <TextField disabled={holdsFiles} hint={t("Dans {base}. Vide : un dossier au nom de ce stockage.", { base })} label={t("Dossier")} maxLength={200} onChange={(event) => setDraft({ ...draft, folder: event.target.value })} placeholder={t("Automatique")} value={draft.folder} />
      <SelectField hint={t("Exemple : {example}. Ne concerne que les prochains fichiers.", { example: FOLDERS[draft.folders].example })} label={t("Rangement")} onChange={(event) => setDraft({ ...draft, folders: event.target.value as LocalFolders })} value={draft.folders}>
        {Object.entries(FOLDERS).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
      </SelectField>
      <SizeField hint={t("Le stockage est considéré plein avant d’y toucher. Utile si le disque sert aussi au système.")} label={t("Espace à garder libre")} min={0} nullable onChange={(bytes) => setDraft({ ...draft, keepFreeBytes: bytes ?? 0 })} placeholder={t("Aucun")} value={draft.keepFreeBytes || null} />
    </FieldGroup>}
    {draft.place !== "LOCAL" && <>
      <FieldGroup title={t("Connexion")} description={t("Pour R2, utilisez l’endpoint S3 API du bucket, pas son domaine public.")}>
        <TextField disabled={holdsFiles} label={t("Endpoint S3")} onChange={(event) => setDraft({ ...draft, endpoint: event.target.value })} placeholder="https://…" type="url" value={draft.endpoint} />
        <TextField label={t("Région")} onChange={(event) => setDraft({ ...draft, region: event.target.value })} value={draft.region} />
        <TextField disabled={holdsFiles} label={t("Nom du bucket")} onChange={(event) => setDraft({ ...draft, bucket: event.target.value })} value={draft.bucket} />
        <ToggleField checked={draft.forcePathStyle} description={t("Requis surtout pour MinIO et certains services auto-hébergés.")} label={t("Adressage path-style")} onChange={(forcePathStyle) => setDraft({ ...draft, forcePathStyle })} />
      </FieldGroup>
      <FieldGroup title={t("Identifiants")} description={t("Une clé limitée à ce bucket. Elle est chiffrée et n’est jamais renvoyée au navigateur. Les deux se remplacent ensemble.")}>
        <SecretField label={t("Access Key ID")} onChange={(accessKeyId) => setDraft((current) => ({ ...current, accessKeyId }))} origin={origin} stored={stored} value={draft.accessKeyId} />
        <SecretField label={t("Secret Access Key")} onChange={(secretAccessKey) => setDraft((current) => ({ ...current, secretAccessKey }))} origin={origin} stored={stored} value={draft.secretAccessKey} />
      </FieldGroup>
    </>}
  </>;
}

/** Shown while no storage is connected. */
export function ServiceStatus(props: { storage: StorageSummary | null }) {
  return <div className={`service-status ${props.storage?.configured ? "ok" : "warning"}`}><i />{" "}<span><small>{t("STOCKAGE")}</small><b>{props.storage?.configured ? props.storage.label : t("Configuration requise")}</b></span></div>;
}

const STORAGE_GUIDES: Record<string, string[]> = {
  CLOUDFLARE_R2: [
    t("Créez un bucket R2."),
    t("Créez un jeton API R2 avec lecture/écriture sur ce bucket."),
    t("Copiez l’endpoint S3 API, l’Access Key ID et le Secret Access Key."),
    t("Utilisez la région auto."),
  ],
  AWS_S3: [
    t("Créez le bucket dans la région choisie."),
    t("Créez une identité IAM limitée à ce bucket."),
    t("Autorisez lecture, écriture, multipart et suppression."),
    t("Saisissez la région réelle du bucket."),
  ],
  MINIO: [
    t("Créez le bucket dans la console MinIO."),
    t("Créez une Access Key dédiée."),
    t("Utilisez l’URL de l’API S3, généralement sur le port 9000."),
    t("Activez l’adressage path-style."),
  ],
  BACKBLAZE_B2: [
    t("Créez un bucket privé."),
    t("Générez une clé d’application limitée à ce bucket."),
    t("Copiez l’endpoint S3 régional indiqué par Backblaze."),
    t("Conservez l’adressage virtual-host."),
  ],
  WASABI: [
    t("Créez un bucket privé."),
    t("Générez une clé d’accès limitée à ce bucket."),
    t("Copiez l’endpoint régional indiqué par Wasabi."),
    t("Conservez l’adressage virtual-host."),
  ],
  LOCAL: [
    t("Les fichiers sont écrits sur le disque du serveur, dans le dossier LOCAL_STORAGE_ROOT."),
    t("Ils passent par l’application : prévoyez l’espace et la bande passante."),
    t("Avec Docker, gardez ce dossier sur un volume, sinon il disparaît à la mise à jour."),
  ],
  CUSTOM: [
    t("Récupérez l’URL de l’API S3 de votre fournisseur."),
    t("Créez une paire de clés limitée au bucket."),
    t("Renseignez la région attendue (souvent us-east-1 si non précisée)."),
    t("Activez path-style si le fournisseur l’exige."),
  ],
};

function StorageGuide({ provider }: { provider: string }) {
  const steps = STORAGE_GUIDES[provider];
  if (!steps) return null;
  return (
    <ol className="storage-guide span-2" key={provider}>
      {steps.map((step) => <li key={step}>{step}</li>)}
    </ol>
  );
}
