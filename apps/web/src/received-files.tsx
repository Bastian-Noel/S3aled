/** Files received through a request: how they are listed, opened and downloaded, in Recevoir and in Mes partages alike. */
import { t } from "./i18n";
import { useState, type FormEvent, type ReactNode } from "react";
import { ownerVaultUnlocked, unlockOwnerVault } from "./upload-api";
import { formatSize } from "./upload-model";
import { fileIconName, Icon } from "./components/icon";
import { TextField } from "./control-fields";
import { explainReceiving } from "./receive-forms";
import { downloadReceived, listSubmissions, type FileRequestItem, type ReceivedFile, type SubmissionItem } from "./receive-api";

/** Deposits worth showing: neither merely reserved nor abandoned. Newest first. */
export async function loadDeposits(requestId: string): Promise<SubmissionItem[]> {
  return (await listSubmissions(requestId)).items
    .filter((submission) => !["RESERVED", "FAILED"].includes(submission.state))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export const receivedCount = (item: FileRequestItem) => (item.filesDeletedAt ? 0 : item.receivedFileCount ?? 0);

/** A locked vault is not an error: the password is asked for instead. */
const isVaultLocked = (error: unknown) => error instanceof Error && error.message === "OWNER_VAULT_SESSION_LOCKED";
function explainDownload(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  if (code === "OWNER_FILE_KEY_INVALID") return t("Ce fichier a été chiffré pour une ancienne clé de votre compte : il ne peut plus être ouvert. Demandez à l’expéditeur de le renvoyer.");
  if (code === "DOWNLOAD_INTEGRITY_FAILED") return t("Le fichier reçu ne correspond pas à l’original. Réessayez ; si l’erreur persiste, demandez un nouvel envoi.");
  if (code.startsWith("SIGNED_DOWNLOAD") || error instanceof TypeError) return t("Le téléchargement s’est interrompu. Vérifiez votre connexion et réessayez.");
  return explainReceiving(error);
}

export interface ReceivedDownloads {
  /** What is being downloaded (a file id, or the key given for a batch) and how far it is. */
  active: { key: string; label: string } | null;
  run(key: string, files: ReceivedFile[] | (() => Promise<ReceivedFile[]>)): Promise<void>;
  /** The password form, when encrypted files wait for it. */
  unlock: ReactNode;
}

/** Downloads one file, or several one after the other: the browser may ask once to allow several downloads. */
export function useReceivedDownloads(onError: (text: string) => void): ReceivedDownloads {
  const [active, setActive] = useState<ReceivedDownloads["active"]>(null);
  const [retry, setRetry] = useState<{ again(): void } | null>(null);
  const run: ReceivedDownloads["run"] = async (key, source) => {
    const again = () => void run(key, source);
    setActive({ key, label: "…" });
    try {
      const files = typeof source === "function" ? await source() : source;
      if (files.length === 0) { onError(t("Ces fichiers ont été supprimés : il n’y a plus rien à télécharger.")); return; }
      if (files.some((file) => file.encrypted) && !ownerVaultUnlocked()) { setRetry({ again }); return; }
      for (const [index, file] of files.entries()) {
        const position = files.length > 1 ? `${index + 1} / ${files.length}` : "…";
        setActive({ key, label: position });
        await downloadReceived(file, files.length > 1 ? undefined : (percent) => setActive({ key, label: `${percent} %` }));
        if (index < files.length - 1) await new Promise((resolve) => window.setTimeout(resolve, 700));
      }
    } catch (caught) {
      if (isVaultLocked(caught)) setRetry({ again }); else onError(explainDownload(caught));
    } finally { setActive(null); }
  };
  return {
    active, run,
    unlock: retry && <VaultUnlock onCancel={() => setRetry(null)} onUnlocked={() => { setRetry(null); retry.again(); }} />,
  };
}

/** Encrypted files need the account's private key, which a reloaded page no longer has: the password opens it again. */
function VaultUnlock(props: { onUnlocked(): void; onCancel(): void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unlock = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(null);
    try { await unlockOwnerVault(password); props.onUnlocked(); }
    catch (caught) {
      const code = caught instanceof Error ? caught.message : "";
      setError(code === "OWNER_VAULT_PASSWORD_INVALID" ? t("Ce secret n’ouvre pas vos fichiers. S’il a changé, essayez l’ancien ou votre clé de secours.")
        : code === "OWNER_KEY_VAULT_NOT_INITIALIZED" ? t("Votre compte n’a plus la clé de ces fichiers : ils ne peuvent plus être ouverts.") : explainReceiving(caught));
      setBusy(false);
    }
  };
  return <form className="receive-unlock" onSubmit={(event) => void unlock(event)}>
    <span aria-hidden="true" className="receive-unlock-icon"><Icon name="lock" /></span>
    <p><b>{t("Fichiers chiffrés")}</b><small className={error ? "is-error" : ""} role={error ? "alert" : undefined}>{error ?? t("Votre mot de passe, votre phrase secrète ou votre clé de secours les ouvre, sur cet appareil seulement.")}</small></p>
    <TextField autoComplete="current-password" autoFocus hideLabel label={t("Mot de passe ou phrase secrète")} onChange={(event) => setPassword(event.target.value)} placeholder={t("Mot de passe ou phrase")} type="password" value={password} />
    <div>
      <button className="ds-button secondary" onClick={props.onCancel} type="button">{t("Annuler")}</button>
      <button className="ds-button primary" disabled={busy || !password} type="submit">{busy ? t("Ouverture…") : t("Ouvrir")}</button>
    </div>
  </form>;
}

export function ReceivedFileLine(props: { file: ReceivedFile; downloads: ReceivedDownloads }) {
  const { file, downloads } = props;
  const name = file.relativePath || file.name;
  const mine = downloads.active?.key === file.id ? downloads.active : null;
  return <button aria-label={file.encrypted ? t("Télécharger {name} (chiffré)", { name }) : t("Télécharger {name}", { name })} className="received-file" data-cursor-icon="download" data-cursor-label={t("Télécharger")} disabled={downloads.active !== null} onClick={() => void downloads.run(file.id, [file])} type="button">
    <span aria-hidden="true" className="file-type"><Icon name={fileIconName(file.name)} /></span>
    <span className="received-file-name"><b>{name}</b><small>{formatSize(file.sourceSizeBytes)}{file.encrypted && <><Icon name="lock" />{t("chiffré")}</>}</small></span>
    <em>{mine ? mine.label : <Icon name="download" />}</em>
  </button>;
}
